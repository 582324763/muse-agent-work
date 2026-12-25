import { CartService } from "./cart-service.js";
import { CatalogService } from "./catalog-service.js";
import {
  InMemoryCartRepository,
  InMemoryCatalogRepository,
  type CartRepository,
  type CatalogRepository
} from "./repositories.js";

interface DomainRegistry {
  catalogRepository: CatalogRepository;
  cartRepository: CartRepository;
}

const REGISTRY_KEY = "__lumoraDomainRegistryV1";
const globalRegistry = globalThis as typeof globalThis & {
  [REGISTRY_KEY]?: DomainRegistry;
};

/**
 * Composition root for repository ports. Production DB adapters (in @lumora/db)
 * register via setCatalogRepository(); tests inject fakes without any database.
 * State lives on globalThis so separately bundled server entrypoints share it.
 */
function registry(): DomainRegistry {
  return (globalRegistry[REGISTRY_KEY] ??= {
    catalogRepository: new InMemoryCatalogRepository(),
    cartRepository: new InMemoryCartRepository()
  });
}

export function setCatalogRepository(repository: CatalogRepository): void {
  registry().catalogRepository = repository;
}

export function setCartRepository(repository: CartRepository): void {
  registry().cartRepository = repository;
}

export function resetDomainRepositories(): void {
  registry().catalogRepository = new InMemoryCatalogRepository();
  registry().cartRepository = new InMemoryCartRepository();
}

export function getCatalogRepository(): CatalogRepository {
  return registry().catalogRepository;
}

export function getCartRepository(): CartRepository {
  return registry().cartRepository;
}

export function createCatalogService(
  repository: CatalogRepository = getCatalogRepository()
): CatalogService {
  return new CatalogService(repository);
}

export function createCartService(
  catalog: CatalogRepository = getCatalogRepository(),
  store: CartRepository = getCartRepository()
): CartService {
  return new CartService(catalog, store);
}
