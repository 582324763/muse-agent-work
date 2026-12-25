#!/usr/bin/env node
/**
 * Drizzle Kit generation is intentionally disabled for T103.
 *
 * Drizzle 0.38 cannot express PostgreSQL EXCLUDE constraints (for example
 * exchange_rates_no_overlap), triggers, or the full set of SQL guard functions.
 * A generated migration would therefore be an incomplete mirror and must never
 * be treated as the DDL authority. Ordered SQL files in migrations/ are the only
 * canonical DDL; the checksummed migrate.mjs runner applies them.
 */
process.stderr.write(
  [
    "Refusing to run drizzle-kit generate: the Drizzle schema mirror cannot express EXCLUDE constraints or triggers.",
    "Generated output must not be treated as DDL authority; author changes only as ordered SQL migrations applied by scripts/migrate.mjs.",
    ""
  ].join("\n")
);
process.exit(1);
