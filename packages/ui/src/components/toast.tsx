import * as ToastPrimitive from "@radix-ui/react-toast";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { cx } from "../lib/cx";

export type ToastVariant = "success" | "warning" | "error" | "info";

export interface ToastOptions {
  variant?: ToastVariant;
  title: string;
  description?: string;
  /** Overrides provider duration for this toast (ms). */
  duration?: number;
}

export interface ToastItem extends ToastOptions {
  id: string;
}

export interface ToastContextValue {
  toast: (options: ToastOptions) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export interface ToastProviderProps {
  children: ReactNode;
  /** Maximum number of simultaneously visible toasts (design.md §3.7: 3). */
  max?: number;
  /** Auto-dismiss duration in ms (design.md §3.7: 4000). */
  duration?: number;
  /** Accessibility labels supplied by the message source (no hardcoded English defaults). */
  viewportLabel: string;
  providerLabel: string;
  closeLabel: string;
}

function ToastIcon({ variant }: { variant: ToastVariant }) {
  const common = {
    className: "lumora-toast__icon",
    width: 20,
    height: 20,
    viewBox: "0 0 20 20",
    fill: "none",
    "aria-hidden": true as const
  };

  if (variant === "success") {
    return (
      <svg {...common}>
        <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M6.5 10.2l2.3 2.3 4.7-4.8"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (variant === "warning") {
    return (
      <svg {...common}>
        <path
          d="M10 2.5l7.5 13H2.5L10 2.5z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M10 8v3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="10" cy="13.8" r="0.9" fill="currentColor" />
      </svg>
    );
  }
  if (variant === "error") {
    return (
      <svg {...common}>
        <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M7 7l6 6M13 7l-6 6"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 9v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="10" cy="6.3" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function ToastProvider({
  children,
  max = 3,
  duration = 4000,
  viewportLabel,
  providerLabel,
  closeLabel
}: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (options: ToastOptions) => {
      nextId.current += 1;
      const id = `lumora-toast-${nextId.current}`;
      setItems((current) => [...current, { ...options, id }].slice(-max));
    },
    [max]
  );

  const value = useMemo<ToastContextValue>(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      <ToastPrimitive.Provider duration={duration} label={providerLabel}>
        {children}
        <ToastPrimitive.Viewport
          role="status"
          aria-live="polite"
          aria-label={viewportLabel}
          className="lumora-toast__viewport"
        >
          {items.map((item) => {
            const variant = item.variant ?? "info";
            const isError = variant === "error";
            return (
              <ToastPrimitive.Root
                key={item.id}
                duration={item.duration ?? duration}
                type={isError ? "foreground" : "background"}
                role={isError ? "alert" : "status"}
                aria-live={isError ? "assertive" : "polite"}
                onOpenChange={(open) => {
                  if (!open) dismiss(item.id);
                }}
                className={cx("lumora-toast", `lumora-toast--${variant}`)}
              >
                <ToastIcon variant={variant} />
                <div>
                  <ToastPrimitive.Title className="lumora-toast__title">
                    {item.title}
                  </ToastPrimitive.Title>
                  {item.description && (
                    <ToastPrimitive.Description className="lumora-toast__description">
                      {item.description}
                    </ToastPrimitive.Description>
                  )}
                </div>
                <ToastPrimitive.Close className="lumora-toast__close" aria-label={closeLabel}>
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path
                      d="M5 5l10 10M15 5L5 15"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </ToastPrimitive.Close>
              </ToastPrimitive.Root>
            );
          })}
        </ToastPrimitive.Viewport>
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return context;
}
