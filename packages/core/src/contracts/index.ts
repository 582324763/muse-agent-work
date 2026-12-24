/**
 * @lumora/core/contracts — client-safe public contracts (T005 / ADR §3, §5.7.1).
 * Contains ONLY pure types, zod schemas and error codes.
 * Safe for Client Components; never imports db, integrations, Node built-ins or provider SDKs.
 * Server-only rules/ports live in @lumora/core/server; contract fixtures are isolated at
 * @lumora/core/fixtures (test-only, never re-exported from this client-safe barrel).
 */
export * from "./common.js";
export * from "./errors.js";
export * from "./catalog.js";
export * from "./cart.js";
export * from "./coupon.js";
export * from "./pricing.js";
export * from "./exchange-rate.js";
export * from "./inventory.js";
export * from "./order.js";
export * from "./payment.js";
export * from "./identity.js";
export * from "./endpoints.js";
