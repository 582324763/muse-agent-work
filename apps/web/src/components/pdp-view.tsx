import { buttonClassName } from "../../../../packages/ui/src/components/button";
import { Card, CardBody } from "../../../../packages/ui/src/components/card";
import { Footer, type FooterContent } from "../../../../packages/ui/src/components/footer";
import { Header, type HeaderContent } from "../../../../packages/ui/src/components/header";
import { Container, Layout, Section } from "../../../../packages/ui/src/components/layout";
import { Skeleton, SkeletonGroup } from "../../../../packages/ui/src/components/skeleton";
import "../../../../packages/ui/src/styles.css";
import { getFooterColumns, getNavItems, t } from "./home-i18n";
import { PLP_COLLECTIONS_PATH } from "./plp-catalog-data";
import type { PdpCatalogData, PdpCategory } from "./pdp-catalog-data";
import { PdpGallery } from "./pdp-gallery";
import { PdpPurchasePanel } from "./pdp-purchase-panel";
import { StorefrontShell } from "./storefront-shell";
import "./pdp.css";

/** T205 locks en-US for the soft launch; no other locale prefix is shipped. */
const LOCALE_PREFIX = "/en";

export interface PdpViewProps {
  data: PdpCatalogData;
}

function buildHeaderContent(currentHref?: string): HeaderContent {
  return {
    brand: t("pdp.header.brand"),
    announcement: t("pdp.header.announcement"),
    mainNavLabel: t("pdp.header.mainNavLabel"),
    nav: getNavItems("pdp.header.nav").map((item) => ({
      ...item,
      ...(item.href === currentHref ? { current: true } : {})
    })),
    searchLabel: t("pdp.header.searchLabel"),
    searchTitle: t("pdp.header.searchTitle"),
    searchPlaceholder: t("pdp.header.searchPlaceholder"),
    accountLabel: t("pdp.header.accountLabel"),
    cartLabel: t("pdp.header.cartLabel"),
    cartLabelWithCountSingular: t("pdp.header.cartLabelWithCountSingular"),
    cartLabelWithCountPlural: t("pdp.header.cartLabelWithCountPlural"),
    cartTitle: t("pdp.header.cartTitle"),
    menuLabel: t("pdp.header.menuLabel"),
    menuTitle: t("pdp.header.menuTitle"),
    localeNote: t("pdp.header.localeNote"),
    drawerCloseLabel: t("pdp.header.drawerCloseLabel"),
    drawerLinks: [],
    placeholderNote: t("pdp.header.placeholderNote")
  };
}

function buildFooterContent(): FooterContent {
  return {
    subscribeTitle: t("pdp.footer.subscribeTitle"),
    subscribeDescription: t("pdp.footer.subscribeDescription"),
    columns: getFooterColumns("pdp.footer.columns"),
    copyright: t("pdp.footer.copyright"),
    payments: [],
    domain: t("pdp.footer.domain"),
    localeNote: t("pdp.footer.localeNote")
  };
}

function Breadcrumbs({
  category,
  productTitle,
  missing
}: {
  category?: PdpCategory;
  productTitle?: string;
  missing?: boolean;
}) {
  return (
    <nav aria-label={t("pdp.breadcrumb.label")} className="pdp-breadcrumb">
      <ol className="pdp-breadcrumb__list">
        <li>
          <a href={LOCALE_PREFIX} className="pdp-link">
            {t("pdp.breadcrumb.home")}
          </a>
        </li>
        <li aria-hidden="true">/</li>
        <li>
          <a href={PLP_COLLECTIONS_PATH} className="pdp-link">
            {t("pdp.breadcrumb.allObjects")}
          </a>
        </li>
        {category && (
          <>
            <li aria-hidden="true">/</li>
            <li>
              <a href={`${PLP_COLLECTIONS_PATH}/${category.slug}`} className="pdp-link">
                {category.name}
              </a>
            </li>
          </>
        )}
        <li aria-hidden="true">/</li>
        <li>
          <span aria-current="page">{missing ? t("pdp.notFound.title") : productTitle}</span>
        </li>
      </ol>
    </nav>
  );
}

function PdpNotFound() {
  return (
    <Card>
      <CardBody className="pdp-not-found" role="status" aria-live="polite">
        <h1 className="lumora-text-h1 pdp-not-found__title">{t("pdp.notFound.title")}</h1>
        <p className="lumora-text-body">{t("pdp.notFound.body")}</p>
        <div className="pdp-not-found__actions">
          <a
            href={PLP_COLLECTIONS_PATH}
            className={buttonClassName({ variant: "primary", size: "md" })}
          >
            {t("pdp.notFound.action")}
          </a>
        </div>
      </CardBody>
    </Card>
  );
}

/** Loading geometry mirrors the PDP gallery + purchase column to limit CLS. */
export function PdpSkeleton() {
  return (
    <Layout
      skipLinkLabel={t("pdp.skipLink")}
      header={<Header content={buildHeaderContent()} brandHref={LOCALE_PREFIX} />}
      footer={<Footer content={buildFooterContent()} />}
    >
      <Section className="pdp-section">
        <Container>
          <div className="pdp-breadcrumb">
            <Skeleton variant="line-sm" />
          </div>
          <SkeletonGroup loadingLabel={t("pdp.loading.label")} className="pdp-skeleton__group">
            <div className="pdp-layout">
              <div className="pdp-gallery">
                <div className="pdp-gallery__main">
                  <Skeleton variant="media" className="pdp-skeleton__media" />
                </div>
              </div>
              <div className="pdp-purchase">
                <Skeleton variant="line-sm" />
                <Skeleton variant="title" className="pdp-skeleton__title" />
                <Skeleton variant="price" />
                <Skeleton variant="line-md" />
                <Skeleton variant="custom" className="pdp-skeleton__cta" />
              </div>
            </div>
          </SkeletonGroup>
        </Container>
      </Section>
    </Layout>
  );
}

export function PdpView({ data }: PdpViewProps) {
  const product = data.product;
  const currentNavHref = product?.category
    ? `${PLP_COLLECTIONS_PATH}/${product.category.slug}`
    : undefined;

  return (
    <StorefrontShell
      skipLinkLabel={t("pdp.skipLink")}
      headerContent={buildHeaderContent(currentNavHref)}
      brandHref={LOCALE_PREFIX}
      footerContent={buildFooterContent()}
    >
      <Section className="pdp-section">
        <Container>
          <Breadcrumbs
            category={product?.category}
            productTitle={product?.title}
            missing={!product}
          />

          {!product ? (
            <PdpNotFound />
          ) : (
            <div className="pdp-layout">
              <PdpGallery images={product.images} title={product.title} />
              <div className="pdp-purchase">
                <h1 className="lumora-text-h1 pdp-title">{product.title}</h1>
                <PdpPurchasePanel variants={product.variants} />
                <section className="pdp-description" aria-labelledby="pdp-description-title">
                  <h2 id="pdp-description-title" className="lumora-text-h2">
                    {t("pdp.description.title")}
                  </h2>
                  <p className="lumora-text-body">{product.description}</p>
                  <p className="lumora-text-sm">{t("pdp.price.note")}</p>
                  <p className="lumora-text-sm">{t("pdp.price.taxNote")}</p>
                </section>
              </div>
            </div>
          )}
        </Container>
      </Section>
    </StorefrontShell>
  );
}
