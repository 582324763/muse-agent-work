import { EVENT_REGISTRY, isSensitiveKey, type LogEventName } from "./log-schema";
import { createStdoutSink, type LogSink, type LogWriteStatus } from "./stdout-log-sink";
import { validateLogEvent } from "./validate-log-event";

export interface LogEmitterOptions {
  readonly sink?: LogSink;
}

export type LogEmitResult =
  | { readonly ok: true; readonly status: "written" | "backpressured" }
  | { readonly ok: false; readonly status: "write_failed" }
  | {
      readonly ok: false;
      readonly status: "rejected";
      readonly fallback: LogWriteStatus | "not_attempted";
    };

export type EmitLogEvent = (input: unknown) => LogEmitResult;

const REJECTED_EVENT: LogEventName = "logging.schema_rejected";
const REJECTED_CODE = "LOG_SCHEMA_REJECTED";
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;

const hasOwn = (target: object, key: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(target, key);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasControl(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      return true;
    }
  }
  return false;
}

function readScalar(record: Record<string, unknown>, key: string): string | number | null {
  const desc = Object.getOwnPropertyDescriptor(record, key);
  if (desc === undefined || !("value" in desc) || !desc.enumerable) return null;
  const value: unknown = desc.value;
  if (typeof value === "string") return hasControl(value) ? null : value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function normalize(record: unknown): Record<string, unknown> | null {
  if (!isPlainObject(record)) return null;
  const keys = Reflect.ownKeys(record);
  for (const key of keys) if (typeof key !== "string" || isSensitiveKey(key)) return null;
  const event = readScalar(record, "event");
  if (typeof event !== "string" || !hasOwn(EVENT_REGISTRY, event)) return null;
  const registry = EVENT_REGISTRY[event as LogEventName];
  const allowed = new Set<string>([...registry.required, ...registry.optional]);
  for (const key of keys) if (!allowed.has(key as string)) return null;
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const field of registry.required) {
    const value = readScalar(record, field);
    if (value === null) return null;
    out[field] = value;
  }
  for (const field of registry.optional) {
    if (!hasOwn(record, field)) continue;
    const value = readScalar(record, field);
    if (value === null) return null;
    out[field] = value;
  }
  return out;
}

function normalizeAndValidate(record: unknown): Record<string, unknown> | null {
  const normalized = normalize(record);
  if (normalized === null) return null;
  const result: unknown = validateLogEvent(normalized);
  if (typeof result !== "object" || result === null || !("ok" in result) || result.ok !== true) {
    return null;
  }
  return normalized;
}

function serialize(record: unknown): string | null {
  const normalized = normalizeAndValidate(record);
  if (normalized === null) return null;
  let json: unknown;
  try {
    json = JSON.stringify(normalized);
  } catch {
    return null;
  }
  if (typeof json !== "string" || !PRINTABLE_ASCII.test(json) || json.includes("\\")) return null;
  if (json.trim() !== json || json[0] !== "{" || json[json.length - 1] !== "}") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const reparsed = normalizeAndValidate(parsed);
  if (reparsed === null) return null;
  let reserialized: unknown;
  try {
    reserialized = JSON.stringify(reparsed);
  } catch {
    return null;
  }
  return reserialized === json ? `${json}\n` : null;
}

function writeLine(sink: LogSink, line: string): LogWriteStatus {
  try {
    const status: unknown = sink.write(line);
    if (status === "written" || status === "backpressured" || status === "failed") return status;
    return "failed";
  } catch {
    return "failed";
  }
}

function rejected(fallback: LogWriteStatus | "not_attempted"): LogEmitResult {
  return { ok: false, status: "rejected", fallback };
}

function firstOk(first: unknown): first is { readonly value: unknown } {
  return (
    typeof first === "object" &&
    first !== null &&
    "ok" in first &&
    first.ok === true &&
    "value" in first
  );
}

function writeGuarded(record: unknown, sink: LogSink, allowFallback: boolean): LogEmitResult {
  try {
    const first: unknown = validateLogEvent(record);
    if (!firstOk(first)) return allowFallback ? writeFallback(sink) : rejected("not_attempted");
    const line = serialize(first.value);
    if (line === null) return allowFallback ? writeFallback(sink) : rejected("not_attempted");
    const status = writeLine(sink, line);
    if (status === "written" || status === "backpressured") return { ok: true, status };
    return allowFallback ? { ok: false, status: "write_failed" } : rejected("failed");
  } catch {
    return allowFallback ? writeFallback(sink) : rejected("not_attempted");
  }
}

function writeFallback(sink: LogSink): LogEmitResult {
  try {
    const record = {
      timestamp: new Date().toISOString(),
      level: "error",
      event: REJECTED_EVENT,
      error_code: REJECTED_CODE
    };
    const result = writeGuarded(record, sink, false);
    if (result.ok) return rejected(result.status);
    return result.status === "rejected" ? result : rejected("failed");
  } catch {
    return rejected("not_attempted");
  }
}

export function createLogEmitter(options?: LogEmitterOptions): EmitLogEvent {
  let injected: LogSink | undefined;
  try {
    injected = options?.sink;
  } catch {
    injected = undefined;
  }
  const sink = injected === undefined ? createStdoutSink() : injected;
  return (input: unknown): LogEmitResult => writeGuarded(input, sink, true);
}

export const emitLogEvent: EmitLogEvent = createLogEmitter();
