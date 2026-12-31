import type { Metadata } from "next";
import { loadHomeCatalogData } from "../../../components/home-catalog-data";
import { t } from "../../../components/home-i18n";
import { HomeView } from "../../../components/home-view";
import { observePageRender } from "../../../lib/observability/page-lifecycle";

// Live catalog reads via @lumora/core/server registry (in-memory or DB-backed by instrumentation).
export const dynamic = "force-dynamic";

// Minimal page metadata only; canonical/hreflang/alternates/JSON-LD belong to W5 (T403).
export const metadata: Metadata = {
  title: t("home.metadata.title"),
  description: t("home.metadata.description")
};

async function StorefrontHomePageContent() {
  const data = await loadHomeCatalogData();
  return <HomeView data={data} />;
}

export default function StorefrontHomePage() {
  return observePageRender("/[locale]", () => StorefrontHomePageContent());
}
