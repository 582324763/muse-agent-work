import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = legalPageMetadata("refund");

function RefundPageContent() {
  return <LegalFrameworkPage slug="refund" />;
}

export default function RefundPage() {
  return observePageRender("/[locale]/legal/refund", () => RefundPageContent());
}
