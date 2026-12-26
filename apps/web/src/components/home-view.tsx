import { Badge } from "../../../../packages/ui/src/components/badge";
import { buttonClassName } from "../../../../packages/ui/src/components/button";
import {
  Card,
  CardBody,
  CardEyebrow,
  CardMedia,
  CardText,
  CardTitle
} from "../../../../packages/ui/src/components/card";
import type { FooterContent } from "../../../../packages/ui/src/components/footer";
import type { HeaderContent } from "../../../../packages/ui/src/components/header";
import { Container, Grid, Section } from "../../../../packages/ui/src/components/layout";
import "../../../../packages/ui/src/styles.css";
import type { HomeCatalogData } from "./home-catalog-data";
import { formatTemplate, getFooterColumns, getNavItems, getTrustItems, t } from "./home-i18n";
import { StorefrontShell } from "./storefront-shell";
import "./home.css";

/** T205 locks en-US for the soft launch; no other locale prefix is shipped. */
const LOCALE_PREFIX = "/en";

export interface HomeViewProps {
  data: HomeCatalogData;
}

function HeroVisual() {
  return (
    <div className="home-hero__visual" role="img" aria-label={t("home.hero.visualLabel")}>
      <svg viewBox="0 0 400 300" fill="none" aria-hidden="true" focusable="false">
        <rect width="400" height="300" fill="var(--color-surface)" />
        <rect x="0" y="228" width="400" height="72" fill="var(--color-surface-muted)" />
        <circle cx="296" cy="86" r="52" fill="var(--color-surface-warm)" />
        <rect
          x="52"
          y="106"
          width="76"
          height="122"
          rx="10"
          fill="var(--color-brand-primary-soft)"
        />
        <rect
          x="52"
          y="106"
          width="76"
          height="122"
          rx="10"
          stroke="var(--color-brand-primary-hover)"
          strokeWidth="2"
        />
        <rect x="140" y="146" width="96" height="82" rx="8" fill="var(--color-surface-warm)" />
        <rect
          x="140"
          y="146"
          width="96"
          height="82"
          rx="8"
          stroke="var(--color-border-control)"
          strokeWidth="2"
        />
        <path
          d="M252 228c10-44 30-66 62-66s52 22 62 66"
          fill="var(--color-accent-sage-soft)"
          stroke="var(--color-accent-sage)"
          strokeWidth="2"
        />
        <line
          x1="40"
          y1="228"
          x2="360"
          y2="228"
          stroke="var(--color-border-control)"
          strokeWidth="2"
        />
      </svg>
    </div>
  );
}

function ProductPlaceholder({ alt }: { alt: string }) {
  return (
    <div className="home-product__visual" role="img" aria-label={alt}>
      <svg viewBox="0 0 80 100" fill="none" aria-hidden="true" focusable="false">
        <rect x="18" y="24" width="44" height="60" rx="6" stroke="currentColor" strokeWidth="2" />
        <path d="M30 24v-8h20v8" stroke="currentColor" strokeWidth="2" />
        <path d="M28 56h24" stroke="currentColor" strokeWidth="2" />
      </svg>
    </div>
  );
}

export function buildHomeNav(categories: HomeCatalogData["categories"]): HeaderContent["nav"] {
  return getNavItems("home.header.nav").map((item) => {
    if (!item.href.startsWith("#category-")) return item;
    const hint = item.href.slice("#category-".length).toLowerCase();
    const matches = (candidate: HomeCatalogData["categories"][number]) => {
      const slugTokens = candidate.slug.toLowerCase().split("-");
      const nameTokens = candidate.name.toLowerCase().split(/[^a-z0-9]+/);
      return slugTokens.includes(hint) || nameTokens.includes(hint);
    };
    const category = categories.find(matches);
    return { ...item, href: category ? `#category-${category.slug}` : "#categories" };
  });
}

function buildHeaderContent(categories: HomeCatalogData["categories"]): HeaderContent {
  return {
    brand: t("home.header.brand"),
    announcement: t("home.header.announcement"),
    mainNavLabel: t("home.header.mainNavLabel"),
    nav: buildHomeNav(categories),
    searchLabel: t("home.header.searchLabel"),
    searchTitle: t("home.header.searchTitle"),
    searchPlaceholder: t("home.header.searchPlaceholder"),
    accountLabel: t("home.header.accountLabel"),
    cartLabel: t("home.header.cartLabel"),
    cartLabelWithCountSingular: t("home.header.cartLabelWithCountSingular"),
    cartLabelWithCountPlural: t("home.header.cartLabelWithCountPlural"),
    cartTitle: t("home.header.cartTitle"),
    menuLabel: t("home.header.menuLabel"),
    menuTitle: t("home.header.menuTitle"),
    localeNote: t("home.header.localeNote"),
    drawerCloseLabel: t("home.header.drawerCloseLabel"),
    drawerLinks: [],
    placeholderNote: t("home.header.placeholderNote")
  };
}

function buildFooterContent(): FooterContent {
  return {
    subscribeTitle: t("home.footer.subscribeTitle"),
    subscribeDescription: t("home.footer.subscribeDescription"),
    columns: getFooterColumns("home.footer.columns"),
    copyright: t("home.footer.copyright"),
    payments: [],
    domain: t("home.footer.domain"),
    localeNote: t("home.footer.localeNote")
  };
}

export function HomeView({ data }: HomeViewProps) {
  const trustItems = getTrustItems("home.trust.items");

  return (
    <StorefrontShell
      skipLinkLabel={t("home.skipLink")}
      headerContent={buildHeaderContent(data.categories)}
      brandHref={LOCALE_PREFIX}
      footerContent={buildFooterContent()}
    >
      {/* LCP element: server-rendered hero H1 ("Small objects for a calmer everyday"), no image dependency. */}
      <section className="home-hero" aria-labelledby="home-hero-title">
        <Container className="home-hero__inner">
          <div>
            <p className="lumora-text-caption home-hero__eyebrow">{t("home.hero.eyebrow")}</p>
            <h1
              id="home-hero-title"
              className="lumora-text-display home-hero__title"
              data-lcp="hero-heading"
            >
              {t("home.hero.title")}
            </h1>
            <p className="lumora-text-body-lg home-hero__body">{t("home.hero.body")}</p>
            <div className="home-hero__actions">
              <a href="#featured" className={buttonClassName({ variant: "primary", size: "lg" })}>
                {t("home.hero.primaryCta")}
              </a>
              <p className="lumora-text-sm home-hero__checkout">{t("home.hero.checkoutNote")}</p>
            </div>
          </div>
          <div>
            <HeroVisual />
            <p className="lumora-text-caption home-hero__caption">{t("home.hero.visualCaption")}</p>
          </div>
        </Container>
      </section>

      <Section id="categories" aria-labelledby="home-categories-title">
        <Container>
          <div className="home-section-header">
            <h2 id="home-categories-title" className="lumora-text-h2">
              {t("home.categories.title")}
            </h2>
            <p className="lumora-text-body">{t("home.categories.description")}</p>
          </div>
          <Grid columns={1} columnsMd={3} columnsLg={3}>
            {data.categories.map((category) => {
              const noteId = `t202-note-${category.slug}`;
              return (
                <Card interactive key={category.id} id={`category-${category.slug}`}>
                  <CardBody>
                    <CardEyebrow>{t("home.categories.eyebrow")}</CardEyebrow>
                    <a
                      className="home-card-link"
                      href={`${LOCALE_PREFIX}/collections/${category.slug}`}
                      aria-describedby={noteId}
                    >
                      <CardTitle className="home-card-link__title">{category.name}</CardTitle>
                    </a>
                    {category.description.length > 0 && <CardText>{category.description}</CardText>}
                    <p id={noteId} className="lumora-text-sm home-t202-note">
                      {t("home.categories.t202Note")}
                    </p>
                  </CardBody>
                </Card>
              );
            })}
          </Grid>
        </Container>
      </Section>

      <Section id="featured" tone="warm" aria-labelledby="home-featured-title">
        <Container>
          <div className="home-section-header">
            <h2 id="home-featured-title" className="lumora-text-h2">
              {t("home.featured.title")}
            </h2>
            <p className="lumora-text-body">{t("home.featured.description")}</p>
            <p className="lumora-text-sm">{t("home.featured.taxNote")}</p>
          </div>
          {data.products.length === 0 ? (
            <Card>
              <CardBody>
                <h3 className="lumora-text-h3">{t("home.featured.emptyTitle")}</h3>
                <p className="lumora-text-body">{t("home.featured.emptyBody")}</p>
              </CardBody>
            </Card>
          ) : (
            <Grid columns={2} columnsMd={2} columnsLg={3}>
              {data.products.map((product) => (
                <Card interactive key={product.id}>
                  <CardMedia>
                    {product.imageUrl ? (
                      <img
                        src={product.imageUrl}
                        alt={product.imageAlt}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <ProductPlaceholder
                        alt={formatTemplate(t("home.featured.imageAlt"), { title: product.title })}
                      />
                    )}
                  </CardMedia>
                  <CardBody>
                    {product.categoryName.length > 0 && (
                      <CardEyebrow>{product.categoryName}</CardEyebrow>
                    )}
                    <CardTitle>{product.title}</CardTitle>
                    <p className="lumora-text-body lumora-numeric home-product__price">
                      {product.priceDisplay}
                    </p>
                    <p className="lumora-text-sm home-product__note">
                      {t("home.featured.priceNote")}
                    </p>
                    <div className="home-product__meta">
                      <Badge variant={product.stockAvailable > 0 ? "in-stock" : "sold-out"}>
                        {product.stockAvailable > 0
                          ? t("home.featured.inStock")
                          : t("home.featured.soldOut")}
                      </Badge>
                      {product.stockAvailable > 0 && (
                        <span className="lumora-text-sm">
                          {formatTemplate(t("home.featured.availableCount"), {
                            count: product.stockAvailable
                          })}
                        </span>
                      )}
                    </div>
                  </CardBody>
                </Card>
              ))}
            </Grid>
          )}
        </Container>
      </Section>

      <Section id="trust" aria-labelledby="home-trust-title">
        <Container>
          <div className="home-section-header">
            <h2 id="home-trust-title" className="lumora-text-h2">
              {t("home.trust.title")}
            </h2>
            <p className="lumora-text-body">{t("home.trust.description")}</p>
          </div>
          <Grid columns={1} columnsMd={3} columnsLg={3}>
            {trustItems.map((item) => (
              <Card key={item.id}>
                <CardBody>
                  <h3 className="lumora-text-h3">{item.title}</h3>
                  <p className="lumora-text-body">{item.body}</p>
                </CardBody>
              </Card>
            ))}
          </Grid>
          <p className="lumora-text-sm home-trust__checkout">{t("home.trust.checkoutNote")}</p>
        </Container>
      </Section>
    </StorefrontShell>
  );
}
