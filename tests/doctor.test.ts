import { it, expect, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { diagnose, localApiUrl } from "../scripts/doctor.js";

it("rejects remote hosts, credentials, query strings and paths before making requests", async () => {
  for (const url of [
    "https://example.com",
    "http://localhost.evil.test",
    "http://user:secret@localhost",
    "http://127.0.0.1/other",
    "http://localhost/?key=secret",
  ])
    expect(() => localApiUrl(url)).toThrow();
  const fetcher = vi.fn<typeof fetch>();
  const result = await diagnose({
    env: {
      API_URL: "https://private.example/secret",
      RESEND_API_KEY: "secret-value",
    },
    fetcher,
    root: "/missing",
  });
  expect(fetcher).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toMatch(/secret-value|private.example/);
});
it("reports a complete build, running backend and empty cache without touching a database or source", async () => {
  const root = await mkdtemp(join(tmpdir(), "usc-doctor-"));
  try {
    const build = join(root, "apps/extension/build");
    await mkdir(build, { recursive: true });
    await mkdir(join(root, "dist/apps/companion/src"), { recursive: true });
    await writeFile(
      join(build, "manifest.json"),
      JSON.stringify({ manifest_version: 3, name: "USC Course Planner" }),
    );
    for (const file of ["index.html", "background.js", "coursebin.js"])
      await writeFile(join(build, file), "fixture");
    await writeFile(join(root, "dist/apps/companion/src/main.js"), "fixture");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ status: "ok", mode: "local-development" }),
      )
      .mockResolvedValueOnce(Response.json({ data: [] }));
    const result = await diagnose({
      root,
      env: {},
      fetcher,
      nodeVersion: "24.1.0",
    });
    expect(result.some((r) => r.status === "fail")).toBe(false);
    expect(result.find((r) => r.check === "catalog")!.status).toBe("warning");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      fetcher.mock.calls.every(
        (call) => new URL(String(call[0])).hostname === "127.0.0.1",
      ),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it("fails cleanly when the backend is down and never echoes transport diagnostics", async () => {
  const result = await diagnose({
    root: "/missing",
    env: {},
    fetcher: vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("private-diagnostic")),
  });
  expect(
    result.some((r) => r.check === "connection" && r.status === "fail"),
  ).toBe(true);
  expect(JSON.stringify(result)).not.toContain("private-diagnostic");
});

it("rejects source settings that would prevent application startup", async () => {
  for (const env of [
    { SOURCE_REQUEST_INTERVAL_MS: "0" },
    { SOURCE_TIMEOUT_MS: "0" },
    { SOURCE_MAX_ATTEMPTS: "99" },
  ]) {
    const checks = await diagnose({
      root: "/missing",
      env,
      fetcher: vi.fn<typeof fetch>().mockRejectedValue(new Error("offline")),
    });
    expect(checks.find((c) => c.check === "configuration")!.status).toBe(
      "fail",
    );
  }
});
