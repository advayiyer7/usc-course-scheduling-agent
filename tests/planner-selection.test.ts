import { expect, it } from "vitest";
import { assertPlannerSelectionPresent } from "../apps/extension/src/planner-selection.js";

it("accepts a canonical course identity change when the requested alias is retained", () => {
  expect(() =>
    assertPlannerSelectionPresent(
      { courseCodes: ["TEST100"], sectionIds: ["10001"] },
      {
        courses: [{ code: "OTHR100", aliases: ["TEST100", "OTHR100"] }],
        sections: [{ id: "10001" }],
      },
    ),
  ).not.toThrow();
});

it("does not silently drop a requested course even when it has no selected sections", () => {
  expect(() =>
    assertPlannerSelectionPresent(
      { courseCodes: ["TEST100"], sectionIds: [] },
      {
        courses: [],
        sections: [],
      },
    ),
  ).toThrow("missing courses TEST100");
});
