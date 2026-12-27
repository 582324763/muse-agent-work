import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";

export const metadata: Metadata = legalPageMetadata("privacy");

export default function PrivacyPage() {
  return <LegalFrameworkPage slug="privacy" />;
}
