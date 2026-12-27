import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";

export const metadata: Metadata = legalPageMetadata("terms");

export default function TermsPage() {
  return <LegalFrameworkPage slug="terms" />;
}
