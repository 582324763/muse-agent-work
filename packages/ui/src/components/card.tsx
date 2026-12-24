import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cx } from "../lib/cx";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Elevates shadow on hover/focus-within without moving the card. */
  interactive?: boolean;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { interactive = false, className, children, ...rest },
  ref
) {
  return (
    <div
      ref={ref}
      className={cx("lumora-card", interactive && "lumora-card--interactive", className)}
      {...rest}
    >
      {children}
    </div>
  );
});

export interface CardMediaProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export const CardMedia = forwardRef<HTMLDivElement, CardMediaProps>(function CardMedia(
  { className, children, ...rest },
  ref
) {
  return (
    <div ref={ref} className={cx("lumora-card__media", className)} {...rest}>
      {children}
    </div>
  );
});

export const CardBody = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function CardBody({ className, ...rest }, ref) {
    return <div ref={ref} className={cx("lumora-card__body", className)} {...rest} />;
  }
);

export const CardEyebrow = forwardRef<HTMLParagraphElement, HTMLAttributes<HTMLParagraphElement>>(
  function CardEyebrow({ className, ...rest }, ref) {
    return <p ref={ref} className={cx("lumora-card__eyebrow", className)} {...rest} />;
  }
);

export const CardTitle = forwardRef<HTMLHeadingElement, HTMLAttributes<HTMLHeadingElement>>(
  function CardTitle({ className, ...rest }, ref) {
    return <h3 ref={ref} className={cx("lumora-card__title", className)} {...rest} />;
  }
);

export const CardText = forwardRef<HTMLParagraphElement, HTMLAttributes<HTMLParagraphElement>>(
  function CardText({ className, ...rest }, ref) {
    return (
      <p ref={ref} className={cx("lumora-card__text", "lumora-text-sm", className)} {...rest} />
    );
  }
);

export const CardFooter = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function CardFooter({ className, ...rest }, ref) {
    return <div ref={ref} className={cx("lumora-card__footer", className)} {...rest} />;
  }
);
