import { NextResponse } from "next/server";
import {
  ApiErrorSchema,
  assertNoForbiddenPriceFields,
  createApiError,
  findEndpointContract,
  httpStatusForErrorCode,
  type ApiError,
  type ErrorCode,
  type FieldErrors
} from "@lumora/core/contracts";
import { DomainError, zodErrorToFields, type FieldIssueCodes } from "@lumora/core/server";
import type { RouteTemplate } from "../../../lib/observability/log-schema";
import { startRequestLog } from "./request-logging";

export type W2RouteMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface W2RouteContext {
  method: W2RouteMethod;
  /** Frozen contract path, e.g. "/api/products/[slug]". */
  path: RouteTemplate;
}

function resolveRequestId(request: Request): string {
  const header = request.headers.get("x-request-id");
  if (header && /^[A-Za-z0-9_-]{1,128}$/.test(header)) return header;
  return crypto.randomUUID();
}

function errorResponse(
  code: ErrorCode,
  requestId: string,
  route: W2RouteContext,
  options?: {
    message?: string;
    fieldErrors?: FieldErrors;
    fieldIssueCodes?: FieldIssueCodes;
  }
): { response: Response; errorCode: ErrorCode } {
  const contract = findEndpointContract(route.method, route.path);
  // Never emit an error code outside the frozen endpoint's declared errorCodes.
  const safeCode: ErrorCode =
    contract && !contract.errorCodes.includes(code) ? "INTERNAL_ERROR" : code;
  const envelope: ApiError =
    safeCode === "INTERNAL_ERROR"
      ? createApiError("INTERNAL_ERROR", requestId)
      : createApiError(safeCode, requestId, options);
  const parsed = ApiErrorSchema.safeParse(envelope);
  const body = parsed.success ? envelope : createApiError("INTERNAL_ERROR", requestId);
  const status = httpStatusForErrorCode(body.error.code);
  const response = NextResponse.json(body, { status });
  return { response, errorCode: body.error.code };
}

/** Unified error boundary for all W2 route handlers. */
export async function runRoute(
  request: Request,
  route: W2RouteContext,
  work: (requestId: string) => Promise<unknown> | unknown
): Promise<Response> {
  const handle = startRequestLog(route);
  const requestId = resolveRequestId(request);
  try {
    const data = await work(requestId);
    // Allow handlers that need to attach cookies (cart token) to build their own Response.
    if (data instanceof Response) {
      handle.completed(data.status);
      return data;
    }
    const response = NextResponse.json({ data });
    handle.completed(response.status);
    return response;
  } catch (error) {
    if (error instanceof DomainError) {
      const { response, errorCode } = errorResponse(error.code, requestId, route, {
        ...(error.message ? { message: error.message } : {}),
        ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
        ...(error.fieldIssueCodes ? { fieldIssueCodes: error.fieldIssueCodes } : {})
      });
      handle.completed(response.status, errorCode);
      return response;
    }
    let response: Response;
    try {
      ({ response } = errorResponse("INTERNAL_ERROR", requestId, route));
    } catch (buildError) {
      handle.unhandled(500);
      throw buildError;
    }
    handle.unhandled(response.status);
    return response;
  }
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new DomainError("BAD_REQUEST");
  }
}

/** Reject any client-supplied authoritative monetary or currency field (ADR §5.1). */
export function rejectForbiddenPriceFields(body: unknown): void {
  if (!assertNoForbiddenPriceFields(body)) {
    throw new DomainError("VALIDATION_ERROR", {
      fieldErrors: { body: ["Authoritative price and currency fields are not accepted."] },
      fieldIssueCodes: { body: ["VALIDATION_ERROR"] }
    });
  }
}

/** Export for direct unit testing of the shared zod -> ApiError field mapping. */
export { zodErrorToFields };
