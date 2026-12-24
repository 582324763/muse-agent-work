import { z } from "zod";

/**
 * Unified stable error codes (T005 / ADR §5.5; design.md §3.15 field codes).
 * Single source of truth for W1/W3/W4/W5; consumers must not invent or relax codes.
 * Default messages are safe English strings; W1 localizes by code via "checkout.errors.<code>".
 */
export const ERROR_CODES = [
  // 400
  "BAD_REQUEST",
  "IDEMPOTENCY_KEY_INVALID",
  "WEBHOOK_SIGNATURE_INVALID",
  // 401
  "UNAUTHENTICATED",
  "AUTH_INVALID_CREDENTIALS",
  // 402 / UI-facing payment outcome codes (design.md §3.15)
  "PAYMENT_FAILED",
  "PAYMENT_CANCELLED",
  // 403
  "FORBIDDEN",
  "ACCOUNT_DISABLED",
  // 404
  "NOT_FOUND",
  "VARIANT_NOT_FOUND",
  "COUPON_NOT_FOUND",
  "CART_ITEM_NOT_FOUND",
  // 409 / 422 domain rejections
  "INSUFFICIENT_STOCK",
  "COUPON_USAGE_LIMIT_REACHED",
  "IDEMPOTENCY_CONFLICT",
  "IDEMPOTENCY_IN_PROGRESS",
  "ORDER_STATE_CONFLICT",
  "PRODUCT_UNAVAILABLE",
  "COUPON_INVALID",
  "COUPON_EXPIRED",
  "COUPON_MIN_SUBTOTAL_NOT_MET",
  "COUPON_NOT_APPLICABLE",
  "CURRENCY_UNSUPPORTED",
  "SHIPPING_UNAVAILABLE",
  "TAX_CONFIG_UNAVAILABLE",
  "PRICE_CHANGED",
  "ORDER_NOT_PAYABLE",
  "ORDER_EXPIRED",
  // 422 zod validation
  "VALIDATION_ERROR",
  // design.md §3.15 field-level / form-level codes
  "FORM_ERROR",
  "REQUIRED",
  "INVALID_EMAIL",
  "TOO_LONG",
  "INVALID_STATE",
  "INVALID_POSTAL_CODE",
  "INVALID_PHONE",
  // 429
  "RATE_LIMITED",
  // 5xx
  "CHECKOUT_SESSION_FAILED",
  "SESSION_CREATE_FAILED",
  "PAYMENT_PROVIDER_UNAVAILABLE",
  "INTERNAL_ERROR"
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
export const ErrorCodeSchema = z.enum(ERROR_CODES);

/** Fixed HTTP status mapping; implementations must use this table, never ad-hoc codes. */
export const ERROR_HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  BAD_REQUEST: 400,
  IDEMPOTENCY_KEY_INVALID: 400,
  WEBHOOK_SIGNATURE_INVALID: 400,
  UNAUTHENTICATED: 401,
  AUTH_INVALID_CREDENTIALS: 401,
  PAYMENT_FAILED: 402,
  PAYMENT_CANCELLED: 402,
  FORBIDDEN: 403,
  ACCOUNT_DISABLED: 403,
  NOT_FOUND: 404,
  VARIANT_NOT_FOUND: 404,
  COUPON_NOT_FOUND: 404,
  CART_ITEM_NOT_FOUND: 404,
  INSUFFICIENT_STOCK: 409,
  COUPON_USAGE_LIMIT_REACHED: 409,
  IDEMPOTENCY_CONFLICT: 409,
  IDEMPOTENCY_IN_PROGRESS: 409,
  ORDER_STATE_CONFLICT: 409,
  PRODUCT_UNAVAILABLE: 422,
  COUPON_INVALID: 422,
  COUPON_EXPIRED: 422,
  COUPON_MIN_SUBTOTAL_NOT_MET: 422,
  COUPON_NOT_APPLICABLE: 422,
  CURRENCY_UNSUPPORTED: 422,
  SHIPPING_UNAVAILABLE: 422,
  TAX_CONFIG_UNAVAILABLE: 422,
  PRICE_CHANGED: 409,
  ORDER_NOT_PAYABLE: 409,
  ORDER_EXPIRED: 409,
  VALIDATION_ERROR: 422,
  FORM_ERROR: 422,
  REQUIRED: 422,
  INVALID_EMAIL: 422,
  TOO_LONG: 422,
  INVALID_STATE: 422,
  INVALID_POSTAL_CODE: 422,
  INVALID_PHONE: 422,
  RATE_LIMITED: 429,
  CHECKOUT_SESSION_FAILED: 502,
  SESSION_CREATE_FAILED: 502,
  PAYMENT_PROVIDER_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500
};

/** Codes that are safe for a client to retry (ADR §5.5 / §5.6.3). */
export const RETRYABLE_ERROR_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "IDEMPOTENCY_IN_PROGRESS",
  "RATE_LIMITED",
  "CHECKOUT_SESSION_FAILED",
  "SESSION_CREATE_FAILED",
  "PAYMENT_PROVIDER_UNAVAILABLE",
  "INTERNAL_ERROR"
]);

/** Safe default English messages; never contains DB/provider errors or stack traces. */
export const ERROR_DEFAULT_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  BAD_REQUEST: "The request could not be parsed.",
  IDEMPOTENCY_KEY_INVALID: "A valid Idempotency-Key header is required.",
  WEBHOOK_SIGNATURE_INVALID: "Invalid webhook signature.",
  UNAUTHENTICATED: "Authentication is required.",
  AUTH_INVALID_CREDENTIALS: "Invalid credentials.",
  PAYMENT_FAILED: "Payment was not completed.",
  PAYMENT_CANCELLED: "Payment was cancelled.",
  FORBIDDEN: "You do not have permission to perform this action.",
  ACCOUNT_DISABLED: "This account is disabled.",
  NOT_FOUND: "The requested resource was not found.",
  VARIANT_NOT_FOUND: "The selected variant was not found.",
  COUPON_NOT_FOUND: "The coupon code was not found.",
  CART_ITEM_NOT_FOUND: "The cart item was not found.",
  INSUFFICIENT_STOCK: "Insufficient stock for the requested quantity.",
  COUPON_USAGE_LIMIT_REACHED: "This coupon has reached its usage limit.",
  IDEMPOTENCY_CONFLICT: "The Idempotency-Key was reused with a different request.",
  IDEMPOTENCY_IN_PROGRESS: "A request with this Idempotency-Key is already being processed.",
  ORDER_STATE_CONFLICT: "The order state does not allow this operation.",
  PRODUCT_UNAVAILABLE: "This product is currently unavailable.",
  COUPON_INVALID: "This coupon is not valid.",
  COUPON_EXPIRED: "This coupon has expired.",
  COUPON_MIN_SUBTOTAL_NOT_MET: "The minimum subtotal for this coupon was not met.",
  COUPON_NOT_APPLICABLE: "This coupon does not apply to the current cart.",
  CURRENCY_UNSUPPORTED: "Only USD settlement is supported.",
  SHIPPING_UNAVAILABLE: "Shipping is unavailable for the selected destination.",
  TAX_CONFIG_UNAVAILABLE: "Tax configuration is unavailable for the selected destination.",
  PRICE_CHANGED: "Prices changed; please review your quote and try again.",
  ORDER_NOT_PAYABLE: "This order cannot be paid.",
  ORDER_EXPIRED: "This order has expired.",
  VALIDATION_ERROR: "One or more fields are invalid.",
  FORM_ERROR: "Please correct the form errors.",
  REQUIRED: "This field is required.",
  INVALID_EMAIL: "Enter a valid email address.",
  TOO_LONG: "This value is too long.",
  INVALID_STATE: "Select a valid state.",
  INVALID_POSTAL_CODE: "Enter a valid postal code.",
  INVALID_PHONE: "Enter a valid phone number.",
  RATE_LIMITED: "Too many requests. Please try again later.",
  CHECKOUT_SESSION_FAILED: "Could not create the checkout session.",
  SESSION_CREATE_FAILED: "Could not start payment. Please try again.",
  PAYMENT_PROVIDER_UNAVAILABLE: "The payment provider is temporarily unavailable.",
  INTERNAL_ERROR: "An unexpected error occurred."
};

export const FieldErrorsSchema = z.record(z.string(), z.array(z.string()));
/** Parallel map of field -> design.md §3.15 error codes for "checkout.errors.<code>" i18n keys. */
export const FieldIssueCodesSchema = z.record(z.string(), z.array(ErrorCodeSchema));

export const ApiErrorSchema = z
  .object({
    error: z
      .object({
        code: ErrorCodeSchema,
        message: z.string().min(1).max(300),
        requestId: z.string().min(1).max(128),
        fieldErrors: FieldErrorsSchema.optional(),
        fieldIssueCodes: FieldIssueCodesSchema.optional(),
        retryable: z.boolean().optional()
      })
      .strict()
  })
  .strict();

export type ApiError = z.infer<typeof ApiErrorSchema>;
export type FieldErrors = z.infer<typeof FieldErrorsSchema>;

export function httpStatusForErrorCode(code: ErrorCode): number {
  return ERROR_HTTP_STATUS[code];
}

export function isRetryableErrorCode(code: ErrorCode): boolean {
  return RETRYABLE_ERROR_CODES.has(code);
}

export function defaultErrorMessage(code: ErrorCode): string {
  return ERROR_DEFAULT_MESSAGES[code];
}

/** Build the single ApiError envelope; never pass raw provider/DB messages. */
export function createApiError(
  code: ErrorCode,
  requestId: string,
  options?: {
    message?: string;
    fieldErrors?: FieldErrors;
    fieldIssueCodes?: z.infer<typeof FieldIssueCodesSchema>;
  }
): ApiError {
  return {
    error: {
      code,
      message: options?.message ?? ERROR_DEFAULT_MESSAGES[code],
      requestId,
      ...(options?.fieldErrors ? { fieldErrors: options.fieldErrors } : {}),
      ...(options?.fieldIssueCodes ? { fieldIssueCodes: options.fieldIssueCodes } : {}),
      ...(isRetryableErrorCode(code) ? { retryable: true } : {})
    }
  };
}
