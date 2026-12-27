import { Card, CardBody } from "../../../../packages/ui/src/components/card";
import type { FooterContent } from "../../../../packages/ui/src/components/footer";
import type { HeaderContent } from "../../../../packages/ui/src/components/header";
import { Container, Section } from "../../../../packages/ui/src/components/layout";
import "../../../../packages/ui/src/styles.css";
import { getFooterColumns, getNavItems, t } from "./home-i18n";
import { StorefrontShell } from "./storefront-shell";

/** T205 locks en-US for the soft launch; no other locale prefix is shipped. */
const LOCALE_PREFIX = "/en";

/** Shell copy is shared with the cart route; no new locale or currency controls. */
function buildHeaderContent(): HeaderContent {
  return {
    brand: t("cart.header.brand"),
    announcement: t("cart.header.announcement"),
    mainNavLabel: t("cart.header.mainNavLabel"),
    nav: getNavItems("cart.header.nav"),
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

/** T208: main content renders only the Coming soon placeholder; no forms, summary or APIs. */
export function CheckoutView() {
  return (
    <StorefrontShell
      skipLinkLabel={t("checkout.skipLink")}
      headerContent={buildHeaderContent()}
      brandHref={LOCALE_PREFIX}
      footerContent={buildFooterContent()}
    >
      <Section className="checkout-section">
        <Container>
          <Card>
            <CardBody className="checkout-coming-soon">
              <h1 className="lumora-text-h1">{t("checkout.comingSoon")}</h1>
            </CardBody>
          </Card>
        </Container>
      </Section>
    </StorefrontShell>
  );
}
