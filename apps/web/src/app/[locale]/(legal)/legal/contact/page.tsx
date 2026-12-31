import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

export const metadata: Metadata = legalPageMetadata("contact");

function ContactPageContent() {
  return <LegalFrameworkPage slug="contact" />;
}

export default function ContactPage() {
  return observePageRender("/[locale]/legal/contact", () => ContactPageContent());
}
