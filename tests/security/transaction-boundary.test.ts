import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const API_DIR = join(ROOT, "apps/web/src/app/api");

function collect(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? collect(full) : [full];
  });
}

const routeFiles = () =>
  collect(API_DIR).filter((file) => file.replace(/\\/g, "/").endsWith("/route.ts"));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("T405 soft-launch transaction boundary (static)", () => {
  it("has no checkout, order or webhook API routes", () => {
    const routes = routeFiles()
      .map((file) => relative(API_DIR, file).replace(/\\/g, "/"))
      .sort();
    expect(routes).toEqual([
      "cart/items/[variantId]/route.ts",
      "cart/items/route.ts",
      "cart/route.ts",
      "categories/route.ts",
      "products/[slug]/route.ts",
      "products/route.ts"
    ]);
  });

  it("keeps checkout as Coming soon without forms or payment outbound", () => {
    const view = read("apps/web/src/components/checkout-view.tsx");
    expect(view).toContain('t("checkout.comingSoon")');
    expect(read("apps/web/src/messages/en.json")).toContain('"comingSoon": "Coming soon"');
    expect(view).not.toMatch(/<form\b|fetch\(|stripe|paypal/i);
  });

  it("has no live payment key literals or payment provider outbound in web source", () => {
    const files = collect(join(ROOT, "apps/web/src")).filter(
      (file) => !file.includes("__tests__") && /\.(ts|tsx)$/.test(file)
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(
        /sk_live_[A-Za-z0-9]{24,}|rk_live_[A-Za-z0-9]{24,}|whsec_[A-Za-z0-9]{24,}/
      );
      expect(source).not.toMatch(/https?:\/\/(api\.)?(stripe|paypal)\.com/i);
    }
  });

  it("retains zod input validation on every W2 API route", () => {
    const routes = routeFiles();
    expect(routes.length).toBe(6);
    for (const file of routes) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("runRoute");
      expect(
        /parseWithDomainError|rejectForbiddenPriceFields|zod|Schema/.test(source),
        `missing input validation: ${relative(ROOT, file)}`
      ).toBe(true);
    }
  });
});
