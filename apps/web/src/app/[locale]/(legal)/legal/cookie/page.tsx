import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";

export const metadata: Metadata = legalPageMetadata("cookie");

export default function CookiePage() {
  return <LegalFrameworkPage slug="cookie" />;
}
