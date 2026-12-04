import { expect, it, vi } from "vitest";
import { UscClient } from "../packages/source-usc/src/client.js";
import type { Store } from "../packages/db/src/index.js";

function client(response: Response) {
  const store = {
    permit: vi.fn(async () => Date.now()),
    pauseSource: vi.fn(async () => {}),
  } as unknown as Store;
  return new UscClient(store, async () => response, 1, 1000, 1);
}
function openStream(chunk?: Uint8Array) {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (chunk) controller.enqueue(chunk);
    },
    cancel,
  });
  return { body, cancel };
}

it.each([401, 403, 404, 429, 503])(
  "cancels HTTP %s bodies before ending or retrying the request",
  async (status) => {
    const { body, cancel } = openStream();
    await expect(
      client(new Response(body, { status })).programs(20263),
    ).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  },
);

it("cancels oversized declared bodies without downloading them", async () => {
  const { body, cancel } = openStream();
  await expect(
    client(
      new Response(body, {
        headers: { "Content-Length": "20000001" },
      }),
    ).programs(20263),
  ).rejects.toThrow("too large");
  expect(cancel).toHaveBeenCalledOnce();
  expect(body.locked).toBe(false);
});

it("preserves access denial when cancelling an already failed response body", async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new Error("Fixture transport failed after headers"));
    },
  });
  const source = client(new Response(body, { status: 403 }));
  await expect(source.programs(20263)).rejects.toMatchObject({
    code: "SOURCE_ACCESS_DENIED",
  });
  expect(source.requestCount).toBe(1);
});

it("enforces the streaming limit when Content-Length is absent and releases its reader", async () => {
  const { body, cancel } = openStream(new Uint8Array(20_000_001));
  await expect(client(new Response(body)).programs(20263)).rejects.toThrow(
    "too large",
  );
  expect(cancel).toHaveBeenCalledOnce();
  expect(body.locked).toBe(false);
});

it("releases its reader when the source aborts mid-body", async () => {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.error(new DOMException("Fixture abort", "AbortError"));
    },
  });
  await expect(
    client(new Response(body)).programs(20263),
  ).rejects.toMatchObject({ code: "SOURCE_UNAVAILABLE" });
  expect(body.locked).toBe(false);
});
