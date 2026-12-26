import { cx } from "../lib/cx";

/** PLAN v1.2 soft launch: the only published catalog locale and display currency. */
export const LOCKED_LOCALE = "en-US";
export const LOCKED_CURRENCY = "USD";
export const LOCKED_LOCALE_CURRENCY_VALUE = "English (US) · USD";

export interface LocaleCurrencySwitcherProps {
  /** Visible, screen-reader-accessible note (never hidden in `title` alone); supplied by the message source. */
  note?: string;
  className?: string;
}

/**
 * PLAN v1.2 locked locale/currency indicator, not a switcher:
 * the displayed value is fixed to en-US / USD in code, with no interactive
 * props, no menu, no cookie/URL writes and no other locale/currency branch.
 */
export function LocaleCurrencySwitcher({ note, className }: LocaleCurrencySwitcherProps) {
  return (
    <span aria-disabled="true" className={cx("lumora-locale-switcher", className)}>
      <span className="lumora-locale-switcher__value">{LOCKED_LOCALE_CURRENCY_VALUE}</span>
      {note && <span className="lumora-locale-switcher__note">{note}</span>}
    </span>
  );
}
