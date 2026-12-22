import assert from "node:assert/strict";
import { startFixtureServer } from "./preview-fixture.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const server = await startFixtureServer();
const client = new Client({
  name: "usc-pilot-release-smoke",
  version: "1.0.0",
});
try {
  const page = await fetch(server.url + "/app/");
  assert.equal(page.status, 200);
  const html = await page.text();
  const assets = [...html.matchAll(/(?:src|href)="\.\/([^\"]+)"/g)].map(
    (m) => m[1]!,
  );
  assert.ok(
    assets.some((p) => p.endsWith(".js")),
    "Production page must load its built script",
  );
  for (const asset of [
    ...assets,
    "manifest.json",
    "background.js",
    "coursebin.js",
  ])
    assert.equal(
      (await fetch(server.url + "/app/" + asset)).status,
      200,
      `Missing asset: ${asset}`,
    );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(server.url + "/mcp")),
  );
  assert.equal((await client.listTools()).tools.length, 6);
  const lookup = await client.callTool({
    name: "get_sections",
    arguments: { term_code: 20263, course_codes: ["TEST100", "TEST200"] },
  });
  assert.ok(!lookup.isError);
  const payload = lookup.structuredContent as {
    data: { items: { id: string }[] };
    meta: { snapshot_version: string };
  };
  assert.equal(payload.data.items.length, 2);
  const result = await client.callTool({
    name: "validate_schedule",
    arguments: {
      term_code: 20263,
      snapshot_version: payload.meta.snapshot_version,
      requested_courses: ["TEST100", "TEST200"],
      section_ids: payload.data.items.map((s) => s.id),
      constraints: {},
    },
  });
  assert.ok(!result.isError);
  const review = result.structuredContent as {
    data: { status: string; checks: { code: string }[] };
  };
  assert.equal(review.data.status, "indeterminate");
  assert.ok(review.data.checks.some((c) => c.code === "time_conflict"));
  assert.equal(
    (
      await fetch(server.url + "/api/tools/list_terms", {
        method: "POST",
        headers: {
          Origin: "https://foreign.example",
          "Content-Type": "application/json",
        },
        body: "{}",
      })
    ).status,
    403,
  );
  console.log(
    "Pilot release smoke passed: built assets, REST origin guard, real MCP discovery/retrieval/validation. Synthetic data only; no live AI/mail/WebReg verification.",
  );
} finally {
  await client.close();
  await server.close();
}
