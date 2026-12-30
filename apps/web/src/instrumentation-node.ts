import { emitLogEvent } from "./lib/observability/log-emitter";

const MISSING_DATABASE_URL_MESSAGE =
  "[lumora] DATABASE_URL is required at production startup to register DbCatalogRepository and DbCartRepository; refusing to fall back to in-memory repositories.";
const DB_REGISTRATION_FAILED_MESSAGE =
  "[lumora] DB repository registration failed at Node startup; refusing to start.";

/**
 * Emits the fixed startup-failure event; logging failures never change the startup outcome.
 */
function reportStartupFailure(): void {
  try {
    emitLogEvent({
      timestamp: new Date().toISOString(),
      level: "error",
      event: "app.startup.failed",
      error_code: "APP_STARTUP_FAILED"
    });
  } catch {
    /* fail-open */
  }
}

/**
 * Registers the DB-backed catalog and cart repositories on the Node runtime
 * before route handlers execute, preserving the production fail-fast guard.
 */
export async function registerNode(): Promise<void> {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL?.trim()) {
    if (process.env.NODE_ENV === "production") {
      reportStartupFailure();
      throw new Error(MISSING_DATABASE_URL_MESSAGE);
    }
    console.warn(
      "[lumora] DATABASE_URL is not set; using the in-memory catalog and cart repositories (DbCatalogRepository is not registered; DbCartRepository is not registered)."
    );
    return;
  }
  try {
    const { registerDbCatalogRepository, registerDbCartRepository } = await import("@lumora/db");
    registerDbCatalogRepository();
    registerDbCartRepository();
  } catch {
    reportStartupFailure();
    throw new Error(DB_REGISTRATION_FAILED_MESSAGE);
  }
}
