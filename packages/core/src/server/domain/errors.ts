import type { z } from "zod";
import {
  FieldIssueCodesSchema,
  httpStatusForErrorCode,
  isRetryableErrorCode,
  type ErrorCode,
  type FieldErrors
} from "../../contracts/errors.js";

/** Local alias for the frozen FieldIssueCodesSchema output type (not re-exported by contracts). */
export type FieldIssueCodes = z.infer<typeof FieldIssueCodesSchema>;

/**
 * Domain error carrying a frozen contract error code (ADR §5.5).
 * Route handlers map this to createApiError() with the fixed HTTP status.
 */
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly fieldErrors?: FieldErrors;
  readonly fieldIssueCodes?: FieldIssueCodes;

  constructor(
    code: ErrorCode,
    options?: {
      message?: string;
      fieldErrors?: FieldErrors;
      fieldIssueCodes?: FieldIssueCodes;
    }
  ) {
    super(options?.message);
    this.name = "DomainError";
    this.code = code;
    this.status = httpStatusForErrorCode(code);
    this.retryable = isRetryableErrorCode(code);
    this.fieldErrors = options?.fieldErrors;
    this.fieldIssueCodes = options?.fieldIssueCodes;
  }
}

/** Convert zod issues into the frozen VALIDATION_ERROR field-error envelope. */
export function zodErrorToFields(error: z.ZodError): {
  fieldErrors: FieldErrors;
  fieldIssueCodes: FieldIssueCodes;
} {
  const fieldErrors = Object.create(null) as FieldErrors;
  const fieldIssueCodes = Object.create(null) as FieldIssueCodes;
  for (const issue of error.issues) {
    const keys =
      issue.code === "unrecognized_keys"
        ? issue.keys.map((key) => [...issue.path, key].join("."))
        : [issue.path.length > 0 ? issue.path.join(".") : "body"];
    for (const key of keys) {
      appendFieldEntry(fieldErrors, key, issue.message);
      appendFieldEntry(fieldIssueCodes, key, "VALIDATION_ERROR");
    }
  }
  return { fieldErrors, fieldIssueCodes };
}

function appendFieldEntry<T>(target: Record<string, T[]>, key: string, value: T): void {
  const existing = Object.hasOwn(target, key) ? target[key] : undefined;
  if (existing) {
    existing.push(value);
    return;
  }
  Object.defineProperty(target, key, {
    value: [value],
    enumerable: true,
    writable: true,
    configurable: true
  });
}

export function parseWithDomainError<T extends z.ZodTypeAny>(
  schema: T,
  input: unknown
): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new DomainError("VALIDATION_ERROR", zodErrorToFields(result.error));
  }
  return result.data;
}
