/** Client-safe T203 PDP view-model types and constants (no server-only imports). */

export const PDP_PRODUCTS_PATH = "/en/products";
export const PDP_MAX_QUANTITY = 99;

export interface PdpCategory {
  id: string;
  slug: string;
  name: string;
}

export interface PdpVariantOption {
  name: string;
  value: string;
}

export interface PdpVariant {
  id: string;
  sku: string;
  title: string;
  /** Contract options as data only; UI copy is composed from en-US messages. */
  options: readonly PdpVariantOption[];
  priceDisplay: string;
  stockAvailable: number;
}

export interface PdpImage {
  id: string;
  /** Only same-origin relative images are emitted (T201-F1 / T202 dual sentinel guard). */
  url?: string;
  alt: string;
}

export interface PdpProduct {
  id: string;
  slug: string;
  title: string;
  description: string;
  category?: PdpCategory;
  images: readonly PdpImage[];
  variants: readonly PdpVariant[];
}

export type PdpNotFoundReason = "invalid-slug" | "unknown-product";

export interface PdpCatalogData {
  slug: string;
  product?: PdpProduct;
  categories: readonly PdpCategory[];
  notFoundReason?: PdpNotFoundReason;
}

/** Build a same-origin relative PDP href from a catalog slug. */
export function buildPdpHref(slug: string): string {
  return `${PDP_PRODUCTS_PATH}/${encodeURIComponent(slug)}`;
}
