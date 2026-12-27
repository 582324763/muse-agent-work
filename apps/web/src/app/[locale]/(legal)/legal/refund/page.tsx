import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";

export const metadata: Metadata = legalPageMetadata("refund");

export default function RefundPage() {
  return <LegalFrameworkPage slug="refund" />;
}
