import { z } from "zod";
import {
  BooleanQuerySchema,
  DisplayPriceSchema,
  IsoUtcSchema,
  MoneySchema,
  NonNegativeIntSchema,
  OpaqueIdSchema,
  TimestampsSchema
} from "./common.js";

/** Catalog domain contracts (ADR §5.2, §5.4). Storefront only sees active products/variants. */

export const ProductStatusSchema = z.enum(["draft", "active", "archived"]);
export type ProductStatus = z.infer<typeof ProductStatusSchema>;

export const CategorySchema = z
  .object({
    id: OpaqueIdSchema,
    slug: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: z.string().min(1).max(120),
    description: z.string().max(2000).optional(),
    sortOrder: NonNegativeIntSchema,
    ...TimestampsSchema.shape
  })
  .strict();
export type Category = z.infer<typeof CategorySchema>;

export const ProductImageSchema = z
  .object({
    id: OpaqueIdSchema,
    productId: OpaqueIdSchema,
    r2Key: z.string().min(1).max(512),
    url: z.string().url().max(1024),
    alt: z.string().max(300).default(""),
    sortOrder: NonNegativeIntSchema
  })
  .strict();
export type ProductImage = z.infer<typeof ProductImageSchema>;

export const ProductVariantSchema = z
  .object({
    id: OpaqueIdSchema,
    productId: OpaqueIdSchema,
    sku: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    options: z.record(z.string(), z.string()),
    price: MoneySchema,
    displayPrice: DisplayPriceSchema.optional(),
    stockAvailable: NonNegativeIntSchema,
    active: z.boolean(),
    ...TimestampsSchema.shape
  })
  .strict();
export type ProductVariant = z.infer<typeof ProductVariantSchema>;

export const ProductSchema = z
  .object({
    id: OpaqueIdSchema,
    slug: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: z.string().min(1).max(200),
    description: z.string().max(10_000),
    categoryId: OpaqueIdSchema,
    status: ProductStatusSchema,
    seoTitle: z.string().max(200).optional(),
    seoDescription: z.string().max(500).optional(),
    images: z.array(ProductImageSchema).default([]),
    variants: z.array(ProductVariantSchema).default([]),
    ...TimestampsSchema.shape
  })
  .strict();
export type Product = z.infer<typeof ProductSchema>;

/** Storefront list projection: excludes cost/internal fields and inactive variants. */
export const ProductListItemSchema = ProductSchema.omit({ status: true });
export type ProductListItem = z.infer<typeof ProductListItemSchema>;

export const ProductDetailSchema = ProductSchema.extend({
  variants: z.array(ProductVariantSchema.refine((v) => v.active))
});
export type ProductDetail = z.infer<typeof ProductDetailSchema>;

export const ProductSortSchema = z.enum(["featured", "price_asc", "price_desc", "newest"]);
export type ProductSort = z.infer<typeof ProductSortSchema>;

export const ProductListQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    category: z.string().trim().max(120).optional(),
    sort: ProductSortSchema.default("featured"),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    inStockOnly: BooleanQuerySchema.optional(),
    displayCurrency: z.enum(["USD", "EUR", "GBP"]).optional()
  })
  .strict();
export type ProductListQuery = z.infer<typeof ProductListQuerySchema>;

export const PriceRangeFilterSchema = z
  .object({
    minMinor: z.number().int().nonnegative().optional(),
    maxMinor: z.number().int().nonnegative().optional()
  })
  .strict()
  .refine((v) => v.minMinor === undefined || v.maxMinor === undefined || v.minMinor <= v.maxMinor);

/** Presign upload contract for W4 admin uploads (ADR §5.4; C-03 is excluded from the contract v1 freeze release scope and subject to separate adjudication; T308 upload permission is not released by this freeze). */
export const UploadPresignRequestSchema = z
  .object({
    filename: z
      .string()
      .min(1)
      .max(255)
      .regex(/^[A-Za-z0-9._-]+$/),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
    sizeBytes: z.number().int().positive().max(10_000_000),
    productId: OpaqueIdSchema.optional()
  })
  .strict();
export type UploadPresignRequest = z.infer<typeof UploadPresignRequestSchema>;

export const UploadPresignResponseSchema = z
  .object({
    key: z.string().min(1).max(512),
    uploadUrl: z.string().url(),
    expiresAt: IsoUtcSchema,
    publicUrl: z.string().url()
  })
  .strict();
export type UploadPresignResponse = z.infer<typeof UploadPresignResponseSchema>;
