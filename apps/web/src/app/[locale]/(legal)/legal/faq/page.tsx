import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";

export const metadata: Metadata = legalPageMetadata("faq");

export default function FaqPage() {
  return <LegalFrameworkPage slug="faq" />;
}
