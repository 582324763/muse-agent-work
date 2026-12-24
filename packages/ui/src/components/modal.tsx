import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ElementRef,
  type HTMLAttributes
} from "react";
import { cx } from "../lib/cx";

export type ModalProps = ComponentPropsWithoutRef<typeof DialogPrimitive.Root>;
export const Modal = DialogPrimitive.Root;
export const ModalTrigger = DialogPrimitive.Trigger;
export const ModalClose = DialogPrimitive.Close;

export interface ModalContentProps
  extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** Accessible label for the 44x44 close button (supplied by the message source). */
  closeLabel: string;
}

export const ModalContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  ModalContentProps
>(function ModalContent({ closeLabel, className, children, ...rest }, ref) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="lumora-modal__overlay" />
      <DialogPrimitive.Content
        ref={ref}
        aria-modal="true"
        className={cx("lumora-modal__content", className)}
        {...rest}
      >
        <DialogPrimitive.Close className="lumora-modal__close" aria-label={closeLabel}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M5 5l10 10M15 5L5 15"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </DialogPrimitive.Close>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});

export const ModalHeader = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function ModalHeader({ className, ...rest }, ref) {
    return <div ref={ref} className={cx("lumora-modal__header", className)} {...rest} />;
  }
);

export const ModalTitle = forwardRef<
  ElementRef<typeof DialogPrimitive.Title>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function ModalTitle({ className, ...rest }, ref) {
  return (
    <DialogPrimitive.Title ref={ref} className={cx("lumora-modal__title", className)} {...rest} />
  );
});

export const ModalDescription = forwardRef<
  ElementRef<typeof DialogPrimitive.Description>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function ModalDescription({ className, ...rest }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cx("lumora-modal__description", className)}
      {...rest}
    />
  );
});

export const ModalBody = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function ModalBody({ className, ...rest }, ref) {
    return <div ref={ref} className={cx("lumora-modal__body", className)} {...rest} />;
  }
);

export const ModalFooter = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function ModalFooter({ className, ...rest }, ref) {
    return <div ref={ref} className={cx("lumora-modal__footer", className)} {...rest} />;
  }
);

export function ModalError({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div role="alert" className={cx("lumora-modal__error", className)} {...rest}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4.5v4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="8" cy="11.5" r="0.9" fill="currentColor" />
      </svg>
      <span>{children}</span>
    </div>
  );
}
