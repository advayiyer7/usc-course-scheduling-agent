import { createServer } from "node:http";
import { expect, it, vi } from "vitest";
import { createShutdown } from "../apps/api/src/shutdown.js";

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

it("drains in-flight HTTP and background work before closing the database exactly once", async () => {
  const requestStarted = gate(),
    responseReady = gate(),
    backgroundReady = gate();
  const database = { closed: false };
  const server = createServer(async (_req, res) => {
    requestStarted.release();
    await responseReady.promise;
    res.end(
      database.closed ? "database closed too early" : "request completed",
    );
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No address");
  const stopBackground = vi.fn(() => backgroundReady.promise);
  const close = vi.fn(async () => {
    database.closed = true;
  });
  const shutdown = createShutdown(server, stopBackground, close);
  const request = fetch(`http://127.0.0.1:${address.port}`);
  try {
    await requestStarted.promise;
    const first = shutdown();
    expect(shutdown()).toBe(first);
    expect(server.listening).toBe(false);
    expect(stopBackground).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
    responseReady.release();
    expect(await (await request).text()).toBe("request completed");
    expect(close).not.toHaveBeenCalled();
    backgroundReady.release();
    await first;
    await shutdown();
    expect(close).toHaveBeenCalledOnce();
  } finally {
    responseReady.release();
    backgroundReady.release();
    await shutdown();
  }
});

it("can clean up an already closed listener", async () => {
  const close = vi.fn(async () => {});
  await createShutdown(createServer(), async () => {}, close)();
  expect(close).toHaveBeenCalledOnce();
});
