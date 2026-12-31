import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CartView } from "../../../components/cart-view";
import { CheckoutView } from "../../../components/checkout-view";
import { DesignSystemPreview } from "../../../components/design-system-preview";
import type { PageRouteTemplate } from "../log-schema";

const SENTINEL = "T407_F3_SENTINEL_7c1e9a2b";
const ROUTES = {
  root: "/",
  home: "/[locale]",
  collections: "/[locale]/collections",
  collection: "/[locale]/collections/[slug]",
  product: "/[locale]/products/[slug]",
  cart: "/[locale]/cart",
  checkout: "/[locale]/checkout",
  designSystem: "/[locale]/design-system"
} as const satisfies Record<string, PageRouteTemplate>;

const m = vi.hoisted(() => ({
  calls: [] as Array<{ args: unknown[] }>,
  loadHome: vi.fn(),
  loadPlp: vi.fn(),
  loadPdp: vi.fn()
}));

vi.mock("../page-lifecycle", () => ({
  observePageRender: (...args: unknown[]) => {
    m.calls.push({ args });
    return (args[1] as () => unknown)();
  }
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

const APP_DIR = fileURLToPath(new URL("../../../app", import.meta.url));
const TARGET_PAGES = [
  "page.tsx",
  "[locale]/(storefront)/page.tsx",
  "[locale]/(storefront)/collections/page.tsx",
  "[locale]/(storefront)/collections/[slug]/page.tsx",
  "[locale]/(storefront)/products/[slug]/page.tsx",
  "[locale]/(storefront)/cart/page.tsx",
  "[locale]/(storefront)/checkout/page.tsx",
  "[locale]/(storefront)/design-system/page.tsx"
] as const;
const LEGAL_SLUGS = ["contact", "cookie", "faq", "privacy", "refund", "shipping", "terms"] as const;
const UNWIRED = /observePageRender|page-lifecycle|log-emitter|log-schema|console\./;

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

describe("T407-P1-F-3 storefront page wiring", () => {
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
      [ROUTES.designSystem, () => designSystemPage.default()]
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
      designSystemPage
    ]) {
      expect(mod.metadata.title).toEqual(expect.any(String));
      expect(mod.metadata.description).toEqual(expect.any(String));
    }
  });

  it("leaves legal pages, /health and every other page.tsx unwired", () => {
    for (const rel of TARGET_PAGES) {
      const src = readFileSync(join(APP_DIR, rel), "utf8");
      expect(src.match(/observePageRender\(/g)).toHaveLength(1);
      expect(src).toMatch(
        /import \{ observePageRender \} from "(?:\.\.\/)+lib\/observability\/page-lifecycle";/
      );
    }
    for (const slug of LEGAL_SLUGS) {
      const src = readFileSync(join(APP_DIR, `[locale]/(legal)/legal/${slug}/page.tsx`), "utf8");
      expect(src).not.toMatch(UNWIRED);
    }
    expect(readFileSync(join(APP_DIR, "health/route.ts"), "utf8")).not.toMatch(UNWIRED);
  });
});
