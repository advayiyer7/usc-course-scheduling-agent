import { it, expect } from "vitest";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionFiles } from "../scripts/package-pilot.js";
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "usc-package-"));
  await mkdir(join(root, "assets"));
  await writeFile(
    join(root, "manifest.json"),
    JSON.stringify({
      manifest_version: 3,
      name: "USC Course Planner",
      version: "0.3.1",
      background: { service_worker: "background.js" },
      side_panel: { default_path: "index.html" },
      content_scripts: [{ js: ["coursebin.js"] }],
    }),
  );
  await writeFile(
    join(root, "index.html"),
    '<script src="./assets/main.js"></script>',
  );
  for (const f of ["background.js", "coursebin.js", "assets/main.js"])
    await writeFile(join(root, f), "// fixture");
  return root;
}
it("includes only the self-contained extension build", async () => {
  const root = await fixture();
  try {
    expect(await extensionFiles(root)).toEqual([
      "assets/main.js",
      "background.js",
      "coursebin.js",
      "index.html",
      "manifest.json",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it("rejects secrets, source maps, links and missing script references", async () => {
  for (const scenario of ["secret", "map", "link", "missing"]) {
    const root = await fixture();
    try {
      if (scenario === "secret") await writeFile(join(root, ".env"), "secret");
      if (scenario === "map")
        await writeFile(join(root, "assets/main.js.map"), "{}");
      if (scenario === "link")
        await symlink("/etc/passwd", join(root, "assets/leak.js"));
      if (scenario === "missing")
        await writeFile(
          join(root, "index.html"),
          '<script src="./assets/absent.js"></script>',
        );
      await expect(extensionFiles(root)).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
