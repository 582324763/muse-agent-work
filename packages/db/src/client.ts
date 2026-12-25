import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Client, Pool, type PoolClient, type PoolConfig } from "pg";
import { evaluateDatabaseAccess, type DatabaseTarget } from "../scripts/db-env.mjs";
import * as schema from "./schema.js";

export type Database = NodePgDatabase<typeof schema>;
type TransactionCallback = Parameters<Database["transaction"]>[0];
export type DbTransaction = Parameters<TransactionCallback>[0];

const SINGLETON_KEY = "__lumoraT103PgPool";

interface PoolSingleton {
  pool: Pool;
  db: Database;
  target: DatabaseTarget;
}

interface GlobalWithPool {
  [SINGLETON_KEY]?: PoolSingleton;
}

const DEFAULT_MAX_CONNECTIONS = 5;
const DEFAULT_STATEMENT_TIMEOUT_MS = 10_000;
const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
const DEFAULT_CONNECTION_TIMEOUT_MS = 5_000;
const DEFAULT_APPLICATION_NAME = "lumora-db";
const FIXED_STARTUP_OPTIONS = "-c search_path=public";

interface HardenedClientConfig extends PoolConfig {
  binary?: boolean;
  client_encoding?: string;
  replication?: boolean;
}

/**
 * Run synchronous pg.Client construction with every PG* variable hidden.
 * pg reads some env-backed fields via `config[key] || env` (binary, replication),
 * so falsy config values alone cannot block inheritance for every field.
 */
function withoutPgEnvironment<T>(work: () => T): T {
  const saved = Object.keys(process.env)
    .filter((key) => key.toUpperCase().startsWith("PG"))
    .map((key) => [key, process.env[key]] as const);
  for (const [key] of saved) delete process.env[key];
  try {
    return work();
  } finally {
    for (const [key, value] of saved) {
      if (value !== undefined) process.env[key] = value;
    }
  }
}

/**
 * pg-pool instantiates this constructor lazily for each connection. The Proxy
 * keeps the environment hidden for the whole base Client construction, not just
 * while its arguments are evaluated.
 */
const PgEnvironmentIsolatedClient: typeof Client = new Proxy(Client, {
  construct(target, args): Client {
    return withoutPgEnvironment(() => Reflect.construct(target, args) as Client);
  }
});

/**
 * Translate a validated sslmode into node-postgres TLS settings.
 * Non-production guard (db-env.mjs) has already restricted the set of values.
 */
function mapSslMode(mode?: string): PoolConfig["ssl"] {
  switch (mode) {
    case undefined:
    case "disable":
      return false;
    case "allow":
    case "prefer":
    case "require":
      return { rejectUnauthorized: false };
    case "verify-ca":
    case "verify-full":
      return { rejectUnauthorized: true };
    default:
      throw new Error(`Unsupported sslmode '${mode}'.`);
  }
}

/**
 * Build an explicit pg.PoolConfig from the validated target — never hand the raw
 * DATABASE_URL to node-postgres. This mirrors db-env.mjs: query parameters,
 * fragments, conninfo-shaped database names, preview labels and production hosts
 * are rejected before any connection object exists. Explicit host/port/database/
 * user/password prevent empty-field fallback, while the env-isolated Client also
 * prevents inherited PG* variables from reaching fields that pg reads even when
 * a config value is present but falsy (binary, replication).
 */
export function buildPoolConfig(
  url: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): {
  config: PoolConfig;
  target: DatabaseTarget;
} {
  const target = evaluateDatabaseAccess(url, env);
  const port = Number(target.port);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error("Validated DATABASE_URL contains an invalid port.");
  }
  if (!target.host || !target.database || !target.user || !target.password) {
    throw new Error(
      "Validated DATABASE_URL must include explicit host, database, user and password; PG* environment fallback is disabled."
    );
  }
  const config: HardenedClientConfig = {
    host: target.host.replace(/^\[|\]$/g, ""),
    port,
    database: target.database,
    user: target.user,
    password: target.password,
    ssl: mapSslMode(target.sslmode),
    application_name: DEFAULT_APPLICATION_NAME,
    options: FIXED_STARTUP_OPTIONS,
    client_encoding: "UTF8",
    binary: false,
    replication: false,
    Client: PgEnvironmentIsolatedClient,
    max: DEFAULT_MAX_CONNECTIONS,
    idleTimeoutMillis: DEFAULT_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: DEFAULT_CONNECTION_TIMEOUT_MS,
    statement_timeout: DEFAULT_STATEMENT_TIMEOUT_MS,
    allowExitOnIdle: false
  };
  return { config, target };
}

/** Process-wide pg.Pool singleton (survives HMR / duplicate module evaluation). */
export function getPool(url: string | undefined = process.env.DATABASE_URL): PoolSingleton {
  const globalStore = globalThis as unknown as GlobalWithPool;
  if (globalStore[SINGLETON_KEY]) return globalStore[SINGLETON_KEY]!;

  const { config, target } = buildPoolConfig(url);
  const pool = new Pool(config);
  // Idle client errors must be observed or they crash the Node process.
  pool.on("error", (error) => {
    process.stderr.write(`pg.Pool idle client error (${target.envLabel}): ${error.message}\n`);
  });
  const db = drizzle(pool, { schema });
  const singleton: PoolSingleton = { pool, db, target };
  globalStore[SINGLETON_KEY] = singleton;
  return singleton;
}

export function getDatabase(url?: string): Database {
  return getPool(url).db;
}

/** Release the singleton pool (tests / graceful shutdown only). */
export async function closePool(): Promise<void> {
  const globalStore = globalThis as unknown as GlobalWithPool;
  const singleton = globalStore[SINGLETON_KEY];
  if (!singleton) return;
  delete globalStore[SINGLETON_KEY];
  await singleton.pool.end();
}

export interface TransactionOptions {
  isolationLevel?: "read committed" | "repeatable read" | "serializable";
  statementTimeoutMs?: number;
}

/**
 * Interactive transaction driver (ADR-001 §2.3): BEGIN / work / COMMIT, ROLLBACK
 * on any thrown error, and guaranteed client release. Uses SET LOCAL so settings
 * never leak beyond the transaction. All values are validated before being
 * interpolated into SET LOCAL (PostgreSQL does not accept bind params in SET).
 */
export async function withTransaction<T>(
  work: (tx: DbTransaction) => Promise<T>,
  options: TransactionOptions = {}
): Promise<T> {
  const { db } = getPool();
  return db.transaction(async (tx) => {
    if (options.isolationLevel) {
      const allowed: readonly string[] = ["read committed", "repeatable read", "serializable"];
      if (!allowed.includes(options.isolationLevel)) {
        throw new Error("Unsupported transaction isolation level.");
      }
      await tx.execute(sql.raw(`SET LOCAL TRANSACTION ISOLATION LEVEL ${options.isolationLevel}`));
    }
    if (options.statementTimeoutMs !== undefined) {
      if (!Number.isSafeInteger(options.statementTimeoutMs) || options.statementTimeoutMs <= 0) {
        throw new Error("statementTimeoutMs must be a positive safe integer.");
      }
      await tx.execute(
        sql.raw(`SET LOCAL statement_timeout = ${Math.floor(options.statementTimeoutMs)}`)
      );
    }
    return work(tx);
  });
}

/** Acquire a raw checked-out client for PostgreSQL-level operations. */
export async function withPoolClient<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const { pool } = getPool();
  const client = await pool.connect();
  try {
    return await work(client);
  } finally {
    client.release();
  }
}
