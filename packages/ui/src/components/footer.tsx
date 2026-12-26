import { Container } from "./layout";
import { LocaleCurrencySwitcher } from "./locale-currency-switcher";

export interface FooterLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface FooterColumn {
  id: string;
  label: string;
  links: readonly FooterLink[];
}

export interface FooterContent {
  subscribeTitle: string;
  subscribeDescription: string;
  subscribeInputLabel?: string;
  subscribePlaceholder?: string;
  subscribeButtonLabel?: string;
  subscribeNote?: string;
  columns: readonly FooterColumn[];
  copyright: string;
  payments: readonly string[];
  paymentsLabel?: string;
  domain: string;
  /** Locked en-US / USD note; the displayed value itself is fixed by LocaleCurrencySwitcher. */
  localeNote: string;
}

export interface FooterProps {
  content: FooterContent;
}

function ChevronIcon() {
  return (
    <svg
      className="lumora-footer__summary-icon"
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

export function Footer({ content }: FooterProps) {
  return (
    <footer className="lumora-footer">
      <Container>
        <div className="lumora-footer__subscribe">
          <h2 className="lumora-text-h2">{content.subscribeTitle}</h2>
          <p className="lumora-text-body lumora-footer__subscribe-text">
            {content.subscribeDescription}
          </p>
          {(content.subscribeInputLabel || content.subscribeButtonLabel) && (
            <div className="lumora-footer__subscribe-form">
              <input
                type="email"
                className="lumora-field__control"
                aria-label={content.subscribeInputLabel ?? content.subscribePlaceholder}
                placeholder={content.subscribePlaceholder}
                disabled
              />
              <button
                type="button"
                className="lumora-btn lumora-btn--secondary lumora-btn--md"
                disabled
              >
                {content.subscribeButtonLabel}
              </button>
            </div>
          )}
          {content.subscribeNote && (
            <p className="lumora-text-sm lumora-footer__subscribe-note">{content.subscribeNote}</p>
          )}
        </div>

        <div className="lumora-footer__columns">
          {content.columns.map((column) => (
            <nav key={column.id} aria-label={column.label}>
              <h3 className="lumora-text-h3">{column.label}</h3>
              <ul className="lumora-footer__list">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <a
                      className="lumora-footer__link"
                      href={link.href}
                      target={link.external ? "_blank" : undefined}
                      rel={link.external ? "noopener noreferrer" : undefined}
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="lumora-footer__mobile-nav">
          {content.columns.map((column) => (
            <details key={column.id} className="lumora-footer__details">
              <summary className="lumora-footer__summary">
                <span>{column.label}</span>
                <ChevronIcon />
              </summary>
              <nav aria-label={column.label}>
                <ul className="lumora-footer__list">
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <a
                        className="lumora-footer__link"
                        href={link.href}
                        target={link.external ? "_blank" : undefined}
                        rel={link.external ? "noopener noreferrer" : undefined}
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </details>
          ))}
        </div>

        <div className="lumora-footer__bottom">
          <span>
            {content.copyright} · {content.domain}
          </span>
          {content.payments.length > 0 && (
            <div
              className="lumora-footer__payments"
              role="group"
              aria-label={content.paymentsLabel}
            >
              {content.payments.map((method) => (
                <span key={method} className="lumora-footer__payment">
                  {method}
                </span>
              ))}
            </div>
          )}
          <LocaleCurrencySwitcher note={content.localeNote} />
        </div>
      </Container>
    </footer>
  );
}
