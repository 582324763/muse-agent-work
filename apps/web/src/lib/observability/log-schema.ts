import { type ErrorCode } from "@lumora/core/contracts";

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export const HTTP_METHODS = ["GET", "POST", "PATCH", "DELETE", "HEAD", "OPTIONS", "OTHER"] as const;
export type LogHttpMethod = (typeof HTTP_METHODS)[number];
export const LOG_COMPONENTS = ["web", "health"] as const;
export type LogComponent = (typeof LOG_COMPONENTS)[number];
// prettier-ignore
export const INTERNAL_LOG_ERROR_CODES = ["UNHANDLED_REQUEST", "APP_STARTUP_FAILED", "PAGE_RENDER_FAILED", "LOG_SCHEMA_REJECTED"] as const;
export type InternalLogErrorCode = (typeof INTERNAL_LOG_ERROR_CODES)[number];
export type LogErrorCode = ErrorCode | InternalLogErrorCode;
// prettier-ignore
export const LOG_EVENTS = ["http.request.completed", "http.request.unhandled", "app.startup.failed", "page.render.completed", "page.render.failed", "logging.schema_rejected"] as const;
export type LogEventName = (typeof LOG_EVENTS)[number];
export const MAX_STRING_LENGTH = 128;
// prettier-ignore
export const ROUTE_TEMPLATES = [
  "/*", "/", "/products", "/products/[slug]", "/collections", "/collections/[slug]", "/cart",
  "/checkout", "/design-system", "/legal/contact", "/legal/cookie", "/legal/faq", "/legal/privacy",
  "/legal/refund", "/legal/shipping", "/legal/terms", "/api/products", "/api/products/[slug]",
  "/api/categories", "/api/cart", "/api/cart/items", "/api/cart/items/[variantId]", "/health"
] as const;
export type RouteTemplate = (typeof ROUTE_TEMPLATES)[number];
export const PAGE_ROUTE_TEMPLATES = [
  "/",
  "/[locale]",
  "/[locale]/collections",
  "/[locale]/collections/[slug]",
  "/[locale]/products/[slug]",
  "/[locale]/cart",
  "/[locale]/checkout",
  "/[locale]/design-system",
  "/[locale]/legal/contact",
  "/[locale]/legal/cookie",
  "/[locale]/legal/faq",
  "/[locale]/legal/privacy",
  "/[locale]/legal/refund",
  "/[locale]/legal/shipping",
  "/[locale]/legal/terms"
] as const;
export type PageRouteTemplate = (typeof PAGE_ROUTE_TEMPLATES)[number];
// prettier-ignore
export const SENSITIVE_KEY_TERMS: readonly string[] = [
  "email", "address", "phone", "mobile", "name", "ip", "location", "device", "user", "session",
  "cart", "cookie", "authorization", "auth", "bearer", "csrf", "token", "secret", "key",
  "password", "passwd", "pwd", "credential", "dsn", "connection", "database", "sql", "env",
  "config", "payment", "card", "stripe", "paypal", "wallet", "pan", "cvv", "cvc", "iban",
  "bank", "account", "message", "stack", "exception", "errno", "query", "header", "body", "url",
  "html"
];
export function isSensitiveKey(key: string): boolean {
  const normalized = key
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return SENSITIVE_KEY_TERMS.some((term) => normalized.includes(term));
}
// prettier-ignore
export type LogField =
  | "timestamp" | "level" | "event" | "request_id" | "route" | "http_method"
  | "status_code" | "duration_ms" | "error_code" | "component" | "correlation_id";
// prettier-ignore
export const EVENT_REGISTRY: Readonly<Record<LogEventName, {
  readonly levelRule: "http_status" | "error" | "info";
  readonly required: readonly LogField[];
  readonly optional: readonly LogField[];
  readonly components: readonly LogComponent[];
}>> = {
  "http.request.completed": {
    levelRule: "http_status",
    required: ["timestamp", "level", "event", "request_id", "route", "http_method", "status_code", "duration_ms"],
    optional: ["correlation_id", "component", "error_code"],
    components: ["web", "health"]
  },
  "http.request.unhandled": {
    levelRule: "error",
    required: ["timestamp", "level", "event", "request_id", "route", "http_method", "status_code", "duration_ms", "error_code"],
    optional: ["correlation_id", "component"],
    components: ["web", "health"]
  },
  "app.startup.failed": {
    levelRule: "error",
    required: ["timestamp", "level", "event", "error_code"],
    optional: ["correlation_id", "component"],
    components: ["web"]
  },
  "page.render.completed": {
    levelRule: "info",
    required: ["timestamp", "level", "event", "route", "duration_ms"],
    optional: [],
    components: []
  },
  "page.render.failed": {
    levelRule: "error",
    required: ["timestamp", "level", "event", "route", "duration_ms", "error_code"],
    optional: [],
    components: []
  },
  "logging.schema_rejected": {
    levelRule: "error",
    required: ["timestamp", "level", "event", "error_code"],
    optional: [],
    components: []
  }
};
// prettier-ignore
export interface HttpRequestCompletedLog {
  readonly timestamp: string; readonly level: "info" | "warn" | "error";
  readonly event: "http.request.completed"; readonly request_id: string;
  readonly route: RouteTemplate; readonly http_method: LogHttpMethod;
  readonly status_code: number; readonly duration_ms: number;
  readonly correlation_id?: string; readonly component?: LogComponent; readonly error_code?: ErrorCode;
}
// prettier-ignore
export interface HttpRequestUnhandledLog {
  readonly timestamp: string; readonly level: "error"; readonly event: "http.request.unhandled";
  readonly request_id: string; readonly route: RouteTemplate; readonly http_method: LogHttpMethod;
  readonly status_code: number; readonly duration_ms: number; readonly error_code: "UNHANDLED_REQUEST";
  readonly correlation_id?: string; readonly component?: LogComponent;
}
// prettier-ignore
export interface AppStartupFailedLog {
  readonly timestamp: string; readonly level: "error"; readonly event: "app.startup.failed";
  readonly error_code: "APP_STARTUP_FAILED"; readonly correlation_id?: string; readonly component?: "web";
}
export interface PageRenderCompletedLog {
  readonly timestamp: string;
  readonly level: "info";
  readonly event: "page.render.completed";
  readonly route: PageRouteTemplate;
  readonly duration_ms: number;
}
export interface PageRenderFailedLog {
  readonly timestamp: string;
  readonly level: "error";
  readonly event: "page.render.failed";
  readonly route: PageRouteTemplate;
  readonly duration_ms: number;
  readonly error_code: "PAGE_RENDER_FAILED";
}
// prettier-ignore
export interface LoggingSchemaRejectedLog {
  readonly timestamp: string; readonly level: "error"; readonly event: "logging.schema_rejected";
  readonly error_code: "LOG_SCHEMA_REJECTED";
}
export type LogRecord =
  | HttpRequestCompletedLog
  | HttpRequestUnhandledLog
  | AppStartupFailedLog
  | PageRenderCompletedLog
  | PageRenderFailedLog
  | LoggingSchemaRejectedLog;
// prettier-ignore
export const LOG_REJECTION_CODES = [
  "INVALID_INPUT", "UNKNOWN_KEY", "SENSITIVE_KEY", "UNREGISTERED_EVENT",
  "FIELD_NOT_ALLOWED_FOR_EVENT", "MISSING_REQUIRED_FIELD", "NESTED_OBJECT", "ARRAY_NOT_ALLOWED",
  "INVALID_FIELD_TYPE", "CONTROL_CHARACTER", "STRING_TOO_LONG", "INVALID_TIMESTAMP", "INVALID_LEVEL",
  "INVALID_ID", "INVALID_ROUTE", "INVALID_HTTP_METHOD", "INVALID_STATUS_CODE", "INVALID_DURATION_MS",
  "INVALID_ERROR_CODE", "INVALID_COMPONENT", "ERROR_CODE_NOT_ALLOWED", "LEVEL_MISMATCH"
] as const;
export type LogRejectionCode = (typeof LOG_REJECTION_CODES)[number];
