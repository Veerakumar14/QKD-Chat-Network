import { buildApp } from "./app";
import { MemoryStore } from "./memory-store";
import { PrismaStore } from "./prisma-store";
import type { Store } from "./store";

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "0.0.0.0";

async function main() {
  const usePostgres = Boolean(process.env.DATABASE_URL);
  const store: Store = usePostgres ? new PrismaStore() : new MemoryStore();
  const { app, hub } = await buildApp({ store, logger: true });

  // Periodic cleanup: rooms are lazily marked EXPIRED by the store; this closes
  // any still-connected sockets belonging to expired rooms.
  const sweeper = setInterval(() => {
    void hub.sweepExpiredRooms().catch(() => undefined);
  }, 60_000);
  sweeper.unref?.();

  await app.listen({ port, host });
  app.log.info(`QKD Chat Network API listening on :${port} (${usePostgres ? "PostgreSQL/Prisma" : "in-memory store"})`);

  const shutdown = async () => {
    clearInterval(sweeper);
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
