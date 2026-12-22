import { afterEach, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/http.js";
import { CourseService } from "../packages/domain/src/service.js";
import type { Store } from "../packages/db/src/index.js";

const servers: Server[] = [];
async function serve(service: CourseService) {
  const server = createApp(service).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No address");
  return `http://127.0.0.1:${address.port}/api/tools/list_terms`;
}
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
});

it.each([
  ["INVALID_INPUT", 400],
  ["NOT_FOUND", 404],
  ["TERM_UNAVAILABLE", 404],
  ["SNAPSHOT_EXPIRED", 409],
  ["RATE_LIMITED", 429],
  ["SOURCE_UNAVAILABLE", 503],
  ["SOURCE_ACCESS_DENIED", 503],
  ["INTERNAL_ERROR", 500],
])(
  "reports %s as HTTP %s without losing structured retry guidance",
  async (code, status) => {
    const service = new CourseService({} as Store);
    vi.spyOn(service, "call").mockResolvedValue({
      error: { code, message: "Fixture failure", retry_after_seconds: 12.5 },
    });
    const response = await fetch(await serve(service), { method: "POST" });
    expect(response.status).toBe(status);
    expect(response.headers.get("retry-after")).toBe("13");
    expect(await response.json()).toMatchObject({ error: { code } });
  },
);

it("distinguishes malformed input from unexpected server failures and hides diagnostics", async () => {
  const service = new CourseService({} as Store);
  vi.spyOn(service, "call").mockRejectedValue(
    new Error("private database diagnostic"),
  );
  const url = await serve(service);
  const broken = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{broken",
  });
  expect(broken.status).toBe(400);
  expect(await broken.json()).toMatchObject({
    error: { code: "INVALID_INPUT" },
  });
  const failed = await fetch(url, { method: "POST" });
  expect(failed.status).toBe(500);
  expect(await failed.text()).not.toContain("private database diagnostic");
});
