import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CartItem } from "@lumora/core/contracts";
import { Footer, type FooterContent } from "../../../../../packages/ui/src/components/footer";
import { Header, type HeaderContent } from "../../../../../packages/ui/src/components/header";
import { focusEmptyCart, focusRemove } from "../cart-line-item";
import { CartProvider } from "../cart-context";
import { formatTemplate, t } from "../home-i18n";
import { buildHomeNav } from "../home-view";
import { PdpPurchasePanel } from "../pdp-purchase-panel";
import type { PdpVariant } from "../pdp-types";

const WEB_SRC = fileURLToPath(new URL("../..", import.meta.url));
const COMPONENTS_DIR = join(WEB_SRC, "components");
const UI_SRC = fileURLToPath(new URL("../../../../../packages/ui/src", import.meta.url));

function headerContent(): HeaderContent {
  return {
    brand: t("home.header.brand"),
    announcement: t("home.header.announcement"),
    mainNavLabel: t("home.header.mainNavLabel"),
    nav: [],
    searchLabel: t("home.header.searchLabel"),
    searchTitle: t("home.header.searchTitle"),
    searchPlaceholder: t("home.header.searchPlaceholder"),
    accountLabel: t("home.header.accountLabel"),
    cartLabel: t("home.header.cartLabel"),
    cartLabelWithCountSingular: t("home.header.cartLabelWithCountSingular"),
    cartLabelWithCountPlural: t("home.header.cartLabelWithCountPlural"),
    cartTitle: t("home.header.cartTitle"),
    menuLabel: t("home.header.menuLabel"),
    menuTitle: t("home.header.menuTitle"),
    localeNote: t("home.header.localeNote"),
    drawerCloseLabel: t("home.header.drawerCloseLabel"),
    drawerLinks: [],
    placeholderNote: t("home.header.placeholderNote")
  };
}

function footerContent(): FooterContent {
  return {
    subscribeTitle: t("home.footer.subscribeTitle"),
    subscribeDescription: t("home.footer.subscribeDescription"),
    columns: [],
    copyright: t("home.footer.copyright"),
    payments: ["Display only"],
    paymentsLabel: "Payment display",
    domain: t("home.footer.domain"),
    localeNote: t("home.footer.localeNote")
  };
}

describe("T206 #17 serious fixes", () => {
  it("places the payments aria-label on a named group, never on a generic div", () => {
    const html = renderToStaticMarkup(React.createElement(Footer, { content: footerContent() }));
    expect(html).toContain('role="group" aria-label="Payment display"');
    expect(html).not.toMatch(/<(div|span|p)\b(?:(?!role=|>)[\s\S])*aria-label=/);
  });

  it("includes the visible badge count in the cart button accessible name without hidden text", () => {
    for (const count of [0, 1, 3]) {
      const html = renderToStaticMarkup(
        React.createElement(Header, { content: headerContent(), cartCount: count })
      );
      const button = html
        .match(/<button\b[\s\S]*?<\/button>/g)
        ?.find((block) => block.includes("lumora-cart-badge"));
      expect(button, `cart button must render for count ${count}`).toBeDefined();
      const accessibleName = button!.match(/aria-label="([^"]+)"/)?.[1];
      const visibleCount = button!.match(/lumora-cart-badge[^>]*>(\d+)<\/span>/)?.[1];
      expect(visibleCount).toBe(String(count));
      expect(accessibleName).toContain(String(count));
      expect(accessibleName).toContain(t("home.header.cartLabel"));
      expect(html).not.toContain("lumora-visually-hidden");
    }
    expect(formatTemplate(t("home.header.cartLabelWithCountSingular"), { count: 1 })).toBe(
      "Cart, 1 item"
    );
    expect(formatTemplate(t("home.header.cartLabelWithCountPlural"), { count: 0 })).toBe(
      "Cart, 0 items"
    );
  });

  it("has no other aria-label on generic elements in shared Header/Footer", () => {
    for (const file of ["header.tsx", "footer.tsx"]) {
      const source = readFileSync(join(UI_SRC, "components", file), "utf8");
      expect(source, `${file} must not put aria-label on a plain div/span`).not.toMatch(
        /<(?:div|span)\b(?:(?!role=|>)[\s\S])*aria-label=/
      );
    }
  });
});

describe("T206 keyboard chain, focus return and responsive guards", () => {
  it("wires all three header drawers through Radix Dialog for focus trap, Esc and focus return", () => {
    const source = readFileSync(join(UI_SRC, "components", "header.tsx"), "utf8");
    expect(source.match(/<DialogPrimitive\.Root\b/g)?.length).toBe(3);
    expect(source.match(/<DialogPrimitive\.Trigger asChild>/g)?.length).toBe(3);
    expect(source.match(/<DialogPrimitive\.Content\b/g)?.length).toBe(3);
    expect(source).toContain('aria-modal="true"');
    expect(source).toContain("aria-describedby={undefined}");
    expect(source).toContain("<DialogPrimitive.Title");
    expect(source).toContain("<DialogPrimitive.Close");
  });

  it("keeps the PDP Add to Cart button focusable while a cart mutation is in flight", () => {
    const variants: readonly PdpVariant[] = [
      {
        id: "variant-1",
        sku: "SAMPLE-1",
        title: "Sample object",
        options: [{ name: "Scent", value: "Cedar" }],
        priceDisplay: "$28.00",
        stockAvailable: 5
      }
    ];
    const html = renderToStaticMarkup(
      React.createElement(CartProvider, null, React.createElement(PdpPurchasePanel, { variants }))
    );
    const button = html.match(/<button\b[^>]*data-pdp-add-to-cart[^>]*>/)?.[0];
    expect(button, "Add to Cart must render").toBeDefined();
    expect(button).not.toContain("disabled=");
    expect(html).toContain('aria-describedby="pdp-cart-pending"');
    const source = readFileSync(join(COMPONENTS_DIR, "pdp-purchase-panel.tsx"), "utf8");
    expect(source).toContain("aria-busy={isAdding || undefined}");
    expect(source).toContain("pendingVariantId === selected.id");
    expect(source).toContain('className="lumora-btn__spinner" aria-hidden="true"');
  });

  it("keeps the storefront landmark chain and 375px-safe focus/touch rules token-driven", () => {
    const uiStyles = readFileSync(join(UI_SRC, "styles.css"), "utf8");
    expect(uiStyles).toContain("scroll-margin-top:");
    expect(uiStyles).toContain("var(--header-announcement-height)");
    expect(uiStyles).toContain("var(--header-bar-height)");

    const plpStyles = readFileSync(join(COMPONENTS_DIR, "plp.css"), "utf8");
    expect(plpStyles).toMatch(/\.plp-link\s*\{[^}]*min-height:\s*var\(--control-height\)/);
    expect(plpStyles).toContain("overflow-x: auto");

    const pdpStyles = readFileSync(join(COMPONENTS_DIR, "pdp.css"), "utf8");
    expect(pdpStyles).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(pdpStyles).toContain("overflow-x: auto");
    expect(pdpStyles).not.toContain("overflow-x: hidden");

    const shell = readFileSync(join(COMPONENTS_DIR, "storefront-shell.tsx"), "utf8");
    expect(shell).toContain("StorefrontHeader");
    expect(shell).toContain("<Layout");
  });
});

describe("T206 second revision (B2-F1..F5)", () => {
  it("F1 offsets every main anchor target with header-height scroll margins only", () => {
    const css = readFileSync(join(UI_SRC, "styles.css"), "utf8");
    const rule =
      /\.lumora-main \[id\] \{\s*scroll-margin-top: calc\(var\(--header-announcement-height\) \+ var\(--header-bar-height(-md)?\)\);/g;
    expect(css.match(rule)).toHaveLength(2);
    expect(css).toMatch(/\.lumora-main,\s*\.lumora-main \[id\] \{/);
    expect(css).not.toContain("scroll-padding-top");
  });

  it("F5 derives home menu hrefs from real category slugs and closes the drawer on navigation", () => {
    const cat = (id: string, slug: string) => ({ id, slug, name: "A", description: "" });
    const fixture = [cat("1", "home-scents"), cat("2", "desk-objects")];
    const hrefs = buildHomeNav(fixture).map((item) => item.href);
    expect(hrefs).toContain("#category-home-scents");
    expect(hrefs).toContain("#category-desk-objects");
    const seed = [cat("3", "scents"), cat("4", "desk")];
    const seedHrefs = buildHomeNav(seed).map((item) => item.href);
    expect(seedHrefs).toEqual(["#featured", "#category-scents", "#categories", "#category-desk"]);
    const header = readFileSync(join(UI_SRC, "components", "header.tsx"), "utf8");
    expect(header).toMatch(/content\.nav\.map[\s\S]*?setActiveDrawer\(null\)/);
  });

  it("F2/F4 keeps cart controls focusable while pending and restores focus after removal", () => {
    const source = readFileSync(join(COMPONENTS_DIR, "cart-line-item.tsx"), "utf8");
    const buttons = source.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
    expect(buttons).toHaveLength(3);
    for (const button of buttons) expect(button).not.toMatch(/\sdisabled=/);
    for (const button of buttons) expect(button).toContain("aria-disabled=");
    expect(source).toMatch(/if \(pending\) return;[\s\S]*data-cart-remove/);
    expect(source).toContain("if (pending || nextQuantity < CART_QUANTITY_MIN");
    const focus = vi.fn();
    const querySelector = vi.fn(() => ({ focus }));
    const items = [{ variantId: "v1" }, { variantId: "v2" }] as unknown as CartItem[];
    const sel = (id: string) => `[data-cart-variant-id="${id}"] [data-cart-remove]`;
    focusRemove({ querySelector } as unknown as HTMLElement, items.slice(1), 0);
    focusRemove({ querySelector } as unknown as HTMLElement, items.slice(0, 1), 1);
    expect(querySelector.mock.calls).toEqual([[sel("v2")], [sel("v1")]]);
    expect(focus).toHaveBeenCalledTimes(2);
    const heading = { tabIndex: 0, focus: vi.fn() };
    focusEmptyCart({ querySelector: () => heading } as unknown as HTMLElement);
    expect(heading.tabIndex).toBe(-1);
    expect(heading.focus).toHaveBeenCalled();
  });

  it("F3 keeps PDP Decrease focusable at the minimum quantity and guards out-of-range steps", () => {
    const variants: readonly PdpVariant[] = [
      { id: "v1", sku: "S", title: "T", options: [], priceDisplay: "$1", stockAvailable: 9 }
    ];
    const panel = React.createElement(PdpPurchasePanel, { variants });
    const html = renderToStaticMarkup(React.createElement(CartProvider, null, panel));
    const buttons = html.match(/<button\b[^>]*class="pdp-quantity__button"[^>]*>/g) ?? [];
    expect(buttons[0]).toContain('aria-disabled="true"');
    expect(buttons[0]).not.toMatch(/\sdisabled=/);
    expect(buttons[1]).not.toContain("aria-disabled");
    const source = readFileSync(join(COMPONENTS_DIR, "pdp-purchase-panel.tsx"), "utf8");
    expect(source).toContain("if (inStock && next >= 1 && next <= maxQuantity)");
  });
});
