import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { openDatabase, migrate, Store } from "../packages/db/src/index.js";
import { CourseService } from "../packages/domain/src/service.js";
import { createApp } from "../apps/api/src/http.js";
import {
  programs,
  response,
  course,
  sourceSection,
} from "../tests/fixtures.js";

/** Disposable QA server. No persisted student state, source worker, mail or AI. */
export async function startFixtureServer(port = 0) {
  const db = await openDatabase();
  await migrate(db);
  const store = new Store(db);
  const fixture = response([
    course("TEST100", [sourceSection("10001", "10:00", "11:00")]),
    {
      ...course("TEST200", [sourceSection("10002", "10:30", "11:30")]),
      courseId: 2,
    },
  ]);
  fixture.checked_at = new Date().toISOString();
  await store.publish(20263, programs, [fixture]);
  const server = createApp(new CourseService(store), {
    origins: port ? [`http://localhost:${port}`] : [],
  }).listen(port, "127.0.0.1");
  try {
    await new Promise<void>((yes, no) => {
      server.once("listening", yes);
      server.once("error", no);
    });
  } catch (error) {
    await db.close();
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No fixture server address");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((yes, no) =>
        server.close((error) => (error ? no(error) : yes())),
      );
      await db.close();
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const server = await startFixtureServer(3000);
  console.log(
    `SYNTHETIC QA ONLY: ${server.url}/app/ — TEST100/TEST200 are fictional; no USC, mail or AI requests run.`,
  );
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await server.close();
  };
  process.once("SIGINT", () => {
    void stop();
  });
  process.once("SIGTERM", () => {
    void stop();
  });
}
