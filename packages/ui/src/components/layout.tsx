import { forwardRef, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { cx } from "../lib/cx";

export const Container = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function Container({ className, ...rest }, ref) {
    return <div ref={ref} className={cx("lumora-container", className)} {...rest} />;
  }
);

export interface SkipLinkProps extends HTMLAttributes<HTMLAnchorElement> {
  href?: string;
  children: ReactNode;
}

export const SkipLink = forwardRef<HTMLAnchorElement, SkipLinkProps>(function SkipLink(
  { href = "#main-content", children, className, ...rest },
  ref
) {
  return (
    <a ref={ref} href={href} className={cx("lumora-skip-link", className)} {...rest}>
      {children}
    </a>
  );
});

export const Main = forwardRef<HTMLElement, HTMLAttributes<HTMLElement>>(function Main(
  { id = "main-content", className, ...rest },
  ref
) {
  return (
    <main ref={ref} id={id} tabIndex={-1} className={cx("lumora-main", className)} {...rest} />
  );
});

export interface SectionProps extends HTMLAttributes<HTMLElement> {
  tone?: "default" | "warm";
  spacing?: "default" | "large";
}

export const Section = forwardRef<HTMLElement, SectionProps>(function Section(
  { tone = "default", spacing = "default", className, ...rest },
  ref
) {
  return (
    <section
      ref={ref}
      className={cx(
        "lumora-section",
        tone === "warm" && "lumora-section--warm",
        spacing === "large" && "lumora-section--large",
        className
      )}
      {...rest}
    />
  );
});

export type GridColumns = 1 | 2 | 3 | 4;

export interface GridProps extends HTMLAttributes<HTMLDivElement> {
  columns?: GridColumns;
  columnsMd?: GridColumns;
  columnsLg?: GridColumns;
}

export const Grid = forwardRef<HTMLDivElement, GridProps>(function Grid(
  { columns = 1, columnsMd, columnsLg, className, style, ...rest },
  ref
) {
  const tokenStyle = {
    "--grid-cols": String(columns),
    ...(columnsMd ? { "--grid-cols-md": String(columnsMd) } : {}),
    ...(columnsLg ? { "--grid-cols-lg": String(columnsLg) } : {}),
    ...style
  } as CSSProperties;

  return <div ref={ref} className={cx("lumora-grid", className)} style={tokenStyle} {...rest} />;
});

export interface LayoutProps {
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  /** Skip-link label supplied by the message source (no hardcoded English default). */
  skipLinkLabel: string;
  className?: string;
}

/** Page shell: skip link -> header -> single main#main-content -> footer. */
export function Layout({ header, footer, children, skipLinkLabel, className }: LayoutProps) {
  return (
    <div className={cx("lumora-root", className)}>
      <SkipLink>{skipLinkLabel}</SkipLink>
      {header}
      <Main>{children}</Main>
      {footer}
    </div>
  );
}
