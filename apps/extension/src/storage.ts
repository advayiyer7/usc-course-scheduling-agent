const key = "usc-planner-v1";
export async function readPreferences(): Promise<unknown> {
  if (typeof chrome !== "undefined" && chrome.storage?.local)
    return (await chrome.storage.local.get(key))[key];
  const value = localStorage.getItem(key);
  return value ? JSON.parse(value) : null;
}
let pendingSave: Promise<void> = Promise.resolve();

/** Preserve edit order even when browser storage completes asynchronously. */
export async function savePreferences(value: unknown) {
  const snapshot = structuredClone(value);
  const save = pendingSave.then(async () => {
    if (typeof chrome !== "undefined" && chrome.storage?.local)
      await chrome.storage.local.set({ [key]: snapshot });
    else localStorage.setItem(key, JSON.stringify(snapshot));
  });
  // A failed write is reported to its caller, but must not block newer edits.
  pendingSave = save.catch(() => {});
  return save;
}
