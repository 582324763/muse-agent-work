import type { Metadata } from "next";
import { LegalFrameworkPage, legalPageMetadata } from "../legal-framework";

export const metadata: Metadata = legalPageMetadata("contact");

export default function ContactPage() {
  return <LegalFrameworkPage slug="contact" />;
}
