const MISSING_DATABASE_URL_MESSAGE =
  "[lumora] DATABASE_URL is required at production startup to register DbCatalogRepository; refusing to fall back to the in-memory catalog.";

/**
 * Next.js startup hook: register the DB-backed catalog on the Node runtime
 * before route handlers execute. Edge and client bundles never import @lumora/db.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL?.trim()) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(MISSING_DATABASE_URL_MESSAGE);
    }
    console.warn(
      "[lumora] DATABASE_URL is not set; using the in-memory catalog repository (DbCatalogRepository is not registered)."
    );
    return;
  }
  const { registerDbCatalogRepository } = await import("@lumora/db");
  registerDbCatalogRepository();
}
