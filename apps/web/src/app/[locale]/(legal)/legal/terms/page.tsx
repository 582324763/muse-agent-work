import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = legalPageMetadata("terms");

function TermsPageContent() {
  return <LegalFrameworkPage slug="terms" />;
}

export default function TermsPage() {
  return observePageRender("/[locale]/legal/terms", () => TermsPageContent());
}
