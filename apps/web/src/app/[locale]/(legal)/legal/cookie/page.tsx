import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = legalPageMetadata("cookie");

function CookiePageContent() {
  return <LegalFrameworkPage slug="cookie" />;
}

export default function CookiePage() {
  return observePageRender("/[locale]/legal/cookie", () => CookiePageContent());
}
