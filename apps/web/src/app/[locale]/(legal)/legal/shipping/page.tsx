import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = legalPageMetadata("shipping");

function ShippingPageContent() {
  return <LegalFrameworkPage slug="shipping" />;
}

export default function ShippingPage() {
  return observePageRender("/[locale]/legal/shipping", () => ShippingPageContent());
}
