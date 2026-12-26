"use client";

import { Header, type HeaderContent } from "../../../../packages/ui/src/components/header";
import { useCart } from "./cart-context";
import { CartDrawerContent } from "./cart-drawer-content";
import type { CartThumbnail } from "./cart-line-item";

/** Wires the shared cart state into the T102 Header cart badge and cart drawer. */
export function StorefrontHeader({
  content,
  brandHref,
  thumbnails = {}
}: {
  content: HeaderContent;
  brandHref: string;
  thumbnails?: Readonly<Record<string, CartThumbnail>>;
}) {
  const { totalQuantity } = useCart();
  return (
    <Header
      content={content}
      brandHref={brandHref}
      cartCount={totalQuantity}
      cartDrawerContent={<CartDrawerContent thumbnails={thumbnails} />}
    />
  );
}
