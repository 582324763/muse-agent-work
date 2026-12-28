import type { Page, Request } from "@playwright/test";

/**
 * Soft-launch network audit (PLAN v1.2: catalog + cart only, checkout Coming soon).
 *
 * The audit records every request the browser issues and fails the run when any
 * order/checkout/payment endpoint is touched or any request leaves the app origin
 * (Stripe, PayPal, webhook callbacks and any other third party). It never
 * intercepts, stubs or rewrites a request: the storefront flow runs against the
 * real application code and the in-memory repositories.
 */

/** Endpoints that must not exist in the soft launch. */
export const FORBIDDEN_API_PATHS = ["/api/orders", "/api/checkout", "/api/payments"] as const;

/** Third-party payment / callback providers that must never be contacted. */
export const FORBIDDEN_URL_KEYWORDS = ["stripe", "paypal", "webhook"] as const;

export interface AuditedRequest {
  method: string;
  url: string;
}

export class NetworkAudit {
  private readonly seen: AuditedRequest[] = [];

  constructor(page: Page) {
    page.on("request", (request: Request) => {
      this.seen.push({ method: request.method(), url: request.url() });
    });
  }

  /** Every recorded request, including data:/blob: URLs. */
  get requests(): readonly AuditedRequest[] {
    return this.seen;
  }

  /** Recorded request paths (data:/blob: URLs are skipped). */
  paths(): string[] {
    return this.seen.map((entry) => this.parse(entry.url)?.pathname).filter(isString);
  }

  /** Recorded requests whose path starts with `prefix`. */
  requestsForPath(prefix: string): AuditedRequest[] {
    return this.seen.filter((entry) => {
      const pathname = this.parse(entry.url)?.pathname;
      return pathname !== undefined && (pathname === prefix || pathname.startsWith(`${prefix}/`));
    });
  }

  /** Human-readable violations; empty when the run stayed inside the app. */
  violations(origin: string): string[] {
    const problems: string[] = [];

    for (const entry of this.seen) {
      const parsed = this.parse(entry.url);
      if (!parsed) continue;

      if (parsed.origin !== origin) {
        problems.push(`${entry.method} ${entry.url} -> external origin ${parsed.origin}`);
      }

      for (const forbidden of FORBIDDEN_API_PATHS) {
        if (parsed.pathname === forbidden || parsed.pathname.startsWith(`${forbidden}/`)) {
          problems.push(`${entry.method} ${entry.url} -> forbidden path ${forbidden}`);
        }
      }

      const lowered = entry.url.toLowerCase();
      for (const keyword of FORBIDDEN_URL_KEYWORDS) {
        if (lowered.includes(keyword)) {
          problems.push(`${entry.method} ${entry.url} -> forbidden provider keyword ${keyword}`);
        }
      }
    }

    return problems;
  }

  private parse(url: string): URL | null {
    if (url.startsWith("data:") || url.startsWith("blob:")) return null;
    try {
      return new URL(url);
    } catch {
      return null;
    }
  }
}

function isString(value: string | undefined): value is string {
  return typeof value === "string";
}
