import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from "react";
import { cx } from "../lib/cx";

export interface FieldBaseProps {
  id?: string;
  /** Visible label above the control; placeholders never replace labels. */
  label: string;
  required?: boolean;
  helperText?: string;
  /** Field-level error shown inline, linked via aria-describedby + aria-invalid. */
  error?: string;
  disabled?: boolean;
  className?: string;
  /** Extra classes on the native control (e.g. static hover preview). */
  controlClassName?: string;
}

export type InputProps = FieldBaseProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "required" | "disabled">;

export type TextareaProps = FieldBaseProps &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "required" | "disabled">;

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export type SelectProps = FieldBaseProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "required" | "disabled"> & {
    options: readonly SelectOption[];
    placeholder?: string;
  };

function ErrorIcon() {
  return (
    <svg
      className="lumora-field__message-icon"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.5v4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="11.5" r="0.9" fill="currentColor" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      className="lumora-field__select-icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 6l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FieldFrame({
  id,
  label,
  required,
  helperText,
  error,
  className,
  describedBy,
  children
}: {
  id: string;
  label: string;
  required?: boolean;
  helperText?: string;
  error?: string;
  className?: string;
  describedBy?: string;
  children: (props: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
}) {
  const messageId = `${id}-message`;
  const message = error ?? helperText;
  const combinedDescribedBy = cx(describedBy, message ? messageId : undefined);

  return (
    <div className={cx("lumora-field", className)}>
      <label className="lumora-field__label" htmlFor={id}>
        {label}
        {required && (
          <span className="lumora-field__required" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children({
        id,
        describedBy: combinedDescribedBy || undefined,
        invalid: Boolean(error)
      })}
      {message && (
        <p
          id={messageId}
          className={cx("lumora-field__message", error && "lumora-field__message--error")}
          role={error ? "alert" : undefined}
        >
          {error && <ErrorIcon />}
          <span>{message}</span>
        </p>
      )}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    required = false,
    helperText,
    error,
    disabled = false,
    className,
    controlClassName,
    "aria-describedby": ariaDescribedBy,
    ...rest
  },
  ref
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <FieldFrame
      id={fieldId}
      label={label}
      required={required}
      helperText={helperText}
      error={error}
      className={className}
      describedBy={ariaDescribedBy}
    >
      {({ describedBy, invalid }) => (
        <input
          ref={ref}
          id={fieldId}
          required={required}
          disabled={disabled}
          aria-required={required || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cx(
            "lumora-field__control",
            error && "lumora-field__control--error",
            controlClassName
          )}
          {...rest}
        />
      )}
    </FieldFrame>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    id,
    label,
    required = false,
    helperText,
    error,
    disabled = false,
    className,
    controlClassName,
    "aria-describedby": ariaDescribedBy,
    ...rest
  },
  ref
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <FieldFrame
      id={fieldId}
      label={label}
      required={required}
      helperText={helperText}
      error={error}
      className={className}
      describedBy={ariaDescribedBy}
    >
      {({ describedBy, invalid }) => (
        <textarea
          ref={ref}
          id={fieldId}
          required={required}
          disabled={disabled}
          aria-required={required || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cx(
            "lumora-field__control",
            "lumora-field__textarea",
            error && "lumora-field__control--error",
            controlClassName
          )}
          {...rest}
        />
      )}
    </FieldFrame>
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    id,
    label,
    required = false,
    helperText,
    error,
    disabled = false,
    className,
    controlClassName,
    options,
    placeholder,
    "aria-describedby": ariaDescribedBy,
    ...rest
  },
  ref
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <FieldFrame
      id={fieldId}
      label={label}
      required={required}
      helperText={helperText}
      error={error}
      className={className}
      describedBy={ariaDescribedBy}
    >
      {({ describedBy, invalid }) => (
        <div className="lumora-field__control-wrap">
          <select
            ref={ref}
            id={fieldId}
            required={required}
            disabled={disabled}
            aria-required={required || undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cx(
              "lumora-field__control",
              "lumora-field__control--select",
              error && "lumora-field__control--error",
              controlClassName
            )}
            {...rest}
          >
            {placeholder !== undefined && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronIcon />
        </div>
      )}
    </FieldFrame>
  );
});
