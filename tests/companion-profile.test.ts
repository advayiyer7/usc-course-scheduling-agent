import { afterEach, expect, it } from "vitest";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareRuntimeProfile } from "../apps/companion/src/profile.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "usc-private-profile-"));
  roots.push(root);
  return { root, profile: join(root, "profile") };
}

it("creates private directories and replaces configuration without touching account data", async () => {
  const { profile } = await fixture();
  const paths = await prepareRuntimeProfile(profile, "restricted = true\n");
  const account = join(paths.codexHome, "synthetic-account.txt");
  await writeFile(account, "preserve test data");
  for (const path of [profile, paths.workspace, paths.codexHome])
    await chmod(path, 0o755);
  await chmod(join(paths.codexHome, "config.toml"), 0o644);
  await prepareRuntimeProfile(profile, "restricted = true\nupdated = true\n");
  for (const path of [profile, paths.workspace, paths.codexHome])
    expect((await lstat(path)).mode & 0o777).toBe(0o700);
  expect((await lstat(join(paths.codexHome, "config.toml"))).mode & 0o777).toBe(
    0o600,
  );
  expect(await readFile(account, "utf8")).toBe("preserve test data");
  expect(await readdir(paths.codexHome)).toEqual([
    "config.toml",
    "synthetic-account.txt",
  ]);
});

it.each(["profile", "codex", "workspace"])(
  "rejects a linked %s directory before writing outside the profile",
  async (target) => {
    const { root, profile } = await fixture();
    const unrelated = join(root, "unrelated");
    await mkdir(unrelated);
    if (target !== "profile") await mkdir(profile);
    await symlink(
      unrelated,
      target === "profile" ? profile : join(profile, target),
    );
    await expect(
      prepareRuntimeProfile(profile, "restricted = true\n"),
    ).rejects.toThrow("private directories");
    expect(await readdir(unrelated)).toEqual([]);
  },
);

it.each(["symbolic", "hard"])(
  "rejects a %s-linked configuration and leaves its target intact",
  async (kind) => {
    const { root, profile } = await fixture();
    const unrelated = join(root, "unrelated.toml");
    await writeFile(unrelated, "unrelated = true\n");
    await mkdir(join(profile, "codex"), { recursive: true });
    const path = join(profile, "codex", "config.toml");
    await (kind === "symbolic"
      ? symlink(unrelated, path)
      : link(unrelated, path));
    await expect(
      prepareRuntimeProfile(profile, "restricted = true\n"),
    ).rejects.toThrow("unlinked private file");
    expect(await readFile(unrelated, "utf8")).toBe("unrelated = true\n");
  },
);
