"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { Badge } from "./badge";
import { LocaleCurrencySwitcher } from "./locale-currency-switcher";

export interface HeaderNavItem {
  label: string;
  href: string;
  current?: boolean;
}

export interface HeaderLink {
  label: string;
  href: string;
}

export interface HeaderContent {
  brand: string;
  announcement: string;
  mainNavLabel: string;
  nav: readonly HeaderNavItem[];
  searchLabel: string;
  searchTitle: string;
  searchPlaceholder: string;
  accountLabel: string;
  cartLabel: string;
  /** Accessible-name templates including the visible badge count; `{count}` is substituted. */
  cartLabelWithCountSingular?: string;
  cartLabelWithCountPlural?: string;
  cartTitle: string;
  menuLabel: string;
  menuTitle: string;
  /** Locked en-US / USD note; the displayed value itself is fixed by LocaleCurrencySwitcher. */
  localeNote: string;
  drawerCloseLabel: string;
  drawerLinks: readonly HeaderLink[];
  placeholderNote: string;
}

export interface HeaderProps {
  content: HeaderContent;
  cartCount?: number;
  /** Configurable wordmark destination; "#main-content" keeps the display-only preview usable. */
  brandHref?: string;
  /** Optional live cart drawer body; falls back to content.placeholderNote when omitted. */
  cartDrawerContent?: ReactNode;
}

type DrawerKind = "menu" | "search" | "cart" | null;

function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 5h14M3 10h14M3 15h14"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="8.8" cy="8.8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function CartIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 4h2l1.8 9h8.6l1.6-6.5H5.4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="16.5" r="1" fill="currentColor" />
      <circle cx="14.5" cy="16.5" r="1" fill="currentColor" />
    </svg>
  );
}

function AccountIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="6.5" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M4 16.5c0-3 2.7-5 6-5s6 2 6 5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M5 5l10 10M15 5L5 15"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Header({
  content,
  cartCount = 0,
  brandHref = "#main-content",
  cartDrawerContent
}: HeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<DrawerKind>(null);

  // The accessible name must contain the visible badge count (axe label-content-name-mismatch).
  const cartCountTemplate =
    cartCount === 1 ? content.cartLabelWithCountSingular : content.cartLabelWithCountPlural;
  const cartButtonLabel = cartCountTemplate
    ? cartCountTemplate.replace("{count}", String(cartCount))
    : `${content.cartLabel} (${cartCount})`;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="lumora-header">
      <div className="lumora-header__announcement">{content.announcement}</div>
      <div className="lumora-header__bar" data-scrolled={scrolled ? "true" : "false"}>
        <div className="lumora-container lumora-header__inner">
          <DialogPrimitive.Root
            open={activeDrawer === "menu"}
            onOpenChange={(open) => setActiveDrawer(open ? "menu" : null)}
          >
            <DialogPrimitive.Trigger asChild>
              <button
                type="button"
                className="lumora-icon-btn lumora-header__mobile-only"
                aria-label={content.menuLabel}
                aria-haspopup="dialog"
                aria-expanded={activeDrawer === "menu"}
              >
                <MenuIcon />
              </button>
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="lumora-drawer__overlay" />
              <DialogPrimitive.Content
                className="lumora-drawer__content lumora-drawer__content--left"
                aria-modal="true"
                aria-describedby={undefined}
              >
                <DialogPrimitive.Title className="lumora-drawer__title">
                  {content.menuTitle}
                </DialogPrimitive.Title>
                <DialogPrimitive.Close
                  className="lumora-icon-btn"
                  aria-label={content.drawerCloseLabel}
                >
                  <CloseIcon />
                </DialogPrimitive.Close>
                <nav aria-label={content.mainNavLabel} className="lumora-drawer__nav">
                  {content.nav.map((item) => (
                    <a
                      key={item.href}
                      href={item.href}
                      className="lumora-drawer__link"
                      aria-current={item.current ? "page" : undefined}
                      onClick={() => setActiveDrawer(null)}
                    >
                      {item.label}
                    </a>
                  ))}
                  {content.drawerLinks.map((item) => (
                    <a key={item.href} href={item.href} className="lumora-drawer__link">
                      {item.label}
                    </a>
                  ))}
                </nav>
                <LocaleCurrencySwitcher note={content.localeNote} />
                <p className="lumora-text-sm">{content.placeholderNote}</p>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          <a href={brandHref} className="lumora-header__wordmark">
            {content.brand}
          </a>

          <nav aria-label={content.mainNavLabel} className="lumora-header__nav">
            {content.nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="lumora-header__nav-link"
                aria-current={item.current ? "page" : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="lumora-header__actions">
            <DialogPrimitive.Root
              open={activeDrawer === "search"}
              onOpenChange={(open) => setActiveDrawer(open ? "search" : null)}
            >
              <DialogPrimitive.Trigger asChild>
                <button
                  type="button"
                  className="lumora-icon-btn"
                  aria-label={content.searchLabel}
                  aria-haspopup="dialog"
                  aria-expanded={activeDrawer === "search"}
                >
                  <SearchIcon />
                </button>
              </DialogPrimitive.Trigger>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="lumora-drawer__overlay" />
                <DialogPrimitive.Content
                  className="lumora-drawer__content lumora-drawer__content--right"
                  aria-modal="true"
                  aria-describedby={undefined}
                >
                  <div className="lumora-drawer__header">
                    <DialogPrimitive.Title className="lumora-drawer__title">
                      {content.searchTitle}
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Close
                      className="lumora-icon-btn"
                      aria-label={content.drawerCloseLabel}
                    >
                      <CloseIcon />
                    </DialogPrimitive.Close>
                  </div>
                  <label className="lumora-field__label" htmlFor="lumora-header-search-preview">
                    {content.searchLabel}
                  </label>
                  <input
                    id="lumora-header-search-preview"
                    type="search"
                    className="lumora-field__control"
                    placeholder={content.searchPlaceholder}
                  />
                  <p className="lumora-text-sm">{content.placeholderNote}</p>
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>

            <span className="lumora-header__desktop-only">
              <LocaleCurrencySwitcher note={content.localeNote} />
            </span>
            <span className="lumora-header__desktop-only">
              <button type="button" className="lumora-icon-btn" aria-label={content.accountLabel}>
                <AccountIcon />
              </button>
            </span>

            <DialogPrimitive.Root
              open={activeDrawer === "cart"}
              onOpenChange={(open) => setActiveDrawer(open ? "cart" : null)}
            >
              <DialogPrimitive.Trigger asChild>
                <button
                  type="button"
                  className="lumora-icon-btn"
                  aria-label={cartButtonLabel}
                  aria-haspopup="dialog"
                  aria-expanded={activeDrawer === "cart"}
                >
                  <CartIcon />
                  <span className="lumora-cart-badge" aria-live="polite">
                    {cartCount}
                  </span>
                </button>
              </DialogPrimitive.Trigger>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="lumora-drawer__overlay" />
                <DialogPrimitive.Content
                  className="lumora-drawer__content lumora-drawer__content--right"
                  aria-modal="true"
                  aria-describedby={undefined}
                >
                  <div className="lumora-drawer__header">
                    <DialogPrimitive.Title className="lumora-drawer__title">
                      {content.cartTitle}
                    </DialogPrimitive.Title>
                    <Badge variant="cart-count" aria-live="polite">
                      {cartCount}
                    </Badge>
                    <DialogPrimitive.Close
                      className="lumora-icon-btn"
                      aria-label={content.drawerCloseLabel}
                    >
                      <CloseIcon />
                    </DialogPrimitive.Close>
                  </div>
                  {cartDrawerContent ?? <p className="lumora-text-sm">{content.placeholderNote}</p>}
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
          </div>
        </div>
      </div>
    </header>
  );
}
