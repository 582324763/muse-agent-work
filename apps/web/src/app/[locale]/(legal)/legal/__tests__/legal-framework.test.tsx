import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DRAFT_UPDATED,
  LEGAL_FRAMEWORK_NOTICE,
  LEGAL_LOCALE_PREFIX,
  LEGAL_PAGES,
  LegalFrameworkPage,
  legalPageMetadata,
  PENDING_CONFIRMATION,
  type LegalPageSlug
} from "../legal-framework";

const LEGAL_DIR = fileURLToPath(new URL("..", import.meta.url));
const SLUGS = Object.keys(LEGAL_PAGES) as readonly LegalPageSlug[];
const PAGE_HREFS = SLUGS.map((slug) => `/en/legal/${slug}`);
const EXPECTED_HREFS = [...PAGE_HREFS, ...PAGE_HREFS];
const HTML = SLUGS.map((slug) =>
  renderToStaticMarkup(React.createElement(LegalFrameworkPage, { slug }))
);

describe("T401 legal/content framework preview", () => {
  it("ships seven en-US routes with no route group in the URL", () => {
    expect(SLUGS).toEqual(["privacy", "terms", "refund", "shipping", "cookie", "faq", "contact"]);
    expect(LEGAL_LOCALE_PREFIX).toBe("/en");
    for (const slug of SLUGS) {
      expect(readFileSync(join(LEGAL_DIR, slug, "page.tsx"), "utf8")).toContain(`slug="${slug}"`);
    }
  });

  it("renders the notice, pending facts and Draft updated date on every page", () => {
    SLUGS.forEach((slug, index) => {
      const html = HTML[index]!;
      expect(html).toContain(LEGAL_FRAMEWORK_NOTICE);
      expect(html).toContain(PENDING_CONFIRMATION);
      expect(html).toContain(`Draft updated: ${DRAFT_UPDATED}`);
      expect(html).not.toContain("Effective date");
      expect(html).toContain(`<h1 class="lumora-text-h1">${LEGAL_PAGES[slug].title}</h1>`);
      expect(html.match(/<h1\b/g)?.length).toBe(1);
      for (const heading of LEGAL_PAGES[slug].sections) {
        expect(html).toContain(`<h2 class="lumora-text-h2">${heading}</h2>`);
      }
      expect(legalPageMetadata(slug).title).toContain(LEGAL_FRAMEWORK_NOTICE);
    });
  });

  it("links all seven pages to /en/legal/* with keyboard focus styles and aria-current", () => {
    SLUGS.forEach((slug, index) => {
      const html = HTML[index]!;
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((href) => href!.startsWith("/en/legal/"));
      expect(hrefs).toEqual(EXPECTED_HREFS);
      expect(html).toContain('href="#main-content"');
      expect(html).not.toContain("(legal)");
      const currentLinks = [...html.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)];
      expect(currentLinks).toHaveLength(2);
      for (const link of currentLinks) {
        expect(link[0]).toContain(`href="${LEGAL_LOCALE_PREFIX}/legal/${slug}"`);
      }
      expect(html).toContain("lumora-header__nav-link legal-nav__link");
      expect(html).toContain('id="main-content"');
      expect(html).toContain('class="lumora-skip-link"');
    });
  });

  it("asserts no legal facts, forms, mailto, consent or third-party scripts", () => {
    for (const html of HTML) {
      const lower = html.toLowerCase();
      for (const forbidden of [
        "mailto:",
        "<form",
        "<input",
        "<script",
        "<iframe",
        "lorem ipsum",
        "cookie-consent",
        "accept cookies",
        "effective date"
      ]) {
        expect(lower).not.toContain(forbidden);
      }
    }
  });

  it("keeps 375px-safe wrapping and token-driven focus styles in local CSS", () => {
    const css = readFileSync(join(LEGAL_DIR, "legal-framework.css"), "utf8");
    for (const rule of ["flex-wrap: wrap", "overflow-wrap: anywhere", "min-width: 0"]) {
      expect(css).toContain(rule);
    }
    expect(css).not.toContain("white-space: nowrap");
    expect(css).not.toContain("overflow-x: hidden");
    expect(css).toContain("var(--color-warning-soft)");
    const sharedCss = readFileSync(
      join(LEGAL_DIR, "../../../../../../../packages/ui/src/styles.css"),
      "utf8"
    );
    expect(sharedCss).toContain(".lumora-header__nav-link:focus-visible");
    expect(sharedCss).toContain(".lumora-skip-link:focus-visible");
    expect(sharedCss).toContain("var(--focus-ring-width) solid var(--color-focus)");
  });
});
