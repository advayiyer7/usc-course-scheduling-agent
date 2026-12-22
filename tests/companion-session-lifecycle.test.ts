import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { CompanionSession } from "../apps/companion/src/session.js";
import type { Rpc } from "../apps/companion/src/rpc.js";
import type { CourseTools } from "../apps/companion/src/course-tools.js";
import type { CompanionEvent } from "../packages/contracts/src/companion.js";

const context = {
  major: "",
  term_code: 20263,
  course_codes: [],
  constraints: {
    unavailable: [],
    preferences: { instructors: [], free_days: [] },
  },
};
const settle = () => new Promise((resolve) => setImmediate(resolve));
function setup() {
  const events: CompanionEvent[] = [];
  const rpc = new EventEmitter() as EventEmitter & Rpc;
  rpc.request = vi.fn(async (method: string) => {
    if (method === "account/read") return { account: { type: "chatgpt" } };
    if (method === "thread/start") return { thread: { id: "thread1" } };
    if (method === "turn/start") return { turn: { id: "turn1" } };
    return {};
  });
  rpc.reply = vi.fn();
  rpc.reject = vi.fn();
  rpc.close = vi.fn(() => {
    rpc.emit("closed");
  });
  const tools: CourseTools = {
    definitions: async () => [],
    call: vi.fn(async () => ({})),
    close: vi.fn(async () => {}),
  };
  const session = new CompanionSession(
    rpc,
    tools,
    (event) => events.push(event),
    "/temporary-test-workspace",
  );
  return { rpc, tools, session, events };
}

it("ignores login completion without an outstanding login, preserving an active response", async () => {
  const f = setup();
  try {
    await f.session.handle({
      id: randomUUID(),
      method: "chat",
      text: "Help plan",
      context,
    });
    f.events.length = 0;
    f.rpc.emit("notification", {
      method: "account/login/completed",
      params: { success: true },
    });
    await settle();
    expect(f.events).toEqual([]);
    await f.session.handle({ id: randomUUID(), method: "status" });
    expect(f.events[0]).toMatchObject({
      type: "status",
      status: { busy: true },
    });
  } finally {
    f.session.close();
  }
});

it("bounds queued runtime tool requests before they can accumulate behind a slow tool", async () => {
  const f = setup();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.tools.call = vi.fn(async () => {
    await gate;
    return {};
  });
  try {
    await f.session.handle({
      id: randomUUID(),
      method: "chat",
      text: "Help plan",
      context,
    });
    const tool = (id: number) =>
      f.rpc.emit("request", {
        id,
        method: "item/tool/call",
        params: {
          threadId: "thread1",
          turnId: "turn1",
          tool: "list_terms",
          arguments: {},
        },
      });
    tool(0);
    await settle();
    for (let id = 1; id < 1000; id++) tool(id);
    expect(f.rpc.close).toHaveBeenCalledTimes(1);
    expect(f.events.filter((event) => event.type === "error")).toEqual([
      {
        type: "error",
        message:
          "Too many pending scheduling requests. Reconnect the companion.",
      },
    ]);
    release();
    await settle();
    expect(f.tools.call).toHaveBeenCalledTimes(1);
    expect(f.rpc.reply).not.toHaveBeenCalled();
  } finally {
    release();
    f.session.close();
  }
});

it("closes idempotently without publishing errors or rejected cleanup promises", async () => {
  const f = setup();
  f.tools.close = vi.fn(async () => {
    throw new Error("synthetic cleanup failure");
  });
  f.session.close();
  f.session.close();
  f.rpc.emit("notification", {
    method: "account/login/completed",
    params: { success: true },
  });
  f.rpc.emit("request", { id: 1, method: "unknown" });
  await f.session.handle({ id: randomUUID(), method: "status" });
  await settle();
  expect(f.rpc.close).toHaveBeenCalledTimes(1);
  expect(f.tools.close).toHaveBeenCalledTimes(1);
  expect(f.rpc.request).not.toHaveBeenCalled();
  expect(f.rpc.reject).not.toHaveBeenCalled();
  expect(f.events).toEqual([]);
});
