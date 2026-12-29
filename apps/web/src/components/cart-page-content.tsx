"use client";

import { buttonClassName } from "../../../../packages/ui/src/components/button";
import { Card, CardBody } from "../../../../packages/ui/src/components/card";
import { Skeleton, SkeletonGroup } from "../../../../packages/ui/src/components/skeleton";
import type { ReactNode } from "react";
import { formatUsdMinor, useCart } from "./cart-context";
import type { CartThumbnail } from "./cart-line-item";
import { CartLineList } from "./cart-line-item";
import { formatTemplate, t } from "./home-i18n";

const CHECKOUT_PATH = "/en/checkout";
const COLLECTIONS_PATH = "/en/collections";

export function CartPageStage({ children }: { children: ReactNode }) {
  return <div className="cart-page__stage">{children}</div>;
}

export function CartPageSkeleton() {
  return (
    <Card>
      <CardBody>
        <SkeletonGroup loadingLabel={t("cart.loading.label")} className="cart-page__skeleton">
          <Skeleton variant="line-sm" />
          <Skeleton variant="card" className="cart-page__skeleton-row" />
          <Skeleton variant="card" className="cart-page__skeleton-row" />
          <Skeleton variant="line-md" />
        </SkeletonGroup>
      </CardBody>
    </Card>
  );
}

export function CartPageContent({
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

  if (status === "loading") {
    return (
      <CartPageStage>
        <CartPageSkeleton />
      </CartPageStage>
    );
  }

  if (status === "error" || loadError) {
    return (
      <CartPageStage>
        <Card>
          <CardBody className="cart-state cart-state--error" role="alert">
            <h2 className="lumora-text-h2">{t("cart.error.title")}</h2>
            <p className="lumora-text-body">{loadError?.message ?? t("cart.errors.UNKNOWN")}</p>
            <p className="lumora-text-sm">{t("cart.error.body")}</p>
            <button
              type="button"
              className={buttonClassName({ variant: "outline", size: "md" })}
              onClick={() => void refreshCart()}
            >
              {t("cart.error.retry")}
            </button>
          </CardBody>
        </Card>
      </CartPageStage>
    );
  }

  return (
    <CartPageStage>
      <div className="cart-page__grid">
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
          <Card>
            <CardBody className="cart-state">
              <h2 className="lumora-text-h2">{t("cart.empty.title")}</h2>
              <p className="lumora-text-body">{t("cart.empty.body")}</p>
              <a
                href={COLLECTIONS_PATH}
                className={buttonClassName({ variant: "primary", size: "md" })}
              >
                {t("cart.empty.action")}
              </a>
            </CardBody>
          </Card>
        ) : (
          <>
            <Card>
              <CardBody>
                <CartLineList items={cart.items} thumbnails={thumbnails} />
              </CardBody>
            </Card>
            <section className="cart-summary" aria-labelledby="cart-summary-title">
              <Card>
                <CardBody>
                  <h2 id="cart-summary-title" className="lumora-text-h2">
                    {t("cart.summary.title")}
                  </h2>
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
                      <dd
                        className="lumora-numeric"
                        data-cart-subtotal={cart.quote.subtotal.amountMinor}
                      >
                        {formatUsdMinor(cart.quote.subtotal.amountMinor)}
                      </dd>
                    </div>
                    <div className="cart-summary__row cart-summary__row--total">
                      <dt className="lumora-text-body">{t("cart.summary.totalLabel")}</dt>
                      <dd
                        className="lumora-numeric"
                        data-cart-total={cart.quote.grandTotal.amountMinor}
                      >
                        {formatUsdMinor(cart.quote.grandTotal.amountMinor)}
                      </dd>
                    </div>
                  </dl>
                  <p className="lumora-text-sm cart-summary__note">{t("cart.summary.priceNote")}</p>
                  <p className="lumora-text-sm cart-summary__note">{t("cart.summary.taxNote")}</p>
                  <p className="lumora-text-sm cart-summary__note">
                    {t("cart.summary.noOrderNote")}
                  </p>
                  <a
                    href={CHECKOUT_PATH}
                    className={buttonClassName({ variant: "outline", size: "md", fullWidth: true })}
                    aria-label={t("cart.summary.checkoutActionLabel")}
                  >
                    {t("cart.summary.checkoutNote")}
                  </a>
                </CardBody>
              </Card>
            </section>
          </>
        )}
      </div>
    </CartPageStage>
  );
}
