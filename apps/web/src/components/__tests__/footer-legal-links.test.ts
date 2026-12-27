import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Footer, type FooterContent } from "../../../../../packages/ui/src/components/footer";
import enMessages from "../../messages/en.json";
import { getFooterColumns } from "../home-i18n";

type Page = "home" | "plp" | "pdp" | "cart";

const PAGES: readonly Page[] = ["home", "plp", "pdp", "cart"];

const SUPPORT_LINKS = [
  { label: "FAQ", href: "/en/legal/faq" },
  { label: "Contact", href: "/en/legal/contact" }
] as const;

const LEGAL_LINKS = [
  { label: "Privacy", href: "/en/legal/privacy" },
  { label: "Terms", href: "/en/legal/terms" },
  { label: "Refund", href: "/en/legal/refund" },
  { label: "Shipping", href: "/en/legal/shipping" },
  { label: "Cookie", href: "/en/legal/cookie" }
] as const;

const CATALOG_LINKS: Record<Page, readonly { label: string; href: string }[]> = {
  home: [
    { label: "Featured objects", href: "#featured" },
    { label: "Categories", href: "#categories" },
    { label: "About this preview", href: "#trust" }
  ],
  plp: [
    { label: "All objects", href: "/en/collections" },
    { label: "Home Scents", href: "/en/collections/scents" },
    { label: "Home Storage", href: "/en/collections/storage" },
    { label: "Desk Objects", href: "/en/collections/desk" }
  ],
  pdp: [
    { label: "All objects", href: "/en/collections" },
    { label: "Home Scents", href: "/en/collections/scents" },
    { label: "Home Storage", href: "/en/collections/storage" },
    { label: "Desk Objects", href: "/en/collections/desk" }
  ],
  cart: [
    { label: "All objects", href: "/en/collections" },
    { label: "Home Scents", href: "/en/collections/scents" },
    { label: "Home Storage", href: "/en/collections/storage" },
    { label: "Desk Objects", href: "/en/collections/desk" }
  ]
};

describe("T401 W1 storefront footer Support/Legal links", () => {
  it.each(PAGES)("adds Support and Legal columns to %s footer while keeping catalog", (page) => {
    const columns = getFooterColumns(`${page}.footer.columns`);
    expect(columns.map((column) => column.id)).toEqual(["catalog", "support", "legal"]);
    expect(columns.map((column) => column.label)).toEqual(["Catalog", "Support", "Legal"]);
    expect(columns[0]?.links).toEqual(CATALOG_LINKS[page]);
    expect(columns[1]?.links).toEqual(SUPPORT_LINKS);
    expect(columns[2]?.links).toEqual(LEGAL_LINKS);
  });

  it("has exactly seven unique links across the two groups on every storefront page", () => {
    for (const page of PAGES) {
      const columns = getFooterColumns(`${page}.footer.columns`);
      const links = [...(columns[1]?.links ?? []), ...(columns[2]?.links ?? [])];
      expect(links, `${page} link count`).toHaveLength(7);
      expect(new Set(links.map((link) => link.href)).size, `${page} unique hrefs`).toBe(7);
      expect(new Set(links.map((link) => link.label)).size, `${page} unique labels`).toBe(7);
      for (const link of links) {
        expect(link.href).toMatch(/^\/en\/legal\/[a-z]+$/);
        expect(link.href).not.toMatch(/mailto:|tel:|https?:/);
      }
      const legalHrefs = new Set(columns[2]?.links.map((link) => link.href));
      for (const link of columns[1]?.links ?? []) {
        expect(legalHrefs.has(link.href), `${page}: ${link.href} must not appear in Legal`).toBe(
          false
        );
      }
    }
  });

  it("renders all seven links in the shared Footer without duplicated hrefs", () => {
    const columns = getFooterColumns("home.footer.columns");
    const content: FooterContent = {
      subscribeTitle: enMessages.home.footer.subscribeTitle,
      subscribeDescription: enMessages.home.footer.subscribeDescription,
      columns,
      copyright: enMessages.home.footer.copyright,
      payments: [],
      domain: enMessages.home.footer.domain,
      localeNote: enMessages.home.footer.localeNote
    };
    const html = renderToStaticMarkup(React.createElement(Footer, { content }));
    for (const { label, href } of [...SUPPORT_LINKS, ...LEGAL_LINKS]) {
      expect(html).toContain(`href="${href}"`);
      expect(html).toContain(`>${label}</a>`);
    }
    expect(html).not.toContain("mailto:");
  });
});
