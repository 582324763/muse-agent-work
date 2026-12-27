import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Footer, type FooterContent } from "../../../../../packages/ui/src/components/footer";
import { Header, type HeaderContent } from "../../../../../packages/ui/src/components/header";
import {
  LOCKED_CURRENCY,
  LOCKED_LOCALE,
  LOCKED_LOCALE_CURRENCY_VALUE,
  LocaleCurrencySwitcher
} from "../../../../../packages/ui/src/components/locale-currency-switcher";
import enMessages from "../../messages/en.json";
import {
  formatTemplate,
  getMessageFallback,
  hasMessage,
  LOCKED_MESSAGE_LOCALE,
  NEUTRAL_FALLBACK,
  t
} from "../home-i18n";
import { PLP_SORTS } from "../plp-catalog-data";

const WEB_SRC = fileURLToPath(new URL("../..", import.meta.url));
const COMPONENTS_DIR = join(WEB_SRC, "components");
const STOREFRONT_DIR = join(WEB_SRC, "app", "[locale]", "(storefront)");
const UI_SRC = fileURLToPath(new URL("../../../../../packages/ui/src", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : sourceFiles(full);
    }
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

function stringLeaves(node: unknown, prefix = ""): readonly [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (node === null || typeof node !== "object") return [];
  if (Array.isArray(node)) {
    return node.flatMap((item, index) => stringLeaves(item, `${prefix}.${index}`));
  }
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
    stringLeaves(value, prefix ? `${prefix}.${key}` : key)
  );
}

describe("T205 en-US / USD lock", () => {
  it("locks the published locale, currency and switcher value", () => {
    expect(LOCKED_MESSAGE_LOCALE).toBe("en-US");
    expect(LOCKED_LOCALE).toBe("en-US");
    expect(LOCKED_CURRENCY).toBe("USD");
    expect(LOCKED_LOCALE_CURRENCY_VALUE).toBe("English (US) · USD");
  });

  it("renders a non-interactive en-US / USD indicator only", () => {
    const html = renderToStaticMarkup(
      React.createElement(LocaleCurrencySwitcher, { note: t("home.header.localeNote") })
    );
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain(LOCKED_LOCALE_CURRENCY_VALUE);
    expect(html).toContain("en-US catalog · USD display only");
    expect(html).not.toMatch(/<(button|a|select|input)\b/i);
  });

  it("renders the three locked indicator entries in Header (desktop + mobile drawer) and Footer", () => {
    const headerContent: HeaderContent = {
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
    const headerHtml = renderToStaticMarkup(
      React.createElement(Header, { content: headerContent })
    );
    expect(headerHtml).toContain("lumora-header__mobile-only");
    expect(headerHtml).toContain("lumora-header__desktop-only");
    expect(headerHtml).toContain('aria-disabled="true"');
    expect(headerHtml).toContain(LOCKED_LOCALE_CURRENCY_VALUE);
    expect(headerHtml).toContain("en-US catalog · USD display only");
    // The mobile drawer indicator is rendered only when the dialog is open; check the source wiring.
    const headerSource = readFileSync(join(UI_SRC, "components", "header.tsx"), "utf8");
    expect(headerSource.match(/<LocaleCurrencySwitcher\b/g)?.length).toBe(2);

    const footerContent: FooterContent = {
      subscribeTitle: t("home.footer.subscribeTitle"),
      subscribeDescription: t("home.footer.subscribeDescription"),
      columns: [],
      copyright: t("home.footer.copyright"),
      payments: [],
      domain: t("home.footer.domain"),
      localeNote: t("home.footer.localeNote")
    };
    const footerHtml = renderToStaticMarkup(
      React.createElement(Footer, { content: footerContent })
    );
    expect(footerHtml).toContain('aria-disabled="true"');
    expect(footerHtml).toContain(LOCKED_LOCALE_CURRENCY_VALUE);
    expect(footerHtml).toContain("en-US catalog · USD display only");
    expect(footerHtml).not.toContain("lumora-footer__payments");
  });

  it("exposes no other locale, currency, exchange-rate or settlement copy in messages", () => {
    const allCopy = stringLeaves(enMessages)
      .map(([, value]) => value)
      .join("\n")
      .toLowerCase();
    for (const forbidden of [
      "eur",
      "gbp",
      "deutsch",
      "français",
      "more languages and currencies",
      "more languages",
      "excl. tax",
      "tax is calculated at checkout",
      "free us shipping",
      "accepted payment methods",
      "exchange rate",
      "visa",
      "mastercard"
    ]) {
      expect(allCopy, `message copy must not contain ${forbidden}`).not.toContain(forbidden);
    }
  });

  it("has no other locale prefix or currency selector in storefront/component/ui source", () => {
    for (const file of [
      ...sourceFiles(COMPONENTS_DIR),
      ...sourceFiles(STOREFRONT_DIR),
      ...sourceFiles(UI_SRC)
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source, `${file} has no de/fr route prefix`).not.toMatch(/\/(de|fr)(\/|"|')/);
      expect(source, `${file} has no EUR/GBP option`).not.toMatch(/\b(EUR|GBP)\b/);
    }
    for (const view of ["home-view.tsx", "plp-view.tsx", "pdp-view.tsx"]) {
      expect(readFileSync(join(COMPONENTS_DIR, view), "utf8")).toContain('LOCALE_PREFIX = "/en"');
    }
  });
});

describe("T205 missing i18n key fallback", () => {
  it("falls back to the neutral placeholder for absent keys and never to a bare key", () => {
    for (const missing of [
      "home.header.localeValue",
      "does.not.exist",
      "checkout.errors.REQUIRED",
      "constructor",
      "__proto__"
    ]) {
      const resolved = getMessageFallback(missing);
      expect(resolved).toBe(NEUTRAL_FALLBACK);
      expect(resolved).not.toBe(missing);
      expect(t(missing)).toBe(NEUTRAL_FALLBACK);
      expect(hasMessage(missing)).toBe(false);
    }
    expect(formatTemplate("Hi {count}", {})).toBe(`Hi ${NEUTRAL_FALLBACK}`);
  });

  it("resolves every PLP_SORTS option message", () => {
    for (const sort of PLP_SORTS) {
      const key = `plp.filters.sortOptions.${sort}`;
      expect(hasMessage(key), `sort option message ${key} must exist`).toBe(true);
      expect(getMessageFallback(key)).not.toMatch(/^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)+$/);
    }
  });

  it("resolves every static t() key used by views and has no empty or bare-key messages", () => {
    const keys = new Set<string>();
    const bareKeyPattern = /^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)+$/;
    for (const file of [...sourceFiles(COMPONENTS_DIR), ...sourceFiles(STOREFRONT_DIR)]) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\bt\(\s*"([^"]+)"\s*\)/g)) {
        keys.add(match[1]!);
      }
    }
    expect(keys.size).toBeGreaterThan(80);
    for (const key of keys) {
      expect(hasMessage(key), `message key ${key} must exist`).toBe(true);
      const value = getMessageFallback(key);
      expect(value).not.toMatch(bareKeyPattern);
    }
    for (const [path, value] of stringLeaves(enMessages)) {
      expect(value.trim().length, `${path} must be non-empty`).toBeGreaterThan(0);
      expect(value, `${path} must not be a bare key`).not.toMatch(bareKeyPattern);
    }
  });
});

describe("T201–T203 regression guards", () => {
  it("keeps USD-only catalog price display on home, PLP and PDP", () => {
    for (const file of ["home-catalog-data.ts", "plp-catalog-data.ts", "pdp-catalog-data.ts"]) {
      const source = readFileSync(join(COMPONENTS_DIR, file), "utf8");
      expect(source).toContain('currency !== "USD"');
    }
    expect(readFileSync(join(COMPONENTS_DIR, "plp-catalog-data.ts"), "utf8")).toContain(
      'displayCurrency: "USD"'
    );
  });
});
