import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { getEnv } from "../lib/env";
const state = globalThis as unknown as {
  ouyiSql?: ReturnType<typeof postgres>;
};
export function getSql() {
  return (state.ouyiSql ??= postgres(getEnv().databaseUrl, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  }));
}
export const getDb = () => drizzle(getSql(), { schema });
export type Database = ReturnType<typeof getDb>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Executor = Database | Transaction;
