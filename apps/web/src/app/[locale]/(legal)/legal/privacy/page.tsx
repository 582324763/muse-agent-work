import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = legalPageMetadata("privacy");

function PrivacyPageContent() {
  return <LegalFrameworkPage slug="privacy" />;
}

export default function PrivacyPage() {
  return observePageRender("/[locale]/legal/privacy", () => PrivacyPageContent());
}
