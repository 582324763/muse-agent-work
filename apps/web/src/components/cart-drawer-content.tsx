"use client";

import { Skeleton, SkeletonGroup } from "../../../../packages/ui/src/components/skeleton";
import { buttonClassName } from "../../../../packages/ui/src/components/button";
import type { CartThumbnail } from "./cart-line-item";
import { CartLineList } from "./cart-line-item";
import { formatUsdMinor, useCart } from "./cart-context";
import { formatTemplate, t } from "./home-i18n";

const CART_PATH = "/en/cart";
const CHECKOUT_PATH = "/en/checkout";
const COLLECTIONS_PATH = "/en/collections";

export function CartDrawerSkeleton() {
  return (
    <SkeletonGroup loadingLabel={t("cart.loading.label")} className="cart-drawer__skeleton">
      <Skeleton variant="card" className="cart-drawer__skeleton-row" />
      <Skeleton variant="card" className="cart-drawer__skeleton-row" />
      <Skeleton variant="line-md" />
    </SkeletonGroup>
  );
}

export function CartDrawerContent({
  thumbnails = {}
}: {
  thumbnails?: Readonly<Record<string, CartThumbnail>>;
}) {
  const {
    cart,
    status,
    loadError,
    actionError,
    staleItemsNotice,
    totalQuantity,
    refreshCart,
    clearActionError
  } = useCart();

  if (status === "loading") return <CartDrawerSkeleton />;

  if (status === "error" || loadError) {
    return (
      <div className="cart-state cart-state--error" role="alert">
        <h3 className="lumora-text-h3">{t("cart.error.title")}</h3>
        <p className="lumora-text-sm">{loadError?.message ?? t("cart.errors.UNKNOWN")}</p>
        <p className="lumora-text-sm">{t("cart.error.body")}</p>
        <button
          type="button"
          className={buttonClassName({ variant: "outline", size: "md" })}
          onClick={() => void refreshCart()}
        >
          {t("cart.error.retry")}
        </button>
      </div>
    );
  }

  return (
    <div className="cart-drawer__body">
      {actionError && (
        <div className="cart-alert" role="alert">
          <p className="lumora-text-sm">{actionError.message}</p>
          <button
            type="button"
            className="cart-alert__dismiss"
            aria-label={t("cart.error.dismiss")}
            onClick={clearActionError}
          >
            ×
          </button>
        </div>
      )}
      {staleItemsNotice && (
        <p className="lumora-text-sm cart-notice" role="status">
          {t("cart.error.staleItems")}
        </p>
      )}

      {!cart || cart.items.length === 0 ? (
        <div className="cart-state">
          <h3 className="lumora-text-h3">{t("cart.empty.title")}</h3>
          <p className="lumora-text-sm">{t("cart.empty.body")}</p>
          <a
            href={COLLECTIONS_PATH}
            className={buttonClassName({ variant: "primary", size: "md" })}
          >
            {t("cart.empty.action")}
          </a>
        </div>
      ) : (
        <>
          <CartLineList items={cart.items} thumbnails={thumbnails} compact />
          <div className="cart-summary cart-summary--compact">
            <h3 className="lumora-text-h3">{t("cart.summary.title")}</h3>
            <p className="lumora-text-sm">
              {formatTemplate(
                totalQuantity === 1
                  ? t("cart.summary.itemCountSingular")
                  : t("cart.summary.itemCountPlural"),
                { count: totalQuantity }
              )}
            </p>
            <dl className="cart-summary__rows">
              <div className="cart-summary__row">
                <dt className="lumora-text-sm">{t("cart.summary.subtotalLabel")}</dt>
                <dd className="lumora-numeric" data-cart-subtotal={cart.quote.subtotal.amountMinor}>
                  {formatUsdMinor(cart.quote.subtotal.amountMinor)}
                </dd>
              </div>
              <div className="cart-summary__row cart-summary__row--total">
                <dt className="lumora-text-body">{t("cart.summary.totalLabel")}</dt>
                <dd className="lumora-numeric" data-cart-total={cart.quote.grandTotal.amountMinor}>
                  {formatUsdMinor(cart.quote.grandTotal.amountMinor)}
                </dd>
              </div>
            </dl>
            <p className="lumora-text-sm cart-summary__note">{t("cart.summary.priceNote")}</p>
            <p className="lumora-text-sm cart-summary__note">{t("cart.summary.taxNote")}</p>
            <p className="lumora-text-sm cart-summary__note">{t("cart.summary.noOrderNote")}</p>
            <a
              href={CHECKOUT_PATH}
              className={buttonClassName({ variant: "outline", size: "md", fullWidth: true })}
              aria-label={t("cart.summary.checkoutActionLabel")}
            >
              {t("cart.summary.checkoutNote")}
            </a>
            <a
              href={CART_PATH}
              className={buttonClassName({ variant: "outline", size: "md", fullWidth: true })}
            >
              {t("cart.summary.viewCart")}
            </a>
          </div>
        </>
      )}
    </div>
  );
}
