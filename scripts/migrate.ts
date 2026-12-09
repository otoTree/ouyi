import { loadEnvironment } from "./environment";
loadEnvironment();
const { migrateDatabase } = await import("../src/db/migrate");
await migrateDatabase();
