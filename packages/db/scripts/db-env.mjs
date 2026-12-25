import { spawn, spawnSync } from "node:child_process";

/**
 * Shared safety guard and psql helpers for T103 local/test database scripts.
 * Production connections are refused unconditionally (C-11: migration execution
 * policy is not fixed by T103 and remains a Codex decision before launch).
 *
 * Default: loopback hosts only. Any external host requires ALL of:
 *   LUMORA_DB_ENV=test
 *   LUMORA_DB_ALLOW_REMOTE_TEST=1
 *   LUMORA_DB_REMOTE_TEST_ALLOWLIST=<exact host>:<exact dbname>[,...]
 * Ambiguous "preview" labels and local/dev + external host combinations are refused.
 *
 * The raw DATABASE_URL is never forwarded to libpq. Only a single allowlisted
 * query parameter (`sslmode`) is accepted; every other query parameter (notably
 * libpq's hostaddr / host / dbname / service / options overrides) and any
 * fragment are rejected. The decoded database name must be a plain identifier,
 * because `psql -d` expands names containing `=` or whitespace, or prefixed with
 * postgres:// / postgresql://, as a libpq conninfo string. psql receives argv
 * built from the validated parse result, and inherited PG* variables plus
 * DATABASE_URL are stripped from the child environment before spawning.
 */

const ALLOWED_NON_PROD_ENVS = new Set(["local", "test", "dev"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const REMOTE_OPT_IN_VALUE = "1";
const ALLOWED_QUERY_KEYS = new Set(["sslmode"]);
const ALLOWED_SSLMODES = new Set([
  "disable",
  "allow",
  "prefer",
  "require",
  "verify-ca",
  "verify-full"
]);

function decodeUrlComponent(value, label) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error(`DATABASE_URL contains malformed percent-encoding in ${label}.`);
  }
}

function parseSslMode(url, parsed) {
  if (!url.includes("?")) return undefined;
  const entries = [...parsed.searchParams.entries()];
  if (entries.length === 0) {
    throw new Error(
      "DATABASE_URL query string is empty or malformed; only sslmode=<mode> is allowed."
    );
  }
  let sslmode;
  for (const [key, value] of entries) {
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      throw new Error(
        `DATABASE_URL query parameter '${key}' is not allowed: libpq connection overrides can bypass the T103 non-production guard.`
      );
    }
    if (sslmode !== undefined) {
      throw new Error("DATABASE_URL query parameter 'sslmode' must not be repeated.");
    }
    if (!ALLOWED_SSLMODES.has(value)) {
      throw new Error(`DATABASE_URL query parameter 'sslmode' has unsupported value '${value}'.`);
    }
    sslmode = value;
  }
  return sslmode;
}

/**
 * Detect ASCII control characters (0x00-0x1F and 0x7F) by code unit so no
 * control-character escapes are needed inside a regex literal.
 */
function hasControlCharacters(value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Refuse database names that libpq would expand as a conninfo string or URI.
 * `psql -d` treats any name containing `=` (with optional whitespace-separated
 * key=value pairs) or starting with postgres:// / postgresql:// as connection
 * parameters, so a percent-encoded pathname could redirect hostaddr/dbname.
 */
function assertPlainDatabaseName(database) {
  if (!database) {
    throw new Error("DATABASE_URL must specify a database name.");
  }
  const looksLikeConninfo =
    database.includes("=") ||
    /\s/.test(database) ||
    hasControlCharacters(database) ||
    /^postgres(?:ql)?:\/\//i.test(database);
  if (looksLikeConninfo) {
    throw new Error(
      "DATABASE_URL database name must be a plain identifier: '=', whitespace, control characters and postgres:// / postgresql:// prefixed names are expanded by psql -d as libpq conninfo."
    );
  }
}

export function evaluateDatabaseAccess(url, env = process.env) {
  if (!url) {
    throw new Error("DATABASE_URL is required (local/test PostgreSQL only).");
  }
  if (url.includes("#")) {
    throw new Error("DATABASE_URL must not contain a fragment (#...).");
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("DATABASE_URL is not a valid connection URI.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres:// or postgresql:// scheme.");
  }
  const sslmode = parseSslMode(url, parsed);
  const host = parsed.hostname.toLowerCase();
  const database = decodeUrlComponent(parsed.pathname.replace(/^\/+/, ""), "database name");
  const user = decodeUrlComponent(parsed.username, "user name");
  const password = decodeUrlComponent(parsed.password, "password");
  const port = parsed.port || "5432";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("DATABASE_URL contains an invalid port.");
  }
  const declaredEnv = (env.LUMORA_DB_ENV ?? "").trim().toLowerCase();

  if (declaredEnv === "preview") {
    throw new Error(
      "LUMORA_DB_ENV=preview is refused: ambiguous non-production label; use a loopback or explicit remote test allowlist."
    );
  }
  if (
    declaredEnv.includes("prod") ||
    host.includes("prod") ||
    database.toLowerCase().includes("prod")
  ) {
    throw new Error("Production database connections are refused by T103 scripts.");
  }
  if (declaredEnv && !ALLOWED_NON_PROD_ENVS.has(declaredEnv)) {
    throw new Error(`Unsupported LUMORA_DB_ENV: ${declaredEnv}`);
  }
  assertPlainDatabaseName(database);

  const target = { host, port, user, password, database, sslmode };

  if (LOOPBACK_HOSTS.has(host)) {
    return { ...target, envLabel: declaredEnv || "local", remote: false };
  }

  const envName = declaredEnv || "local";
  if (declaredEnv !== "test") {
    throw new Error(
      `External database host '${host}' is refused for LUMORA_DB_ENV=${envName}; external hosts require LUMORA_DB_ENV=test.`
    );
  }
  if ((env.LUMORA_DB_ALLOW_REMOTE_TEST ?? "").trim() !== REMOTE_OPT_IN_VALUE) {
    throw new Error("External test database requires LUMORA_DB_ALLOW_REMOTE_TEST=1 opt-in.");
  }
  const allowlist = (env.LUMORA_DB_REMOTE_TEST_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const targetLabel = `${host}:${database}`;
  if (!allowlist.includes(targetLabel)) {
    throw new Error(
      `External test database '${targetLabel}' is not in LUMORA_DB_REMOTE_TEST_ALLOWLIST (exact host:dbname).`
    );
  }
  return { ...target, envLabel: "test", remote: true };
}

export function assertNonProductionDatabase(url) {
  return evaluateDatabaseAccess(url, process.env);
}

/**
 * Build a psql argv and child environment from the validated target.
 * Never passes the raw URL, and strips every inherited PG* libpq variable
 * (PGHOST, PGHOSTADDR, PGSERVICE, PGSERVICEFILE, PGDATABASE, PGUSER, PGPASSWORD,
 * PGPORT, PGOPTIONS, ...) plus DATABASE_URL so environment variables cannot
 * retarget the connection or leak the raw connection string to the child.
 */
export function buildPsqlInvocation(url, args = [], { env = process.env, extraEnv = {} } = {}) {
  const target = evaluateDatabaseAccess(url, env);
  const childEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (key.toUpperCase().startsWith("PG")) continue;
    if (key.toUpperCase() === "DATABASE_URL") continue;
    childEnv[key] = value;
  }
  if (target.password) childEnv.PGPASSWORD = target.password;
  if (target.sslmode) childEnv.PGSSLMODE = target.sslmode;
  Object.assign(childEnv, extraEnv);

  const psqlArgs = ["-X", "-q", "-v", "ON_ERROR_STOP=1"];
  psqlArgs.push("-h", target.host.replace(/^\[|\]$/g, ""));
  psqlArgs.push("-p", target.port);
  psqlArgs.push("-d", target.database);
  if (target.user) psqlArgs.push("-U", target.user);
  psqlArgs.push(...args);
  return { args: psqlArgs, env: childEnv, target };
}

export function runPsqlFile(url, filePath, { singleTransaction = false } = {}) {
  const extraArgs = [];
  if (singleTransaction) extraArgs.push("-1");
  extraArgs.push("-f", filePath);
  const { args, env } = buildPsqlInvocation(url, extraArgs);
  const result = spawnSync("psql", args, { stdio: "inherit", env });
  if (result.error) {
    throw new Error(`psql could not be started: ${result.error.message}`);
  }
  return result.status ?? 1;
}

export function runPsqlSql(url, sql) {
  // Feed SQL through stdin instead of argv: the full migration exceeds the
  // Windows CreateProcess command-line limit, while psql already runs with -q
  // and ON_ERROR_STOP=1 from buildPsqlInvocation.
  const { args, env } = buildPsqlInvocation(url, ["-A", "-t"]);
  const result = spawnSync("psql", args, {
    input: sql,
    stdio: ["pipe", "pipe", "pipe"],
    encoding: "utf8",
    env
  });
  if (result.error) {
    throw new Error(`psql could not be started: ${result.error.message}`);
  }
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

/**
 * Run a sequence of statements in a single psql session (preserves interactive
 * transaction state, session locks and connection-level settings).
 */
export function runPsqlSession(url, statements, { timeoutMs = 15_000, applicationName } = {}) {
  return new Promise((resolve, reject) => {
    const extraEnv = applicationName ? { PGAPPNAME: applicationName } : {};
    const { args, env } = buildPsqlInvocation(url, ["-A", "-t"], { extraEnv });
    const child = spawn("psql", args, {
      stdio: ["pipe", "pipe", "pipe"],
      env
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error("psql session timed out (possible lock contention)."));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`psql could not be started: ${error.message}`));
    });
    child.on("close", (status) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ status: status ?? 1, stdout: stdout.trim(), stderr: stderr.trim() });
    });
    child.stdin.end(statements.join("\n") + "\n");
  });
}

/**
 * Hold a PostgreSQL session-level advisory lock for the lifetime of a migration run.
 * Acquisition is bounded by statement_timeout plus a Node watchdog, and fails with
 * a clear timeout error instead of waiting forever. Released by calling release();
 * release() resolves only after psql exits cleanly.
 */
export function acquirePsqlAdvisoryLock(url, lockKey, { timeoutMs = 15_000 } = {}) {
  if (!Number.isSafeInteger(lockKey)) {
    return Promise.reject(new Error("Advisory lock key must be a safe integer."));
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new Error("Advisory lock timeoutMs must be a positive number."));
  }
  return new Promise((resolve, reject) => {
    const { args, env } = buildPsqlInvocation(url, ["-A", "-t"]);
    const child = spawn("psql", args, {
      stdio: ["pipe", "pipe", "pipe"],
      env
    });
    let stdout = "";
    let stderr = "";
    let acquired = false;
    let settled = false;
    let closed = false;
    let exitStatus = null;
    const timeoutError = () =>
      new Error(
        `Timed out acquiring advisory lock ${lockKey} after ${timeoutMs}ms (another migration may be running): ${
          stderr.trim() || "no psql response"
        }`
      );
    const timer = setTimeout(() => {
      if (settled || acquired) return;
      settled = true;
      child.kill();
      reject(timeoutError());
    }, timeoutMs + 1_000);
    child.stdin.on("error", () => {});
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`psql could not be started: ${error.message}`));
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("close", (status) => {
      closed = true;
      exitStatus = status;
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stderr.includes("statement timeout") || stderr.includes("lock timeout")) {
        reject(timeoutError());
      } else {
        reject(new Error(`Failed to acquire advisory lock (exit ${status}): ${stderr.trim()}`));
      }
    });
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (!acquired && stdout.includes("LOCK_ACQUIRED")) {
        acquired = true;
        settled = true;
        clearTimeout(timer);
        resolve({
          release() {
            return new Promise((resolveRelease, rejectRelease) => {
              const finish = (status) => {
                if (status === 0) resolveRelease();
                else {
                  rejectRelease(
                    new Error(`Failed to release advisory lock (exit ${status}): ${stderr.trim()}`)
                  );
                }
              };
              if (closed) {
                finish(exitStatus);
                return;
              }
              child.once("close", finish);
              child.stdin.end(`SELECT pg_advisory_unlock(${lockKey});\n`);
            });
          }
        });
      }
    });
    child.stdin.write(
      `SET statement_timeout = ${Math.floor(timeoutMs)};\nSELECT pg_advisory_lock(${lockKey});\nSELECT 'LOCK_ACQUIRED';\nSET statement_timeout = 0;\n`
    );
  });
}
