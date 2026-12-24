import { Slot } from "@radix-ui/react-slot";
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from "react";
import { cx } from "../lib/cx";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonBaseProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual emphasis. Per design.md §3.1: at most one `primary` CTA per screen. */
  variant?: ButtonVariant;
  /** sm=36px, md=44px (default), lg=48px. */
  size?: ButtonSize;
  fullWidth?: boolean;
  /** Renders a 44x44px touch target and requires an accessible name. */
  iconOnly?: boolean;
  /** Shows an inline spinner, sets aria-busy, and blocks duplicate submission. */
  loading?: boolean;
  /** Delegates rendering to the single child element (e.g. Next Link). */
  asChild?: boolean;
  children?: ReactNode;
}

export type ButtonProps = ButtonBaseProps &
  ({ iconOnly: true; "aria-label": string } | { iconOnly?: false; "aria-label"?: string });

export function buttonClassName(options: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  iconOnly?: boolean;
  className?: string;
}): string {
  const {
    variant = "primary",
    size = "md",
    fullWidth = false,
    iconOnly = false,
    className
  } = options;
  return cx(
    "lumora-btn",
    `lumora-btn--${variant}`,
    `lumora-btn--${size}`,
    fullWidth && "lumora-btn--full",
    iconOnly && "lumora-btn--icon",
    className
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    fullWidth = false,
    iconOnly = false,
    loading = false,
    asChild = false,
    disabled,
    className,
    children,
    type = "button",
    onClick,
    onClickCapture,
    onKeyDown,
    onKeyDownCapture,
    ...rest
  },
  ref
) {
  const classes = buttonClassName({ variant, size, fullWidth, iconOnly, className });
  const isDisabled = disabled === true || loading;

  if (asChild) {
    return (
      <Slot
        ref={ref}
        className={classes}
        aria-busy={loading || undefined}
        aria-disabled={isDisabled || undefined}
        tabIndex={isDisabled ? -1 : undefined}
        {...rest}
        onClickCapture={(event) => {
          if (isDisabled) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          onClickCapture?.(event as ReactMouseEvent<HTMLButtonElement>);
        }}
        onKeyDownCapture={(event) => {
          if (isDisabled && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          onKeyDownCapture?.(event as ReactKeyboardEvent<HTMLButtonElement>);
        }}
        onClick={(event) => {
          if (isDisabled) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          onClick?.(event as ReactMouseEvent<HTMLButtonElement>);
        }}
        onKeyDown={(event) => {
          if (isDisabled && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          onKeyDown?.(event as ReactKeyboardEvent<HTMLButtonElement>);
        }}
      >
        {children}
      </Slot>
    );
  }

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      onClick={onClick}
      onClickCapture={onClickCapture}
      onKeyDown={onKeyDown}
      onKeyDownCapture={onKeyDownCapture}
      {...rest}
    >
      {loading && <span className="lumora-btn__spinner" aria-hidden="true" />}
      {children}
    </button>
  );
});
