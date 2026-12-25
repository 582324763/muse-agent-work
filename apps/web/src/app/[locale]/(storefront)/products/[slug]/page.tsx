import type { Metadata } from "next";
import { t } from "../../../../../components/home-i18n";
import { loadPdpProductData } from "../../../../../components/pdp-catalog-data";
import { PdpView } from "../../../../../components/pdp-view";

/** Live catalog reads via @lumora/core/server registry (same as /api/products/[slug]). */
export const dynamic = "force-dynamic";

// Minimal page metadata only; canonical/hreflang/alternates/JSON-LD belong to W5 (T403).
export const metadata: Metadata = {
  title: t("pdp.metadata.title"),
  description: t("pdp.metadata.description")
};

export default async function ProductDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadPdpProductData(slug);
  return <PdpView data={data} />;
}
