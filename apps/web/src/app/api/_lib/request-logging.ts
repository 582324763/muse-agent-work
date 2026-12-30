import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { ErrorCode } from "@lumora/core/contracts";
import { emitLogEvent, type EmitLogEvent } from "../../../lib/observability/log-emitter";
import type { LogHttpMethod, LogLevel, RouteTemplate } from "../../../lib/observability/log-schema";
export type RequestLogRoute = Readonly<{ method: LogHttpMethod; path: RouteTemplate }>;
export interface RequestLogHandle {
  completed(status: number, errorCode?: ErrorCode): void;
  unhandled(status: number): void;
}
const levelFor = (status: number): LogLevel =>
  status < 400 ? "info" : status < 500 ? "warn" : "error";
/** Starts request observation; never throws and falls back to a no-op handle. */
export function startRequestLog(
  route: RequestLogRoute,
  deps?: {
    readonly emit?: EmitLogEvent;
    readonly now?: () => number;
    readonly newId?: () => string;
  }
): RequestLogHandle {
  let emit: EmitLogEvent;
  let now: () => number;
  let requestId: string;
  let startedAt: number;
  try {
    emit = deps?.emit ?? emitLogEvent;
    now = deps?.now ?? (() => performance.now());
    requestId = (deps?.newId ?? randomUUID)();
    startedAt = now();
  } catch {
    return { completed() {}, unhandled() {} };
  }
  let finished = false;
  const record = (
    event: "http.request.completed" | "http.request.unhandled",
    level: LogLevel,
    status: number,
    errorCode?: ErrorCode | "UNHANDLED_REQUEST"
  ): Record<string, unknown> => ({
    timestamp: new Date().toISOString(),
    level,
    event,
    request_id: requestId,
    route: route.path,
    http_method: route.method,
    status_code: status,
    duration_ms: Math.round(Math.max(0, now() - startedAt) * 1000) / 1000,
    ...(errorCode === undefined ? {} : { error_code: errorCode })
  });
  const emitOnce = (build: () => Record<string, unknown>): void => {
    if (finished) return;
    finished = true;
    try {
      emit(build());
    } catch {
      /* fail-open */
    }
  };
  return {
    completed(status, errorCode) {
      emitOnce(() => record("http.request.completed", levelFor(status), status, errorCode));
    },
    unhandled(status) {
      emitOnce(() => record("http.request.unhandled", "error", status, "UNHANDLED_REQUEST"));
    }
  };
}
