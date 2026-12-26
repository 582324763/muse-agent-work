"use client";

import { buttonClassName } from "../../../../packages/ui/src/components/button";
import { CART_QUANTITY_MAX, CART_QUANTITY_MIN, formatUsdMinor, useCart } from "./cart-context";
import { formatTemplate, t } from "./home-i18n";
import type { CartItem } from "@lumora/core/contracts";

export interface CartThumbnail {
  url: string;
  alt: string;
}

function LinePlaceholder({ alt }: { alt: string }) {
  return (
    <div className="cart-line__placeholder" role="img" aria-label={alt}>
      <svg viewBox="0 0 80 100" fill="none" aria-hidden="true" focusable="false">
        <rect x="18" y="24" width="44" height="60" rx="6" stroke="currentColor" strokeWidth="2" />
        <path d="M30 24v-8h20v8" stroke="currentColor" strokeWidth="2" />
        <path d="M28 56h24" stroke="currentColor" strokeWidth="2" />
      </svg>
    </div>
  );
}

function CartLine({
  item,
  thumbnail,
  compact
}: {
  item: CartItem;
  thumbnail?: CartThumbnail;
  compact: boolean;
}) {
  const { pendingVariantId, updateQuantity, removeItem } = useCart();
  const pending = pendingVariantId === item.variantId;
  const fallbackAlt = formatTemplate(t("cart.line.imageAlt"), { title: item.title });
  const imageAlt = thumbnail?.alt || fallbackAlt;
  const unitPriceMinor = item.displayUnitPrice?.amountMinor ?? item.unitPrice.amountMinor;

  return (
    <li
      className={`cart-line${compact ? " cart-line--compact" : ""}`}
      data-cart-variant-id={item.variantId}
      aria-busy={pending || undefined}
    >
      <div className="cart-line__media">
        {thumbnail?.url ? (
          <img
            src={thumbnail.url}
            alt={imageAlt}
            loading="lazy"
            decoding="async"
            className="cart-line__image"
          />
        ) : (
          <LinePlaceholder alt={imageAlt} />
        )}
      </div>

      <div className="cart-line__body">
        <p className="lumora-text-h3 cart-line__title">{item.title}</p>
        <p className="lumora-text-caption cart-line__sku">
          {formatTemplate(t("cart.line.sku"), { sku: item.sku })}
        </p>
        <div className="cart-line__prices">
          <span className="lumora-text-sm">
            {t("cart.line.unitPriceLabel")}:{" "}
            <span className="lumora-numeric" data-cart-unit-price={unitPriceMinor}>
              {formatUsdMinor(unitPriceMinor)}
            </span>
          </span>
          <span className="lumora-text-sm">
            {t("cart.line.subtotalLabel")}:{" "}
            <strong
              className="lumora-numeric"
              data-cart-line-subtotal={item.lineSubtotal.amountMinor}
            >
              {formatUsdMinor(item.lineSubtotal.amountMinor)}
            </strong>
          </span>
        </div>
        <div className="cart-line__actions">
          <div
            className="cart-qty"
            role="group"
            aria-label={formatTemplate(t("cart.line.quantityGroup"), { title: item.title })}
          >
            <button
              type="button"
              className="cart-qty__button"
              aria-label={formatTemplate(t("cart.line.decrease"), { title: item.title })}
              disabled={pending || item.quantity <= CART_QUANTITY_MIN}
              onClick={() => void updateQuantity(item.variantId, item.quantity - 1)}
            >
              −
            </button>
            <output
              className="cart-qty__value lumora-numeric"
              aria-label={formatTemplate(t("cart.line.quantityLabel"), { title: item.title })}
            >
              {item.quantity}
            </output>
            <button
              type="button"
              className="cart-qty__button"
              aria-label={formatTemplate(t("cart.line.increase"), { title: item.title })}
              disabled={pending || item.quantity >= CART_QUANTITY_MAX}
              onClick={() => void updateQuantity(item.variantId, item.quantity + 1)}
            >
              +
            </button>
          </div>
          <button
            type="button"
            className={buttonClassName({ variant: "ghost", size: "md" })}
            aria-label={formatTemplate(t("cart.line.remove"), { title: item.title })}
            disabled={pending}
            onClick={() => void removeItem(item.variantId)}
          >
            {t("cart.line.removeLabel")}
          </button>
        </div>
        {pending && <span className="lumora-visually-hidden">{t("cart.line.pendingLabel")}</span>}
      </div>
    </li>
  );
}

export function CartLineList({
  items,
  thumbnails = {},
  compact = false
}: {
  items: readonly CartItem[];
  thumbnails?: Readonly<Record<string, CartThumbnail>>;
  compact?: boolean;
}) {
  return (
    <ul
      className={`cart-lines${compact ? " cart-lines--compact" : ""}`}
      aria-label={t("cart.line.listLabel")}
    >
      {items.map((item) => (
        <CartLine
          key={item.variantId}
          item={item}
          thumbnail={thumbnails[item.productId]}
          compact={compact}
        />
      ))}
    </ul>
  );
}
