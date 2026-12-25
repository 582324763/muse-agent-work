import type { Category } from "@lumora/core/contracts";
import {
  getCatalogRepository,
  setCatalogRepository,
  type CatalogImageRecord,
  type CatalogProductRecord,
  type CatalogRepository,
  type CatalogVariantLookup,
  type CatalogVariantRecord
} from "@lumora/core/server";
import {
  getActiveCatalogBySlug,
  getCatalogProductByVariantId,
  listActiveCatalog,
  listCategories,
  type CatalogCategory,
  type CatalogProduct,
  type CatalogVariant
} from "./dal.js";

export interface CatalogDataSource {
  listCategories(): Promise<CatalogCategory[]>;
  listActiveCatalog(categorySlug?: string): Promise<CatalogProduct[]>;
  getActiveCatalogBySlug(slug: string): Promise<CatalogProduct | null>;
  getCatalogProductByVariantId(variantId: string): Promise<CatalogProduct | null>;
}

const defaultDataSource: CatalogDataSource = {
  listCategories,
  listActiveCatalog,
  getActiveCatalogBySlug,
  getCatalogProductByVariantId
};

function toVariant(variant: CatalogVariant): CatalogVariantRecord {
  return {
    id: variant.id,
    productId: variant.productId,
    sku: variant.sku,
    title: variant.title,
    options: { ...variant.options },
    priceMinor: variant.priceMinor,
    currency: variant.currency,
    stockAvailable: variant.available,
    active: variant.active,
    createdAt: variant.createdAt,
    updatedAt: variant.updatedAt
  };
}

function toImage(image: CatalogProduct["images"][number]): CatalogImageRecord {
  return {
    id: image.id,
    productId: image.productId,
    r2Key: image.r2Key,
    url: image.url,
    alt: image.alt,
    sortOrder: image.sortOrder
  };
}

function toRecord(product: CatalogProduct): CatalogProductRecord {
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    description: product.description,
    categoryId: product.categoryId,
    categorySlug: product.categorySlug,
    status: product.status,
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    images: product.images.map(toImage),
    variants: product.variants.map(toVariant)
  };
}

function toCategory(category: CatalogCategory): Category {
  return {
    id: category.id,
    slug: category.slug,
    name: category.name,
    ...(category.description !== null ? { description: category.description } : {}),
    sortOrder: category.sortOrder,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt
  };
}

/**
 * Production CatalogRepository backed exclusively by the T103 read-only DAL.
 * Exposes no cost/supplier/onHand/reserved fields and never writes to the DB.
 */
export class DbCatalogRepository implements CatalogRepository {
  constructor(private readonly dataSource: CatalogDataSource = defaultDataSource) {}

  async listCategories(): Promise<Category[]> {
    return (await this.dataSource.listCategories()).map(toCategory);
  }

  async listActiveProducts(): Promise<CatalogProductRecord[]> {
    return (await this.dataSource.listActiveCatalog()).map(toRecord);
  }

  async getActiveProductBySlug(slug: string): Promise<CatalogProductRecord | null> {
    const product = await this.dataSource.getActiveCatalogBySlug(slug);
    return product ? toRecord(product) : null;
  }

  async findVariantById(variantId: string): Promise<CatalogVariantLookup | null> {
    const product = await this.dataSource.getCatalogProductByVariantId(variantId);
    if (!product) return null;
    const variant = product.variants.find((v) => v.id === variantId);
    if (!variant) return null;
    return { product: toRecord(product), variant: toVariant(variant) };
  }
}

/** Register the DB-backed catalog adapter as the core composition root. */
export function registerDbCatalogRepository(): void {
  if (getCatalogRepository() instanceof DbCatalogRepository) return;
  setCatalogRepository(new DbCatalogRepository());
}
