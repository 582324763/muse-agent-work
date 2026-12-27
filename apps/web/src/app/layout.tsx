import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lumora Web (T101 placeholder)",
  description: "T101 scaffold placeholder only; no business logic"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-black">{children}</body>
    </html>
  );
}
