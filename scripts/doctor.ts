import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { sourcePolicy } from "../packages/db/src/config.js";
import { mailConfig } from "../apps/api/src/mail-config.js";
import { scheduledPolicy } from "../apps/worker/src/schedule.js";

export interface Diagnostic {
  check: string;
  status: "pass" | "warning" | "fail";
  message: string;
}
export function localApiUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error(
      "API_URL must be a loopback HTTP origin, such as http://127.0.0.1:3000.",
    );
  return url;
}
export async function diagnose(
  options: {
    root?: string;
    env?: NodeJS.ProcessEnv;
    fetcher?: typeof fetch;
    nodeVersion?: string;
  } = {},
): Promise<Diagnostic[]> {
  const root = options.root ?? process.cwd();
  const env = options.env ?? process.env;
  const fetcher = options.fetcher ?? fetch;
  const results: Diagnostic[] = [];
  const add = (check: string, status: Diagnostic["status"], message: string) =>
    results.push({ check, status, message });
  const major = Number(
    (options.nodeVersion ?? process.versions.node).split(".")[0],
  );
  add(
    "node",
    major >= 24 && major < 27 ? "pass" : "fail",
    "Use Node.js 24 LTS or 26 (the package supports >=24 <27).",
  );
  try {
    scheduledPolicy(env);
    sourcePolicy(env);
    mailConfig(env);
    if (env.HOST && env.HOST !== "127.0.0.1") throw new Error();
    const port = Number(env.PORT ?? 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error();
    add(
      "configuration",
      "pass",
      "Local startup configuration is valid; no credentials were printed or checked with providers.",
    );
  } catch {
    add(
      "configuration",
      "fail",
      "Invalid local configuration. Check HOST, PORT, SOURCE_*, SEMESTER_REFRESH_* and run npm run mail:check for optional mail settings.",
    );
  }
  try {
    const manifest = JSON.parse(
      await readFile(
        resolve(root, "apps/extension/build/manifest.json"),
        "utf8",
      ),
    );
    if (
      manifest.manifest_version !== 3 ||
      manifest.name !== "USC Course Planner"
    )
      throw new Error();
    await Promise.all(
      ["index.html", "background.js", "coursebin.js"].map((file) =>
        access(resolve(root, "apps/extension/build", file)),
      ),
    );
    await access(resolve(root, "dist/apps/companion/src/main.js"));
    add(
      "build",
      "pass",
      "Extension and companion builds exist. Reload the unpacked extension after rebuilding.",
    );
  } catch {
    add(
      "build",
      "fail",
      "Build artifacts are missing or invalid. Run npm ci followed by npm run build.",
    );
  }
  let base: URL;
  try {
    base = localApiUrl(env.API_URL ?? `http://127.0.0.1:${env.PORT ?? 3000}`);
  } catch {
    add(
      "backend",
      "fail",
      "API_URL must be a loopback HTTP origin. No request was sent.",
    );
    return results;
  }
  try {
    const request = (path: string, init: RequestInit = {}) =>
      fetcher(new URL(path, base), {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
    const healthResponse = await request("/health");
    const health = await healthResponse.json();
    if (
      !healthResponse.ok ||
      health.status !== "ok" ||
      health.mode !== "local-development"
    )
      throw new Error();
    add("backend", "pass", "Local planner API is responding.");
    const termsResponse = await request("/api/tools/list_terms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const terms = await termsResponse.json();
    if (!termsResponse.ok || !Array.isArray(terms.data)) throw new Error();
    add(
      "catalog",
      terms.data.length ? "pass" : "warning",
      terms.data.length
        ? `${terms.data.length} cached semester(s) available. Check freshness in the planner.`
        : "No semesters cached. Stop the embedded backend before importing a semester, then restart it.",
    );
  } catch {
    add(
      "connection",
      "fail",
      "Could not read the local planner API/catalog. Start npm run dev and check its terminal; use the same PORT/API_URL.",
    );
  }
  add(
    "ai",
    "warning",
    "AI sign-in and a real schedule conversation must be checked in Chrome. This diagnostic makes no inference requests.",
  );
  return results;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const checks = await diagnose();
  console.log(
    JSON.stringify(
      { ready: !checks.some((c) => c.status === "fail"), checks },
      null,
      2,
    ),
  );
  process.exitCode = checks.some((c) => c.status === "fail") ? 1 : 0;
}
