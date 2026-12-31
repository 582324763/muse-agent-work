import { performance } from "node:perf_hooks";
import { emitLogEvent, type EmitLogEvent } from "./log-emitter";
import type { PageRouteTemplate } from "./log-schema";

export interface PageRenderObserverOptions {
  readonly emit?: EmitLogEvent;
  readonly now?: () => number;
}

type TerminalRecord = Record<string, unknown>;

const monotonicNow = (): number => performance.now();
function readNow(now: () => number): number | undefined {
  try {
    const value = now();
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
function elapsedMs(startedAt: number | undefined, endedAt: number | undefined): number {
  if (startedAt === undefined || endedAt === undefined) return 0;
  const delta = endedAt - startedAt;
  if (!Number.isFinite(delta) || delta <= 0) return 0;
  const rounded = Math.round(delta * 1000) / 1000;
  return Number.isFinite(rounded) && rounded >= 0 ? rounded : 0;
}
function isPromiseLike(value: unknown): boolean {
  try {
    return (
      (typeof value === "object" || typeof value === "function") &&
      value !== null &&
      typeof (value as { readonly then?: unknown }).then === "function"
    );
  } catch {
    return false;
  }
}
function absorb(result: unknown): void {
  if (isPromiseLike(result)) {
    void Promise.resolve(result).then(
      () => undefined,
      () => undefined
    );
  }
}
/** Executes a page handler and records exactly one terminal event without altering its outcome. */
export function observePageRender<T>(
  route: PageRouteTemplate,
  render: () => T,
  options?: PageRenderObserverOptions
): T {
  let emit: EmitLogEvent = emitLogEvent;
  let now: () => number = monotonicNow;
  try {
    if (options?.emit !== undefined) emit = options.emit;
    if (options?.now !== undefined) now = options.now;
  } catch {
    emit = emitLogEvent;
    now = monotonicNow;
  }
  const startedAt = readNow(now);
  const finish = (failed: boolean): void => {
    try {
      const durationMs = elapsedMs(startedAt, readNow(now));
      const record: TerminalRecord = {
        timestamp: new Date().toISOString(),
        level: failed ? "error" : "info",
        event: failed ? "page.render.failed" : "page.render.completed",
        route,
        duration_ms: durationMs,
        ...(failed ? { error_code: "PAGE_RENDER_FAILED" } : {})
      };
      absorb(emit(record));
    } catch {
      /* fail-open: logging never changes the page outcome */
    }
  };
  let result: T;
  try {
    result = render();
  } catch (error) {
    finish(true);
    throw error;
  }
  if (!isPromiseLike(result)) {
    finish(false);
    return result;
  }
  try {
    (result as unknown as PromiseLike<unknown>).then(
      () => finish(false),
      () => finish(true)
    );
  } catch {
    finish(false);
  }
  return result;
}
