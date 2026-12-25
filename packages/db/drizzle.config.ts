import { defineConfig } from "drizzle-kit";
import { evaluateDatabaseAccess } from "./scripts/db-env.mjs";

/**
 * Drizzle Kit reads the typed schema in ./src/schema.ts and the canonical SQL
 * migrations in ./migrations (authored with PostgreSQL 16 triggers, EXCLUDE
 * constraints and inline CHECKs that Drizzle 0.38 cannot express declaratively).
 *
 * `drizzle-kit push` is intentionally NOT exposed: migrations are applied only
 * through scripts/migrate.mjs (session advisory lock + sha256 checksum + atomic
 * BEGIN/COMMIT) against local/test databases validated by db-env.mjs.
 */
function validatedCredentials(): { url: string } {
  const raw = process.env.DATABASE_URL;
  if (!raw) return { url: "" };
  const target = evaluateDatabaseAccess(raw, process.env);
  const user = encodeURIComponent(target.user);
  const password = encodeURIComponent(target.password);
  const database = encodeURIComponent(target.database);
  const ssl = target.sslmode ? `?sslmode=${target.sslmode}` : "";
  return {
    url: `postgresql://${user}:${password}@${target.host}:${target.port}/${database}${ssl}`
  };
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: validatedCredentials(),
  strict: true,
  verbose: true
});
