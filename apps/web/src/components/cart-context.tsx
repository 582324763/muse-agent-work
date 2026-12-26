"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import type { ApiError, Cart, ErrorCode } from "@lumora/core/contracts";
import { formatTemplate, hasMessage, t } from "./home-i18n";

/** Frozen contract bounds: PositiveQuantitySchema in @lumora/core/contracts. */
export const CART_QUANTITY_MIN = 1;
export const CART_QUANTITY_MAX = 99;

export type CartErrorCode = ErrorCode | "NETWORK_ERROR" | "UNKNOWN";

export interface CartError {
  code: CartErrorCode;
  message: string;
}

export interface CartMutationResult {
  ok: boolean;
  error?: CartError;
}

export interface CartContextValue {
  /** Server cart DTO; null means no cart cookie yet (empty cart), never a fabricated cart. */
  cart: Cart | null;
  status: "loading" | "ready" | "error";
  loadError: CartError | null;
  actionError: CartError | null;
  pendingVariantId: string | null;
  announcement: string;
  staleItemsNotice: boolean;
  totalQuantity: number;
  refreshCart: () => Promise<void>;
  clearActionError: () => void;
  addItem: (variantId: string, quantity: number) => Promise<CartMutationResult>;
  updateQuantity: (variantId: string, quantity: number) => Promise<CartMutationResult>;
  removeItem: (variantId: string) => Promise<CartMutationResult>;
}

const CartContext = createContext<CartContextValue | null>(null);

/** USD catalog display formatter; amountMinor is always the server integer cents value. */
export function formatUsdMinor(amountMinor: number): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    return t("cart.errors.UNKNOWN");
  }
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    amountMinor / 100
  );
}

export function cartErrorMessage(code: CartErrorCode): string {
  const key = `cart.errors.${code}`;
  return hasMessage(key) ? t(key) : t("cart.errors.UNKNOWN");
}

function isCartShape(value: unknown): value is Cart {
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.items) || record.quote === null || typeof record.quote !== "object") {
    return false;
  }
  const quote = record.quote as Record<string, unknown>;
  return (
    typeof quote.subtotal === "object" &&
    quote.subtotal !== null &&
    typeof quote.grandTotal === "object" &&
    quote.grandTotal !== null &&
    Array.isArray(quote.lines)
  );
}

export interface ParsedCartResponse {
  cart?: Cart;
  error?: CartError;
}

/** Parses the frozen T104 `{ data: Cart }` / `{ error: ApiError }` envelopes. */
export async function parseCartResponse(response: Response): Promise<ParsedCartResponse> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { error: { code: "NETWORK_ERROR", message: cartErrorMessage("NETWORK_ERROR") } };
  }

  if (!response.ok) {
    const errorObject =
      body !== null && typeof body === "object" && "error" in body
        ? (body as { error?: ApiError["error"] }).error
        : undefined;
    const code = typeof errorObject?.code === "string" ? errorObject.code : "UNKNOWN";
    return {
      error: { code: code as CartErrorCode, message: cartErrorMessage(code as CartErrorCode) }
    };
  }

  const data =
    body !== null && typeof body === "object" && "data" in body
      ? (body as { data?: unknown }).data
      : undefined;
  if (!isCartShape(data)) {
    return { error: { code: "UNKNOWN", message: cartErrorMessage("UNKNOWN") } };
  }
  return { cart: data };
}

export function hasDisappearedCartItems(
  previous: Cart | null,
  next: Cart | null,
  options?: { intentionalVariantId?: string }
): boolean {
  if (previous === null || next === null) return false;
  return previous.items.some(
    (item) =>
      item.variantId !== options?.intentionalVariantId &&
      !next.items.some((current) => current.variantId === item.variantId)
  );
}

export type CartLoadResolution =
  | { kind: "cart"; cart: Cart | null }
  | { kind: "error"; error: CartError };

export function resolveCartLoad(parsed: ParsedCartResponse): CartLoadResolution {
  if (parsed.error) {
    if (parsed.error.code === "UNAUTHENTICATED") return { kind: "cart", cart: null };
    return { kind: "error", error: parsed.error };
  }
  return { kind: "cart", cart: parsed.cart ?? null };
}

async function requestCart(
  url: string,
  init?: RequestInit
): Promise<{ response?: Response; error?: CartError }> {
  try {
    const response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store"
    });
    return { response };
  } catch {
    return { error: { code: "NETWORK_ERROR", message: cartErrorMessage("NETWORK_ERROR") } };
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [status, setStatus] = useState<CartContextValue["status"]>("loading");
  const [loadError, setLoadError] = useState<CartError | null>(null);
  const [actionError, setActionError] = useState<CartError | null>(null);
  const [pendingVariantId, setPendingVariantId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [staleItemsNotice, setStaleItemsNotice] = useState(false);
  const cartRef = useRef<Cart | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyCart = useCallback(
    (next: Cart | null, options?: { intentionalVariantId?: string }) => {
      const disappeared = hasDisappearedCartItems(cartRef.current, next, options);
      cartRef.current = next;
      if (mountedRef.current) {
        setCart(next);
        setStaleItemsNotice(disappeared);
        setLoadError(null);
        setActionError(null);
        setStatus("ready");
      }
    },
    []
  );

  const refreshCart = useCallback(async () => {
    if (mountedRef.current) setStatus("loading");
    const { response, error: transportError } = await requestCart("/api/cart");
    if (!mountedRef.current) return;
    if (transportError || !response) {
      setStatus("error");
      setLoadError(
        transportError ?? {
          code: "NETWORK_ERROR",
          message: cartErrorMessage("NETWORK_ERROR")
        }
      );
      return;
    }
    const parsed = await parseCartResponse(response);
    if (!mountedRef.current) return;
    const resolved = resolveCartLoad(parsed);
    if (resolved.kind === "error") {
      setStatus("error");
      setLoadError(resolved.error);
      return;
    }
    applyCart(resolved.cart);
  }, [applyCart]);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const clearActionError = useCallback(() => {
    setActionError(null);
  }, []);

  const addItem = useCallback(
    async (variantId: string, quantity: number): Promise<CartMutationResult> => {
      const safeQuantity = Math.min(
        Math.max(Math.trunc(quantity), CART_QUANTITY_MIN),
        CART_QUANTITY_MAX
      );
      setActionError(null);
      setPendingVariantId(variantId);
      const { response, error: transportError } = await requestCart("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantId, quantity: safeQuantity })
      });
      if (!mountedRef.current) return { ok: false };
      const parsed: ParsedCartResponse = transportError
        ? { error: transportError }
        : response
          ? await parseCartResponse(response)
          : { error: { code: "NETWORK_ERROR", message: cartErrorMessage("NETWORK_ERROR") } };
      if (!mountedRef.current) return { ok: false };
      setPendingVariantId(null);
      if (parsed.error || !parsed.cart) {
        const error = parsed.error ?? {
          code: "UNKNOWN" as const,
          message: cartErrorMessage("UNKNOWN")
        };
        setActionError(error);
        return { ok: false, error };
      }
      applyCart(parsed.cart);
      const line = parsed.cart.items.find((item) => item.variantId === variantId);
      setAnnouncement(formatTemplate(t("cart.announcement.added"), { title: line?.title ?? "" }));
      return { ok: true };
    },
    [applyCart]
  );

  const updateQuantity = useCallback(
    async (variantId: string, quantity: number): Promise<CartMutationResult> => {
      const safeQuantity = Math.min(
        Math.max(Math.trunc(quantity), CART_QUANTITY_MIN),
        CART_QUANTITY_MAX
      );
      setActionError(null);
      setPendingVariantId(variantId);
      const { response, error: transportError } = await requestCart(
        `/api/cart/items/${encodeURIComponent(variantId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quantity: safeQuantity })
        }
      );
      if (!mountedRef.current) return { ok: false };
      const parsed: ParsedCartResponse = transportError
        ? { error: transportError }
        : response
          ? await parseCartResponse(response)
          : { error: { code: "NETWORK_ERROR", message: cartErrorMessage("NETWORK_ERROR") } };
      if (!mountedRef.current) return { ok: false };
      setPendingVariantId(null);
      if (parsed.error || !parsed.cart) {
        const error = parsed.error ?? {
          code: "UNKNOWN" as const,
          message: cartErrorMessage("UNKNOWN")
        };
        setActionError(error);
        if (error.code === "CART_ITEM_NOT_FOUND" || error.code === "UNAUTHENTICATED") {
          void refreshCart();
        }
        return { ok: false, error };
      }
      applyCart(parsed.cart);
      const line = parsed.cart.items.find((item) => item.variantId === variantId);
      setAnnouncement(formatTemplate(t("cart.announcement.updated"), { title: line?.title ?? "" }));
      return { ok: true };
    },
    [applyCart, refreshCart]
  );

  const removeItem = useCallback(
    async (variantId: string): Promise<CartMutationResult> => {
      const existing = cartRef.current?.items.find((item) => item.variantId === variantId);
      setActionError(null);
      setPendingVariantId(variantId);
      const { response, error: transportError } = await requestCart(
        `/api/cart/items/${encodeURIComponent(variantId)}`,
        { method: "DELETE" }
      );
      if (!mountedRef.current) return { ok: false };
      const parsed: ParsedCartResponse = transportError
        ? { error: transportError }
        : response
          ? await parseCartResponse(response)
          : { error: { code: "NETWORK_ERROR", message: cartErrorMessage("NETWORK_ERROR") } };
      if (!mountedRef.current) return { ok: false };
      setPendingVariantId(null);
      if (parsed.error || !parsed.cart) {
        const error = parsed.error ?? {
          code: "UNKNOWN" as const,
          message: cartErrorMessage("UNKNOWN")
        };
        setActionError(error);
        if (error.code === "CART_ITEM_NOT_FOUND" || error.code === "UNAUTHENTICATED") {
          void refreshCart();
        }
        return { ok: false, error };
      }
      applyCart(parsed.cart, { intentionalVariantId: variantId });
      setAnnouncement(
        formatTemplate(t("cart.announcement.removed"), { title: existing?.title ?? "" })
      );
      return { ok: true };
    },
    [applyCart, refreshCart]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      cart,
      status,
      loadError,
      actionError,
      pendingVariantId,
      announcement,
      staleItemsNotice,
      totalQuantity: (cart?.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
      refreshCart,
      clearActionError,
      addItem,
      updateQuantity,
      removeItem
    }),
    [
      cart,
      status,
      loadError,
      actionError,
      pendingVariantId,
      announcement,
      staleItemsNotice,
      refreshCart,
      clearActionError,
      addItem,
      updateQuantity,
      removeItem
    ]
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <div className="lumora-visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used inside CartProvider");
  }
  return context;
}
