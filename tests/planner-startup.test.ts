import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { normalize } from "../packages/source-usc/src/schema.js";
import { course, response } from "./fixtures.js";
vi.mock("../apps/extension/src/ChatPanel.js", () => ({
  ChatPanel: () => null,
}));
vi.mock("../apps/extension/src/alerts/AlertsPanel.js", () => ({
  AlertsPanel: () => null,
}));
import { App } from "../apps/extension/src/App.js";

const version = "11111111-1111-4111-8111-111111111111";
const latest = "22222222-2222-4222-8222-222222222222";
const courses = normalize(20263, [response([course()])]);
const saved = {
  term: 20263,
  codes: ["TEST100"],
  ids: ["10001"],
  version,
  constraints: {},
};
let root: Root, container: HTMLElement;
let stored: unknown;
const set = vi.fn();
const fetcher = vi.fn();
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent === name,
  )!;
const mount = () => act(async () => root.render(React.createElement(App)));
const click = (name: string) => act(async () => button(name).click());
const backend = async (url: string, options: RequestInit) => {
  const name = url.split("/").at(-1);
  const input = JSON.parse(String(options.body));
  const data =
    name === "list_terms"
      ? [{ term_code: 20263, snapshot_version: latest }]
      : name === "get_courses"
        ? [{ courses }]
        : name === "get_sections"
          ? { items: courses.flatMap((c) => c.sections), next_cursor: null }
          : {};
  return new Response(
    JSON.stringify({
      data,
      meta: {
        snapshot_version: input.snapshot_version ?? latest,
        checked_at: "2026-09-06T12:00:00Z",
        stale: true,
        warnings: [],
      },
    }),
  );
};
beforeEach(() => {
  const { document, window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  stored = saved;
  set.mockReset();
  set.mockImplementation(async (value) => {
    stored = value["usc-planner-v1"];
  });
  vi.stubGlobal("chrome", {
    storage: {
      local: { get: async () => ({ "usc-planner-v1": stored }), set },
    },
  });
  fetcher.mockReset();
  fetcher.mockImplementation(backend);
  vi.stubGlobal("fetch", fetcher);
  container = document.getElementById("root")!;
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("shows startup failures on every tab, keeps saved selections, and retries without a reload", async () => {
  fetcher.mockRejectedValueOnce(new Error("Backend offline"));
  await mount();
  const error = container.querySelector('[role="alert"]')!;
  expect(error.textContent).toContain("Backend offline");
  expect(error.closest("[hidden]")).toBeNull();
  expect(container.textContent).toContain("Saved section IDs: 10001");
  expect(
    container
      .querySelector<HTMLFieldSetElement>(".planner-editor")!
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(set).not.toHaveBeenCalled();
  await click("Retry loading");
  expect(
    container.querySelector('[aria-label="Planner connection"]'),
  ).toBeNull();
  expect(
    container
      .querySelector<HTMLFieldSetElement>(".planner-editor")!
      .hasAttribute("disabled"),
  ).toBe(false);
  expect(
    container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
      .checked,
  ).toBe(true);
  expect(stored).toMatchObject({ ids: ["10001"], version });
});

it("keeps invalid saved preferences until the student explicitly starts over", async () => {
  stored = { ids: "broken" };
  await mount();
  expect(container.textContent).toContain("saved plan could not be read");
  expect(fetcher).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
  await click("Start a new local plan");
  expect(
    container.querySelector('[aria-label="Planner connection"]'),
  ).toBeNull();
  expect(stored).toMatchObject({ ids: [], codes: [] });
});

it("recovers an expired snapshot deliberately while preserving the exact sections", async () => {
  fetcher.mockImplementation(async (url, options) => {
    const input = JSON.parse(String(options.body));
    if (input.snapshot_version === version)
      return new Response(
        JSON.stringify({ error: { message: "Snapshot expired" } }),
        { status: 410 },
      );
    return backend(url, options);
  });
  await mount();
  expect(container.textContent).toContain("Snapshot expired");
  expect(set).not.toHaveBeenCalled();
  await click("Recover using latest stored data");
  expect(stored).toMatchObject({ ids: ["10001"], version: latest });
});

it("does not discard saved sections missing from a returned snapshot", async () => {
  stored = { ...saved, ids: ["99999"] };
  await mount();
  expect(container.textContent).toContain("missing sections 99999");
  expect(container.textContent).toContain("Saved section IDs: 99999");
  expect(set).not.toHaveBeenCalled();
});

it("keeps the loaded plan and pinned snapshot if Load latest loses a selected section", async () => {
  await mount();
  set.mockClear();
  fetcher.mockImplementation(async (url, options) => {
    if (url.endsWith("get_sections"))
      return new Response(
        JSON.stringify({
          data: { items: [], next_cursor: null },
          meta: { snapshot_version: latest },
        }),
      );
    return backend(url, options);
  });
  await click("Load latest");
  expect(container.textContent).toContain("missing sections 10001");
  expect(
    container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
      .checked,
  ).toBe(true);
  expect(stored).toMatchObject({ ids: ["10001"], version });
  expect(set).not.toHaveBeenCalled();
});

it("explains an empty cache and does not present an invented usable semester", async () => {
  stored = null;
  fetcher.mockResolvedValue(
    new Response(JSON.stringify({ data: [], meta: {} })),
  );
  await mount();
  expect(container.textContent).toContain("No semester snapshots are cached");
  expect(container.querySelector<HTMLSelectElement>("#term")!.disabled).toBe(
    true,
  );
  expect(set).not.toHaveBeenCalled();
});
