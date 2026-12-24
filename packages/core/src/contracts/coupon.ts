import { z } from "zod";
import {
  AmountMinorSchema,
  BasisPointsSchema,
  IsoUtcSchema,
  OpaqueIdSchema,
  TimestampsSchema
} from "./common.js";

/**
 * Coupon contracts (ADR §5.2, C-06 pending Codex decision).
 * T005 placeholder candidates pending C-06: one coupon per order, no stacking;
 * fixed amount never exceeds merchandise subtotal; percentage discount uses core single rounding.
 */
export const COUPON_PER_ORDER_LIMIT = 1 as const;
export const COUPON_STACKING_ENABLED = false as const;

export const CouponTypeSchema = z.enum(["fixed", "percentage", "free_shipping"]);
export type CouponType = z.infer<typeof CouponTypeSchema>;

export const CouponCodeSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[A-Z0-9_-]+$/, "Coupon code must be uppercase alphanumeric, dash or underscore");

export const CouponRuleSchema = z
  .object({
    type: CouponTypeSchema,
    amountMinor: AmountMinorSchema.optional(),
    discountBp: BasisPointsSchema.optional(),
    minSubtotalMinor: AmountMinorSchema.default(0),
    maxDiscountMinor: AmountMinorSchema.optional(),
    appliesToCategories: z.array(OpaqueIdSchema).optional()
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.type === "fixed" && rule.amountMinor === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "fixed coupon requires amountMinor" });
    }
    if (rule.type === "percentage" && rule.discountBp === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "percentage coupon requires discountBp"
      });
    }
    if (
      rule.type === "free_shipping" &&
      (rule.amountMinor !== undefined || rule.discountBp !== undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "free_shipping coupon takes no amount or rate"
      });
    }
  });
export type CouponRule = z.infer<typeof CouponRuleSchema>;

export const CouponSchema = z
  .object({
    id: OpaqueIdSchema,
    code: CouponCodeSchema,
    rule: CouponRuleSchema,
    startsAt: IsoUtcSchema,
    endsAt: IsoUtcSchema,
    usageLimit: z.number().int().positive().nullable(),
    usedCount: z.number().int().nonnegative(),
    reservedCount: z.number().int().nonnegative(),
    active: z.boolean(),
    ...TimestampsSchema.shape
  })
  .strict()
  .refine((c) => c.reservedCount <= (c.usageLimit ?? Number.MAX_SAFE_INTEGER) - c.usedCount, {
    message: "reservedCount + usedCount must not exceed usageLimit"
  });
export type Coupon = z.infer<typeof CouponSchema>;

export const CouponRedemptionStatusSchema = z.enum(["reserved", "committed", "released"]);
export type CouponRedemptionStatus = z.infer<typeof CouponRedemptionStatusSchema>;

export const CouponRedemptionSchema = z
  .object({
    id: OpaqueIdSchema,
    couponCode: CouponCodeSchema,
    cartId: OpaqueIdSchema.optional(),
    orderId: OpaqueIdSchema.optional(),
    discountMinor: AmountMinorSchema,
    status: CouponRedemptionStatusSchema,
    expiresAt: IsoUtcSchema,
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict();
export type CouponRedemption = z.infer<typeof CouponRedemptionSchema>;

export const ApplyCouponInputSchema = z.object({ code: CouponCodeSchema }).strict();
export type ApplyCouponInput = z.infer<typeof ApplyCouponInputSchema>;

const AdminCreateCouponBaseSchema = z
  .object({
    code: CouponCodeSchema,
    rule: CouponRuleSchema,
    startsAt: IsoUtcSchema,
    endsAt: IsoUtcSchema,
    usageLimit: z.number().int().positive().nullable().optional(),
    active: z.boolean().default(true)
  })
  .strict();

export const AdminCreateCouponInputSchema = AdminCreateCouponBaseSchema.refine(
  (v) => v.startsAt < v.endsAt,
  { message: "startsAt must precede endsAt" }
);
export type AdminCreateCouponInput = z.infer<typeof AdminCreateCouponInputSchema>;

export const AdminUpdateCouponInputSchema = AdminCreateCouponBaseSchema.omit({ code: true })
  .partial()
  .strict()
  .superRefine((v, ctx) => {
    // Validate the provided pair in the DTO; the merged interval against the persisted coupon
    // MUST be checked by assertCouponUpdateInterval (@lumora/core/server, COUPON_INVALID).
    if (v.startsAt !== undefined && v.endsAt !== undefined && !(v.startsAt < v.endsAt)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "startsAt must precede endsAt" });
    }
  });
export type AdminUpdateCouponInput = z.infer<typeof AdminUpdateCouponInputSchema>;

/**
 * Merged-interval invariant for PATCH: after applying the partial update to the persisted
 * coupon, startsAt < endsAt must still hold (DTO alone cannot see the stored counterpart).
 * Enforced by assertCouponUpdateInterval in @lumora/core/server, which throws
 * ContractRuleError("COUPON_INVALID", ...) for stable API error mapping.
 */
