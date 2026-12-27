import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";

export const metadata: Metadata = legalPageMetadata("shipping");

export default function ShippingPage() {
  return <LegalFrameworkPage slug="shipping" />;
}
