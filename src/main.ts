import { config as loadEnv } from "dotenv";
import { createRoucaApp } from "./app.factory";
import { loadAppConfig } from "./config/app-config";
import { JournalStore } from "./journal/journal.store";

loadEnv({ quiet: true });

async function bootstrap(): Promise<void> {
  if (process.argv.includes("--init-journal")) {
    new JournalStore(loadAppConfig()).initialize();
    console.log("Journal initialized");
    return;
  }
  const handle = await createRoucaApp();
  console.log(`Rouca listening on ${handle.baseUrl}`);

  const shutdown = async () => {
    await handle.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrap().catch((err: unknown) => {
  console.error(
    "Startup failed:",
    err instanceof Error ? err.message : "unknown_error",
  );
  process.exit(1);
});
