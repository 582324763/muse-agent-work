import type { Metadata } from "next";
import { t } from "../../../../../components/home-i18n";
import { loadPlpCatalogData } from "../../../../../components/plp-catalog-data";
import { PlpView } from "../../../../../components/plp-view";
import { observePageRender } from "../../../../../lib/observability/page-lifecycle";

/** Live catalog reads via @lumora/core/server registry (same as /api/products and /api/categories). */
export const dynamic = "force-dynamic";

// Minimal page metadata only; canonical/hreflang/alternates/JSON-LD belong to W5 (T403).
export const metadata: Metadata = {
  title: t("plp.metadata.title"),
  description: t("plp.metadata.description")
};

type SearchParams = Record<string, string | string[] | undefined>;

async function CollectionPageContent({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { slug } = await params;
  const data = await loadPlpCatalogData({ slug, params: await searchParams });
  return <PlpView data={data} />;
}

export default function CollectionPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
}) {
  return observePageRender("/[locale]/collections/[slug]", () => CollectionPageContent(props));
}
