import { Badge } from "../../../../packages/ui/src/components/badge";
import { buttonClassName } from "../../../../packages/ui/src/components/button";
import {
  Card,
  CardBody,
  CardEyebrow,
  CardMedia,
  CardTitle
} from "../../../../packages/ui/src/components/card";
import { Footer, type FooterContent } from "../../../../packages/ui/src/components/footer";
import { Header, type HeaderContent } from "../../../../packages/ui/src/components/header";
import { Input, Select } from "../../../../packages/ui/src/components/input";
import { Container, Grid, Layout, Section } from "../../../../packages/ui/src/components/layout";
import { Skeleton, SkeletonGroup } from "../../../../packages/ui/src/components/skeleton";
import "../../../../packages/ui/src/styles.css";
import { formatTemplate, getFooterColumns, getNavItems, t } from "./home-i18n";
import { buildPdpHref } from "./pdp-types";
import { StorefrontShell } from "./storefront-shell";
import {
  buildPlpHref,
  clampPage,
  paginationWindow,
  PLP_COLLECTIONS_PATH,
  PLP_PAGE_SIZE,
  PLP_SORTS,
  type PlpCatalogData,
  type PlpEmptyReason,
  type PlpProduct
} from "./plp-catalog-data";
import "./plp.css";

/** T205 locks en-US for the soft launch; no other locale prefix is shipped. */
const LOCALE_PREFIX = "/en";

export interface PlpViewProps {
  data: PlpCatalogData;
}

function ProductPlaceholder({ alt }: { alt: string }) {
  return (
    <div className="plp-product__visual" role="img" aria-label={alt}>
      <svg viewBox="0 0 80 100" fill="none" aria-hidden="true" focusable="false">
        <rect x="18" y="24" width="44" height="60" rx="6" stroke="currentColor" strokeWidth="2" />
        <path d="M30 24v-8h20v8" stroke="currentColor" strokeWidth="2" />
        <path d="M28 56h24" stroke="currentColor" strokeWidth="2" />
      </svg>
    </div>
  );
}

function buildHeaderContent(currentHref?: string): HeaderContent {
  return {
    brand: t("plp.header.brand"),
    announcement: t("plp.header.announcement"),
    mainNavLabel: t("plp.header.mainNavLabel"),
    nav: getNavItems("plp.header.nav").map((item) => ({
      ...item,
      ...(item.href === currentHref ? { current: true } : {})
    })),
    searchLabel: t("plp.header.searchLabel"),
    searchTitle: t("plp.header.searchTitle"),
    searchPlaceholder: t("plp.header.searchPlaceholder"),
    accountLabel: t("plp.header.accountLabel"),
    cartLabel: t("plp.header.cartLabel"),
    cartLabelWithCountSingular: t("plp.header.cartLabelWithCountSingular"),
    cartLabelWithCountPlural: t("plp.header.cartLabelWithCountPlural"),
    cartTitle: t("plp.header.cartTitle"),
    menuLabel: t("plp.header.menuLabel"),
    menuTitle: t("plp.header.menuTitle"),
    localeNote: t("plp.header.localeNote"),
    drawerCloseLabel: t("plp.header.drawerCloseLabel"),
    drawerLinks: [],
    placeholderNote: t("plp.header.placeholderNote")
  };
}

function buildFooterContent(): FooterContent {
  return {
    subscribeTitle: t("plp.footer.subscribeTitle"),
    subscribeDescription: t("plp.footer.subscribeDescription"),
    columns: getFooterColumns("plp.footer.columns"),
    copyright: t("plp.footer.copyright"),
    payments: [],
    domain: t("plp.footer.domain"),
    localeNote: t("plp.footer.localeNote")
  };
}

function Breadcrumbs({
  categoryName,
  unknownCategory = false
}: {
  categoryName?: string;
  unknownCategory?: boolean;
}) {
  return (
    <nav aria-label={t("plp.breadcrumb.label")} className="plp-breadcrumb">
      <ol className="plp-breadcrumb__list">
        <li>
          <a href={LOCALE_PREFIX} className="plp-link">
            {t("plp.breadcrumb.home")}
          </a>
        </li>
        <li aria-hidden="true">/</li>
        {categoryName ? (
          <>
            <li>
              <a href={PLP_COLLECTIONS_PATH} className="plp-link">
                {t("plp.breadcrumb.allObjects")}
              </a>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <span aria-current="page">{categoryName}</span>
            </li>
          </>
        ) : unknownCategory ? (
          <li>
            <span aria-current="page">{t("plp.empty.unknownCategoryTitle")}</span>
          </li>
        ) : (
          <li>
            <span aria-current="page">{t("plp.breadcrumb.allObjects")}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}

function ProductCard({ product }: { product: PlpProduct }) {
  return (
    <Card data-product-slug={product.slug}>
      <CardMedia>
        {product.imageUrl ? (
          <img src={product.imageUrl} alt={product.imageAlt} loading="lazy" decoding="async" />
        ) : (
          <ProductPlaceholder
            alt={formatTemplate(t("plp.results.imageAlt"), { title: product.title })}
          />
        )}
      </CardMedia>
      <CardBody>
        {product.categoryName.length > 0 && <CardEyebrow>{product.categoryName}</CardEyebrow>}
        {/* T203: PDP link wiring from the T202 product card title. */}
        <CardTitle className="plp-product__title">
          <a href={buildPdpHref(product.slug)} className="plp-product__link">
            <span className="plp-product__link-text">{product.title}</span>
          </a>
        </CardTitle>
        <p className="lumora-text-body lumora-numeric plp-product__price">{product.priceDisplay}</p>
        <p className="lumora-text-sm plp-product__note">{t("plp.results.priceNote")}</p>
        <div className="plp-product__meta">
          <Badge variant={product.stockAvailable > 0 ? "in-stock" : "sold-out"}>
            {product.stockAvailable > 0 ? t("plp.results.inStock") : t("plp.results.soldOut")}
          </Badge>
          {product.stockAvailable > 0 && (
            <span className="lumora-text-sm">
              {formatTemplate(t("plp.results.availableCount"), {
                count: product.stockAvailable
              })}
            </span>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

function EmptyState({ data }: { data: PlpCatalogData }) {
  const titles: Record<PlpEmptyReason, string> = {
    "no-results": t("plp.empty.noResultsTitle"),
    "page-out-of-range": t("plp.empty.pageOutOfRangeTitle"),
    "unknown-category": t("plp.empty.unknownCategoryTitle")
  };
  const bodies: Record<PlpEmptyReason, string> = {
    "no-results": t("plp.empty.noResultsBody"),
    "page-out-of-range": t("plp.empty.pageOutOfRangeBody"),
    "unknown-category": t("plp.empty.unknownCategoryBody")
  };
  const reason: PlpEmptyReason = data.emptyReason ?? "no-results";
  const isUnknownCategory = reason === "unknown-category";
  const primaryHref =
    reason === "page-out-of-range"
      ? buildPlpHref(data.basePath, data.query, { page: 1 })
      : isUnknownCategory
        ? PLP_COLLECTIONS_PATH
        : data.basePath;
  const primaryLabel =
    reason === "page-out-of-range"
      ? t("plp.empty.firstPageAction")
      : isUnknownCategory
        ? t("plp.empty.allObjectsAction")
        : t("plp.empty.clearAction");
  const showSecondaryAction = primaryHref !== PLP_COLLECTIONS_PATH;

  return (
    <Card>
      <CardBody className="plp-empty" role="status" aria-live="polite">
        {!isUnknownCategory && (
          <>
            <h2 className="lumora-text-h2">{titles[reason]}</h2>
            <p className="lumora-text-body">{bodies[reason]}</p>
          </>
        )}
        <div className="plp-empty__actions">
          <a href={primaryHref} className={buttonClassName({ variant: "primary", size: "md" })}>
            {primaryLabel}
          </a>
          {showSecondaryAction && (
            <a
              href={PLP_COLLECTIONS_PATH}
              className={buttonClassName({ variant: "outline", size: "md" })}
            >
              {t("plp.empty.allObjectsAction")}
            </a>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

function Pagination({ data }: { data: PlpCatalogData }) {
  const { query, totalPages, basePath } = data;
  if (totalPages <= 1) return null;
  const current = clampPage(query.page, totalPages);
  const prevHref = current > 1 ? buildPlpHref(basePath, query, { page: current - 1 }) : undefined;
  const nextHref =
    current < totalPages ? buildPlpHref(basePath, query, { page: current + 1 }) : undefined;
  const tokens = paginationWindow(current, totalPages);

  return (
    <nav aria-label={t("plp.pagination.label")} className="plp-pagination">
      {prevHref ? (
        <a href={prevHref} className="plp-pagination__item">
          {t("plp.pagination.previous")}
        </a>
      ) : (
        <span className="plp-pagination__item plp-pagination__item--disabled" aria-disabled="true">
          {t("plp.pagination.previous")}
        </span>
      )}

      <span className="plp-pagination__status">
        {formatTemplate(t("plp.pagination.current"), { page: current, totalPages })}
      </span>

      <div className="plp-pagination__numbers">
        {tokens.map((token, index) =>
          token === "ellipsis" ? (
            <span key={`ellipsis-${index}`} className="plp-pagination__ellipsis" aria-hidden="true">
              …
            </span>
          ) : (
            <a
              key={token}
              href={buildPlpHref(basePath, query, { page: token })}
              className="plp-pagination__item"
              aria-current={token === current ? "page" : undefined}
              aria-label={formatTemplate(t("plp.pagination.pageNumber"), { page: token })}
            >
              {token}
            </a>
          )
        )}
      </div>

      {nextHref ? (
        <a href={nextHref} className="plp-pagination__item">
          {t("plp.pagination.next")}
        </a>
      ) : (
        <span className="plp-pagination__item plp-pagination__item--disabled" aria-disabled="true">
          {t("plp.pagination.next")}
        </span>
      )}
    </nav>
  );
}

export function PlpView({ data }: PlpViewProps) {
  const isUnknownCategory = data.emptyReason === "unknown-category";
  const currentNavHref = isUnknownCategory
    ? undefined
    : data.category
      ? `${PLP_COLLECTIONS_PATH}/${data.category.slug}`
      : PLP_COLLECTIONS_PATH;
  const isAllCatalogActive = data.category === undefined && !isUnknownCategory;
  const currentPage = clampPage(data.query.page, data.totalPages);
  const heading = isUnknownCategory
    ? t("plp.empty.unknownCategoryTitle")
    : (data.category?.name ?? t("plp.heading.allTitle"));
  const description = isUnknownCategory
    ? t("plp.empty.unknownCategoryBody")
    : data.category?.description || t("plp.heading.allDescription");
  const hasActiveFilters =
    data.query.q !== undefined ||
    data.query.inStockOnly !== undefined ||
    data.query.sort !== "featured" ||
    data.query.page > 1;

  return (
    <StorefrontShell
      skipLinkLabel={t("plp.skipLink")}
      headerContent={buildHeaderContent(currentNavHref)}
      brandHref={LOCALE_PREFIX}
      footerContent={buildFooterContent()}
    >
      <Section className="plp-section">
        <Container>
          <Breadcrumbs categoryName={data.category?.name} unknownCategory={isUnknownCategory} />

          <div className="plp-page-header">
            <p className="lumora-text-caption plp-page-header__eyebrow">
              {t("plp.heading.eyebrow")}
            </p>
            <h1 className="lumora-text-h1 plp-page-header__title">{heading}</h1>
            <p className="lumora-text-body">{description}</p>
            <p className="lumora-text-sm plp-page-header__checkout">{t("plp.checkoutNote")}</p>
          </div>

          <div className="plp-chips" role="group" aria-label={t("plp.filters.categoryLabel")}>
            <a
              href={buildPlpHref(PLP_COLLECTIONS_PATH, data.query, { page: 1 })}
              className={`plp-chip-link${isAllCatalogActive ? " plp-chip-link--selected" : ""}`}
              aria-current={isAllCatalogActive ? "page" : undefined}
            >
              {t("plp.filters.allCategory")}
            </a>
            {data.categories.map((category) => (
              <a
                key={category.id}
                href={buildPlpHref(`${PLP_COLLECTIONS_PATH}/${category.slug}`, data.query, {
                  page: 1
                })}
                className={`plp-chip-link${
                  data.category?.slug === category.slug ? " plp-chip-link--selected" : ""
                }`}
                aria-current={data.category?.slug === category.slug ? "page" : undefined}
              >
                {category.name}
              </a>
            ))}
          </div>

          <form method="get" action={data.basePath} className="plp-toolbar" role="search">
            <fieldset className="plp-toolbar__fieldset">
              <legend className="lumora-visually-hidden">{t("plp.filters.legend")}</legend>
              <Input
                label={t("plp.filters.searchLabel")}
                type="search"
                name="q"
                defaultValue={data.query.q ?? ""}
                placeholder={t("plp.filters.searchPlaceholder")}
              />
              <Select
                label={t("plp.filters.sortLabel")}
                name="sort"
                defaultValue={data.query.sort}
                options={PLP_SORTS.map((sort) => ({
                  value: sort,
                  label: t(`plp.filters.sortOptions.${sort}`)
                }))}
              />
              <div className="plp-checkbox-field">
                <label htmlFor="plp-in-stock-only" className="plp-checkbox-field__label">
                  <input
                    id="plp-in-stock-only"
                    type="checkbox"
                    name="inStockOnly"
                    value="true"
                    defaultChecked={data.query.inStockOnly === true}
                    className="plp-checkbox-field__control"
                  />
                  <span>{t("plp.filters.inStockOnlyLabel")}</span>
                </label>
              </div>
              <div className="plp-toolbar__actions">
                <button
                  type="submit"
                  className={buttonClassName({ variant: "primary", size: "md" })}
                >
                  {t("plp.filters.apply")}
                </button>
                {hasActiveFilters && (
                  <a
                    href={data.basePath}
                    className={buttonClassName({ variant: "ghost", size: "md" })}
                  >
                    {t("plp.filters.clear")}
                  </a>
                )}
              </div>
            </fieldset>
          </form>

          <p className="lumora-text-sm plp-results-summary" role="status" aria-live="polite">
            {formatTemplate(t("plp.results.summary"), {
              count: data.total,
              page: currentPage,
              totalPages: data.totalPages
            })}
          </p>
          <p className="lumora-text-sm plp-results-tax">{t("plp.results.taxNote")}</p>

          <h2 className="lumora-visually-hidden">{t("plp.results.heading")}</h2>
          {data.emptyReason ? (
            <EmptyState data={data} />
          ) : (
            <Grid columns={2} columnsMd={2} columnsLg={3} className="plp-grid">
              {data.products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </Grid>
          )}

          <Pagination data={data} />
        </Container>
      </Section>
    </StorefrontShell>
  );
}

/** Loading geometry mirrors ProductCard 1:1 (4/5 media, two-line title, price, badge). */
export function PlpSkeleton() {
  return (
    <Layout
      skipLinkLabel={t("plp.skipLink")}
      header={<Header content={buildHeaderContent()} brandHref={LOCALE_PREFIX} />}
      footer={<Footer content={buildFooterContent()} />}
    >
      <Section className="plp-section">
        <Container>
          <div className="plp-skeleton__header">
            <Skeleton variant="line-sm" />
            <Skeleton variant="title" className="plp-skeleton__title" />
            <Skeleton variant="line-md" />
          </div>
          <SkeletonGroup loadingLabel={t("plp.loading.label")} className="plp-skeleton__group">
            <Grid columns={2} columnsMd={2} columnsLg={3} className="plp-grid">
              {Array.from({ length: PLP_PAGE_SIZE }, (_, index) => (
                <Card key={index}>
                  <CardMedia>
                    <Skeleton variant="media" />
                  </CardMedia>
                  <CardBody>
                    <Skeleton variant="line-sm" />
                    <Skeleton variant="title" />
                    <Skeleton variant="price" />
                    <Skeleton variant="line-sm" />
                  </CardBody>
                </Card>
              ))}
            </Grid>
          </SkeletonGroup>
        </Container>
      </Section>
    </Layout>
  );
}
