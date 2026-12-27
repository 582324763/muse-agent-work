import { NextResponse, type NextRequest } from "next/server";
import { buildCspHeader, createNonce, CSP_NONCE_HEADER } from "./lib/security/csp";
import {
  createRateLimiter,
  resolveClientKey,
  UNTRUSTED_CLIENT_KEY
} from "./lib/security/rate-limit";

/** T405: per-instance API limits; no external storage or paid service. */
const readLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
const writeLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const RATE_LIMITED_BODY = JSON.stringify({
  error: { code: "RATE_LIMITED", message: "Too many requests. Please try again later." }
});
const UNTRUSTED_PEER_HEADER = "x-rate-limit-peer";

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  let diagnosticHeaders: Record<string, string> = {};
  if (pathname.startsWith("/api/")) {
    const isWrite = !["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase());
    const clientKey = resolveClientKey(request.headers);
    // Observable, non-sensitive marker: no trusted peer key means the shared
    // "untrusted" bucket, never silently merged into an identified client's bucket.
    diagnosticHeaders =
      clientKey === UNTRUSTED_CLIENT_KEY ? { [UNTRUSTED_PEER_HEADER]: "untrusted" } : {};
    const bucket = `${isWrite ? "w" : "r"}:${clientKey}`;
    const decision = (isWrite ? writeLimiter : readLimiter).check(bucket);
    if (!decision.allowed) {
      // Generic body: no IP, bucket key, counters or internal config exposure.
      return new NextResponse(RATE_LIMITED_BODY, {
        status: 429,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "retry-after": String(decision.retryAfterSeconds),
          ...diagnosticHeaders
        }
      });
    }
  }
  const nonce = createNonce();
  const csp = buildCspHeader(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(CSP_NONCE_HEADER, nonce);
  // Next.js 15 parses the nonce from the request's content-security-policy
  // (or -report-only) script-src/default-src; x-nonce alone is never read.
  requestHeaders.set("content-security-policy", csp);
  const response = NextResponse.next({
    request: { headers: requestHeaders },
    headers: diagnosticHeaders
  });
  if (process.env.NODE_ENV === "production") {
    response.headers.set("content-security-policy", csp);
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
