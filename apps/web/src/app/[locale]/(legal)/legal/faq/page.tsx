import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = legalPageMetadata("faq");

function FaqPageContent() {
  return <LegalFrameworkPage slug="faq" />;
}

export default function FaqPage() {
  return observePageRender("/[locale]/legal/faq", () => FaqPageContent());
}
