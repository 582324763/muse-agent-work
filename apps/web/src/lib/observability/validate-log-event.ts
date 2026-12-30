import { ERROR_CODES, type ErrorCode } from "@lumora/core/contracts";
// prettier-ignore
import { EVENT_REGISTRY, HTTP_METHODS, INTERNAL_LOG_ERROR_CODES, LOG_EVENTS, LOG_LEVELS, MAX_STRING_LENGTH, PAGE_ROUTE_TEMPLATES, ROUTE_TEMPLATES, isSensitiveKey, type LogComponent, type LogEventName, type LogField, type LogHttpMethod, type LogRecord, type LogRejectionCode, type PageRouteTemplate, type RouteTemplate } from "./log-schema";

// prettier-ignore
export type LogValidationResult = { readonly ok: true; readonly value: LogRecord } | { readonly ok: false; readonly code: LogRejectionCode };

// prettier-ignore
const FIELDS: readonly LogField[] = "timestamp level event request_id route http_method status_code duration_ms error_code component correlation_id".split(" ") as LogField[];
const FIELD_SET: ReadonlySet<string> = new Set(FIELDS);
const ROUTE_SET: ReadonlySet<string> = new Set(ROUTE_TEMPLATES);
const PAGE_ROUTE_SET: ReadonlySet<string> = new Set(PAGE_ROUTE_TEMPLATES);
const METHOD_SET: ReadonlySet<string> = new Set(HTTP_METHODS);
const LEVEL_SET: ReadonlySet<string> = new Set(LOG_LEVELS);
const EVENT_SET: ReadonlySet<string> = new Set(LOG_EVENTS);
const CORE_CODE_SET: ReadonlySet<string> = new Set(ERROR_CODES);
const ERROR_CODE_SET: ReadonlySet<string> = new Set([...ERROR_CODES, ...INTERNAL_LOG_ERROR_CODES]);
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// prettier-ignore
function reject(code: LogRejectionCode): LogValidationResult { return { ok: false, code }; }
// prettier-ignore
function isPlainObject(value: unknown): value is Record<string, unknown> { if (typeof value !== "object" || value === null || Array.isArray(value)) return false; const proto = Object.getPrototypeOf(value); return proto === Object.prototype || proto === null; }
// prettier-ignore
function shapeError(value: unknown): LogRejectionCode | null { if (Array.isArray(value)) return "ARRAY_NOT_ALLOWED"; if (isPlainObject(value)) return "NESTED_OBJECT"; return null; }
// prettier-ignore
function hasControl(value: string): boolean { for (let i = 0; i < value.length; i += 1) { const c = value.charCodeAt(i); if (c <= 0x1f || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) return true; } return false; }
// prettier-ignore
function stringError(value: unknown): LogRejectionCode | null { const shape = shapeError(value); if (shape !== null) return shape; if (typeof value !== "string") return "INVALID_FIELD_TYPE"; if (hasControl(value)) return "CONTROL_CHARACTER"; if (value.length > MAX_STRING_LENGTH) return "STRING_TOO_LONG"; return null; }
// prettier-ignore
function numberError(value: unknown): LogRejectionCode | null { const shape = shapeError(value); if (shape !== null) return shape; return typeof value === "number" ? null : "INVALID_FIELD_TYPE"; }
// prettier-ignore
function isTimestamp(value: string): boolean { if (!TIMESTAMP.test(value)) return false; const date = new Date(value); return !Number.isNaN(date.getTime()) && date.toISOString() === value; }

// prettier-ignore
function validate(input: unknown): LogValidationResult {
  if (!isPlainObject(input)) return reject("INVALID_INPUT");
  const keys = Reflect.ownKeys(input);
  for (const key of keys) if (typeof key === "string" && isSensitiveKey(key)) return reject("SENSITIVE_KEY");
  for (const key of keys) if (typeof key !== "string" || !FIELD_SET.has(key)) return reject("UNKNOWN_KEY");
  const get = (field: LogField): unknown => Object.getOwnPropertyDescriptor(input, field)?.value;
  const has = (field: LogField): boolean => Object.getOwnPropertyDescriptor(input, field) !== undefined;
  if (!has("event")) return reject("MISSING_REQUIRED_FIELD");
  const eventError = stringError(get("event"));
  if (eventError !== null) return reject(eventError);
  const eventName = get("event") as string;
  if (!EVENT_SET.has(eventName)) return reject("UNREGISTERED_EVENT");
  const event = eventName as LogEventName;
  const registry = EVENT_REGISTRY[event];
  const allowed = new Set<LogField>([...registry.required, ...registry.optional]);
  for (const key of keys) if (typeof key === "string" && !allowed.has(key as LogField)) return reject("FIELD_NOT_ALLOWED_FOR_EVENT");
  for (const field of registry.required) if (!has(field)) return reject("MISSING_REQUIRED_FIELD");
  const timestampError = stringError(get("timestamp"));
  if (timestampError !== null) return reject(timestampError);
  const timestamp = get("timestamp") as string;
  if (!isTimestamp(timestamp)) return reject("INVALID_TIMESTAMP");
  const levelError = stringError(get("level"));
  if (levelError !== null) return reject(levelError);
  const level = get("level") as string;
  if (!LEVEL_SET.has(level)) return reject("INVALID_LEVEL");
  let requestId: string | undefined, route: string | undefined, httpMethod: LogHttpMethod | undefined, statusCode: number | undefined, durationMs: number | undefined;
  if (event === "http.request.completed" || event === "http.request.unhandled") {
    const ridError = stringError(get("request_id"));
    if (ridError !== null) return reject(ridError);
    requestId = get("request_id") as string;
    if (!UUID_V4.test(requestId)) return reject("INVALID_ID");
    const routeError = stringError(get("route"));
    if (routeError !== null) return reject(routeError);
    route = get("route") as string;
    if (!ROUTE_SET.has(route)) return reject("INVALID_ROUTE");
    const methodError = stringError(get("http_method"));
    if (methodError !== null) return reject(methodError);
    const methodValue = get("http_method") as string;
    if (!METHOD_SET.has(methodValue)) return reject("INVALID_HTTP_METHOD");
    httpMethod = methodValue as LogHttpMethod;
    const statusError = numberError(get("status_code"));
    if (statusError !== null) return reject(statusError);
    statusCode = get("status_code") as number;
    if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) return reject("INVALID_STATUS_CODE");
    const durationError = numberError(get("duration_ms"));
    if (durationError !== null) return reject(durationError);
    durationMs = get("duration_ms") as number;
    if (!Number.isFinite(durationMs) || durationMs < 0) return reject("INVALID_DURATION_MS");
    if (event === "http.request.completed" && route === "/*" && statusCode !== 404) return reject("INVALID_ROUTE");
  } else if (event === "page.render.completed" || event === "page.render.failed") {
    const routeError = stringError(get("route"));
    if (routeError !== null) return reject(routeError);
    route = get("route") as string;
    if (!PAGE_ROUTE_SET.has(route)) return reject("INVALID_ROUTE");
    const durationError = numberError(get("duration_ms"));
    if (durationError !== null) return reject(durationError);
    durationMs = get("duration_ms") as number;
    if (!Number.isFinite(durationMs) || durationMs < 0) return reject("INVALID_DURATION_MS");
  }
  let errorCode: string | undefined;
  if (has("error_code")) {
    const codeError = stringError(get("error_code"));
    if (codeError !== null) return reject(codeError);
    const value = get("error_code") as string;
    if (!ERROR_CODE_SET.has(value)) return reject("INVALID_ERROR_CODE");
    errorCode = value;
  }
  if (event === "http.request.completed") {
    if (errorCode !== undefined && (statusCode === undefined || statusCode < 400 || !CORE_CODE_SET.has(errorCode))) return reject("ERROR_CODE_NOT_ALLOWED");
  } else if (event === "page.render.completed") {
    if (errorCode !== undefined) return reject("ERROR_CODE_NOT_ALLOWED");
  } else {
    const requiredCode = event === "http.request.unhandled" ? "UNHANDLED_REQUEST" : event === "app.startup.failed" ? "APP_STARTUP_FAILED" : event === "page.render.failed" ? "PAGE_RENDER_FAILED" : "LOG_SCHEMA_REJECTED";
    if (errorCode !== requiredCode) return reject("ERROR_CODE_NOT_ALLOWED");
  }
  let component: LogComponent | undefined, correlationId: string | undefined;
  if (has("component")) {
    const componentError = stringError(get("component"));
    if (componentError !== null) return reject(componentError);
    const value = get("component") as string;
    if (!registry.components.includes(value as LogComponent)) return reject("INVALID_COMPONENT");
    component = value as LogComponent;
  }
  if (has("correlation_id")) {
    const correlationError = stringError(get("correlation_id"));
    if (correlationError !== null) return reject(correlationError);
    const value = get("correlation_id") as string;
    if (!UUID_V4.test(value)) return reject("INVALID_ID");
    correlationId = value;
  }
  const expectedLevel = event === "http.request.completed" && statusCode !== undefined ? (statusCode < 400 ? "info" : statusCode < 500 ? "warn" : "error") : event === "page.render.completed" ? "info" : "error";
  if (level !== expectedLevel) return reject("LEVEL_MISMATCH");
  const correlation = correlationId !== undefined ? { correlation_id: correlationId } : {};
  const optionalComponent = component !== undefined ? { component } : {};
  const optionalError = errorCode !== undefined ? { error_code: errorCode as ErrorCode } : {};
  if (event === "http.request.completed") return { ok: true, value: { timestamp, level: level as "info" | "warn" | "error", event, request_id: requestId as string, route: route as RouteTemplate, http_method: httpMethod as LogHttpMethod, status_code: statusCode as number, duration_ms: durationMs as number, ...correlation, ...optionalComponent, ...optionalError } };
  if (event === "http.request.unhandled") return { ok: true, value: { timestamp, level: "error", event, request_id: requestId as string, route: route as RouteTemplate, http_method: httpMethod as LogHttpMethod, status_code: statusCode as number, duration_ms: durationMs as number, error_code: "UNHANDLED_REQUEST", ...correlation, ...optionalComponent } };
  if (event === "app.startup.failed") return { ok: true, value: { timestamp, level: "error", event, error_code: "APP_STARTUP_FAILED", ...correlation, ...(component !== undefined ? { component: "web" as const } : {}) } };
  if (event === "page.render.completed") return { ok: true, value: { timestamp, level: "info", event, route: route as PageRouteTemplate, duration_ms: durationMs as number } };
  if (event === "page.render.failed") return { ok: true, value: { timestamp, level: "error", event, route: route as PageRouteTemplate, duration_ms: durationMs as number, error_code: "PAGE_RENDER_FAILED" } };
  return { ok: true, value: { timestamp, level: "error", event: "logging.schema_rejected", error_code: "LOG_SCHEMA_REJECTED" } };
}

export function validateLogEvent(input: unknown): LogValidationResult {
  try {
    return validate(input);
  } catch {
    return reject("INVALID_INPUT");
  }
}
