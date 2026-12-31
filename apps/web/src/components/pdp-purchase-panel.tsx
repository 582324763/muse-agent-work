"use client";

import { useState, type ChangeEvent } from "react";
import { Badge } from "../../../../packages/ui/src/components/badge";
import { Button } from "../../../../packages/ui/src/components/button";
import { useCart } from "./cart-context";
import { formatTemplate, t } from "./home-i18n";
import { PDP_MAX_QUANTITY, type PdpVariant } from "./pdp-types";

type AddStatus = { kind: "idle" | "adding" | "success" | "error"; message?: string };

/**
 * W1 purchase controls. Variant, USD display price and stock come exclusively
 * from the T104 catalog service via PdpCatalogData; Add to Cart posts only
 * variantId + quantity to /api/cart/items (T204). The server recomputes all
 * cart amounts; no success is claimed unless the T104 API returns the cart.
 */
export function PdpPurchasePanel({ variants }: { variants: readonly PdpVariant[] }) {
  const [selectedVariantId, setSelectedVariantId] = useState(variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [addStatus, setAddStatus] = useState<AddStatus>({ kind: "idle" });
  const { addItem, pendingVariantId } = useCart();

  const selected = variants.find((variant) => variant.id === selectedVariantId) ?? variants[0];
  if (!selected) return null;

  const inStock = selected.stockAvailable > 0;
  const maxQuantity = Math.min(selected.stockAvailable, PDP_MAX_QUANTITY);
  const safeQuantity = Math.min(Math.max(quantity, 1), Math.max(maxQuantity, 1));
  const isAdding = addStatus.kind === "adding" || pendingVariantId === selected.id;

  function selectVariant(id: string) {
    setSelectedVariantId(id);
    const next = variants.find((variant) => variant.id === id);
    const nextMax = next ? Math.min(next.stockAvailable, PDP_MAX_QUANTITY) : 0;
    setQuantity((current) => Math.min(Math.max(current, 1), Math.max(nextMax, 1)));
    setAddStatus({ kind: "idle" });
  }

  function setClampedQuantity(value: number) {
    if (!Number.isFinite(value)) return;
    setQuantity(Math.min(Math.max(Math.trunc(value), 1), Math.max(maxQuantity, 1)));
    setAddStatus({ kind: "idle" });
  }

  function adjustQuantity(delta: number) {
    const next = safeQuantity + delta;
    if (inStock && next >= 1 && next <= maxQuantity) setClampedQuantity(next);
  }

  async function handleAddToCart() {
    if (!selected) return;
    if (!inStock || addStatus.kind === "adding" || pendingVariantId === selected.id) return;
    setAddStatus({ kind: "adding" });
    const result = await addItem(selected.id, safeQuantity);
    if (result.ok) {
      setAddStatus({ kind: "success", message: t("cart.pdp.addSuccess") });
    } else {
      setAddStatus({
        kind: "error",
        message: formatTemplate(t("cart.pdp.addError"), {
          message: result.error?.message ?? t("cart.errors.UNKNOWN")
        })
      });
    }
  }

  function onQuantityInput(event: ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    if (raw === "") return;
    setClampedQuantity(Number(raw));
  }

  return (
    <div className="pdp-purchase__controls">
      <div className="pdp-price-row" role="status" aria-live="polite">
        <p className="lumora-text-h3 lumora-numeric pdp-price" data-pdp-price>
          {selected.priceDisplay}
        </p>
        <Badge variant={inStock ? "in-stock" : "sold-out"} data-pdp-stock={selected.stockAvailable}>
          {inStock ? t("pdp.stock.inStock") : t("pdp.stock.soldOut")}
        </Badge>
        {inStock && (
          <span className="lumora-text-sm pdp-price-row__count">
            {formatTemplate(t("pdp.stock.availableCount"), { count: selected.stockAvailable })}
          </span>
        )}
      </div>

      <fieldset className="pdp-variants">
        <legend className="lumora-text-sm pdp-variants__legend">{t("pdp.variants.legend")}</legend>
        <div className="pdp-variants__list">
          {variants.map((variant) => {
            const label = variant.options
              .map(({ name, value }) =>
                formatTemplate(t("pdp.variants.optionPair"), { name, value })
              )
              .join(t("pdp.variants.optionSeparator"));
            const isSelected = variant.id === selected.id;
            return (
              <label
                key={variant.id}
                className={`pdp-variant${isSelected ? " pdp-variant--selected" : ""}`}
                data-pdp-variant-id={variant.id}
                data-pdp-selected={isSelected ? "true" : undefined}
              >
                <input
                  type="radio"
                  name="pdp-variant"
                  value={variant.id}
                  checked={isSelected}
                  onChange={() => selectVariant(variant.id)}
                  className="pdp-variant__input"
                />
                <span className="pdp-variant__content">
                  <span className="pdp-variant__label">{label}</span>
                  <span className="lumora-text-caption lumora-numeric pdp-variant__meta">
                    {variant.priceDisplay}
                    {t("pdp.variants.priceSeparator")}
                    {variant.stockAvailable > 0
                      ? formatTemplate(t("pdp.stock.availableCount"), {
                          count: variant.stockAvailable
                        })
                      : t("pdp.stock.soldOut")}
                  </span>
                </span>
                {isSelected && (
                  <svg
                    className="pdp-variant__check"
                    width="14"
                    height="14"
                    viewBox="0 0 14 14"
                    fill="none"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path
                      d="M2.5 7.5l3 3 6-6.5"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="pdp-buy-bar">
        <div className="pdp-buy-row">
          <div className="pdp-quantity" role="group" aria-label={t("pdp.quantity.groupLabel")}>
            <button
              type="button"
              className="pdp-quantity__button"
              aria-label={t("pdp.quantity.decrease")}
              aria-disabled={!inStock || safeQuantity <= 1 || undefined}
              onClick={() => adjustQuantity(-1)}
            >
              −
            </button>
            <input
              type="number"
              className="pdp-quantity__input lumora-numeric"
              aria-label={t("pdp.quantity.label")}
              inputMode="numeric"
              min={1}
              max={Math.max(maxQuantity, 1)}
              value={safeQuantity}
              disabled={!inStock}
              onChange={onQuantityInput}
            />
            <button
              type="button"
              className="pdp-quantity__button"
              aria-label={t("pdp.quantity.increase")}
              aria-disabled={!inStock || safeQuantity >= maxQuantity || undefined}
              onClick={() => adjustQuantity(1)}
            >
              +
            </button>
          </div>
          {/* Keep the button focusable while busy: native disabled on the focused CTA drops keyboard focus. */}
          <Button
            variant="primary"
            size="lg"
            disabled={!inStock}
            aria-busy={isAdding || undefined}
            aria-describedby="pdp-cart-pending"
            data-pdp-add-to-cart
            data-pdp-adding={isAdding ? "true" : undefined}
            onClick={() => void handleAddToCart()}
          >
            {isAdding && <span className="lumora-btn__spinner" aria-hidden="true" />}
            {t("pdp.cart.addLabel")}
          </Button>
        </div>
        {addStatus.kind === "success" && addStatus.message && (
          <p className="lumora-text-sm pdp-cart-status" role="status" aria-live="polite">
            {addStatus.message}
          </p>
        )}
        {addStatus.kind === "error" && addStatus.message && (
          <p className="lumora-text-sm pdp-cart-status--error" role="alert">
            {addStatus.message}
          </p>
        )}
      </div>

      <p id="pdp-cart-pending" className="lumora-text-sm pdp-cart-note">
        {t("cart.pdp.note")}
      </p>
      <p className="lumora-text-sm pdp-checkout-note">{t("pdp.checkoutNote")}</p>
    </div>
  );
}
