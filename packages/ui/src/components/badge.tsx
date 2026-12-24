import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes } from "react";
import { cx } from "../lib/cx";

export type BadgeVariant = "new" | "low-stock" | "sold-out" | "in-stock" | "cart-count";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { variant = "in-stock", className, children, ...rest },
  ref
) {
  return (
    <span ref={ref} className={cx("lumora-badge", `lumora-badge--${variant}`, className)} {...rest}>
      {children}
    </span>
  );
});

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
}

export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { selected = false, className, type = "button", children, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={selected}
      className={cx("lumora-chip", selected && "lumora-chip--selected", className)}
      {...rest}
    >
      <span className="lumora-chip__inner">
        {selected && (
          <svg
            className="lumora-chip__check"
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M2.5 7.5l3 3 6-6.5"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {children}
      </span>
    </button>
  );
});
