import { z } from "zod";
import {
  BooleanQuerySchema,
  IsoUtcSchema,
  NonNegativeIntSchema,
  OpaqueIdSchema
} from "./common.js";

/** Inventory contracts (ADR §5.2, §5.3, C-05: reserve -> commit -> release). */

export const InventoryItemSchema = z
  .object({
    variantId: OpaqueIdSchema,
    sku: z.string().min(1).max(64),
    onHand: NonNegativeIntSchema,
    reserved: NonNegativeIntSchema,
    available: NonNegativeIntSchema,
    lowStockThreshold: NonNegativeIntSchema,
    updatedAt: IsoUtcSchema
  })
  .strict()
  .refine((i) => i.available === i.onHand - i.reserved, {
    message: "available must equal onHand - reserved"
  });
export type InventoryItem = z.infer<typeof InventoryItemSchema>;

export const InventoryReservationStatusSchema = z.enum(["reserved", "committed", "released"]);
export type InventoryReservationStatus = z.infer<typeof InventoryReservationStatusSchema>;

export const InventoryReservationSchema = z
  .object({
    id: OpaqueIdSchema,
    orderId: OpaqueIdSchema,
    variantId: OpaqueIdSchema,
    quantity: z.number().int().positive(),
    status: InventoryReservationStatusSchema,
    expiresAt: IsoUtcSchema,
    createdAt: IsoUtcSchema
  })
  .strict();
export type InventoryReservation = z.infer<typeof InventoryReservationSchema>;

export const InventoryMovementReasonSchema = z.enum([
  "reserve",
  "commit",
  "release",
  "admin_adjust",
  "seed",
  "reconcile"
]);
export type InventoryMovementReason = z.infer<typeof InventoryMovementReasonSchema>;

export const InventoryMovementSchema = z
  .object({
    id: OpaqueIdSchema,
    variantId: OpaqueIdSchema,
    deltaOnHand: z.number().int(),
    deltaReserved: z.number().int(),
    reason: InventoryMovementReasonSchema,
    orderId: OpaqueIdSchema.optional(),
    actorId: OpaqueIdSchema.optional(),
    createdAt: IsoUtcSchema
  })
  .strict();
export type InventoryMovement = z.infer<typeof InventoryMovementSchema>;

export const AdminAdjustInventoryInputSchema = z
  .object({
    onHand: NonNegativeIntSchema,
    lowStockThreshold: NonNegativeIntSchema.optional(),
    reason: z.string().trim().min(1).max(300)
  })
  .strict();
export type AdminAdjustInventoryInput = z.infer<typeof AdminAdjustInventoryInputSchema>;

export const AdminInventoryListQuerySchema = z
  .object({
    lowStockOnly: BooleanQuerySchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20)
  })
  .strict();
export type AdminInventoryListQuery = z.infer<typeof AdminInventoryListQuerySchema>;
