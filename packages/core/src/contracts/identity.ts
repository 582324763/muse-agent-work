import { z } from "zod";
import {
  IsoUtcSchema,
  MoneySchema,
  NonNegativeIntSchema,
  OpaqueIdSchema,
  PaginationQuerySchema
} from "./common.js";

/**
 * Admin identity, audit, notification outbox, idempotency and dashboard contracts
 * (ADR §5.2, §5.4, §5.6.3; C-07/C-10/C-11 decisions recorded).
 * C-11 technical approach is fixed; only launch parameters (cookie domain, migration executor)
 * are deferred to deployment.
 */

export const AdminRoleSchema = z.enum(["read_only", "operator", "admin"]);
export type AdminRole = z.infer<typeof AdminRoleSchema>;

/** C-07 frozen: encrypted JWT cookie via Auth.js, Argon2id hashes, short-lived sessions, per-request account re-check. */
export const AdminUserSchema = z
  .object({
    id: OpaqueIdSchema,
    login: z.string().trim().toLowerCase().email().max(254),
    /** Never returned to clients; C-07 frozen: strong adaptive Argon2id hash. */
    passwordHash: z.string().min(1).max(300),
    role: AdminRoleSchema,
    enabled: z.boolean(),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict();
export type AdminUser = z.infer<typeof AdminUserSchema>;

export const AdminUserPublicSchema = AdminUserSchema.omit({ passwordHash: true });
export type AdminUserPublic = z.infer<typeof AdminUserPublicSchema>;

export const AdminMeResponseSchema = z
  .object({
    id: OpaqueIdSchema,
    login: z.string().trim().toLowerCase().email().max(254),
    role: AdminRoleSchema
  })
  .strict();
export type AdminMeResponse = z.infer<typeof AdminMeResponseSchema>;

export const AuditLogSchema = z
  .object({
    id: OpaqueIdSchema,
    actorId: OpaqueIdSchema,
    action: z.string().min(1).max(120),
    entityType: z.string().min(1).max(120),
    entityId: OpaqueIdSchema,
    beforeSafeSummary: z.record(z.string(), z.string()).optional(),
    afterSafeSummary: z.record(z.string(), z.string()).optional(),
    requestId: z.string().min(1).max(128),
    createdAt: IsoUtcSchema
  })
  .strict();
export type AuditLog = z.infer<typeof AuditLogSchema>;

/** Admin audit log query (W4 admin listing over core port). */
export const AuditLogQuerySchema = PaginationQuerySchema.extend({
  actorId: OpaqueIdSchema.optional(),
  entityType: z.string().min(1).max(120).optional(),
  entityId: OpaqueIdSchema.optional(),
  from: IsoUtcSchema.optional(),
  to: IsoUtcSchema.optional()
}).strict();
export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;

export const EmailTemplateSchema = z.enum(["order_confirmation", "shipped", "refund"]);
export type EmailTemplate = z.infer<typeof EmailTemplateSchema>;

export const EmailOutboxStatusSchema = z.enum(["pending", "sent", "failed", "canceled"]);
export type EmailOutboxStatus = z.infer<typeof EmailOutboxStatusSchema>;

/** dedupeKey unique; prevents duplicate mail on Webhook replay (C-10 transactional outbox). */
export const EmailOutboxSchema = z
  .object({
    id: OpaqueIdSchema,
    template: EmailTemplateSchema,
    orderId: OpaqueIdSchema,
    recipient: z.string().max(254),
    dedupeKey: z.string().min(1).max(200),
    status: EmailOutboxStatusSchema,
    attempts: NonNegativeIntSchema,
    providerMessageId: z.string().max(200).optional(),
    lastErrorSafeSummary: z.string().max(300).optional(),
    createdAt: IsoUtcSchema,
    sentAt: IsoUtcSchema.nullable()
  })
  .strict();
export type EmailOutbox = z.infer<typeof EmailOutboxSchema>;

/** Exact HTTP header name (case-insensitive on the wire); value: UUIDv4/v7 or 16-128 [A-Za-z0-9_-]. */
export const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key" as const;
export const IdempotencyKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,128}$/, "Idempotency-Key must be a 16-128 char [A-Za-z0-9_-] value");
export type IdempotencyKey = z.infer<typeof IdempotencyKeySchema>;

/** Idempotency-Key requirement per endpoint (ADR §5.6.3, §5.7.3); single source of truth for endpoints.ts. */
export const IdempotencyRequirementSchema = z.enum(["required", "optional", "forbidden"]);
export type IdempotencyRequirement = z.infer<typeof IdempotencyRequirementSchema>;

export const IdempotencyScopeTypeSchema = z.enum(["cart", "checkout", "admin"]);
export type IdempotencyScopeType = z.infer<typeof IdempotencyScopeTypeSchema>;

export const IdempotencyRecordStatusSchema = z.enum(["processing", "succeeded", "failed"]);
export type IdempotencyRecordStatus = z.infer<typeof IdempotencyRecordStatusSchema>;

/** (scopeType, scopeId, method, normalizedRoute, key) composite unique; scopeId is a token hash, never raw cookie. */
export const IdempotencyRecordSchema = z
  .object({
    id: OpaqueIdSchema,
    scopeType: IdempotencyScopeTypeSchema,
    scopeId: z.string().min(1).max(128),
    method: z.enum(["POST", "PATCH", "PUT", "DELETE"]),
    normalizedRoute: z.string().min(1).max(300),
    key: IdempotencyKeySchema,
    /** SHA-256 hex of canonical method+route+scope+sorted-JSON body; no raw sensitive body stored. */
    requestHash: z.string().length(64),
    status: IdempotencyRecordStatusSchema,
    responseStatus: z.number().int().min(100).max(599).nullable(),
    responseBodySafeSnapshot: z.string().max(10_000).nullable(),
    resourceId: OpaqueIdSchema.nullable(),
    lockedAt: IsoUtcSchema,
    expiresAt: IsoUtcSchema,
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict();
export type IdempotencyRecord = z.infer<typeof IdempotencyRecordSchema>;

/** Admin dashboard aggregate (USD paid orders only, timezone fixed UTC). */
export const DashboardSummarySchema = z
  .object({
    timezone: z.literal("UTC"),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    todayOrderCount: NonNegativeIntSchema,
    todayGrossSales: MoneySchema,
    paidOrderBasis: z.literal("paid_and_later_excluding_cancelled"),
    lowStockItems: z.array(
      z
        .object({
          variantId: OpaqueIdSchema,
          sku: z.string().min(1).max(64),
          available: NonNegativeIntSchema,
          threshold: NonNegativeIntSchema
        })
        .strict()
    )
  })
  .strict();
export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;

/**
 * C-07 frozen: no separate `AdminSession` DB session/schema; admin sessions are carried by
 * W4/Auth.js encrypted JWT cookies with short lifetime and per-request account lookup.
 */
/**
 * C-10 frozen: no separate `NotificationLog` DTO; notifications are carried by
 * `EmailOutboxSchema` above (transactional outbox, `dedupeKey` unique only).
 */
