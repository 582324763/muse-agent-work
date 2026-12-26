import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Cart } from "@lumora/core/contracts";
import type { CartContextValue } from "../cart-context";
import { CartDrawerContent } from "../cart-drawer-content";
import { CartPageContent } from "../cart-page-content";
import { CheckoutView } from "../checkout-view";
import { hasMessage, t } from "../home-i18n";

const T0 = "2026-12-01T00:00:00.000Z";
const usd = (amountMinor: number) => ({ amountMinor, currency: "USD" as const });
const item = {
  variantId: "40000000-0000-4000-8000-000000000001",
  productId: "30000000-0000-4000-8000-000000000001",
  sku: "LAV-SOY",
  title: "Lavender Soy Candle",
  unitPrice: usd(2400),
  quantity: 1,
  lineSubtotal: usd(2400)
};
const cart: Cart = {
  id: "cart-1",
  items: [item],
  quote: {
    currency: "USD",
    lines: [item],
    subtotal: usd(2400),
    discountTotal: usd(0),
    shippingTotal: usd(0),
    taxTotal: usd(0),
    grandTotal: usd(2400),
    taxMode: "manual",
    pricingConfigVersion: "v1"
  },
  expiresAt: T0,
  updatedAt: T0
};

const cartContextValue: CartContextValue = {
  cart,
  status: "ready",
  loadError: null,
  actionError: null,
  staleItemsNotice: false,
  totalQuantity: 1,
  pendingVariantId: null,
  announcement: "",
  refreshCart: async () => undefined,
  clearActionError: () => undefined,
  addItem: async () => ({ ok: true }),
  updateQuantity: async () => ({ ok: true }),
  removeItem: async () => ({ ok: true })
};

vi.mock("../cart-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../cart-context")>();
  return { ...actual, useCart: () => cartContextValue };
});

const WEB_SRC = fileURLToPath(new URL("../..", import.meta.url));
const CHECKOUT_DIR = join(WEB_SRC, "app", "[locale]", "(storefront)", "checkout");
const CHECKOUT_ENTRY = /<a\s+[^>]*href="\/en\/checkout"[^>]*>/;

function mainContent(html: string): string {
  const match = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/);
  if (!match) throw new Error("main#main-content was not rendered");
  return match[1] ?? "";
}

function renderedText(html: string): string {
  return html.replace(/<[^>]*>/g, "").trim();
}

describe("T208 checkout entries (cart drawer + cart page)", () => {
  const expectedLabel = t("cart.summary.checkoutActionLabel");
  const expectedText = t("cart.summary.checkoutNote");

  it("renders a focusable, named /en/checkout link in the cart drawer", () => {
    const html = renderToStaticMarkup(React.createElement(CartDrawerContent));
    const anchor = html.match(CHECKOUT_ENTRY)?.[0];
    expect(anchor, "cart drawer must contain an /en/checkout anchor").toBeDefined();
    expect(anchor).toContain(`aria-label="${expectedLabel}"`);
    expect(anchor).toContain("lumora-btn");
    expect(anchor).not.toContain("aria-disabled");
    expect(html).toContain(`>${expectedText}</a>`);
    expect(html).not.toMatch(/<a\b[^>]*aria-disabled/); // T206: aria-disabled is for buttons.
  });

  it("renders a focusable, named /en/checkout link in the full cart page summary", () => {
    const html = renderToStaticMarkup(React.createElement(CartPageContent));
    const anchor = html.match(CHECKOUT_ENTRY)?.[0];
    expect(anchor, "cart page must contain an /en/checkout anchor").toBeDefined();
    expect(anchor).toContain(`aria-label="${expectedLabel}"`);
    expect(anchor).toContain("lumora-btn");
    expect(anchor).not.toContain("aria-disabled");
    expect(html).toContain(`>${expectedText}</a>`);
  });

  it("keeps all T208 copy in en-US messages with neutral fallback", () => {
    for (const key of [
      "cart.summary.checkoutNote",
      "cart.summary.checkoutActionLabel",
      "checkout.metadata.title",
      "checkout.metadata.description",
      "checkout.skipLink",
      "checkout.comingSoon"
    ]) {
      expect(hasMessage(key), `${key} must exist in en.json`).toBe(true);
      expect(t(key)).not.toBe("…");
    }
    expect(t("checkout.comingSoon")).toBe("Coming soon");
  });
});

describe("T208 /en/checkout Coming soon placeholder DOM", () => {
  it("renders main content containing only Coming soon with no forms or summary", () => {
    const html = renderToStaticMarkup(React.createElement(CheckoutView));
    const main = mainContent(html);
    const mainText = renderedText(main);

    expect(mainText).toBe("Coming soon");
    expect(main).toContain("<h1");
    expect(main).not.toMatch(/<(form|input|select|textarea|button|fieldset|label)\b/i);
    for (const forbidden of [
      "order summary",
      "subtotal",
      "shipping",
      "tax",
      "stripe",
      "paypal",
      "promo",
      "coupon"
    ]) {
      expect(main.toLowerCase(), `main must not contain ${forbidden}`).not.toContain(forbidden);
    }
  });

  it("contains no checkout/order/payment API or PSP/webhook references in rendered markup", () => {
    const html = renderToStaticMarkup(React.createElement(CheckoutView));
    for (const forbidden of [
      "/api/orders",
      "/api/checkout",
      "/api/payments",
      "stripe.com",
      "paypal.com",
      "webhook"
    ]) {
      expect(html.toLowerCase(), `rendered markup must not contain ${forbidden}`).not.toContain(
        forbidden
      );
    }
  });

  it("ships a direct /en/checkout route and token-based single-column 375px-safe styles", () => {
    const route = readFileSync(join(CHECKOUT_DIR, "page.tsx"), "utf8");
    expect(route).toContain("CheckoutView");
    expect(route).not.toMatch(/\/api\/(orders|checkout|payments)|stripe|paypal|webhook/i);

    const view = readFileSync(join(WEB_SRC, "components", "checkout-view.tsx"), "utf8");
    expect(view).not.toMatch(/<form|<input|<select|<textarea|fetch\(/i);
    expect(view).not.toMatch(/\/api\/(orders|checkout|payments)|stripe|paypal|webhook/i);

    const css = readFileSync(join(CHECKOUT_DIR, "checkout.css"), "utf8");
    expect(css).toContain("var(--space-12)");
    expect(css).toContain("overflow-wrap: anywhere");
    expect(css).not.toMatch(/overflow-x:\s*hidden/);
  });
});
