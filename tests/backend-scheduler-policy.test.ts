import { expect, it } from "vitest";
import { runScheduledRefresh } from "../apps/worker/src/schedule.js";
import { migrate, type Store } from "../packages/db/src/index.js";
import { UscClient } from "../packages/source-usc/src/client.js";
import { testStore } from "./database.js";
import { programs, response } from "./fixtures.js";

const DAY = 86_400_000;
const daily = { enabled: true, intervalMs: DAY, terms: [20263] };
const weekly = { ...daily, intervalMs: 7 * DAY };
function source(store: Store) {
  return new UscClient(
    store,
    async (url) =>
      Response.json(
        String(url).includes("/Programs/") ? programs : response().payload,
      ),
    1,
    1000,
    1,
  );
}

it("applies longer and shorter intervals after restart without an extra daily fetch", async () => {
  const store = await testStore();
  let now = Date.parse("2026-09-09T12:00:00Z");
  const client = source(store);
  try {
    await runScheduledRefresh(store, client, daily, () => now);
    const firstCount = client.requestCount;
    now += 2 * DAY;
    expect(
      await runScheduledRefresh(store, client, weekly, () => now),
    ).toBeNull();
    expect(client.requestCount).toBe(firstCount);
    const [scheduled] = await store.db.query<{
      next_at: string;
      interval_ms: string;
    }>("SELECT next_at,interval_ms FROM refresh_schedules");
    expect(Number(scheduled?.next_at)).toBe(now + 5 * DAY);
    expect(Number(scheduled?.interval_ms)).toBe(7 * DAY);
    expect(
      await runScheduledRefresh(store, client, daily, () => now),
    ).toBeTruthy();
    expect(client.requestCount).toBe(firstCount + 2);
  } finally {
    await store.db.close();
  }
});

it("preserves an existing retry deadline when the operator changes cadence", async () => {
  const store = await testStore();
  const now = Date.parse("2026-09-09T12:00:00Z");
  const client = source(store);
  try {
    await store.publish(20263, programs, [response()]);
    await store.db.query(
      "INSERT INTO refresh_schedules(term,next_at,failures,last_error,interval_ms) VALUES($1,$2,2,'fixture failure',$3)",
      [20263, now + 3_600_000, DAY],
    );
    expect(
      await runScheduledRefresh(store, client, weekly, () => now),
    ).toBeNull();
    const [scheduled] = await store.db.query<{
      next_at: string;
      failures: number;
      last_error: string;
    }>("SELECT next_at,failures,last_error FROM refresh_schedules");
    expect(Number(scheduled?.next_at)).toBe(now + 3_600_000);
    expect(scheduled).toMatchObject({
      failures: 2,
      last_error: "fixture failure",
    });
    expect(client.requestCount).toBe(0);
  } finally {
    await store.db.close();
  }
});

it("upgrades existing persisted schedules and keeps the last successful refresh as cadence anchor", async () => {
  const store = await testStore();
  const lastSuccess = Date.parse("2026-09-09T12:00:00Z");
  const client = source(store);
  try {
    await store.publish(20263, programs, [response()]);
    await store.db.query(
      "ALTER TABLE refresh_schedules DROP COLUMN interval_ms",
    );
    await store.db.query(
      "INSERT INTO refresh_schedules(term,next_at,last_success_at) VALUES($1,$2,$3)",
      [20263, lastSuccess + DAY, new Date(lastSuccess).toISOString()],
    );
    await migrate(store.db);
    await migrate(store.db);
    expect(
      await runScheduledRefresh(
        store,
        client,
        weekly,
        () => lastSuccess + 2 * DAY,
      ),
    ).toBeNull();
    const [scheduled] = await store.db.query<{ next_at: string }>(
      "SELECT next_at FROM refresh_schedules",
    );
    expect(Number(scheduled?.next_at)).toBe(lastSuccess + 7 * DAY);
    expect(client.requestCount).toBe(0);
  } finally {
    await store.db.close();
  }
});
