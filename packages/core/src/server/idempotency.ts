import { IDEMPOTENCY_LEASE_SECONDS, IDEMPOTENCY_TTL_SECONDS } from "../contracts/common.js";
import {
  IdempotencyKeySchema,
  type IdempotencyRecord,
  type IdempotencyRequirement,
  type IdempotencyScopeType
} from "../contracts/identity.js";
import { ContractRuleError } from "./rounding.js";

/**
 * Idempotency-Key contract (ADR §5.6.3, §5.7.5).
 * Header is exact "Idempotency-Key" (case-insensitive on the wire), required for
 * POST /api/checkout/session, POST /api/admin/orders/[id]/ship and reconciliation resolve.
 */

export type IdempotencyAction =
  | { action: "execute" }
  | { action: "replay"; record: IdempotencyRecord }
  | { action: "conflict" }
  | { action: "in_progress"; retryAfterSeconds: number }
  | { action: "expired_retry" };

export function validateIdempotencyKey(
  rawHeader: string | undefined,
  requirement: IdempotencyRequirement
): string | null {
  if (requirement === "forbidden") {
    if (rawHeader !== undefined) {
      throw new ContractRuleError(
        "IDEMPOTENCY_KEY_INVALID",
        "Idempotency-Key is not accepted on this endpoint"
      );
    }
    return null;
  }
  if (rawHeader === undefined || rawHeader === "") {
    if (requirement === "required") {
      throw new ContractRuleError("IDEMPOTENCY_KEY_INVALID", "Idempotency-Key header is required");
    }
    return null;
  }
  const parsed = IdempotencyKeySchema.safeParse(rawHeader);
  if (!parsed.success) {
    throw new ContractRuleError("IDEMPOTENCY_KEY_INVALID", "Idempotency-Key format is invalid");
  }
  return parsed.data;
}

/** Deterministic, key-sorted JSON canonicalization for requestHash (no raw sensitive body persisted). */
export function canonicalizeJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new ContractRuleError("BAD_REQUEST", "Non-finite number in request");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`).join(",")}}`;
  }
  throw new ContractRuleError("BAD_REQUEST", "Unsupported value in canonical request");
}

/** Input to SHA-256 performed by the persistence layer; scopeId must be a hash of the cart token. */
export function canonicalizeRequestForHash(input: {
  method: string;
  normalizedRoute: string;
  scopeType: IdempotencyScopeType;
  scopeId: string;
  body: unknown;
}): string {
  return canonicalizeJson({
    method: input.method.toUpperCase(),
    route: input.normalizedRoute,
    scopeType: input.scopeType,
    scopeId: input.scopeId,
    body: input.body ?? {}
  });
}

function plusSeconds(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString();
}

/**
 * Pure idempotency decision for a single (scopeType, scopeId, method, normalizedRoute, key).
 * The atomic INSERT of the `processing` record under the composite unique constraint is the
 * concurrency winner; this function defines replay/conflict/in-progress/TTL semantics.
 * ttlSeconds is kept for positional API compatibility; expiry is read from the record's expiresAt.
 */
export function decideIdempotency(
  existing: IdempotencyRecord | null,
  requestHash: string,
  now: string,
  leaseSeconds: number = IDEMPOTENCY_LEASE_SECONDS,
  ttlSeconds: number = IDEMPOTENCY_TTL_SECONDS
): IdempotencyAction {
  void ttlSeconds;
  if (!existing) return { action: "execute" };
  if (existing.requestHash !== requestHash) return { action: "conflict" };

  if (existing.status === "succeeded" && now < existing.expiresAt) {
    return { action: "replay", record: existing };
  }
  if (existing.status === "failed" && now < existing.expiresAt) {
    return { action: "replay", record: existing };
  }
  if (existing.status === "processing") {
    const leaseEnd = plusSeconds(existing.lockedAt, leaseSeconds);
    if (now < leaseEnd) {
      return {
        action: "in_progress",
        retryAfterSeconds: Math.max(1, Math.ceil((Date.parse(leaseEnd) - Date.parse(now)) / 1000))
      };
    }
    return { action: "expired_retry" };
  }
  // TTL expired: allow new execution, but business unique constraints still backstop double side effects.
  return { action: "expired_retry" };
}

export const IDEMPOTENCY_ERROR_MAPPING = {
  invalid: "IDEMPOTENCY_KEY_INVALID",
  conflict: "IDEMPOTENCY_CONFLICT",
  inProgress: "IDEMPOTENCY_IN_PROGRESS"
} as const;
