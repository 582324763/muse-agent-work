import { forwardRef, type HTMLAttributes } from "react";
import { cx } from "../lib/cx";

export type SkeletonVariant =
  | "custom"
  | "card"
  | "media"
  | "title"
  | "line-sm"
  | "line-md"
  | "price";

export interface SkeletonProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: SkeletonVariant;
}

/** Purely decorative placeholder; announce loading on the enclosing container. */
export const Skeleton = forwardRef<HTMLSpanElement, SkeletonProps>(function Skeleton(
  { variant = "custom", className, ...rest },
  ref
) {
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-loading="true"
      className={cx(
        "lumora-skeleton",
        variant !== "custom" && `lumora-skeleton--${variant}`,
        className
      )}
      {...rest}
    />
  );
});

export interface SkeletonGroupProps extends HTMLAttributes<HTMLDivElement> {
  /** Screen-reader message announced while aria-busy is true (supplied by the message source). */
  loadingLabel: string;
}

export function SkeletonGroup({ loadingLabel, className, children, ...rest }: SkeletonGroupProps) {
  return (
    <div aria-busy="true" aria-live="polite" className={cx("lumora-field", className)} {...rest}>
      <span className="lumora-visually-hidden">{loadingLabel}</span>
      {children}
    </div>
  );
}
