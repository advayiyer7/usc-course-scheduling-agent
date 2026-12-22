import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, it } from "vitest";
import { AppServerRpc } from "../apps/companion/src/rpc.js";

it("waits for exit and escalates an unresponsive runtime after the grace period", async () => {
  const child = spawn(process.execPath, [
    "-e",
    'process.on("SIGTERM",()=>{}); process.stdout.write("ready\\n"); setInterval(()=>{},1000)',
  ]);
  await once(child.stdout, "data");
  const rpc = new AppServerRpc(child, 20000, false, 20);
  const pending = rpc.request("hang", {});
  const rejected = expect(pending).rejects.toThrow("disconnected");
  await rpc.shutdown();
  await rejected;
  expect(child.signalCode).toBe("SIGKILL");
  await rpc.shutdown();
});

it("shuts down a runtime that closes stdout while keeping its process alive", async () => {
  const child = spawn(process.execPath, [
    "-e",
    'process.stdin.once("data",()=>process.stdout.end()); setInterval(()=>{},1000)',
  ]);
  const rpc = new AppServerRpc(child, 20000, false, 20);
  await expect(rpc.request("close_output", {})).rejects.toThrow("disconnected");
  await rpc.shutdown();
  expect(child.signalCode).not.toBeNull();
});

it.skipIf(process.platform === "win32")(
  "terminates an isolated runtime process group including the CLI child",
  async () => {
    const script =
      'const {spawn}=require("node:child_process"); process.on("SIGTERM",()=>{}); const nested=spawn(process.execPath,["-e",\'process.on("SIGTERM",()=>{}); process.stdout.write("ready\\\\n"); setInterval(()=>{},1000)\'],{stdio:["ignore","pipe","inherit"]}); nested.stdout.once("data",()=>process.stdout.write(JSON.stringify({pid:nested.pid})+"\\n")); setInterval(()=>{},1000)';
    const child = spawn(process.execPath, ["-e", script], {
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const [data] = await once(child.stdout, "data");
    const nestedPid = JSON.parse(String(data)).pid as number;
    const rpc = new AppServerRpc(child, 20000, true, 20);
    try {
      await rpc.shutdown();
      expect(child.signalCode).toBe("SIGKILL");
      // The nested process is gone or a short-lived zombie awaiting OS reaping.
      // Its inherited stderr must have closed for shutdown() to resolve.
      expect(child.stderr.closed).toBe(true);
    } finally {
      try {
        process.kill(nestedPid, "SIGKILL");
      } catch {}
    }
  },
);
