import type { HTMLAttributes } from "react";
import { cx } from "../lib/cx";

export interface LocaleCurrencySwitcherProps extends HTMLAttributes<HTMLSpanElement> {
  /** Display-only MVP value, e.g. "English · USD"; supplied by the message source. */
  value: string;
  /** Visible, screen-reader-accessible note (never hidden in `title` alone). */
  note: string;
}

/**
 * MVP disabled placeholder (docs/design.md §5.1):
 * never clickable, never expands a menu, never writes cookies or URL.
 */
export function LocaleCurrencySwitcher({
  value,
  note,
  className,
  ...rest
}: LocaleCurrencySwitcherProps) {
  return (
    <span aria-disabled="true" className={cx("lumora-locale-switcher", className)} {...rest}>
      <span className="lumora-locale-switcher__value">{value}</span>
      <span className="lumora-locale-switcher__note">{note}</span>
    </span>
  );
}
