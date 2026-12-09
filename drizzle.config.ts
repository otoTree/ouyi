import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
import { parseEnv } from "./src/lib/env";

config({ path: [".env.local", ".env"], quiet: true });
const env = parseEnv(process.env);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: env.databaseUrl },
  strict: true,
  verbose: true,
});
