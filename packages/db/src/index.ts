export * as schema from "./schema.js";
export * from "./schema.js";
export {
  buildPoolConfig,
  closePool,
  getDatabase,
  getPool,
  withPoolClient,
  withTransaction,
  type Database,
  type DbTransaction,
  type TransactionOptions
} from "./client.js";
export {
  assertOrderNumber,
  assertUsdSettlement,
  getActiveCatalogBySlug,
  getCatalogProductByVariantId,
  getFrozenOrderSnapshot,
  hasWebhookEvent,
  listActiveCatalog,
  listCategories,
  listPendingEmailOutbox,
  withInventoryRowLock,
  type CatalogCategory,
  type CatalogProduct,
  type CatalogVariant
} from "./dal.js";
export { DbCatalogRepository, registerDbCatalogRepository } from "./catalog-repository.js";
export {
  DbCartRepository,
  registerDbCartRepository,
  type CartDataSource,
  type CartItemRow,
  type CartRow,
  type CartTx
} from "./cart-repository.js";
