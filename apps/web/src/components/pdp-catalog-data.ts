import { createCatalogService, formatUsdMinor, ProductSlugParamSchema } from "@lumora/core/server";
import type { Category, ProductDetail, ProductVariant } from "@lumora/core/contracts";
import type { PdpCatalogData, PdpCategory, PdpImage, PdpProduct, PdpVariant } from "./pdp-types";

/**
 * T203 PDP server-side view model. Reads through @lumora/core/server's
 * createCatalogService().getProductBySlug() — the exact same T104 catalog
 * service used by GET /api/products/[slug] (see T201/T202 view models).
 * No client-side product data is fabricated; no contract semantics are altered.
 */

export * from "./pdp-types";

/**
 * Two distinct sentinel bases used to resolve image paths with the WHATWG URL parser.
 * Verbatim T201-F1 / T202 guard: any explicit authority (//host, /\host, control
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

export function isSameOriginImageUrl(value: string): boolean {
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

function toPdpVariant(variant: ProductVariant): PdpVariant | null {
  if (!variant.active || variant.price.currency !== "USD") return null;
  return {
    id: variant.id,
    sku: variant.sku,
    title: variant.title,
    options: Object.entries(variant.options).map(([name, value]) => ({ name, value })),
    priceDisplay: formatUsdMinor(
      variant.displayPrice?.amount.amountMinor ?? variant.price.amountMinor
    ),
    stockAvailable: variant.stockAvailable
  };
}

function toPdpProduct(
  detail: ProductDetail,
  categoryNames: Map<string, string>,
  categorySlugs: Map<string, string>
): PdpProduct | null {
  const variants = detail.variants
    .map(toPdpVariant)
    .filter((variant): variant is PdpVariant => variant !== null);
  // A product with no active USD variant has no sellable catalog display price (T202 parity).
  if (variants.length === 0) return null;

  const images: PdpImage[] = [...detail.images]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((image) => {
      if (!isSameOriginImageUrl(image.url)) return [];
      return [{ id: image.id, url: image.url, alt: image.alt }];
    });

  const categoryName = categoryNames.get(detail.categoryId);
  const categorySlug = categorySlugs.get(detail.categoryId);

  return {
    id: detail.id,
    slug: detail.slug,
    title: detail.title,
    description: detail.description,
    ...(categoryName !== undefined && categorySlug !== undefined
      ? { category: { id: detail.categoryId, slug: categorySlug, name: categoryName } }
      : {}),
    images,
    variants
  };
}

function toPdpCategories(categories: readonly Category[]): PdpCategory[] {
  return categories.map((category) => ({
    id: category.id,
    slug: category.slug,
    name: category.name
  }));
}

/**
 * Validate the slug through the exact frozen ProductSlugParamSchema used by
 * GET /api/products/[slug], then read the product through the T104 catalog service.
 * Malformed, overlong and unknown slugs resolve to an in-page not-found state
 * (consistent with T202 unknown-category; never a 500).
 */
export async function loadPdpProductData(slug: string): Promise<PdpCatalogData> {
  if (!ProductSlugParamSchema.safeParse({ slug }).success) {
    return { slug, categories: [], notFoundReason: "invalid-slug" };
  }

  const catalog = createCatalogService();
  const categories = toPdpCategories(await catalog.listCategories());

  const detail = await catalog.getProductBySlug(slug);
  if (!detail) {
    return { slug, categories, notFoundReason: "unknown-product" };
  }

  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const categorySlugs = new Map(categories.map((category) => [category.id, category.slug]));
  const product = toPdpProduct(detail, categoryNames, categorySlugs);
  if (!product) {
    return { slug, categories, notFoundReason: "unknown-product" };
  }

  return { slug, product, categories };
}
