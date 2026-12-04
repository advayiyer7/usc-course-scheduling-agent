import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { lstat, readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, relative, sep, join } from "node:path";
import { pathToFileURL } from "node:url";

const exec = promisify(execFile);
const topLevel = new Set([
  "manifest.json",
  "index.html",
  "background.js",
  "coursebin.js",
]);
export async function extensionFiles(build: string): Promise<string[]> {
  if (!(await lstat(build)).isDirectory())
    throw new Error("Build must be a real directory");
  const files: string[] = [];
  let bytes = 0;
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const name = relative(build, path).split(sep).join("/");
      if (entry.isSymbolicLink())
        throw new Error("Linked build entries are not allowed");
      if (entry.isDirectory()) {
        if (name !== "assets") throw new Error("Unexpected build directory");
        await walk(path);
      } else if (entry.isFile()) {
        if (
          !topLevel.has(name) &&
          !/^assets\/[A-Za-z0-9_.-]+\.(js|css|svg|png|ico|woff2?)$/.test(name)
        )
          throw new Error(
            "Unexpected build file; rebuild in a clean directory",
          );
        bytes += (await lstat(path)).size;
        files.push(name);
        if (bytes > 20_000_000 || files.length > 200)
          throw new Error("Extension exceeds pilot package limits");
      } else throw new Error("Unsupported build entry");
    }
  };
  await walk(build);
  for (const file of topLevel)
    if (!files.includes(file)) throw new Error(`Missing build entry: ${file}`);
  const manifest = JSON.parse(
    await readFile(join(build, "manifest.json"), "utf8"),
  );
  if (
    manifest.manifest_version !== 3 ||
    manifest.name !== "USC Course Planner" ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version)
  )
    throw new Error("Invalid pilot manifest");
  const referenced = [
    manifest.background?.service_worker,
    manifest.side_panel?.default_path,
    ...(manifest.content_scripts ?? []).flatMap(
      (s: { js?: string[]; css?: string[] }) => [
        ...(s.js ?? []),
        ...(s.css ?? []),
      ],
    ),
  ];
  const html = await readFile(join(build, "index.html"), "utf8");
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g))
    referenced.push(m[1]!.replace(/^\.\//, ""));
  for (const file of referenced)
    if (typeof file !== "string" || !files.includes(file))
      throw new Error("Manifest or HTML refers to a missing/unpackaged file");
  return files.sort();
}
export async function packagePilot(root = process.cwd()) {
  const git = (...args: string[]) => exec("git", args, { cwd: root });
  const { stdout: status } = await git(
    "status",
    "--porcelain",
    "--untracked-files=normal",
  );
  if (status.trim())
    throw new Error("Commit all release changes before packaging");
  const tracked = (await git("ls-files", "-z")).stdout
    .split("\0")
    .filter(Boolean);
  if (
    tracked.some(
      (name) =>
        /^(data|node_modules|work|dist)\//.test(name) ||
        (/(^|\/)\.env($|\.)/.test(name) && name !== ".env.example") ||
        /\.(pem|p12|key)$/.test(name),
    )
  )
    throw new Error(
      "Private/runtime files are tracked; review before packaging",
    );
  const revision = (await git("rev-parse", "HEAD")).stdout.trim();
  // Rebuild here so an ignored, stale build can never be labeled as current HEAD.
  await exec(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["run", "build"],
    { cwd: root, maxBuffer: 4_000_000 },
  );
  if (
    (await git("rev-parse", "HEAD")).stdout.trim() !== revision ||
    (
      await git("status", "--porcelain", "--untracked-files=normal")
    ).stdout.trim()
  )
    throw new Error(
      "Source changed while packaging; commit and retry from a clean checkout",
    );
  const build = resolve(root, "apps/extension/build");
  const files = await extensionFiles(build);
  const output = resolve(root, "work/releases", revision.slice(0, 12));
  await mkdir(output, { recursive: true });
  const zip = resolve(output, "usc-course-planner-extension.zip");
  // zip updates existing archives; refuse reuse so removed files cannot linger.
  try {
    await lstat(zip);
    throw new Error(
      "This revision was already packaged; use its existing artifacts or a fresh checkout",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await exec("zip", ["-q", "-X", zip, ...files], { cwd: build });
  const source = resolve(output, "usc-course-planner-source.tar.gz");
  await git("archive", "--format=tar.gz", `--output=${source}`, "HEAD");
  const sums = await Promise.all(
    [zip, source].map(
      async (path) =>
        `${createHash("sha256")
          .update(await readFile(path))
          .digest("hex")}  ${relative(output, path)}`,
    ),
  );
  await writeFile(join(output, "SHA256SUMS"), sums.join("\n") + "\n");
  await writeFile(
    join(output, "release.json"),
    JSON.stringify(
      {
        revision,
        scope: "local-pilot",
        built_at: new Date().toISOString(),
        extension_files: files,
        live_checks:
          "See docs/release-readiness.md; artifacts do not certify account, mail or WebReg mutation checks.",
      },
      null,
      2,
    ) + "\n",
  );
  return output;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  console.log(await packagePilot());
}
