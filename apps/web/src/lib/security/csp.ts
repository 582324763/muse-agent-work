/** T405: per-request nonce CSP for Next.js App Router (no unsafe-eval/script inline). */
export const CSP_NONCE_HEADER = "x-nonce";
const NONCE_PATTERN = /^[A-Za-z0-9+/_-]{16,64}$/;
/** 144-bit random nonce, unpadded base64; Edge and Node compatible. */
export function createNonce(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Next.js forwards `x-nonce` to inline scripts; only style-src keeps 'unsafe-inline'. */
export function buildCspHeader(nonce: string): string {
  if (!NONCE_PATTERN.test(nonce)) throw new Error("Invalid CSP nonce");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests"
  ].join("; ");
}
