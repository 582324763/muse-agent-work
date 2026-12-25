const MISSING_DATABASE_URL_MESSAGE =
  "[lumora] DATABASE_URL is required at production startup to register DbCatalogRepository and DbCartRepository; refusing to fall back to in-memory repositories.";

/**
 * Registers the DB-backed catalog and cart repositories on the Node runtime
 * before route handlers execute, preserving the production fail-fast guard.
 */
export async function registerNode(): Promise<void> {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL?.trim()) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(MISSING_DATABASE_URL_MESSAGE);
    }
    console.warn(
      "[lumora] DATABASE_URL is not set; using the in-memory catalog and cart repositories (DbCatalogRepository is not registered; DbCartRepository is not registered)."
    );
    return;
  }
  const { registerDbCatalogRepository, registerDbCartRepository } = await import("@lumora/db");
  registerDbCatalogRepository();
  registerDbCartRepository();
}
