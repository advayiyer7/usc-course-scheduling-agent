import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CoursebinLog } from "../apps/extension/src/coursebin/CoursebinAction.js";

let root: Root;
let changed: (_changes: unknown, area: string) => void;
const send = vi.fn(),
  onBusy = vi.fn(),
  onReport = vi.fn();
const report = {
  run_id: "11111111-1111-4111-8111-111111111111",
  proposal_id: "22222222-2222-4222-8222-222222222222",
  term_code: 20263,
  snapshot_version: "33333333-3333-4333-8333-333333333333",
  phase: "running",
  sections: [],
};
beforeEach(() => {
  vi.useFakeTimers();
  const { document, window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("chrome", {
    runtime: { id: "test", sendMessage: send },
    storage: {
      onChanged: {
        addListener: (listener: typeof changed) => {
          changed = listener;
        },
        removeListener: vi.fn(),
      },
    },
  });
  root = createRoot(document.getElementById("root")!);
  send.mockReset();
  onBusy.mockReset();
  onReport.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const mount = () =>
  act(async () =>
    root.render(React.createElement(CoursebinLog, { onBusy, onReport })),
  );

it("coalesces recovery polling and storage changes so slow older results cannot overwrite newer state", async () => {
  let finish!: (value: unknown) => void;
  send.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  send.mockResolvedValue({
    ok: true,
    active: false,
    report: { ...report, phase: "complete" },
  });
  await mount();
  await act(async () => {
    changed({}, "session");
    changed({}, "session");
    await vi.advanceTimersByTimeAsync(8000);
  });
  expect(send).toHaveBeenCalledTimes(1);
  await act(async () => finish({ ok: true, active: true, report }));
  expect(send).toHaveBeenCalledTimes(2);
  expect(onBusy.mock.calls).toEqual([[true], [false]]);
  expect(onReport.mock.calls.map(([value]) => value.phase)).toEqual([
    "running",
    "complete",
  ]);
});

it("discards pending status results after the panel closes", async () => {
  let finish!: (value: unknown) => void;
  send.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await mount();
  await act(async () => changed({}, "session"));
  await act(async () => root.render(null));
  await act(async () => finish({ ok: true, active: true, report }));
  expect(send).toHaveBeenCalledTimes(1);
  expect(onBusy).not.toHaveBeenCalled();
  expect(onReport).not.toHaveBeenCalled();
});
