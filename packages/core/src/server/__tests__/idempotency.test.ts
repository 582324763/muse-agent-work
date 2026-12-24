import { describe, expect, it } from "vitest";
import { IdempotencyRecordFixture } from "../../contracts/fixtures/index.js";
import type { IdempotencyRecord } from "../../contracts/index.js";
import {
  canonicalizeJson,
  canonicalizeRequestForHash,
  decideIdempotency,
  validateIdempotencyKey
} from "../idempotency.js";
import { ContractRuleError } from "../rounding.js";

/** Assert the machine-readable error code, not just a human-readable message fragment. */
function expectIdempotencyKeyError(fn: () => unknown): void {
  expect(fn).toThrowError(ContractRuleError);
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ContractRuleError);
    expect((err as ContractRuleError).code).toBe("IDEMPOTENCY_KEY_INVALID");
    expect((err as ContractRuleError).message).toContain("Idempotency-Key");
  }
}

const NOW = "2026-12-24T00:00:30.000Z";
const HASH = "b".repeat(64);

const processingRecord: IdempotencyRecord = {
  ...IdempotencyRecordFixture,
  status: "processing",
  responseStatus: null,
  responseBodySafeSnapshot: null,
  resourceId: null,
  lockedAt: "2026-12-24T00:00:00.000Z",
  expiresAt: "2026-12-25T00:00:00.000Z"
};

describe("Idempotency-Key contract", () => {
  it("validates header format and requirement", () => {
    expect(validateIdempotencyKey("idem_example_key_0001", "required")).toBe(
      "idem_example_key_0001"
    );
    // required missing
    expectIdempotencyKeyError(() => validateIdempotencyKey(undefined, "required"));
    expectIdempotencyKeyError(() => validateIdempotencyKey("", "required"));
    // format invalid
    expectIdempotencyKeyError(() => validateIdempotencyKey("short", "required"));
    expect(validateIdempotencyKey(undefined, "optional")).toBeNull();
    expect(validateIdempotencyKey("idem_example_key_0001", "optional")).toBe(
      "idem_example_key_0001"
    );
    // forbidden carried
    expectIdempotencyKeyError(() => validateIdempotencyKey("idem_example_key_0001", "forbidden"));
  });

  it("canonicalizes JSON deterministically for requestHash", () => {
    expect(canonicalizeJson({ b: 1, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":1}');
    expect(
      canonicalizeRequestForHash({
        method: "post",
        normalizedRoute: "/api/checkout/session",
        scopeType: "checkout",
        scopeId: "cart-hash",
        body: { b: 2, a: 1 }
      })
    ).toBe(
      canonicalizeRequestForHash({
        method: "POST",
        normalizedRoute: "/api/checkout/session",
        scopeType: "checkout",
        scopeId: "cart-hash",
        body: { a: 1, b: 2 }
      })
    );
  });

  it("replays succeeded/failed same-hash requests, conflicts on different hash", () => {
    expect(decideIdempotency(null, HASH, NOW).action).toBe("execute");
    const replay = decideIdempotency(IdempotencyRecordFixture, HASH, NOW);
    expect(replay.action).toBe("replay");
    expect(decideIdempotency(IdempotencyRecordFixture, "c".repeat(64), NOW).action).toBe(
      "conflict"
    );
    expect(
      decideIdempotency({ ...IdempotencyRecordFixture, status: "failed" }, HASH, NOW).action
    ).toBe("replay");
  });

  it("returns retryable IDEMPOTENCY_IN_PROGRESS for concurrent same-key execution", () => {
    const decision = decideIdempotency(processingRecord, HASH, NOW);
    expect(decision.action).toBe("in_progress");
    if (decision.action === "in_progress") {
      expect(decision.retryAfterSeconds).toBeGreaterThan(0);
      expect(decision.retryAfterSeconds).toBeLessThanOrEqual(60);
    }
  });

  it("allows lease takeover after 60s and TTL expiry from record.expiresAt, relying on business unique constraints", () => {
    expect(decideIdempotency(processingRecord, HASH, "2026-12-24T00:02:00.000Z").action).toBe(
      "expired_retry"
    );
    expect(
      decideIdempotency(IdempotencyRecordFixture, HASH, "2026-12-25T00:00:00.000Z").action
    ).toBe("expired_retry");
    expect(
      decideIdempotency(
        { ...IdempotencyRecordFixture, expiresAt: "2026-12-24T00:05:00.000Z" },
        HASH,
        "2026-12-24T00:06:00.000Z"
      ).action
    ).toBe("expired_retry");
  });
});
