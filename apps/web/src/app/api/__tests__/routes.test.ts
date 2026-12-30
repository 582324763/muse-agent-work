import { readdirSync, readFileSync } from "node:fs";
import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiErrorSchema,
  CartSchema,
  CategorySchema,
  httpStatusForErrorCode,
  ProductDetailSchema,
  ProductListItemSchema,
  type ErrorCode
} from "@lumora/core/contracts";
import {
  InMemoryCartRepository,
  InMemoryCatalogRepository,
  getCartRepository,
  getCatalogRepository,
  resetDomainRepositories,
  setCartRepository,
  setCatalogRepository,
  type CatalogProductRecord
} from "@lumora/core/server";
import {
  DbCartRepository,
  registerDbCartRepository,
  type CartDataSource,
  type CartItemRow,
  type CartRow,
  type CartTx
} from "@lumora/db";
import { GET as getProducts } from "../products/route";
import { GET as getProductBySlug } from "../products/[slug]/route";
import { GET as getCategories } from "../categories/route";
import { GET as getCart } from "../cart/route";
import { POST as postCartItem } from "../cart/items/route";
import { PATCH as patchCartItem, DELETE as deleteCartItem } from "../cart/items/[variantId]/route";
import { attachCartCookie, getServices, LUMORA_CART_COOKIE } from "../_lib/runtime";
import { GET as getHealth } from "../../health/route";
import { isSensitiveKey } from "../../../lib/observability/log-schema";

const T0 = "2026-12-01T00:00:00.000Z";
const CATEGORY_ID = "10000000-0000-4000-8000-000000000001";
const PRODUCT_ID = "20000000-0000-4000-8000-000000000001";
const VARIANT_ID = "30000000-0000-4000-8000-000000000001";
const OUT_OF_STOCK_PRODUCT_ID = "20000000-0000-4000-8000-000000000002";
const OUT_OF_STOCK_VARIANT_ID = "30000000-0000-4000-8000-000000000002";
const OTHER_VARIANT_ID = "30000000-0000-4000-8000-000000000009";

const product: CatalogProductRecord = {
  id: PRODUCT_ID,
  slug: "test-candle",
  title: "Test Candle",
  description: "Synthetic test catalog item",
  categoryId: CATEGORY_ID,
  categorySlug: "scents",
  status: "active",
  seoTitle: null,
  seoDescription: null,
  createdAt: T0,
  updatedAt: T0,
  images: [],
  variants: [
    {
      id: VARIANT_ID,
      productId: PRODUCT_ID,
      sku: "LUM-API-001",
      title: "Test Candle 200g",
      options: { size: "200g" },
      priceMinor: 2400,
      currency: "USD",
      stockAvailable: 3,
      active: true,
      createdAt: T0,
      updatedAt: T0
    }
  ]
};

const outOfStockProduct: CatalogProductRecord = {
  id: OUT_OF_STOCK_PRODUCT_ID,
  slug: "empty-diffuser",
  title: "Empty Diffuser",
  description: "Synthetic out-of-stock catalog item",
  categoryId: CATEGORY_ID,
  categorySlug: "scents",
  status: "active",
  seoTitle: null,
  seoDescription: null,
  createdAt: T0,
  updatedAt: T0,
  images: [],
  variants: [
    {
      id: OUT_OF_STOCK_VARIANT_ID,
      productId: OUT_OF_STOCK_PRODUCT_ID,
      sku: "LUM-API-002",
      title: "Empty Diffuser 100ml",
      options: { size: "100ml" },
      priceMinor: 3100,
      currency: "USD",
      stockAvailable: 0,
      active: true,
      createdAt: T0,
      updatedAt: T0
    }
  ]
};

function params<T extends Record<string, string>>(value: T): { params: Promise<T> } {
  return { params: Promise.resolve(value) };
}

function expectApiError(response: Response, code: ErrorCode, field?: string) {
  expect(response.status).toBe(httpStatusForErrorCode(code));
  return response.json().then((body: unknown) => {
    expect(ApiErrorSchema.safeParse(body).success).toBe(true);
    const envelope = body as {
      error: {
        code: string;
        requestId: string;
        fieldErrors?: Record<string, string[]>;
        fieldIssueCodes?: Record<string, string[]>;
      };
    };
    expect(envelope.error.code).toBe(code);
    expect(envelope.error.requestId.length).toBeGreaterThan(0);
    if (field) expect(envelope.error.fieldErrors?.[field]?.length).toBeGreaterThan(0);
    return envelope;
  });
}

function extractCartCookie(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  expect(setCookie).toContain("lumora_cart_token=");
  expect(setCookie).toContain("HttpOnly");
  return setCookie!.split(";")[0]!;
}

type LogRec = Record<string, unknown>;
type StdoutMode = "ok" | "false" | "throw";
const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UTC_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const BASE_KEYS = "timestamp,level,event,request_id,route,http_method,status_code,duration_ms";
const ERROR_KEYS = `${BASE_KEYS},error_code`;
const LOG_ROUTES = [
  "/api/products",
  "/api/products/[slug]",
  "/api/categories",
  "/api/cart",
  "/api/cart/items",
  "/api/cart/items/[variantId]"
];
const SENT = {
  email: "t407.sentinel+leak@example.invalid",
  address: "T407_SENTINEL_ADDRESS_742_EVERGREEN",
  phone: "+1-555-0100-4079",
  cookie: "T407_SENTINEL_CART_TOKEN_9f3a7c2e1b4d5a6f",
  bearer: "T407_SENTINEL_BEARER_7c1e4b8d2e6f",
  csrf: "T407_SENTINEL_CSRF_4b8d2e6f",
  dsn: "https://T407_SENTINEL_DSN_KEY@dsn.invalid/407",
  database: "postgres://t407_sentinel_user:T407_SENTINEL_DB_PASS@db.invalid:5432/lumora",
  query: "T407_SENTINEL_QUERY_9f3a7c2e",
  body: "T407_SENTINEL_BODY_7c1e4b8d",
  requestId: "T407_SENTINEL_X_REQUEST_ID_2e6f",
  error: "T407_SENTINEL_ERROR_MESSAGE_9f3a",
  slug: "t407-sentinel-slug-9f3a",
  variantId: "30000000-0000-4000-8000-0000000000aa"
} as const;
const SENTINELS = Object.values(SENT);
const FORBIDDEN_KEY_MARKERS = [
  '"cookie"',
  '"authorization"',
  '"x-request-id"',
  '"email"',
  '"phone"',
  '"address"',
  '"token"',
  '"csrf"',
  '"dsn"',
  '"database"',
  '"query"',
  '"body"',
  '"message"',
  '"stack"',
  '"url"'
];
type Cap = { out: Buffer[]; err: Buffer[]; con: unknown[][]; mode: StdoutMode; writes: number };
const cap: Cap = { out: [], err: [], con: [], mode: "ok", writes: 0 };
const toBuffer = (chunk: unknown, encoding: unknown): Buffer => {
  if (Buffer.isBuffer(chunk)) return Buffer.from(chunk);
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  const enc = typeof encoding === "string" ? (encoding as BufferEncoding) : "utf8";
  return Buffer.from(typeof chunk === "string" ? chunk : String(chunk), enc);
};
const parseLog = (raw: Buffer): LogRec => {
  expect(raw.length).toBeGreaterThan(0);
  expect(raw.at(-1)).toBe(0x0a);
  expect(raw.subarray(0, -1).some((b) => b === 0x0a || b === 0x0d)).toBe(false);
  const rec = JSON.parse(raw.subarray(0, -1).toString("utf8")) as LogRec;
  expect(Object.keys(rec).join(",")).toBe(rec.error_code === undefined ? BASE_KEYS : ERROR_KEYS);
  expect(LOG_ROUTES).toContain(rec.route);
  expect(rec.http_method).toBe(String(rec.http_method).toUpperCase());
  const status = rec.status_code as number;
  expect([typeof status, status >= 100, status <= 599]).toEqual(["number", true, true]);
  const d = rec.duration_ms as number;
  expect([typeof d, Number.isFinite(d), d >= 0]).toEqual(["number", true, true]);
  expect(rec.timestamp).toMatch(UTC_MS);
  expect(rec.request_id).toMatch(UUID_V4);
  expect(["http.request.completed", "http.request.unhandled"]).toContain(rec.event);
  const level = status < 400 ? "info" : status < 500 ? "warn" : "error";
  expect(rec.level).toBe(rec.event === "http.request.unhandled" ? "error" : level);
  if (rec.event === "http.request.unhandled") {
    expect([rec.status_code, rec.error_code]).toEqual([500, "UNHANDLED_REQUEST"]);
  }
  const text = raw.toString("utf8");
  for (const leak of [...SENTINELS, "test-candle", VARIANT_ID]) expect(text).not.toContain(leak);
  for (const marker of FORBIDDEN_KEY_MARKERS) expect(text).not.toContain(marker);
  for (const [, k] of text.matchAll(/"([^"]+)"\s*:/g)) expect(isSensitiveKey(k!)).toBe(false);
  return rec;
};
const expectOneLog = (
  before: number,
  response: Response,
  want: { route: string; method: string; event?: string; errorCode?: string }
): LogRec => {
  const lines = cap.out.slice(before);
  expect(lines).toHaveLength(1);
  const rec = parseLog(lines[0]!);
  expect(rec.event).toBe(want.event ?? "http.request.completed");
  expect(rec.route).toBe(want.route);
  expect(rec.http_method).toBe(want.method);
  expect(rec.status_code).toBe(response.status);
  expect(rec.error_code).toBe(want.errorCode);
  const level = response.status < 400 ? "info" : response.status < 500 ? "warn" : "error";
  expect(rec.level).toBe(want.event === "http.request.unhandled" ? "error" : level);
  return rec;
};
const sHeaders = (extra: Record<string, string> = {}): Record<string, string> => ({
  authorization: `Bearer ${SENT.bearer}`,
  "x-csrf-token": SENT.csrf,
  "x-request-id": SENT.requestId,
  "x-contact-email": SENT.email,
  "x-shipping-address": SENT.address,
  "x-contact-phone": SENT.phone,
  "x-dsn": SENT.dsn,
  "x-database-url": SENT.database,
  ...extra
});
const cHeaders = (): Record<string, string> =>
  sHeaders({ cookie: `${LUMORA_CART_COOKIE}=${SENT.cookie}` });
const jHeaders = (withCookie = false): Record<string, string> =>
  sHeaders({
    "content-type": "application/json",
    ...(withCookie ? { cookie: `${LUMORA_CART_COOKIE}=${SENT.cookie}` } : {})
  });
const boomError = (): Error => new Error(`boom ${SENT.error} ${SENT.dsn} ${SENT.database}`);
const seedCart = async (quantity = 1): Promise<void> => {
  const before = cap.out.length;
  const res = await postCartItem(
    new Request("http://localhost/api/cart/items", {
      method: "POST",
      headers: jHeaders(true),
      body: JSON.stringify({ variantId: VARIANT_ID, quantity })
    })
  );
  expect(res.status).toBe(200);
  expectOneLog(before, res, { route: "/api/cart/items", method: "POST" });
};
beforeEach(() => {
  Object.assign(cap, { out: [], err: [], con: [], mode: "ok", writes: 0 });
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown, encoding?: unknown) => {
    cap.writes += 1;
    if (cap.mode === "throw") throw new Error("stdout write failed");
    cap.out.push(toBuffer(chunk, encoding));
    return cap.mode !== "false";
  }) as never);
  vi.spyOn(process.stderr, "write").mockImplementation(((chunk: unknown, encoding?: unknown) => {
    cap.err.push(toBuffer(chunk, encoding));
    return true;
  }) as never);
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      cap.con.push(args);
    });
  }
});
afterEach(() => {
  expect(cap.err).toEqual([]);
  expect(cap.con).toEqual([]);
  for (const raw of cap.out) parseLog(raw);
  const all = Buffer.concat(cap.out).toString("utf8");
  for (const leak of [...SENTINELS, "test-candle", VARIANT_ID]) expect(all).not.toContain(leak);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const LOG_CHAIN = [
  "../_lib/http.ts",
  "../_lib/request-logging.ts",
  "../../../lib/observability/log-emitter.ts",
  "../../../lib/observability/log-schema.ts",
  "../../../lib/observability/validate-log-event.ts",
  "../../../lib/observability/stdout-log-sink.ts"
];
const ALLOWED_IMPORTS = new Set([
  "next/server",
  "@lumora/core/contracts",
  "@lumora/core/server",
  "node:crypto",
  "node:perf_hooks",
  "./log-schema",
  "./stdout-log-sink",
  "./validate-log-event",
  "./request-logging",
  "../../../lib/observability/log-schema",
  "../../../lib/observability/log-emitter"
]);
const IMPORT_RE = /\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g;
const EGRESS_PATTERNS = [
  /https?:\/\/|wss?:\/\//,
  /(?:postgres|postgresql|mysql|mongo|redis|amqp|grpc):\/\//,
  /\b(?:require|import)\s*\(/,
  /\bfetch\s*\(|new\s+WebSocket|XMLHttpRequest|process\.env/,
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|xox[baprs]-[A-Za-z0-9-]+/,
  /@sentry\/|\b(?:axios|ky|got|superagent|node-fetch|undici|winston|pino|bunyan)\b/,
  /\b(?:log4js|datadog|newrelic)\b/
];
const egressViolations = (src: string): string[] => [
  ...[...src.matchAll(IMPORT_RE)].map((m) => m[1]!).filter((s) => !ALLOWED_IMPORTS.has(s)),
  ...EGRESS_PATTERNS.flatMap((re) => src.match(re) ?? [])
];

beforeEach(() => {
  resetDomainRepositories();
  setCatalogRepository(
    new InMemoryCatalogRepository(
      [product, outOfStockProduct],
      [
        {
          id: CATEGORY_ID,
          slug: "scents",
          name: "Home Scents",
          sortOrder: 1,
          createdAt: T0,
          updatedAt: T0
        }
      ]
    )
  );
  setCartRepository(new InMemoryCartRepository());
});

describe("W2 API catalog routes", () => {
  it("GET /api/products validates query and returns contract-compliant list", async () => {
    const response = await getProducts(
      new Request(
        "http://localhost/api/products?category=scents&q=candle&page=1&pageSize=10&sort=price_asc"
      )
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { items: unknown[]; total: number } };
    expect(body.data.total).toBe(1);
    expect(ProductListItemSchema.safeParse(body.data.items[0]).success).toBe(true);

    await expectApiError(
      await getProducts(new Request("http://localhost/api/products?page=0")),
      "VALIDATION_ERROR",
      "page"
    );
    await expectApiError(
      await getProducts(new Request("http://localhost/api/products?displayCurrency=EUR")),
      "VALIDATION_ERROR",
      "displayCurrency"
    );
    await expectApiError(
      await getProducts(new Request("http://localhost/api/products?unexpected=1")),
      "VALIDATION_ERROR",
      "unexpected"
    );
  });

  it("GET /api/products inStockOnly=true/false returns 200 with correct filtering", async () => {
    const inStock = await getProducts(
      new Request("http://localhost/api/products?inStockOnly=true")
    );
    expect(inStock.status).toBe(200);
    const inStockBody = (await inStock.json()) as {
      data: { items: unknown[]; total: number; page: number; pageSize: number };
    };
    expect(inStockBody.data.total).toBe(1);
    expect(inStockBody.data.items).toHaveLength(1);
    expect(ProductListItemSchema.safeParse(inStockBody.data.items[0]).success).toBe(true);
    expect((inStockBody.data.items[0] as { slug: string }).slug).toBe("test-candle");

    const all = await getProducts(new Request("http://localhost/api/products?inStockOnly=false"));
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as {
      data: { items: { slug: string }[]; total: number };
    };
    expect(allBody.data.total).toBe(2);
    expect(allBody.data.items.map((item) => item.slug)).toEqual(["test-candle", "empty-diffuser"]);
    for (const item of allBody.data.items) {
      expect(ProductListItemSchema.safeParse(item).success).toBe(true);
    }

    const invalid = await getProducts(new Request("http://localhost/api/products?inStockOnly=yes"));
    await expectApiError(invalid, "VALIDATION_ERROR", "inStockOnly");
  });

  it("GET /api/products/[slug] and /api/categories handle success and errors", async () => {
    const detail = await getProductBySlug(
      new Request("http://localhost/api/products/test-candle"),
      params({ slug: "test-candle" })
    );
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as { data: unknown };
    expect(ProductDetailSchema.safeParse(detailBody.data).success).toBe(true);

    const missing = await getProductBySlug(
      new Request("http://localhost/api/products/unknown-item"),
      params({ slug: "unknown-item" })
    );
    await expectApiError(missing, "NOT_FOUND");

    const invalid = await getProductBySlug(
      new Request("http://localhost/api/products/BAD_SLUG"),
      params({ slug: "BAD_SLUG" })
    );
    await expectApiError(invalid, "VALIDATION_ERROR", "slug");

    const categories = await getCategories(new Request("http://localhost/api/categories"));
    expect(categories.status).toBe(200);
    const categoriesBody = (await categories.json()) as { data: unknown[] };
    expect(categoriesBody.data).toHaveLength(1);
    expect(CategorySchema.safeParse(categoriesBody.data[0]).success).toBe(true);
    await expectApiError(
      await getCategories(new Request("http://localhost/api/categories?extra=1")),
      "VALIDATION_ERROR",
      "extra"
    );
  });

  it("rejects non-USD displayCurrency on product detail and cart reads", async () => {
    const detail = await getProductBySlug(
      new Request("http://localhost/api/products/test-candle?displayCurrency=EUR"),
      params({ slug: "test-candle" })
    );
    await expectApiError(detail, "VALIDATION_ERROR", "displayCurrency");

    const added = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1 })
      })
    );
    const headers = { cookie: extractCartCookie(added) };

    const cartEur = await getCart(
      new Request("http://localhost/api/cart?displayCurrency=EUR", { headers })
    );
    await expectApiError(cartEur, "VALIDATION_ERROR", "displayCurrency");

    const cartGbp = await getCart(
      new Request("http://localhost/api/cart?displayCurrency=GBP", { headers })
    );
    await expectApiError(cartGbp, "VALIDATION_ERROR", "displayCurrency");

    const cartUsd = await getCart(
      new Request("http://localhost/api/cart?displayCurrency=USD", { headers })
    );
    expect(cartUsd.status).toBe(200);
    expect(CartSchema.safeParse((await cartUsd.json()).data).success).toBe(true);
  });
});

describe("W2 API cart routes", () => {
  it("supports add -> get -> patch -> delete with server-side recomputation", async () => {
    const added = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 2 })
      })
    );
    expect(added.status).toBe(200);
    const cookie = extractCartCookie(added);
    const addedBody = (await added.json()) as {
      data: { quote: { subtotal: { amountMinor: number } } };
    };
    expect(addedBody.data.quote.subtotal.amountMinor).toBe(4800);
    expect(CartSchema.safeParse(addedBody.data).success).toBe(true);

    const headers = { cookie };
    const fetched = await getCart(new Request("http://localhost/api/cart", { headers }));
    expect(fetched.status).toBe(200);
    expect(CartSchema.safeParse((await fetched.json()).data).success).toBe(true);

    const patched = await patchCartItem(
      new Request(`http://localhost/api/cart/items/${VARIANT_ID}`, {
        method: "PATCH",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ quantity: 3 })
      }),
      params({ variantId: VARIANT_ID })
    );
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.quote.subtotal.amountMinor).toBe(7200);

    const removed = await deleteCartItem(
      new Request(`http://localhost/api/cart/items/${VARIANT_ID}`, { method: "DELETE", headers }),
      params({ variantId: VARIANT_ID })
    );
    expect(removed.status).toBe(200);
    expect((await removed.json()).data.items).toEqual([]);
  });

  it("returns unified ApiError for auth, validation and domain rejections", async () => {
    await expectApiError(
      await getCart(new Request("http://localhost/api/cart")),
      "UNAUTHENTICATED"
    );

    const badJson = await postCartItem(
      new Request("http://localhost/api/cart/items", { method: "POST", body: "{broken" })
    );
    await expectApiError(badJson, "BAD_REQUEST");

    const priceField = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1, unitPrice: 1 })
      })
    );
    await expectApiError(priceField, "VALIDATION_ERROR", "body");

    const badQuantity = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 0 })
      })
    );
    await expectApiError(badQuantity, "VALIDATION_ERROR", "quantity");

    const missingVariant = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: "unknown-variant", quantity: 1 })
      })
    );
    await expectApiError(missingVariant, "VARIANT_NOT_FOUND", "variantId");

    const added = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 2 })
      })
    );
    const headers = { cookie: extractCartCookie(added) };
    const overStock = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 2 })
      })
    );
    await expectApiError(overStock, "INSUFFICIENT_STOCK", "quantity");
  });

  it("maps every unknown query or body key to its own field", async () => {
    await expectApiError(
      await getProducts(new Request("http://localhost/api/products?unexpected=1&anotherUnknown=2")),
      "VALIDATION_ERROR",
      "unexpected"
    );
    const multiple = await getProducts(
      new Request("http://localhost/api/products?unexpected=1&anotherUnknown=2")
    );
    const body = (await multiple.json()) as {
      error: { fieldErrors?: Record<string, string[]>; fieldIssueCodes?: Record<string, string[]> };
    };
    expect(Object.keys(body.error.fieldErrors ?? {}).sort()).toEqual([
      "anotherUnknown",
      "unexpected"
    ]);
    expect(Object.keys(body.error.fieldIssueCodes ?? {}).sort()).toEqual([
      "anotherUnknown",
      "unexpected"
    ]);

    const unknownBodyKey = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1, surprise: true })
      })
    );
    await expectApiError(unknownBodyKey, "VALIDATION_ERROR", "surprise");
  });

  it("returns 422 field errors for prototype-named unknown query and body keys", async () => {
    const queryResponse = await getProducts(
      new Request(
        "http://localhost/api/products?__proto__=polluted&toString=not-a-function&hasOwnProperty=not-a-function"
      )
    );
    expect(queryResponse.status).toBe(422);
    const queryError = await expectApiError(queryResponse, "VALIDATION_ERROR", "__proto__");
    for (const key of ["__proto__", "toString", "hasOwnProperty"]) {
      expect(Object.hasOwn(queryError.error.fieldErrors ?? {}, key)).toBe(true);
      expect(Object.hasOwn(queryError.error.fieldIssueCodes ?? {}, key)).toBe(true);
      expect(queryError.error.fieldErrors?.[key]?.length).toBeGreaterThan(0);
      expect(queryError.error.fieldIssueCodes?.[key]).toEqual(["VALIDATION_ERROR"]);
    }

    const bodyResponse = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1, constructor: "not-a-function" })
      })
    );
    expect(bodyResponse.status).toBe(422);
    const bodyError = await expectApiError(bodyResponse, "VALIDATION_ERROR", "constructor");
    expect(Object.hasOwn(bodyError.error.fieldErrors ?? {}, "constructor")).toBe(true);
    expect(Object.hasOwn(bodyError.error.fieldIssueCodes ?? {}, "constructor")).toBe(true);
    expect(bodyError.error.fieldErrors?.["constructor"]?.length).toBeGreaterThan(0);
    expect(bodyError.error.fieldIssueCodes?.["constructor"]).toEqual(["VALIDATION_ERROR"]);
  });

  it("handles invalid, unknown and expired cart tokens", async () => {
    const invalidGet = await getCart(
      new Request("http://localhost/api/cart", {
        headers: { cookie: `${LUMORA_CART_COOKIE}=short` }
      })
    );
    await expectApiError(invalidGet, "UNAUTHENTICATED");

    const malformedGet = await getCart(
      new Request("http://localhost/api/cart", {
        headers: { cookie: `${LUMORA_CART_COOKIE}=not a valid token!` }
      })
    );
    await expectApiError(malformedGet, "UNAUTHENTICATED");

    const invalidPatch = await patchCartItem(
      new Request(`http://localhost/api/cart/items/${VARIANT_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: `${LUMORA_CART_COOKIE}=short` },
        body: JSON.stringify({ quantity: 1 })
      }),
      params({ variantId: VARIANT_ID })
    );
    await expectApiError(invalidPatch, "UNAUTHENTICATED");

    const invalidDelete = await deleteCartItem(
      new Request(`http://localhost/api/cart/items/${VARIANT_ID}`, {
        method: "DELETE",
        headers: { cookie: `${LUMORA_CART_COOKIE}=short` }
      }),
      params({ variantId: VARIANT_ID })
    );
    await expectApiError(invalidDelete, "UNAUTHENTICATED");

    const unknownToken = "u".repeat(32);
    const unknown = await getCart(
      new Request("http://localhost/api/cart", {
        headers: { cookie: `${LUMORA_CART_COOKIE}=${unknownToken}` }
      })
    );
    expect(unknown.status).toBe(200);
    const unknownBody = (await unknown.json()) as { data: { items: unknown[]; quote: unknown } };
    expect(unknownBody.data.items).toEqual([]);
    expect(CartSchema.safeParse(unknownBody.data).success).toBe(true);

    const minted = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `${LUMORA_CART_COOKIE}=short` },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1 })
      })
    );
    expect(minted.status).toBe(200);
    const mintedCookie = extractCartCookie(minted);
    expect(mintedCookie).not.toBe(`${LUMORA_CART_COOKIE}=short`);

    let clock = new Date("2026-12-25T00:00:00.000Z");
    setCartRepository(new InMemoryCartRepository(() => clock));
    const added = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1 })
      })
    );
    const cookie = extractCartCookie(added);
    clock = new Date(clock.getTime() + 86_400_001);
    const expired = await getCart(
      new Request("http://localhost/api/cart", { headers: { cookie } })
    );
    expect(expired.status).toBe(200);
    const expiredBody = (await expired.json()) as { data: { items: unknown[] } };
    expect(expiredBody.data.items).toEqual([]);
  });

  it("covers PATCH/DELETE validation, auth, missing-item and stock error matrix", async () => {
    const added = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1 })
      })
    );
    const headers = { cookie: extractCartCookie(added) };
    const patch = (
      body: string,
      variantId = VARIANT_ID,
      requestHeaders: Record<string, string> = headers
    ) =>
      patchCartItem(
        new Request(`http://localhost/api/cart/items/${variantId}`, {
          method: "PATCH",
          headers: { ...requestHeaders, "content-type": "application/json" },
          body
        }),
        params({ variantId })
      );
    const remove = (variantId: string, requestHeaders: Record<string, string> = headers) =>
      deleteCartItem(
        new Request(`http://localhost/api/cart/items/${variantId}`, {
          method: "DELETE",
          headers: requestHeaders
        }),
        params({ variantId })
      );
    const tooLongId = "x".repeat(65);

    await expectApiError(
      await patch(JSON.stringify({ quantity: 1 }), VARIANT_ID, {}),
      "UNAUTHENTICATED"
    );
    await expectApiError(await patch("{broken"), "BAD_REQUEST");
    await expectApiError(
      await patch(JSON.stringify({ quantity: 1, unitPrice: 1 })),
      "VALIDATION_ERROR",
      "body"
    );
    await expectApiError(
      await patch(JSON.stringify({ quantity: 1, extra: true })),
      "VALIDATION_ERROR",
      "extra"
    );
    await expectApiError(
      await patch(JSON.stringify({ quantity: 0 })),
      "VALIDATION_ERROR",
      "quantity"
    );
    await expectApiError(
      await patch(JSON.stringify({ quantity: 100 })),
      "VALIDATION_ERROR",
      "quantity"
    );
    await expectApiError(
      await patch(JSON.stringify({ quantity: 1 }), tooLongId),
      "VALIDATION_ERROR",
      "variantId"
    );
    await expectApiError(
      await patch(JSON.stringify({ quantity: 1 }), OTHER_VARIANT_ID),
      "CART_ITEM_NOT_FOUND"
    );
    await expectApiError(
      await patch(JSON.stringify({ quantity: 4 })),
      "INSUFFICIENT_STOCK",
      "quantity"
    );

    await expectApiError(await remove(VARIANT_ID, {}), "UNAUTHENTICATED");
    await expectApiError(await remove(tooLongId), "VALIDATION_ERROR", "variantId");
    await expectApiError(await remove(OTHER_VARIANT_ID), "CART_ITEM_NOT_FOUND");
    const removed = await remove(VARIANT_ID);
    expect(removed.status).toBe(200);
    expect((await removed.json()).data.items).toEqual([]);
    await expectApiError(await remove(VARIANT_ID), "CART_ITEM_NOT_FOUND");
  });

  it("sets hardened cart cookie attributes and marks Secure only in production", async () => {
    const added = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 1 })
      })
    );
    const setCookie = added.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${LUMORA_CART_COOKIE}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\//i);
    expect(setCookie).toMatch(/Max-Age=86400/i);
    expect(setCookie).not.toMatch(/;\s*Secure/i);

    vi.stubEnv("NODE_ENV", "production");
    try {
      const response = attachCartCookie(new NextResponse(null), "a".repeat(32));
      expect(response.headers.get("set-cookie") ?? "").toMatch(/;\s*Secure/i);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

/** Transactional carts/cart_items simulator for route-level DB assembly tests. */
class RouteCartDataSource implements CartDataSource {
  readonly carts = new Map<string, CartRow>();
  readonly items = new Map<string, CartItemRow[]>();
  private readonly locks = new Map<string, Promise<void>>();
  private now = new Date(T0);
  private sequence = 0;

  setNow(date: Date): void {
    this.now = date;
  }

  private cloneRow(row: CartRow): CartRow {
    return {
      ...row,
      expiresAt: new Date(row.expiresAt),
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt)
    };
  }

  private async acquireRowLock(tokenHash: string): Promise<() => void> {
    const previous = this.locks.get(tokenHash) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(tokenHash, current);
    await previous;
    return () => {
      release();
      if (this.locks.get(tokenHash) === current) this.locks.delete(tokenHash);
    };
  }

  async withTransaction<T>(work: (tx: CartTx) => Promise<T>): Promise<T> {
    const stagedCarts = new Map<string, CartRow>();
    const stagedItems = new Map<string, CartItemRow[]>();
    const deletedCartIds = new Set<string>();
    let releaseLock: (() => void) | undefined;
    let lockedHash: string | undefined;

    const findCartById = (cartId: string): CartRow | undefined => {
      for (const row of stagedCarts.values()) if (row.id === cartId) return this.cloneRow(row);
      for (const row of this.carts.values()) if (row.id === cartId) return this.cloneRow(row);
      return undefined;
    };

    const tx: CartTx = {
      lockCart: async (tokenHash) => {
        if (lockedHash !== tokenHash) {
          releaseLock = await this.acquireRowLock(tokenHash);
          lockedHash = tokenHash;
        }
        const staged = stagedCarts.get(tokenHash);
        if (staged) return this.cloneRow(staged);
        const committed = this.carts.get(tokenHash);
        return committed ? this.cloneRow(committed) : null;
      },
      insertCartIfAbsent: async (tokenHash, createdAt, expiresAt) => {
        if (lockedHash !== tokenHash) {
          releaseLock = await this.acquireRowLock(tokenHash);
          lockedHash = tokenHash;
        }
        if (this.carts.has(tokenHash)) return null;
        this.sequence += 1;
        const row: CartRow = {
          id: `db-cart-${String(this.sequence).padStart(8, "0")}`,
          tokenHash,
          couponCode: null,
          expiresAt: new Date(expiresAt),
          createdAt: new Date(createdAt),
          updatedAt: new Date(createdAt)
        };
        stagedCarts.set(tokenHash, row);
        return this.cloneRow(row);
      },
      listItems: async (cartId) => {
        const rows = stagedItems.get(cartId) ?? this.items.get(cartId) ?? [];
        return rows.map((row) => ({ ...row }));
      },
      deleteItems: async (cartId) => {
        stagedItems.set(cartId, []);
      },
      insertItems: async (cartId, rows) => {
        const current = stagedItems.get(cartId) ?? this.items.get(cartId) ?? [];
        stagedItems.set(cartId, [
          ...current.map((row) => ({ ...row })),
          ...rows.map((row) => ({ cartId, variantId: row.variantId, quantity: row.quantity }))
        ]);
      },
      updateCart: async (cartId, values) => {
        const found = findCartById(cartId);
        if (!found) throw new Error("Cart row disappeared while locked.");
        const updated: CartRow = {
          ...found,
          expiresAt: new Date(values.expiresAt),
          updatedAt: new Date(values.updatedAt)
        };
        stagedCarts.set(found.tokenHash, updated);
        return this.cloneRow(updated);
      },
      deleteCart: async (cartId) => {
        const found = findCartById(cartId);
        if (!found) return;
        stagedCarts.delete(found.tokenHash);
        deletedCartIds.add(cartId);
      }
    };

    try {
      const result = await work(tx);
      for (const cartId of deletedCartIds) {
        for (const [tokenHash, row] of this.carts) {
          if (row.id === cartId) this.carts.delete(tokenHash);
        }
      }
      for (const [tokenHash, row] of stagedCarts) {
        this.carts.set(tokenHash, this.cloneRow(row));
      }
      for (const [cartId, rows] of stagedItems) {
        this.items.set(
          cartId,
          rows.map((row) => ({ ...row }))
        );
      }
      releaseLock?.();
      return result;
    } catch (error) {
      releaseLock?.();
      throw error;
    }
  }
}

describe("W2 API DB cart assembly", () => {
  it("uses DbCartRepository in getServices().cart after registration", () => {
    registerDbCartRepository();
    expect(getCartRepository()).toBeInstanceOf(DbCartRepository);
    expect((getServices().cart as unknown as { store: unknown }).store).toBeInstanceOf(
      DbCartRepository
    );
  });

  it("persists cart mutations across requests and repository instances without a DELETE /api/cart route", async () => {
    const source = new RouteCartDataSource();
    setCartRepository(new DbCartRepository(source));

    const added = await postCartItem(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ variantId: VARIANT_ID, quantity: 2 })
      })
    );
    expect(added.status).toBe(200);
    const cookie = extractCartCookie(added);
    const addedBody = (await added.json()) as {
      data: { id: string; items: { quantity: number }[] };
    };
    expect(addedBody.data.items[0]?.quantity).toBe(2);
    expect(source.carts.size).toBe(1);

    // Simulate refreshing a new service instance backed by the same database.
    setCartRepository(new DbCartRepository(source));
    const fetched = await getCart(
      new Request("http://localhost/api/cart", { headers: { cookie } })
    );
    expect(fetched.status).toBe(200);
    const fetchedBody = (await fetched.json()) as { data: { id: string; items: unknown[] } };
    expect(fetchedBody.data.id).toBe(addedBody.data.id);
    expect(fetchedBody.data.items).toHaveLength(1);

    const patched = await patchCartItem(
      new Request(`http://localhost/api/cart/items/${VARIANT_ID}`, {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ quantity: 3 })
      }),
      params({ variantId: VARIANT_ID })
    );
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.quote.subtotal.amountMinor).toBe(7200);

    const removed = await deleteCartItem(
      new Request(`http://localhost/api/cart/items/${VARIANT_ID}`, {
        method: "DELETE",
        headers: { cookie }
      }),
      params({ variantId: VARIANT_ID })
    );
    expect(removed.status).toBe(200);
    expect((await removed.json()).data.items).toEqual([]);
    expect([...source.items.values()].flat()).toEqual([]);
    expect(readdirSync(new URL("../cart/", import.meta.url)).sort()).toEqual(["items", "route.ts"]);
  });
});

describe("API boundary", () => {
  it("exposes only catalog and cart route directories", () => {
    const entries = readdirSync(new URL("../", import.meta.url)).sort();
    expect(entries).toEqual(["__tests__", "_lib", "cart", "categories", "products"]);
  });
});

describe("T407 API structured request log acceptance matrix", () => {
  type Exp = { status: number; code?: ErrorCode; field?: string; ev?: string; setup?: () => void };
  const r = (
    path: string,
    headers: Record<string, string> = sHeaders(),
    init?: RequestInit
  ): Request => new Request(`http://localhost${path}`, { headers, ...init });
  const v = (field: string): Exp => ({ status: 422, code: "VALIDATION_ERROR", field });
  const unauth: Exp = { status: 401, code: "UNAUTHENTICATED" };
  const check = async (run: () => Promise<Response>, route: string, method: string, c: Exp) => {
    c.setup?.();
    const before = cap.out.length;
    const res = await run();
    expect(res.status).toBe(c.status);
    if (c.code) {
      const env = await expectApiError(res, c.code, c.field);
      expect(JSON.stringify(env)).not.toContain(SENT.error);
      if (c.ev !== "http.request.unhandled") expect(env.error.requestId).toBe(SENT.requestId);
    }
    const unhandledEvent = c.ev === "http.request.unhandled";
    expectOneLog(before, res, {
      route,
      method,
      ...(c.ev ? { event: c.ev } : {}),
      ...(c.code ? { errorCode: unhandledEvent ? "UNHANDLED_REQUEST" : c.code } : {})
    });
  };
  const forRoute = (route: string, method: string) => (run: () => Promise<Response>, exp: Exp) =>
    check(run, route, method, exp);
  const repoOf = (repo: "catalog" | "cart") =>
    repo === "catalog" ? getCatalogRepository() : getCartRepository();
  const unhandled = (repo: "catalog" | "cart", method: string): Exp => ({
    status: 500,
    code: "INTERNAL_ERROR",
    ev: "http.request.unhandled",
    setup: () => {
      const target = repoOf(repo) as unknown as Record<string, () => Promise<unknown>>;
      vi.spyOn(target, method).mockRejectedValue(boomError());
    }
  });
  const snap = async (res: Response) => {
    const body = Buffer.from(await res.arrayBuffer());
    const headers = [...res.headers.entries()].map(([k, v]) => `${k}:${v}`).sort();
    return {
      status: res.status,
      text: body.toString("utf8"),
      raw: JSON.stringify([res.status, Array.from(body), headers])
    };
  };
  const req =
    (fn: (request: Request) => Promise<Response>) =>
    (path: string, headers = sHeaders()) =>
      fn(r(path, headers));
  const prods = req(getProducts);
  const cats = req(getCategories);
  const cartGet = (path = "/api/cart", headers = sHeaders()) => getCart(r(path, headers));

  it("covers GET /api/products", async () => {
    const c = forRoute("/api/products", "GET");
    const q = `/api/products?q=${SENT.query}`;
    await c(() => prods(q, cHeaders()), { status: 200 });
    await c(() => prods(`/api/products?page=0&probe=${SENT.query}`), v("page"));
    await c(() => prods(q), unhandled("catalog", "listActiveProducts"));
  });

  it("covers GET /api/products/[slug]", async () => {
    const c = forRoute("/api/products/[slug]", "GET");
    const bySlug = (path: string, slug = "test-candle") =>
      getProductBySlug(r(path, sHeaders()), params({ slug }));
    const sent = `/api/products/${SENT.slug}`;
    await c(() => bySlug("/api/products/test-candle?displayCurrency=USD"), { status: 200 });
    await c(() => bySlug(`${sent}?displayCurrency=EUR`, SENT.slug), v("displayCurrency"));
    await c(() => bySlug(sent, SENT.slug), unhandled("catalog", "getActiveProductBySlug"));
  });

  it("covers GET /api/categories", async () => {
    const c = forRoute("/api/categories", "GET");
    await c(() => cats("/api/categories"), { status: 200 });
    await c(() => cats(`/api/categories?unexpected=1&probe=${SENT.query}`), v("unexpected"));
    await c(() => cats("/api/categories"), unhandled("catalog", "listCategories"));
  });

  it("covers GET /api/cart", async () => {
    const c = forRoute("/api/cart", "GET");
    await seedCart(1);
    await c(() => cartGet("/api/cart?displayCurrency=USD", cHeaders()), { status: 200 });
    await c(() => cartGet(), unauth);
    await c(() => cartGet("/api/cart", cHeaders()), unhandled("cart", "getOrCreate"));
  });

  it("covers POST /api/cart/items", async () => {
    const c = forRoute("/api/cart/items", "POST");
    const post = (body: string, headers = jHeaders()) =>
      postCartItem(r("/api/cart/items", headers, { method: "POST", body }));
    const reqBody = (quantity: number) => JSON.stringify({ variantId: VARIANT_ID, quantity });
    await c(() => post(reqBody(1), jHeaders(true)), { status: 200 });
    await c(() => post(`{broken ${SENT.body}`), { status: 400, code: "BAD_REQUEST" });
    await c(() => post(reqBody(0)), v("quantity"));
    await c(() => post(reqBody(1), jHeaders(true)), unhandled("cart", "withCartTransaction"));
  });

  it("covers PATCH /api/cart/items/[variantId]", async () => {
    const c = forRoute("/api/cart/items/[variantId]", "PATCH");
    const patch = (variantId: string, body: string, withCookie = true) =>
      patchCartItem(
        r(`/api/cart/items/${variantId}`, jHeaders(withCookie), { method: "PATCH", body }),
        params({ variantId })
      );
    await seedCart(1);
    const qty = (quantity: number) => JSON.stringify({ quantity });
    await c(() => patch(VARIANT_ID, qty(2)), { status: 200 });
    await c(() => patch(SENT.variantId, qty(1), false), unauth);
    await c(() => patch(VARIANT_ID, qty(0)), v("quantity"));
    await c(() => patch(SENT.variantId, qty(1)), unhandled("cart", "withCartTransaction"));
  });

  it("covers DELETE /api/cart/items/[variantId]", async () => {
    const c = forRoute("/api/cart/items/[variantId]", "DELETE");
    const remove = (variantId: string, headers = cHeaders()) =>
      deleteCartItem(
        r(`/api/cart/items/${variantId}`, headers, { method: "DELETE" }),
        params({ variantId })
      );
    await seedCart(1);
    await c(() => remove(VARIANT_ID), { status: 200 });
    await c(() => remove(SENT.variantId, sHeaders()), unauth);
    await c(() => remove(SENT.variantId), unhandled("cart", "withCartTransaction"));
  });

  it("keeps success and fixed-request-id errors byte-identical across stdout modes", async () => {
    const snaps: string[] = [];
    const headers = { "x-request-id": "fixed-resp-id-407" };
    for (const mode of ["ok", "false", "throw"] as const) {
      cap.mode = mode;
      const [before, tries] = [cap.out.length, cap.writes];
      const ok = await snap(await prods("/api/products?displayCurrency=USD", headers));
      const err = await snap(await prods("/api/products?page=0", headers));
      snaps.push(ok.raw, err.raw);
      expect([ok.status, err.status, JSON.parse(err.text).error.requestId]).toEqual([
        200,
        422,
        "fixed-resp-id-407"
      ]);
      const used = [cap.out.length - before, cap.writes - tries];
      expect(used).toEqual([mode === "throw" ? 0 : 2, 2]);
    }
    expect(snaps.slice(2)).toEqual([...snaps.slice(0, 2), ...snaps.slice(0, 2)]);
  });

  it("keeps GET /health silent and canonical even when stdout throws", async () => {
    cap.mode = "throw";
    for (let i = 0; i < 2; i += 1) {
      const res = await getHealth();
      expect([res.status, await res.text(), [...res.headers.keys()].sort()]).toEqual([
        200,
        '{"status":"ok"}',
        ["cache-control", "content-type"]
      ]);
    }
    expect([cap.out.length, cap.err.length, cap.con.length, cap.writes]).toEqual([0, 0, 0, 0]);
  });

  it("makes zero outbound calls and imports no network module in the logging chain", async () => {
    const forbidden = vi.fn(() => {
      throw new Error("network forbidden");
    });
    vi.stubGlobal("fetch", forbidden);
    vi.stubGlobal("WebSocket", forbidden);
    vi.stubGlobal("XMLHttpRequest", forbidden);
    const before = cap.out.length;
    const ok = await prods("/api/products?q=candle", sHeaders());
    const bad = await cats("/api/categories?unexpected=1", sHeaders());
    vi.spyOn(getCatalogRepository(), "listCategories").mockRejectedValue(boomError());
    const boom = await cats("/api/categories", sHeaders());
    expect([ok.status, bad.status, boom.status, cap.out.length - before]).toEqual([
      200, 422, 500, 3
    ]);
    expect(forbidden).not.toHaveBeenCalled();
    for (const file of LOG_CHAIN) {
      expect(egressViolations(readFileSync(new URL(file, import.meta.url), "utf8"))).toEqual([]);
    }
    const canaries = [
      'import "node:http"',
      'require("axios")',
      '"https://x.co"',
      '"sk_live_abcd1234"'
    ];
    for (const sample of canaries) expect(egressViolations(sample).length).toBeGreaterThan(0);
  });

  it("detects forbidden key markers and compound sensitive keys", () => {
    const bad = JSON.stringify({ "x-csrf-token": 1, cart_token: 2, cookie: 3 });
    const keys = [...bad.matchAll(/"([^"]+)"\s*:/g)].map(([, k]) => k!);
    expect(keys.filter(isSensitiveKey)).toHaveLength(3);
    expect(FORBIDDEN_KEY_MARKERS.filter((m) => bad.includes(m))).toEqual(['"cookie"']);
  });
});
