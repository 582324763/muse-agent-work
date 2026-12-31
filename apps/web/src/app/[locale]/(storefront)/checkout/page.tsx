import type { Metadata } from "next";
import { t } from "../../../../components/home-i18n";
import { CheckoutView } from "../../../../components/checkout-view";
import { observePageRender } from "../../../../lib/observability/page-lifecycle";
import "./checkout.css";

/** T208 soft launch: static Coming soon placeholder; no checkout/order/payment API. */
export const metadata: Metadata = {
  title: t("checkout.metadata.title"),
  description: t("checkout.metadata.description")
};

function CheckoutPageContent() {
  return <CheckoutView />;
}

export default function CheckoutPage() {
  return observePageRender("/[locale]/checkout", () => CheckoutPageContent());
}
