import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCspHeader, createNonce, CSP_NONCE_HEADER } from "../../apps/web/src/lib/security/csp";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("T405 security headers and CSP", () => {
  it("keeps Next config and sets hardening headers", async () => {
    const config = (await import("../../apps/web/next.config.mjs")).default;
    expect(config.transpilePackages).toEqual(["@lumora/config", "@lumora/core", "@lumora/db"]);
    expect(config.eslint).toEqual({ ignoreDuringBuilds: true });
    expect(typeof config.webpack).toBe("function");
    const [entry] = await config.headers();
    const headers = new Map<string, string>(
      entry.headers.map((h: { key: string; value: string }) => [h.key.toLowerCase(), h.value])
    );
    expect(entry.source).toBe("/(.*)");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("permissions-policy")).toContain("payment=()");
    expect(headers.get("strict-transport-security")).toContain("max-age=");
    expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(headers.has("content-security-policy")).toBe(false);
  });

  it("builds nonce CSP without unsafe-eval or script unsafe-inline", () => {
    const nonce = createNonce();
    expect(Buffer.from(nonce, "base64").byteLength).toBe(18);
    expect(createNonce()).not.toBe(nonce);
    expect(() => buildCspHeader("bad\r\nnonce")).toThrow("Invalid CSP nonce");
    const csp = buildCspHeader(nonce);
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}'`);
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp.split("; ").find((d) => d.startsWith("script-src"))).not.toContain("unsafe-inline");
  });

  it("passes nonce CSP to the Next renderer and sets the same CSP in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { middleware } = await import("../../apps/web/src/middleware");
    const response = middleware({
      method: "GET",
      nextUrl: new URL("http://localhost/en"),
      headers: new Headers()
    } as never);
    const csp = response.headers.get("content-security-policy");
    const nonce = csp?.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{24}$/);
    const requestCsp = response.headers.get("x-middleware-request-content-security-policy");
    expect(requestCsp).toBe(csp);
    expect(requestCsp).toContain(`'nonce-${nonce}'`);
    expect(response.headers.get(`x-middleware-request-${CSP_NONCE_HEADER}`)).toBe(nonce);
  });

  it("forces dynamic rendering for nonce CSP at the root layout", () => {
    const layout = readFileSync(
      fileURLToPath(new URL("../../apps/web/src/app/layout.tsx", import.meta.url)),
      "utf8"
    );
    expect(layout).toContain('export const dynamic = "force-dynamic";');
  });
});
