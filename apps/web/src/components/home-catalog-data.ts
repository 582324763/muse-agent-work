import { createCatalogService, formatUsdMinor } from "@lumora/core/server";
import type { ProductListItem, ProductVariant } from "@lumora/core/contracts";

/** Server-only view model derived from the T104 catalog service (same registry as /api/products and /api/categories). */
export interface HomeCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
}

export interface HomeProduct {
  id: string;
  slug: string;
  title: string;
  categoryName: string;
  priceDisplay: string;
  stockAvailable: number;
  /** Only same-origin relative images are emitted; no external domain requests before P1 is decided. */
  imageUrl?: string;
  imageAlt: string;
}

export interface HomeCatalogData {
  categories: readonly HomeCategory[];
  products: readonly HomeProduct[];
}

/**
 * Two distinct sentinel bases used to resolve image paths with the WHATWG URL parser.
 * Any explicit authority (including //lumora.invalid, ///..., /\..., \\..., and
 * slash + tab/CR/LF variants) resolves to a fixed host independent of the base.
 * Requiring both parses to preserve their own base origin rejects every authority,
 * even when the host matches the first sentinel.
 */
const SAME_ORIGIN_SENTINEL_BASES = [
  { base: "https://lumora.invalid", origin: new URL("https://lumora.invalid").origin },
  {
    base: "https://lumora.invalid-alt.invalid",
    origin: new URL("https://lumora.invalid-alt.invalid").origin
  }
] as const;

function isSameOriginImageUrl(value: string): boolean {
  if (value.length === 0 || URL.canParse(value)) return false;
  return SAME_ORIGIN_SENTINEL_BASES.every(({ base, origin }) => {
    try {
      return new URL(value, base).origin === origin;
    } catch {
      return false;
    }
  });
}

function representativeVariant(product: ProductListItem): ProductVariant | undefined {
  return [...product.variants]
    .filter((variant) => variant.active && variant.stockAvailable > 0)
    .sort((a, b) => a.price.amountMinor - b.price.amountMinor)[0];
}

function toHomeProduct(
  product: ProductListItem,
  categoryNames: Map<string, string>
): HomeProduct | null {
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

export async function loadHomeCatalogData(): Promise<HomeCatalogData> {
  const catalog = createCatalogService();
  const [categories, productPage] = await Promise.all([
    catalog.listCategories(),
    catalog.listProducts({ sort: "featured", page: 1, pageSize: 8, inStockOnly: true })
  ]);

  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const products = productPage.items
    .map((product) => toHomeProduct(product, categoryNames))
    .filter((product): product is HomeProduct => product !== null);

  return {
    categories: categories.map((category) => ({
      id: category.id,
      slug: category.slug,
      name: category.name,
      description: category.description ?? ""
    })),
    products
  };
}
