import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createCartService, createCatalogService, DomainError } from "@lumora/core/server";

export const LUMORA_CART_COOKIE = "lumora_cart_token";
const CART_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const CART_COOKIE_MAX_AGE_SECONDS = 86_400;

export function getServices() {
  return {
    catalog: createCatalogService(),
    cart: createCartService()
  };
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const segment of header.split(";")) {
    const [key, ...rest] = segment.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

function hashCartToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Existing cart token from HttpOnly cookie; hashed before reaching any port. */
export function requireCartTokenHash(request: Request): string {
  const token = readCookie(request, LUMORA_CART_COOKIE);
  if (!token || !CART_TOKEN_PATTERN.test(token)) {
    throw new DomainError("UNAUTHENTICATED");
  }
  return hashCartToken(token);
}

/** First-time add may mint a cart token and attach it to the response cookie. */
export function resolveOrIssueCartToken(request: Request): {
  tokenHash: string;
  newToken?: string;
} {
  const token = readCookie(request, LUMORA_CART_COOKIE);
  if (token && CART_TOKEN_PATTERN.test(token)) {
    return { tokenHash: hashCartToken(token) };
  }
  const newToken = `${randomUUID().replace(/-/g, "")}${randomUUID().replace(/-/g, "")}`;
  return { tokenHash: hashCartToken(newToken), newToken };
}

export function attachCartCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(LUMORA_CART_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: CART_COOKIE_MAX_AGE_SECONDS
  });
  return response;
}
