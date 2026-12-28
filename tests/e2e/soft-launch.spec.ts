import { expect, test, type Page } from "@playwright/test";

import { FORBIDDEN_API_PATHS, NetworkAudit } from "./network-audit";

/**
 * T406 soft-launch E2E (PR-A): en-US/USD catalog browsing, add to cart, cart page
 * and the Coming-soon checkout, with a whole-run network audit.
 *
 * Fixture data comes from tests/e2e/seed-data.mjs through the real in-memory
 * repositories; no request is intercepted or mocked.
 */
const HOME_PATH = "/en";
const COLLECTION_PATH = "/en/collections/ceramics";
const PRODUCT_PATH = "/en/products/stoneware-mug";
const CART_PATH = "/en/cart";
const CHECKOUT_PATH = "/en/checkout";

const SEEDED_PRODUCT_TITLE = "Stoneware Mug";
const SEEDED_VARIANT_TITLE = "12 oz Sand";
const SEEDED_VARIANT_SKU = "LM-MUG-12";
const SEEDED_UNIT_PRICE = "$28.00";

function resolveOrigin(baseURL: string | undefined): string {
  return new URL(baseURL ?? "http://127.0.0.1:3111").origin;
}

/**
 * React attaches its fiber/props keys to host nodes when it hydrates them. Until
 * then a click on the server-rendered button reaches no handler and silently
 * does nothing, so interactive steps wait for this signal instead of sleeping.
 */
async function waitForHydration(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((target) => {
    const element = document.querySelector(target);
    return Boolean(element && Object.keys(element).some((key) => key.startsWith("__react")));
  }, selector);
}

test.describe("T406 soft launch E2E (en-US/USD, checkout Coming soon)", () => {
  test("home -> collection -> PDP -> add to cart -> cart -> checkout Coming soon", async ({
    page,
    baseURL
  }) => {
    const origin = resolveOrigin(baseURL);
    const audit = new NetworkAudit(page);

    await page.goto(HOME_PATH);
    await expect(page).toHaveTitle("Lumora | Home Objects Catalog Preview");
    await expect(page.locator("h1#home-hero-title")).toBeVisible();
    await expect(page.locator("section#featured")).toContainText(SEEDED_PRODUCT_TITLE);
    await expect(page.locator("section#featured")).toContainText(SEEDED_UNIT_PRICE);
    await expect(page.locator("body")).toContainText("en-US catalog");
    await expect(page.locator("body")).toContainText("USD display only");

    await page.locator(`section#categories a[href='${COLLECTION_PATH}']`).click();
    await expect(page).toHaveURL(`${origin}${COLLECTION_PATH}`);
    await expect(page.locator("h1.plp-page-header__title")).toHaveText("Ceramics");
    await expect(page.locator("p.plp-results-summary")).toContainText("2 objects");
    await expect(page.locator(`a.plp-product__link[href='${PRODUCT_PATH}']`)).toBeVisible();

    await page.locator(`a.plp-product__link[href='${PRODUCT_PATH}']`).click();
    await expect(page).toHaveURL(`${origin}${PRODUCT_PATH}`);
    await expect(page.locator("h1.pdp-title")).toHaveText(SEEDED_PRODUCT_TITLE);
    await expect(page.locator("[data-pdp-price]")).toHaveText(SEEDED_UNIT_PRICE);

    const addToCart = page.locator("[data-pdp-add-to-cart]");
    await expect(addToCart).toHaveText("Add to Cart");
    await waitForHydration(page, "[data-pdp-add-to-cart]");
    await addToCart.click();
    await expect(page.locator(".pdp-cart-status[role='status']")).toContainText(
      "Added to your cart."
    );

    const cartButton = page.getByRole("button", { name: "Cart, 1 item" });
    await expect(cartButton).toBeVisible();
    await cartButton.click();
    await page.getByRole("link", { name: "View full cart" }).click();

    await expect(page).toHaveURL(`${origin}${CART_PATH}`);
    await expect(page.locator("h1.cart-title")).toHaveText("Your cart");
    await expect(page.locator("main")).toContainText(SEEDED_VARIANT_TITLE);
    await expect(page.locator("main")).toContainText(SEEDED_VARIANT_SKU);
    await expect(page.locator("main dd[data-cart-subtotal]")).toHaveText(SEEDED_UNIT_PRICE);
    await expect(page.locator("main dd[data-cart-total]")).toHaveText(SEEDED_UNIT_PRICE);
    await expect(page.locator("main")).toContainText(
      "No orders, payments or reservations are created."
    );

    // The cart lives in the launcher's shared in-memory repository: a full reload
    // must still read the same state through SSR + /api/cart.
    await page.reload();
    await expect(page.locator("main dd[data-cart-subtotal]")).toHaveText(SEEDED_UNIT_PRICE);

    await page.locator(`main a[href='${CHECKOUT_PATH}']`).click();
    await expect(page).toHaveURL(`${origin}${CHECKOUT_PATH}`);
    const main = page.locator("main");
    await expect(main.locator("h1")).toHaveText("Coming soon");
    await expect(
      main.locator("form, input, select, textarea, button, [role='button']")
    ).toHaveCount(0);
    await expect(main).not.toContainText(/address|shipping|payment|tax/i);
    expect((await main.innerText()).replace(/\s+/g, " ").trim()).toBe("Coming soon");

    // Whole-run network audit: no order/checkout/payment endpoint, no external host.
    expect(audit.violations(origin)).toEqual([]);
    for (const forbidden of FORBIDDEN_API_PATHS) {
      expect(audit.requestsForPath(forbidden)).toEqual([]);
    }

    // Positive proof that the flow used the real cart API instead of a stub.
    const addRequests = audit.requests.filter(
      (entry) => entry.method === "POST" && entry.url.includes("/api/cart/items")
    );
    expect(addRequests.length).toBeGreaterThan(0);
    expect(audit.paths()).toContain("/api/cart");
  });

  test("checkout page is Coming soon only and issues no order or payment request", async ({
    page,
    baseURL
  }) => {
    const origin = resolveOrigin(baseURL);
    const audit = new NetworkAudit(page);

    await page.goto(CHECKOUT_PATH);
    await expect(page).toHaveTitle("Lumora | Checkout Coming Soon");

    const main = page.locator("main");
    await expect(main.locator("h1")).toHaveText("Coming soon");
    await expect(
      main.locator("form, input, select, textarea, button, [role='button']")
    ).toHaveCount(0);
    await expect(main).not.toContainText(/address|shipping|payment|tax/i);
    expect((await main.innerText()).replace(/\s+/g, " ").trim()).toBe("Coming soon");

    expect(audit.violations(origin)).toEqual([]);
    for (const forbidden of FORBIDDEN_API_PATHS) {
      expect(audit.requestsForPath(forbidden)).toEqual([]);
    }
  });
});
