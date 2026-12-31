import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CartView } from "../../../components/cart-view";
import { CheckoutView } from "../../../components/checkout-view";
import { DesignSystemPreview } from "../../../components/design-system-preview";
import { PAGE_ROUTE_TEMPLATES, type PageRouteTemplate } from "../log-schema";

const SENTINEL = "T407_F4_SENTINEL_7c1e9a2b";
const ROUTES = {
  root: "/",
  home: "/[locale]",
  collections: "/[locale]/collections",
  collection: "/[locale]/collections/[slug]",
  product: "/[locale]/products/[slug]",
  cart: "/[locale]/cart",
  checkout: "/[locale]/checkout",
  designSystem: "/[locale]/design-system",
  legalContact: "/[locale]/legal/contact",
  legalCookie: "/[locale]/legal/cookie",
  legalFaq: "/[locale]/legal/faq",
  legalPrivacy: "/[locale]/legal/privacy",
  legalRefund: "/[locale]/legal/refund",
  legalShipping: "/[locale]/legal/shipping",
  legalTerms: "/[locale]/legal/terms"
} as const satisfies Record<string, PageRouteTemplate>;

const m = vi.hoisted(() => ({
  calls: [] as Array<{ args: unknown[] }>,
  loadHome: vi.fn(),
  loadPlp: vi.fn(),
  loadPdp: vi.fn(),
  LegalFrameworkPage: () => null
}));

vi.mock("../page-lifecycle", () => ({
  observePageRender: (...args: unknown[]) => {
    m.calls.push({ args });
    return (args[1] as () => unknown)();
  }
}));
vi.mock("../../../app/[locale]/(legal)/legal/legal-framework", () => ({
  LegalFrameworkPage: m.LegalFrameworkPage,
  legalPageMetadata: (slug: string) => ({
    title: `title-${slug}`,
    description: `description-${slug}`
  })
}));
vi.mock("../../../components/home-catalog-data", () => ({ loadHomeCatalogData: m.loadHome }));
vi.mock("../../../components/home-view", () => ({ HomeView: () => null }));
vi.mock("../../../components/plp-catalog-data", () => ({ loadPlpCatalogData: m.loadPlp }));
vi.mock("../../../components/plp-view", () => ({ PlpView: () => null }));
vi.mock("../../../components/pdp-catalog-data", () => ({ loadPdpProductData: m.loadPdp }));
vi.mock("../../../components/pdp-view", () => ({ PdpView: () => null }));
vi.mock("../../../components/cart-view", () => ({ CartView: () => null }));
vi.mock("../../../components/checkout-view", () => ({ CheckoutView: () => null }));
vi.mock("../../../components/design-system-preview", () => ({ DesignSystemPreview: () => null }));

import * as rootPage from "../../../app/page";
import * as homePage from "../../../app/[locale]/(storefront)/page";
import * as collectionsPage from "../../../app/[locale]/(storefront)/collections/page";
import * as collectionPage from "../../../app/[locale]/(storefront)/collections/[slug]/page";
import * as productPage from "../../../app/[locale]/(storefront)/products/[slug]/page";
import * as cartPage from "../../../app/[locale]/(storefront)/cart/page";
import * as checkoutPage from "../../../app/[locale]/(storefront)/checkout/page";
import * as designSystemPage from "../../../app/[locale]/(storefront)/design-system/page";
import * as contactPage from "../../../app/[locale]/(legal)/legal/contact/page";
import * as cookiePage from "../../../app/[locale]/(legal)/legal/cookie/page";
import * as faqPage from "../../../app/[locale]/(legal)/legal/faq/page";
import * as privacyPage from "../../../app/[locale]/(legal)/legal/privacy/page";
import * as refundPage from "../../../app/[locale]/(legal)/legal/refund/page";
import * as shippingPage from "../../../app/[locale]/(legal)/legal/shipping/page";
import * as termsPage from "../../../app/[locale]/(legal)/legal/terms/page";

const APP_DIR = fileURLToPath(new URL("../../../app", import.meta.url));
const WIRED_PAGES = [
  ["page.tsx", ROUTES.root],
  ["[locale]/(storefront)/page.tsx", ROUTES.home],
  ["[locale]/(storefront)/collections/page.tsx", ROUTES.collections],
  ["[locale]/(storefront)/collections/[slug]/page.tsx", ROUTES.collection],
  ["[locale]/(storefront)/products/[slug]/page.tsx", ROUTES.product],
  ["[locale]/(storefront)/cart/page.tsx", ROUTES.cart],
  ["[locale]/(storefront)/checkout/page.tsx", ROUTES.checkout],
  ["[locale]/(storefront)/design-system/page.tsx", ROUTES.designSystem],
  ["[locale]/(legal)/legal/contact/page.tsx", ROUTES.legalContact],
  ["[locale]/(legal)/legal/cookie/page.tsx", ROUTES.legalCookie],
  ["[locale]/(legal)/legal/faq/page.tsx", ROUTES.legalFaq],
  ["[locale]/(legal)/legal/privacy/page.tsx", ROUTES.legalPrivacy],
  ["[locale]/(legal)/legal/refund/page.tsx", ROUTES.legalRefund],
  ["[locale]/(legal)/legal/shipping/page.tsx", ROUTES.legalShipping],
  ["[locale]/(legal)/legal/terms/page.tsx", ROUTES.legalTerms]
] as const satisfies ReadonlyArray<readonly [string, PageRouteTemplate]>;
type LegalModule = { readonly default: () => unknown };
const LEGAL_CASES: ReadonlyArray<readonly [PageRouteTemplate, LegalModule, string]> = [
  [ROUTES.legalContact, contactPage, "contact"],
  [ROUTES.legalCookie, cookiePage, "cookie"],
  [ROUTES.legalFaq, faqPage, "faq"],
  [ROUTES.legalPrivacy, privacyPage, "privacy"],
  [ROUTES.legalRefund, refundPage, "refund"],
  [ROUTES.legalShipping, shippingPage, "shipping"],
  [ROUTES.legalTerms, termsPage, "terms"]
];
const UNWIRED = /observePageRender|page-lifecycle|log-emitter|log-schema|console\./;

function listPageFiles(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return listPageFiles(join(dir, entry.name), rel);
    return entry.name === "page.tsx" ? [rel] : [];
  });
}

async function observed(route: PageRouteTemplate, run: () => unknown): Promise<unknown> {
  m.calls.length = 0;
  const result = await run();
  expect(m.calls).toHaveLength(1);
  const call = m.calls[0]!;
  expect(call.args).toHaveLength(2);
  expect(call.args[0]).toBe(route);
  expect(typeof call.args[1]).toBe("function");
  return result;
}

beforeEach(() => {
  m.calls.length = 0;
  vi.clearAllMocks();
});

describe("T407-P1-F-3/F-4 page wiring", () => {
  it("wires every target page exactly once with its frozen static template", async () => {
    const searchParams = { q: `q-${SENTINEL}` };
    const slug = `slug-${SENTINEL}`;
    const cases: Array<[PageRouteTemplate, () => unknown]> = [
      [ROUTES.root, () => rootPage.default()],
      [ROUTES.home, () => homePage.default()],
      [
        ROUTES.collections,
        () => collectionsPage.default({ searchParams: Promise.resolve(searchParams) })
      ],
      [
        ROUTES.collection,
        () =>
          collectionPage.default({
            params: Promise.resolve({ slug }),
            searchParams: Promise.resolve(searchParams)
          })
      ],
      [ROUTES.product, () => productPage.default({ params: Promise.resolve({ slug }) })],
      [ROUTES.cart, () => cartPage.default()],
      [ROUTES.checkout, () => checkoutPage.default()],
      [ROUTES.designSystem, () => designSystemPage.default()],
      ...LEGAL_CASES.map(([route, mod]): [PageRouteTemplate, () => unknown] => [
        route,
        () => mod.default()
      ])
    ];
    for (const [route, run] of cases) {
      expect(await observed(route, run)).toBeDefined();
    }
  });

  it("forwards props and results unchanged and logs only the static template", async () => {
    const searchParams = { q: `q-${SENTINEL}`, page: ["2"] };
    const slug = `slug-${SENTINEL}`;
    const home = { categories: [{ slug: SENTINEL }], products: [] };
    const plp = { items: [SENTINEL] };
    const pdp = { product: { slug: SENTINEL } };
    m.loadHome.mockResolvedValue(home);
    m.loadPlp.mockResolvedValue(plp);
    m.loadPdp.mockResolvedValue(pdp);

    const rootOut = await observed(ROUTES.root, () => rootPage.default());
    expect((rootOut as ReactElement).type).toBe("main");

    const homeOut = await observed(ROUTES.home, () => homePage.default());
    expect(m.loadHome).toHaveBeenCalledWith();
    expect((homeOut as ReactElement<{ data: unknown }>).props.data).toBe(home);

    const listOut = await observed(ROUTES.collections, () =>
      collectionsPage.default({ searchParams: Promise.resolve(searchParams) })
    );
    const listArg = m.loadPlp.mock.calls.at(-1)?.[0] as { params?: unknown } | undefined;
    expect(listArg).toEqual({ params: searchParams });
    expect(listArg?.params).toBe(searchParams);
    expect((listOut as ReactElement<{ data: unknown }>).props.data).toBe(plp);

    const collectionOut = await observed(ROUTES.collection, () =>
      collectionPage.default({
        params: Promise.resolve({ slug }),
        searchParams: Promise.resolve(searchParams)
      })
    );
    const collectionArg = m.loadPlp.mock.calls.at(-1)?.[0] as
      | { slug?: unknown; params?: unknown }
      | undefined;
    expect(collectionArg).toEqual({ slug, params: searchParams });
    expect(collectionArg?.params).toBe(searchParams);
    expect((collectionOut as ReactElement<{ data: unknown }>).props.data).toBe(plp);

    const productOut = await observed(ROUTES.product, () =>
      productPage.default({ params: Promise.resolve({ slug }) })
    );
    expect(m.loadPdp).toHaveBeenCalledWith(slug);
    expect((productOut as ReactElement<{ data: unknown }>).props.data).toBe(pdp);

    expect(((await observed(ROUTES.cart, () => cartPage.default())) as ReactElement).type).toBe(
      CartView
    );
    expect(
      ((await observed(ROUTES.checkout, () => checkoutPage.default())) as ReactElement).type
    ).toBe(CheckoutView);
    expect(
      ((await observed(ROUTES.designSystem, () => designSystemPage.default())) as ReactElement).type
    ).toBe(DesignSystemPreview);

    for (const [route, mod, legalSlug] of LEGAL_CASES) {
      const legalOut = (await observed(route, () =>
        (mod.default as (props?: unknown) => unknown)({
          params: Promise.resolve({ locale: `/${SENTINEL}` }),
          searchParams: Promise.resolve({ next: `https://example.test/${SENTINEL}` })
        })
      )) as ReactElement<{ slug: string }>;
      expect(legalOut.type).toBe(m.LegalFrameworkPage);
      expect(legalOut.props.slug).toBe(legalSlug);
    }

    for (const call of m.calls) {
      expect(call.args).toHaveLength(2);
      expect(typeof call.args[0]).toBe("string");
      expect(String(call.args[0])).not.toContain(SENTINEL);
    }
  });

  it("keeps rejection identity and never swallows a page failure", async () => {
    const boom = new Error(`boom-${SENTINEL}`);
    m.loadPdp.mockRejectedValueOnce(boom);
    const pending = productPage.default({ params: Promise.resolve({ slug: `slug-${SENTINEL}` }) });
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0]!.args[0]).toBe(ROUTES.product);
    await expect(pending).rejects.toBe(boom);
  });

  it("keeps metadata and dynamic exports intact", () => {
    for (const mod of [homePage, collectionsPage, collectionPage, productPage, cartPage]) {
      expect(mod.dynamic).toBe("force-dynamic");
    }
    for (const mod of [
      homePage,
      collectionsPage,
      collectionPage,
      productPage,
      cartPage,
      checkoutPage,
      designSystemPage,
      contactPage,
      cookiePage,
      faqPage,
      privacyPage,
      refundPage,
      shippingPage,
      termsPage
    ]) {
      expect(mod.metadata.title).toEqual(expect.any(String));
      expect(mod.metadata.description).toEqual(expect.any(String));
    }
  });

  it("wires all fifteen frozen templates once and leaves /health unwired", () => {
    expect(WIRED_PAGES).toHaveLength(PAGE_ROUTE_TEMPLATES.length);
    expect(WIRED_PAGES.map(([file]) => file).sort()).toEqual(listPageFiles(APP_DIR).sort());
    expect([...PAGE_ROUTE_TEMPLATES].sort()).toEqual(WIRED_PAGES.map(([, route]) => route).sort());
    expect(new Set(WIRED_PAGES.map(([, route]) => route)).size).toBe(PAGE_ROUTE_TEMPLATES.length);
    for (const [rel, route] of WIRED_PAGES) {
      const src = readFileSync(join(APP_DIR, rel), "utf8");
      expect(src.match(/observePageRender\(/g), rel).toHaveLength(1);
      expect(src, rel).toMatch(
        /import \{ observePageRender \} from "(?:\.\.\/)+lib\/observability\/page-lifecycle";/
      );
      expect(src, rel).toContain(`observePageRender("${route}",`);
    }
    expect(readFileSync(join(APP_DIR, "health/route.ts"), "utf8")).not.toMatch(UNWIRED);
  });
});
