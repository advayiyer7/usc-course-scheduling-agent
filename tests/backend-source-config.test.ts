import { expect, it } from "vitest";
import { sourcePolicy } from "../packages/db/src/config.js";

it("exposes the same bounded source options for startup and readiness checks", () => {
  expect(sourcePolicy({})).toEqual({
    requestIntervalMs: 1000,
    timeoutMs: 45000,
    maxAttempts: 3,
  });
  expect(
    sourcePolicy({
      SOURCE_REQUEST_INTERVAL_MS: "60000",
      SOURCE_TIMEOUT_MS: "60000",
      SOURCE_MAX_ATTEMPTS: "5",
    }),
  ).toEqual({ requestIntervalMs: 60000, timeoutMs: 60000, maxAttempts: 5 });
});

it.each([
  ["SOURCE_REQUEST_INTERVAL_MS", "0"],
  ["SOURCE_REQUEST_INTERVAL_MS", "60001"],
  ["SOURCE_TIMEOUT_MS", "0"],
  ["SOURCE_TIMEOUT_MS", "60001"],
  ["SOURCE_MAX_ATTEMPTS", "0"],
  ["SOURCE_MAX_ATTEMPTS", "6"],
  ["SOURCE_MAX_ATTEMPTS", "1.5"],
  ["SOURCE_TIMEOUT_MS", "Infinity"],
  ["SOURCE_REQUEST_INTERVAL_MS", "private-fixture-value"],
])("rejects invalid %s without echoing its supplied value", (name, value) => {
  expect(() => sourcePolicy({ [name]: value })).toThrow(
    new Error(`Invalid ${name}`),
  );
});
