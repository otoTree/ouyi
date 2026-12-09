import { migrateDatabase } from "../db/migrate";
import { ensurePrivateBucket } from "../lib/storage";
import { bootstrapAdmin } from "./bootstrap-admin";

const state = globalThis as unknown as { ouyiInitialization?: Promise<void> };
export function initialize() {
  return (state.ouyiInitialization ??= (async () => {
    await migrateDatabase();
    await ensurePrivateBucket();
    await bootstrapAdmin();
  })().catch((error) => {
    state.ouyiInitialization = undefined;
    throw error;
  }));
}
