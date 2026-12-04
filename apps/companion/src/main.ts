import { homedir } from "node:os";
import { join } from "node:path";
import { EXTENSION_ORIGIN } from "../../../packages/contracts/src/extension.js";
import { companionEvent } from "../../../packages/contracts/src/companion.js";
import { NativeDecoder, encodeNative } from "./framing.js";
import { startRuntime } from "./runtime.js";
import { McpCourseTools } from "./course-tools.js";
import { CompanionSession } from "./session.js";
import { acquireProfileLock } from "./profile-lock.js";

// Native hosts are executable only by the registered extension origin, never web pages.
if (process.argv[2] !== EXTENSION_ORIGIN + "/") process.exit(1);
const profile = join(homedir(), ".usc-course-planner");
const lifetime = new AbortController();
let runtimePromise: ReturnType<typeof startRuntime> | undefined;
let lockPromise: ReturnType<typeof acquireProfileLock> | undefined;
let session: CompanionSession | undefined,
  ending = false;
function emit(value: unknown) {
  if (ending) return;
  const frame = encodeNative(companionEvent.parse(value));
  if (process.stdout.writableLength + frame.length > 1024 * 1024) {
    void shutdown();
    return;
  }
  process.stdout.write(frame);
}
async function shutdown() {
  if (ending) return;
  ending = true;
  lifetime.abort();
  session?.close();
  const runtime = await runtimePromise?.catch(() => undefined);
  await runtime?.rpc.shutdown();
  const releaseLock = await lockPromise?.catch(() => undefined);
  await releaseLock?.().catch(() => {});
  process.exit(0);
}
process.stdin.on("end", () => void shutdown());
process.stdin.on("error", () => void shutdown());
process.stdout.on("error", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
try {
  lockPromise = acquireProfileLock(profile);
  await lockPromise;
  if (ending) {
    const releaseLock = await lockPromise;
    await releaseLock();
    process.exit(0);
  }
  runtimePromise = startRuntime(profile, lifetime.signal);
  const { rpc, workspace } = await runtimePromise;
  if (ending) {
    await rpc.shutdown();
    process.exit(0);
  }
  session = new CompanionSession(rpc, new McpCourseTools(), emit, workspace);
  const decoder = new NativeDecoder();
  let inFlight = 0;
  process.stdin.on("data", (chunk: Buffer) => {
    try {
      for (const value of decoder.push(chunk)) {
        if (++inFlight > 8) throw new Error("Too many requests");
        void session!.handle(value).finally(() => {
          inFlight--;
        });
      }
    } catch {
      emit({
        type: "error",
        message:
          "Invalid or excessive companion messages. Reconnect to continue.",
      });
      void shutdown();
    }
  });
} catch (e) {
  emit({
    type: "error",
    message:
      e instanceof Error
        ? e.message.slice(0, 1000)
        : "Companion startup failed",
  });
  await new Promise<void>((resolve) =>
    process.stdout.write("", () => resolve()),
  );
  await shutdown();
}
