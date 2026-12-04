import type { Server } from "node:http";

/** Stop accepting requests, then drain every database user before closing it. */
export function createShutdown(
  server: Server,
  stopBackground: () => Promise<void>,
  closeDatabase: () => Promise<void>,
) {
  let pending: Promise<void> | undefined;
  return () => {
    pending ??= (async () => {
      const drained = new Promise<void>((resolve, reject) => {
        server.close((error?: NodeJS.ErrnoException) => {
          if (error && error.code !== "ERR_SERVER_NOT_RUNNING") reject(error);
          else resolve();
        });
      });
      await Promise.all([drained, stopBackground()]);
      await closeDatabase();
    })();
    return pending;
  };
}
