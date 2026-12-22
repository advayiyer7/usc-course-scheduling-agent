import { it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { testStore } from "./database.js";
import { programs, response } from "./fixtures.js";
import { CourseService } from "../packages/domain/src/service.js";
import { AlertService } from "../packages/domain/src/alerts.js";
import { alertPlan } from "../packages/contracts/src/alerts.js";

async function setup() {
  const store = await testStore();
  await store.publish(20263, programs, [
    { ...response(), checked_at: new Date().toISOString() },
  ]);
  const service = new CourseService(store);
  const alerts = new AlertService(service, { pilot: true });
  const profile = await alerts.authenticate((await alerts.pair()).token);
  const plan = alertPlan.parse({
    term_code: 20263,
    course_codes: ["TEST100"],
    section_ids: ["10001"],
    constraints: {},
  });
  await alerts.sync(profile, plan);
  const watch = await alerts.watch(profile, {
    plan,
    course_code: "TEST100",
    section_id: "10001",
  });
  await alerts.accept(
    profile,
    randomUUID(),
    { course_code: "TEST100", section_id: "10001", reported_seats: 1 },
    new Date().toISOString(),
    "pilot",
  );
  const event = (await alerts.inbox(profile)).events[0]!;
  const confirmation = {
    plan,
    event_id: event.id,
    watch_id: watch.id,
    confirm_term_and_source: true,
  };
  return { store, alerts, service, profile, event, confirmation };
}

it("a failed refresh request becomes unavailable immediately without leaking the internal error", async () => {
  const { store, alerts, service, profile, confirmation } = await setup();
  try {
    vi.spyOn(service, "call").mockResolvedValue({
      error: { message: "private diagnostic", code: "INTERNAL_ERROR" },
    });
    await expect(alerts.confirm(profile, confirmation)).rejects.toMatchObject({
      status: 503,
    });
    const inbox = await alerts.inbox(profile);
    expect(inbox.events[0]!.status).toBe("unavailable");
    expect(JSON.stringify(inbox)).not.toContain("private diagnostic");
  } finally {
    await store.db.close();
  }
});

it("previously open availability becomes unavailable after its five-minute evidence window", async () => {
  const { store, alerts, profile, confirmation, event } = await setup();
  try {
    await alerts.confirm(profile, confirmation);
    expect((await alerts.inbox(profile)).events[0]!.status).toBe("open");
    await store.db.query(
      "UPDATE alert_events SET data=jsonb_set(data,'{checked_at}',$2::jsonb) WHERE id=$1",
      [event.id, JSON.stringify(new Date(Date.now() - 301_000).toISOString())],
    );
    const expired = (await alerts.inbox(profile)).events[0]!;
    expect(expired.status).toBe("unavailable");
    expect(expired.current_seats).toBeNull();
    // A later background refresh alone cannot silently reauthorize the old alert.
    await store.publish(20263, programs, [
      { ...response(), checked_at: new Date().toISOString() },
    ]);
    expect((await alerts.inbox(profile)).events[0]!.status).toBe("unavailable");
  } finally {
    await store.db.close();
  }
});

it("a late refresh failure cannot undo a concurrent dismissal", async () => {
  const { store, alerts, service, profile, confirmation, event } =
    await setup();
  try {
    vi.spyOn(service, "call").mockImplementation(async () => {
      await alerts.dismiss(profile, event.id);
      return { error: { code: "SOURCE_UNAVAILABLE" } };
    });
    await expect(alerts.confirm(profile, confirmation)).rejects.toMatchObject({
      status: 503,
    });
    expect((await alerts.inbox(profile)).events[0]!.status).toBe("dismissed");
  } finally {
    await store.db.close();
  }
});
