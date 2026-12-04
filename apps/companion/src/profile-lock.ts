import { randomUUID } from "node:crypto";
import { lstat, open, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { ensurePrivateDirectory } from "./profile.js";

const busy =
  "Companion already running or starting in another browser session. Close that planner connection first.";
async function lockContents(path: string): Promise<string | null> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)
      throw new Error("Companion lock must be an unlinked regular file");
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
function ownerPid(contents: string): number {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    throw new Error(
      "Companion lock is invalid; inspect it before reconnecting",
    );
  }
  // Recognize locks from earlier pilot builds as well as tokenized locks.
  const pid =
    typeof value === "number"
      ? value
      : (value as { pid?: unknown } | null)?.pid;
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0)
    throw new Error(
      "Companion lock is invalid; inspect it before reconnecting",
    );
  return pid;
}

export async function acquireProfileLock(
  profile: string,
): Promise<() => Promise<void>> {
  await ensurePrivateDirectory(profile);
  const path = join(profile, "companion.lock");
  const guardPath = join(profile, "companion.lock.guard");
  // Serialize stale-lock recovery with new acquisition. Without this guard, two
  // starters can both see a dead PID and one can unlink the other's new lock.
  let guard;
  try {
    guard = await open(guardPath, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error(busy);
    throw error;
  }
  const token = JSON.stringify({ pid: process.pid, token: randomUUID() });
  try {
    await guard.writeFile(token);
    const previous = await lockContents(path);
    if (previous !== null) {
      const pid = ownerPid(previous);
      try {
        process.kill(pid, 0);
        throw new Error(busy);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH")
          throw new Error(busy);
      }
      await unlink(path);
    }
    const lock = await open(path, "wx", 0o600);
    try {
      await lock.writeFile(token);
    } finally {
      await lock.close();
    }
  } finally {
    await guard.close();
    await unlink(guardPath);
  }
  return async () => {
    // A late shutdown must never remove another host's lock.
    if ((await lockContents(path)) === token) await unlink(path);
  };
}
