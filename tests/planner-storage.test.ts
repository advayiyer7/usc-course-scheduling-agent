import { afterEach, expect, it, vi } from "vitest";
import {
  readPreferences,
  savePreferences,
} from "../apps/extension/src/storage.js";

afterEach(() => vi.unstubAllGlobals());

it("persists the newest edit after a slow older save without mutating its snapshot", async () => {
  let release!: () => void;
  let stored: unknown;
  const set = vi.fn(async (record: Record<string, unknown>) => {
    if (set.mock.calls.length === 1)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    stored = record["usc-planner-v1"];
  });
  vi.stubGlobal("chrome", {
    storage: {
      local: { set, get: async () => ({ "usc-planner-v1": stored }) },
    },
  });
  const initial = { ids: ["10001"] };
  const first = savePreferences(initial);
  initial.ids.push("10003");
  const second = savePreferences({ ids: ["10002"] });
  await Promise.resolve();
  expect(set).toHaveBeenCalledTimes(1);
  expect(set.mock.calls[0]![0]).toEqual({
    "usc-planner-v1": { ids: ["10001"] },
  });
  release();
  await Promise.all([first, second]);
  expect(await readPreferences()).toEqual({ ids: ["10002"] });
});

it("reports a storage failure and still saves the next edit", async () => {
  const set = vi
    .fn()
    .mockRejectedValueOnce(new Error("Storage full"))
    .mockResolvedValue(undefined);
  vi.stubGlobal("chrome", { storage: { local: { set } } });
  const first = savePreferences({ ids: ["10001"] });
  const rejected = expect(first).rejects.toThrow("Storage full");
  const second = savePreferences({ ids: ["10002"] });
  await rejected;
  await second;
  expect(set).toHaveBeenCalledTimes(2);
  expect(set.mock.calls[1]![0]).toEqual({
    "usc-planner-v1": { ids: ["10002"] },
  });
});

it("uses the same serializable preference format in the browser preview", async () => {
  vi.stubGlobal("chrome", undefined);
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  await savePreferences({ ids: ["10001"], term: 20263 });
  expect(await readPreferences()).toEqual({ ids: ["10001"], term: 20263 });
});
