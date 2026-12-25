import {
  createCatalogService,
  formatUsdMinor,
  SoftLaunchProductListQuerySchema
} from "@lumora/core/server";
import type { ProductListItem, ProductSort, ProductVariant } from "@lumora/core/contracts";

/**
 * T202 PLP server-side view model. Reads through @lumora/core/server's
 * createCatalogService() — the exact same registry and query contract used by
 * GET /api/products and GET /api/categories (see T201 home-catalog-data.ts).
 * No client-side product data is fabricated.
 */

export const PLP_PAGE_SIZE = 12;
export const PLP_SORTS = ["featured", "price_asc", "price_desc", "newest"] as const;
export const PLP_COLLECTIONS_PATH = "/en/collections";
const CATEGORY_SLUG_MAX_LENGTH = 120;
const CATEGORY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type PlpSort = (typeof PLP_SORTS)[number];
export type PlpEmptyReason = "no-results" | "page-out-of-range" | "unknown-category";

export interface PlpQueryState {
  q?: string;
  sort: PlpSort;
  page: number;
  inStockOnly?: boolean;
}

export interface PlpCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
}

export interface PlpProduct {
  id: string;
  slug: string;
  title: string;
  categoryName: string;
  priceDisplay: string;
  stockAvailable: number;
  /** Only same-origin relative images are emitted (T201-F1 dual sentinel guard). */
  imageUrl?: string;
  imageAlt: string;
}

export interface PlpCatalogData {
  basePath: string;
  category?: PlpCategory;
  categories: readonly PlpCategory[];
  query: PlpQueryState;
  products: readonly PlpProduct[];
  /** Contract-aligned pagination fields from CatalogService.listProducts. */
  total: number;
  pageSize: number;
  totalPages: number;
  emptyReason?: PlpEmptyReason;
}

/**
 * Two distinct sentinel bases used to resolve image paths with the WHATWG URL parser.
 * Verbatim T201-F1 guard: any explicit authority (//host, /\host, control
 * characters, absolute URLs) changes origin against at least one sentinel.
 */
const SAME_ORIGIN_SENTINEL_BASES = [
  { base: "https://lumora.invalid", origin: new URL("https://lumora.invalid").origin },
  {
    base: "https://lumora.invalid-alt.invalid",
    origin: new URL("https://lumora.invalid-alt.invalid").origin
  }
] as const;

/** Reject raw C0, DEL and C1 control characters before any URL parsing. */
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

function isSameOriginImageUrl(value: string): boolean {
  if (value.length === 0 || hasControlCharacter(value) || URL.canParse(value)) {
    return false;
  }
  return SAME_ORIGIN_SENTINEL_BASES.every(({ base, origin }) => {
    try {
      return new URL(value, base).origin === origin;
    } catch {
      return false;
    }
  });
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Clamp user-supplied URL params into the frozen SoftLaunchProductListQuerySchema domain. */
export function normalizePlpQuery(
  params: Record<string, string | string[] | undefined>
): PlpQueryState {
  const rawQ = firstParam(params.q)?.trim() ?? "";
  const q = rawQ.length > 0 ? rawQ.slice(0, 120) : undefined;

  const rawSort = firstParam(params.sort);
  const sort: PlpSort = PLP_SORTS.includes(rawSort as PlpSort) ? (rawSort as PlpSort) : "featured";

  const rawPage = firstParam(params.page);
  const parsedPage = rawPage !== undefined && /^\d{1,6}$/.test(rawPage) ? Number(rawPage) : 1;
  const page = Number.isSafeInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const rawInStock = firstParam(params.inStockOnly);
  const inStockOnly = rawInStock === "true" ? true : rawInStock === "false" ? false : undefined;

  return { ...(q ? { q } : {}), sort, page, ...(inStockOnly !== undefined ? { inStockOnly } : {}) };
}

/** Normalize a requested collection slug before it reaches the frozen product-query schema. */
export function normalizeCategorySlug(slug: string | undefined): string | undefined {
  if (slug === undefined) return undefined;
  const normalized = slug.trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized.length > CATEGORY_SLUG_MAX_LENGTH ||
    !CATEGORY_SLUG_PATTERN.test(normalized)
  ) {
    return undefined;
  }
  return normalized;
}

/** Convert PLP state to the exact T104 /api/products query shape. */
export function toProductApiQuery(state: PlpQueryState, categorySlug?: string) {
  return SoftLaunchProductListQuerySchema.parse({
    ...(state.q !== undefined ? { q: state.q } : {}),
    ...(categorySlug !== undefined ? { category: categorySlug } : {}),
    sort: state.sort satisfies ProductSort,
    page: state.page,
    pageSize: PLP_PAGE_SIZE,
    ...(state.inStockOnly !== undefined ? { inStockOnly: String(state.inStockOnly) } : {}),
    displayCurrency: "USD"
  });
}

function representativeVariant(product: ProductListItem): ProductVariant | undefined {
  const active = product.variants.filter((variant) => variant.active);
  return (
    [...active]
      .filter((variant) => variant.stockAvailable > 0)
      .sort((a, b) => a.price.amountMinor - b.price.amountMinor)[0] ??
    [...active].sort((a, b) => a.price.amountMinor - b.price.amountMinor)[0]
  );
}

function toPlpProduct(
  product: ProductListItem,
  categoryNames: Map<string, string>
): PlpProduct | null {
  const variant = representativeVariant(product);
  if (!variant || variant.price.currency !== "USD") return null;
  const primaryImage = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder)[0];
  const imageUrl =
    primaryImage && isSameOriginImageUrl(primaryImage.url) ? primaryImage.url : undefined;
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    categoryName: categoryNames.get(product.categoryId) ?? "",
    priceDisplay: formatUsdMinor(
      variant.displayPrice?.amount.amountMinor ?? variant.price.amountMinor
    ),
    stockAvailable: variant.stockAvailable,
    ...(imageUrl ? { imageUrl } : {}),
    imageAlt: primaryImage?.alt || product.title
  };
}

export function calculateTotalPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Keep summary and paginator on the same clamped page, including out-of-range URLs. */
export function clampPage(page: number, totalPages: number): number {
  return Math.min(Math.max(page, 1), totalPages);
}

export async function loadPlpCatalogData(options: {
  slug?: string;
  params: Record<string, string | string[] | undefined>;
}): Promise<PlpCatalogData> {
  const state = normalizePlpQuery(options.params);
  const normalizedSlug = normalizeCategorySlug(options.slug);
  const slugIsMalformed = options.slug !== undefined && normalizedSlug === undefined;
  const catalog = createCatalogService();
  const [categories, productPage] = await Promise.all([
    catalog.listCategories(),
    // Validate through the same schema as GET /api/products before calling the service.
    slugIsMalformed
      ? Promise.resolve({
          items: [] as ProductListItem[],
          page: state.page,
          pageSize: PLP_PAGE_SIZE,
          total: 0
        })
      : catalog.listProducts(toProductApiQuery(state, normalizedSlug))
  ]);

  const plpCategories: PlpCategory[] = categories.map((category) => ({
    id: category.id,
    slug: category.slug,
    name: category.name,
    description: category.description ?? ""
  }));
  const activeCategory = normalizedSlug
    ? plpCategories.find((category) => category.slug === normalizedSlug)
    : undefined;
  const slugIsUnknown = options.slug !== undefined && activeCategory === undefined;

  const categoryNames = new Map(plpCategories.map((category) => [category.id, category.name]));
  const products = slugIsUnknown
    ? []
    : productPage.items
        .map((product) => toPlpProduct(product, categoryNames))
        .filter((product): product is PlpProduct => product !== null);

  const total = slugIsUnknown ? 0 : productPage.total;
  const totalPages = calculateTotalPages(total, productPage.pageSize);
  const emptyReason: PlpEmptyReason | undefined = slugIsUnknown
    ? "unknown-category"
    : total === 0
      ? "no-results"
      : products.length === 0
        ? "page-out-of-range"
        : undefined;

  return {
    basePath: activeCategory
      ? `${PLP_COLLECTIONS_PATH}/${activeCategory.slug}`
      : PLP_COLLECTIONS_PATH,
    ...(activeCategory ? { category: activeCategory } : {}),
    categories: plpCategories,
    query: state,
    products,
    total,
    pageSize: productPage.pageSize,
    totalPages,
    ...(emptyReason ? { emptyReason } : {})
  };
}

/** Build a same-origin relative PLP href, preserving current filters unless overridden. */
export function buildPlpHref(
  basePath: string,
  state: PlpQueryState,
  overrides: Partial<PlpQueryState> = {}
): string {
  const next: PlpQueryState = { ...state, ...overrides };
  const search = new URLSearchParams();
  if (next.q) search.set("q", next.q);
  if (next.sort !== "featured") search.set("sort", next.sort);
  if (next.page > 1) search.set("page", String(next.page));
  if (next.inStockOnly !== undefined) search.set("inStockOnly", String(next.inStockOnly));
  const query = search.toString();
  return query.length > 0 ? `${basePath}?${query}` : basePath;
}

export type PaginationToken = number | "ellipsis";

/** Five-page desktop window centered on the current page, with first/last boundaries. */
export function paginationWindow(current: number, totalPages: number): PaginationToken[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const safeCurrent = clampPage(current, totalPages);
  let start = Math.max(1, safeCurrent - 2);
  const end = Math.min(totalPages, start + 4);
  start = Math.max(1, end - 4);
  const tokens: PaginationToken[] = [];
  if (start > 1) tokens.push(1, "ellipsis");
  for (let page = start; page <= end; page += 1) tokens.push(page);
  if (end < totalPages) tokens.push("ellipsis", totalPages);
  return tokens;
}
