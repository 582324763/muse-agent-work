import type { FooterContent } from "../../../../packages/ui/src/components/footer";
import type { HeaderContent } from "../../../../packages/ui/src/components/header";
import { Container, Section } from "../../../../packages/ui/src/components/layout";
import "../../../../packages/ui/src/styles.css";
import { loadCartThumbnails } from "./cart-catalog-images";
import { CartPageContent, CartPageSkeleton } from "./cart-page-content";
import { getFooterColumns, getNavItems, t } from "./home-i18n";
import type { CartThumbnail } from "./cart-line-item";
import { StorefrontShell } from "./storefront-shell";

/** T205 locks en-US for the soft launch; no other locale prefix is shipped. */
const LOCALE_PREFIX = "/en";

export { CartPageSkeleton };

function buildHeaderContent(currentHref?: string): HeaderContent {
  return {
    brand: t("cart.header.brand"),
    announcement: t("cart.header.announcement"),
    mainNavLabel: t("cart.header.mainNavLabel"),
    nav: getNavItems("cart.header.nav").map((item) => ({
      ...item,
      ...(item.href === currentHref ? { current: true } : {})
    })),
    searchLabel: t("cart.header.searchLabel"),
    searchTitle: t("cart.header.searchTitle"),
    searchPlaceholder: t("cart.header.searchPlaceholder"),
    accountLabel: t("cart.header.accountLabel"),
    cartLabel: t("cart.header.cartLabel"),
    cartLabelWithCountSingular: t("cart.header.cartLabelWithCountSingular"),
    cartLabelWithCountPlural: t("cart.header.cartLabelWithCountPlural"),
    cartTitle: t("cart.header.cartTitle"),
    menuLabel: t("cart.header.menuLabel"),
    menuTitle: t("cart.header.menuTitle"),
    localeNote: t("cart.header.localeNote"),
    drawerCloseLabel: t("cart.header.drawerCloseLabel"),
    drawerLinks: [],
    placeholderNote: t("cart.header.placeholderNote")
  };
}

function buildFooterContent(): FooterContent {
  return {
    subscribeTitle: t("cart.footer.subscribeTitle"),
    subscribeDescription: t("cart.footer.subscribeDescription"),
    columns: getFooterColumns("cart.footer.columns"),
    copyright: t("cart.footer.copyright"),
    payments: [],
    domain: t("cart.footer.domain"),
    localeNote: t("cart.footer.localeNote")
  };
}

export async function CartView({
  thumbnails
}: {
  thumbnails?: Readonly<Record<string, CartThumbnail>>;
}) {
  const resolvedThumbnails = thumbnails ?? (await loadCartThumbnails());
  return (
    <StorefrontShell
      skipLinkLabel={t("cart.skipLink")}
      headerContent={buildHeaderContent()}
      brandHref={LOCALE_PREFIX}
      footerContent={buildFooterContent()}
      thumbnails={resolvedThumbnails}
    >
      <Section className="cart-section">
        <Container>
          <nav aria-label={t("cart.breadcrumb.label")} className="cart-breadcrumb">
            <ol className="cart-breadcrumb__list">
              <li>
                <a href={LOCALE_PREFIX} className="cart-link">
                  {t("cart.breadcrumb.home")}
                </a>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <span aria-current="page">{t("cart.breadcrumb.current")}</span>
              </li>
            </ol>
          </nav>
          <h1 className="lumora-text-h1 cart-title">{t("cart.title")}</h1>
          <p className="lumora-text-sm cart-subtitle">{t("cart.subtitle")}</p>
          <CartPageContent thumbnails={resolvedThumbnails} />
        </Container>
      </Section>
    </StorefrontShell>
  );
}
