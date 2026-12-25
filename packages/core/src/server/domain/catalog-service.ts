import {
  type Category,
  type Paginated,
  type Product,
  type ProductDetail,
  type ProductImage,
  type ProductListItem,
  type ProductListQuery,
  type ProductVariant
} from "../../contracts/index.js";
import { DomainError } from "./errors.js";
import { SOFT_LAUNCH_CURRENCY, usdDisplayMoney } from "./money.js";
import type {
  CatalogProductRecord,
  CatalogRepository,
  CatalogVariantRecord
} from "./repositories.js";

/** Read-only catalog domain service (en-US/USD display only; no FX conversion). */
export class CatalogService {
  constructor(private readonly repository: CatalogRepository) {}

  async listCategories(): Promise<Category[]> {
    const categories = await this.repository.listCategories();
    return [...categories].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug)
    );
  }

  async listProducts(query: ProductListQuery): Promise<Paginated<ProductListItem>> {
    if (query.displayCurrency !== undefined && query.displayCurrency !== SOFT_LAUNCH_CURRENCY) {
      throw new DomainError("VALIDATION_ERROR", {
        fieldErrors: { displayCurrency: ["Only USD display is supported."] },
        fieldIssueCodes: { displayCurrency: ["VALIDATION_ERROR"] }
      });
    }

    const products = await this.repository.listActiveProducts();
    const needle = query.q?.toLowerCase();
    const category = query.category?.toLowerCase();

    const filtered = products.filter((product) => {
      if (category !== undefined && product.categorySlug.toLowerCase() !== category) return false;
      const activeVariants = product.variants.filter((v) => v.active);
      if (query.inStockOnly && !activeVariants.some((v) => v.stockAvailable > 0)) return false;
      if (needle === undefined || needle.length === 0) return true;
      const haystack = [
        product.title,
        product.description,
        product.slug,
        product.categorySlug,
        ...activeVariants.flatMap((v) => [v.sku, v.title])
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });

    const sorted = [...filtered];
    switch (query.sort) {
      case "price_asc":
      case "price_desc": {
        const direction: 1 | -1 = query.sort === "price_asc" ? 1 : -1;
        sorted.sort((a, b) => compareByPrice(a, b, direction) || a.slug.localeCompare(b.slug));
        break;
      }
      case "newest":
        sorted.sort(
          (a, b) => b.createdAt.localeCompare(a.createdAt) || a.slug.localeCompare(b.slug)
        );
        break;
      case "featured":
        break;
    }

    const offset = (query.page - 1) * query.pageSize;
    return {
      items: sorted.slice(offset, offset + query.pageSize).map(toProductListItem),
      page: query.page,
      pageSize: query.pageSize,
      total: sorted.length
    };
  }

  async getProductBySlug(slug: string): Promise<ProductDetail | null> {
    const product = await this.repository.getActiveProductBySlug(slug);
    if (!product) return null;
    const activeVariants = product.variants.filter((v) => v.active);
    return {
      id: product.id,
      slug: product.slug,
      title: product.title,
      description: product.description,
      categoryId: product.categoryId,
      status: product.status,
      ...(product.seoTitle !== null ? { seoTitle: product.seoTitle } : {}),
      ...(product.seoDescription !== null ? { seoDescription: product.seoDescription } : {}),
      images: product.images.map(toImage),
      variants: activeVariants.map(toVariant),
      createdAt: product.createdAt,
      updatedAt: product.updatedAt
    };
  }
}

function minActivePrice(product: CatalogProductRecord): number | null {
  const prices = product.variants.filter((v) => v.active).map((v) => v.priceMinor);
  return prices.length === 0 ? null : Math.min(...prices);
}

/**
 * Products without an active variant have no sellable price and sort after all
 * priced products in both directions; callers break remaining ties by slug.
 */
function compareByPrice(
  a: CatalogProductRecord,
  b: CatalogProductRecord,
  direction: 1 | -1
): number {
  const priceA = minActivePrice(a);
  const priceB = minActivePrice(b);
  if (priceA === null || priceB === null) {
    if (priceA === priceB) return 0;
    return priceA === null ? 1 : -1;
  }
  return direction * (priceA - priceB);
}

function toImage(image: CatalogProductRecord["images"][number]): ProductImage {
  return {
    id: image.id,
    productId: image.productId,
    r2Key: image.r2Key,
    url: image.url,
    alt: image.alt,
    sortOrder: image.sortOrder
  };
}

function toVariant(variant: CatalogVariantRecord): ProductVariant {
  return {
    id: variant.id,
    productId: variant.productId,
    sku: variant.sku,
    title: variant.title,
    options: { ...variant.options },
    price: { amountMinor: variant.priceMinor, currency: SOFT_LAUNCH_CURRENCY },
    displayPrice: {
      amount: { amountMinor: variant.priceMinor, currency: SOFT_LAUNCH_CURRENCY },
      display: usdDisplayMoney(variant.priceMinor)
    },
    stockAvailable: variant.stockAvailable,
    active: variant.active,
    createdAt: variant.createdAt,
    updatedAt: variant.updatedAt
  };
}

function toProductListItem(product: CatalogProductRecord): ProductListItem {
  const full: Product = {
    id: product.id,
    slug: product.slug,
    title: product.title,
    description: product.description,
    categoryId: product.categoryId,
    status: product.status,
    ...(product.seoTitle !== null ? { seoTitle: product.seoTitle } : {}),
    ...(product.seoDescription !== null ? { seoDescription: product.seoDescription } : {}),
    images: product.images.map(toImage),
    variants: product.variants.filter((v) => v.active).map(toVariant),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt
  };
  return {
    id: full.id,
    slug: full.slug,
    title: full.title,
    description: full.description,
    categoryId: full.categoryId,
    ...(full.seoTitle !== undefined ? { seoTitle: full.seoTitle } : {}),
    ...(full.seoDescription !== undefined ? { seoDescription: full.seoDescription } : {}),
    images: full.images,
    variants: full.variants,
    createdAt: full.createdAt,
    updatedAt: full.updatedAt
  };
}
