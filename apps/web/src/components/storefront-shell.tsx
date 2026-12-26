import { Footer, type FooterContent } from "../../../../packages/ui/src/components/footer";
import type { HeaderContent } from "../../../../packages/ui/src/components/header";
import { Layout } from "../../../../packages/ui/src/components/layout";
import type { ReactNode } from "react";
import { CartProvider } from "./cart-context";
import type { CartThumbnail } from "./cart-line-item";
import { StorefrontHeader } from "./storefront-header";
import "./cart.css";

/**
 * Storefront page shell: shares one CartProvider across Header/cart drawer and
 * page content (PDP purchase panel, cart page) without modifying root layout.
 */
export function StorefrontShell({
  skipLinkLabel,
  headerContent,
  brandHref,
  footerContent,
  thumbnails,
  children
}: {
  skipLinkLabel: string;
  headerContent: HeaderContent;
  brandHref: string;
  footerContent: FooterContent;
  thumbnails?: Readonly<Record<string, CartThumbnail>>;
  children: ReactNode;
}) {
  return (
    <CartProvider>
      <Layout
        skipLinkLabel={skipLinkLabel}
        header={
          <StorefrontHeader content={headerContent} brandHref={brandHref} thumbnails={thumbnails} />
        }
        footer={<Footer content={footerContent} />}
      >
        {children}
      </Layout>
    </CartProvider>
  );
}
