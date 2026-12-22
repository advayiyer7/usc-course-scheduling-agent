import { openDatabase, migrate, Store } from "./index.js";
import { UscClient } from "../../source-usc/src/client.js";
export async function configuredStore() {
  const db = await openDatabase(
    process.env.DATABASE_URL,
    process.env.PGLITE_DIR ?? "./data/local",
  );
  await migrate(db);
  return new Store(db);
}
function positive(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  max: number,
) {
  const n = Number(env[name] ?? fallback);
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw new Error(`Invalid ${name}`);
  return n;
}
/** Read-only validation for startup and diagnostics; never opens the database or source. */
export function sourcePolicy(env: NodeJS.ProcessEnv = process.env) {
  return {
    requestIntervalMs: positive(env, "SOURCE_REQUEST_INTERVAL_MS", 1000, 60000),
    timeoutMs: positive(env, "SOURCE_TIMEOUT_MS", 45000, 60000),
    maxAttempts: positive(env, "SOURCE_MAX_ATTEMPTS", 3, 5),
  };
}
export function configuredSource(store: Store) {
  const policy = sourcePolicy();
  return new UscClient(
    store,
    fetch,
    policy.requestIntervalMs,
    policy.timeoutMs,
    policy.maxAttempts,
  );
}
