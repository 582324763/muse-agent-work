import { createCatalogService } from "@lumora/core/server";
import { isSameOriginImageUrl } from "./pdp-catalog-data";
import type { CartThumbnail } from "./cart-line-item";

/**
 * Server-side thumbnail lookup for cart lines. The frozen CartItem contract has
 * no image field, so thumbnails are read from the T104 catalog service (same
 * source as PLP/PDP) and filtered through the T201-F1/T202/T203 dual-sentinel
 * same-origin guard. Rejected URLs fall back to a local vector placeholder.
 */
export async function loadCartThumbnails(): Promise<Record<string, CartThumbnail>> {
  try {
    const page = await createCatalogService().listProducts({
      page: 1,
      pageSize: 100,
      sort: "featured",
      displayCurrency: "USD"
    });
    const thumbnails: Record<string, CartThumbnail> = {};
    for (const product of page.items) {
      const first = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder)[0];
      if (first && isSameOriginImageUrl(first.url)) {
        thumbnails[product.id] = { url: first.url, alt: first.alt || "" };
      }
    }
    return thumbnails;
  } catch {
    return {};
  }
}
