import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterEach, expect, it } from "vitest";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireProfileLock } from "../apps/companion/src/profile-lock.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "usc-profile-lock-"));
  roots.push(root);
  return { root, profile: join(root, "profile") };
}

it("permits only one of many simultaneous hosts and releases idempotently", async () => {
  const { profile } = await fixture();
  const attempts = await Promise.allSettled(
    Array.from({ length: 12 }, () => acquireProfileLock(profile)),
  );
  const acquired = attempts.filter((result) => result.status === "fulfilled");
  expect(acquired).toHaveLength(1);
  const release = acquired[0]!.value;
  await release();
  await release();
  const again = await acquireProfileLock(profile);
  await release();
  expect(
    JSON.parse(await readFile(join(profile, "companion.lock"), "utf8")).pid,
  ).toBe(process.pid);
  await again();
});

it("serializes recovery of a dead legacy PID so concurrent starters cannot steal the replacement", async () => {
  const { profile } = await fixture();
  const child = spawn(process.execPath, ["-e", "process.exit(0)"]);
  await once(child, "exit");
  await mkdir(profile);
  await writeFile(join(profile, "companion.lock"), String(child.pid));
  const attempts = await Promise.allSettled(
    Array.from({ length: 12 }, () => acquireProfileLock(profile)),
  );
  const acquired = attempts.filter((result) => result.status === "fulfilled");
  expect(acquired).toHaveLength(1);
  expect(
    JSON.parse(await readFile(join(profile, "companion.lock"), "utf8")).pid,
  ).toBe(process.pid);
  await acquired[0]!.value();
});

it("preserves malformed or linked lock files", async () => {
  const { root, profile } = await fixture();
  await mkdir(profile);
  const path = join(profile, "companion.lock");
  await writeFile(path, "unrecognized contents");
  await expect(acquireProfileLock(profile)).rejects.toThrow("invalid");
  expect(await readFile(path, "utf8")).toBe("unrecognized contents");
  await rm(path);
  const other = join(root, "other");
  await writeFile(other, String(process.pid));
  await symlink(other, path);
  await expect(acquireProfileLock(profile)).rejects.toThrow(
    "unlinked regular file",
  );
  expect(await readFile(other, "utf8")).toBe(String(process.pid));
});

it("fails closed when a recovery guard already exists", async () => {
  const { profile } = await fixture();
  await mkdir(profile);
  const guard = join(profile, "companion.lock.guard");
  await writeFile(guard, "preserve recovery evidence");
  await expect(acquireProfileLock(profile)).rejects.toThrow(
    "already running or starting",
  );
  expect(await readFile(guard, "utf8")).toBe("preserve recovery evidence");
});
