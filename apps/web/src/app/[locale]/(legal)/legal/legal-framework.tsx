import type { Metadata } from "next";
import { Card, CardBody } from "../../../../../../../packages/ui/src/components/card";
import { Container, Layout, Section } from "../../../../../../../packages/ui/src/components/layout";
import "../../../../../../../packages/ui/src/styles.css";
import "./legal-framework.css";

/** T401 framework preview: en-US only, no final legal content or consent logic. */
export const LEGAL_FRAMEWORK_NOTICE = "Framework preview — not a final legal policy";
export const PENDING_CONFIRMATION = "Pending confirmation";
export const DRAFT_UPDATED = "2026-12-27";
export const LEGAL_LOCALE_PREFIX = "/en";

const SECTION_NOTE =
  "Pending confirmation — final wording, legal entity, registered address, contact email and applicable terms are not yet decided.";

interface LegalPageDefinition {
  readonly title: string;
  readonly navLabel: string;
  readonly description: string;
  readonly sections: readonly string[];
}

export const LEGAL_PAGES = {
  privacy: {
    title: "Privacy Policy",
    navLabel: "Privacy",
    description: "Framework preview for privacy; final policy is pending confirmation.",
    sections: ["Controller", "Data categories", "Retention", "Your rights"]
  },
  terms: {
    title: "Terms of Service",
    navLabel: "Terms",
    description: "Framework preview for terms of service; final policy is pending confirmation.",
    sections: ["Agreement", "Pricing", "Acceptable use", "Liability"]
  },
  refund: {
    title: "Refund Policy",
    navLabel: "Refund",
    description: "Framework preview for refunds; final policy is pending confirmation.",
    sections: ["Eligibility", "Return conditions", "Refund timing", "Exclusions"]
  },
  shipping: {
    title: "Shipping Policy",
    navLabel: "Shipping",
    description: "Framework preview for shipping; final policy is pending confirmation.",
    sections: ["Destinations", "Timelines and charges", "Tracking", "Customs"]
  },
  cookie: {
    title: "Cookie Policy",
    navLabel: "Cookie",
    description: "Framework preview for cookies; final policy is pending confirmation.",
    sections: ["Cookies in use", "Purposes", "Third parties", "Preferences"]
  },
  faq: {
    title: "Frequently Asked Questions",
    navLabel: "FAQ",
    description: "Framework preview for FAQ; final content is pending confirmation.",
    sections: ["Catalog", "Shipping", "Returns", "Privacy and contact"]
  },
  contact: {
    title: "Contact",
    navLabel: "Contact",
    description: "Framework preview for contact details; final details are pending confirmation.",
    sections: ["Legal entity", "Registered address", "Contact email", "Support"]
  }
} as const satisfies Record<string, LegalPageDefinition>;

export type LegalPageSlug = keyof typeof LEGAL_PAGES;
const LEGAL_SLUGS = Object.keys(LEGAL_PAGES) as readonly LegalPageSlug[];

export function legalPageMetadata(slug: LegalPageSlug): Metadata {
  const page = LEGAL_PAGES[slug];
  return { title: `${page.title} — ${LEGAL_FRAMEWORK_NOTICE}`, description: page.description };
}

function LegalNav({ currentSlug }: { currentSlug: LegalPageSlug }) {
  return (
    <ul className="legal-nav__list">
      {LEGAL_SLUGS.map((slug) => (
        <li key={slug}>
          <a
            className="lumora-header__nav-link legal-nav__link"
            href={`${LEGAL_LOCALE_PREFIX}/legal/${slug}`}
            aria-current={slug === currentSlug ? "page" : undefined}
          >
            {LEGAL_PAGES[slug].navLabel}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Shared framework shell for the seven legal/content pages; zero legal facts asserted. */
export function LegalFrameworkPage({ slug }: { slug: LegalPageSlug }) {
  const page = LEGAL_PAGES[slug];
  return (
    <Layout
      skipLinkLabel="Skip to content"
      header={
        <header className="legal-header">
          <Container>
            <div className="legal-header__inner">
              <span className="lumora-header__wordmark">Legal &amp; content</span>
              <nav className="legal-nav" aria-label="Legal pages">
                <LegalNav currentSlug={slug} />
              </nav>
            </div>
          </Container>
        </header>
      }
      footer={
        <footer className="legal-footer">
          <Container>
            <p className="lumora-text-sm legal-framework__meta">{LEGAL_FRAMEWORK_NOTICE}</p>
            <nav className="legal-nav" aria-label="Legal pages footer">
              <LegalNav currentSlug={slug} />
            </nav>
          </Container>
        </footer>
      }
    >
      <Section className="legal-section">
        <Container>
          <Card>
            <CardBody className="legal-framework__body">
              <p className="legal-framework__notice" role="note">
                {LEGAL_FRAMEWORK_NOTICE}
              </p>
              <h1 className="lumora-text-h1">{page.title}</h1>
              <p className="lumora-text-sm legal-framework__meta">
                Draft updated: {DRAFT_UPDATED} · Legal identity, registered address and contact
                email: {PENDING_CONFIRMATION}
              </p>
              {page.sections.map((heading) => (
                <section className="legal-framework__section" key={heading}>
                  <h2 className="lumora-text-h2">{heading}</h2>
                  <p className="lumora-text-body">{SECTION_NOTE}</p>
                </section>
              ))}
            </CardBody>
          </Card>
        </Container>
      </Section>
    </Layout>
  );
}
