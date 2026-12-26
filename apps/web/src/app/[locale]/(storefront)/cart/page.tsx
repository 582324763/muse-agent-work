import type { Metadata } from "next";
import { t } from "../../../../components/home-i18n";
import { CartView } from "../../../../components/cart-view";

/** Cart data comes from the T104 /api/cart service on the client; page shell is dynamic. */
export const dynamic = "force-dynamic";

// Minimal page metadata only; canonical/hreflang/alternates/JSON-LD belong to W5 (T403).
export const metadata: Metadata = {
  title: t("cart.metadata.title"),
  description: t("cart.metadata.description")
};

export default async function CartPage() {
  return <CartView />;
}
