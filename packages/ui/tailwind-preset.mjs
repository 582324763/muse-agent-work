/**
 * Tailwind theme.extend mapping for Lumora tokens (docs/design.md §2).
 * Wire into apps/web/tailwind.config.mjs via `presets: [lumoraPreset]` once
 * that config enters W1's writable boundary.
 *
 * @type {import("tailwindcss").Config}
 */
const lumoraPreset = {
  theme: {
    extend: {
      screens: {
        sm: "640px",
        md: "768px",
        lg: "1024px",
        xl: "1280px"
      },
      colors: {
        bg: "var(--color-bg)",
        surface: {
          DEFAULT: "var(--color-surface)",
          muted: "var(--color-surface-muted)",
          warm: "var(--color-surface-warm)"
        },
        line: {
          DEFAULT: "var(--color-border)",
          strong: "var(--color-border-strong)",
          control: "var(--color-border-control)"
        },
        ink: {
          DEFAULT: "var(--color-ink)",
          secondary: "var(--color-ink-secondary)",
          muted: "var(--color-ink-muted)"
        },
        brand: {
          primary: {
            DEFAULT: "var(--color-brand-primary)",
            hover: "var(--color-brand-primary-hover)",
            soft: "var(--color-brand-primary-soft)"
          }
        },
        accent: {
          sage: {
            DEFAULT: "var(--color-accent-sage)",
            soft: "var(--color-accent-sage-soft)"
          }
        },
        success: "var(--color-success)",
        warning: "var(--color-warning)",
        "warning-soft": "var(--color-warning-soft)",
        danger: "var(--color-danger)",
        "danger-soft": "var(--color-danger-soft)",
        focus: "var(--color-focus)",
        overlay: "var(--color-overlay)"
      },
      spacing: {
        1: "var(--space-1)",
        2: "var(--space-2)",
        3: "var(--space-3)",
        4: "var(--space-4)",
        5: "var(--space-5)",
        6: "var(--space-6)",
        8: "var(--space-8)",
        10: "var(--space-10)",
        12: "var(--space-12)",
        16: "var(--space-16)",
        24: "var(--space-24)"
      },
      borderRadius: {
        none: "var(--radius-none)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        full: "var(--radius-full)"
      },
      boxShadow: {
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)"
      },
      fontFamily: {
        display: ["var(--font-display)"],
        sans: ["var(--font-sans)"]
      },
      fontSize: {
        display: [
          "var(--text-display-size)",
          {
            lineHeight: "var(--text-display-lh)",
            letterSpacing: "var(--text-display-ls)",
            fontWeight: "600"
          }
        ],
        h1: [
          "var(--text-h1-size)",
          {
            lineHeight: "var(--text-h1-lh)",
            letterSpacing: "var(--text-h1-ls)",
            fontWeight: "600"
          }
        ],
        h2: [
          "var(--text-h2-size)",
          {
            lineHeight: "var(--text-h2-lh)",
            letterSpacing: "var(--text-h2-ls)",
            fontWeight: "500"
          }
        ],
        h3: ["var(--text-h3-size)", { lineHeight: "var(--text-h3-lh)", fontWeight: "600" }],
        "body-lg": ["var(--text-body-lg-size)", { lineHeight: "var(--text-body-lh)" }],
        body: ["var(--text-body-size)", { lineHeight: "var(--text-body-lh)" }],
        sm: ["var(--text-sm-size)", { lineHeight: "var(--text-sm-lh)" }],
        caption: [
          "var(--text-caption-size)",
          { lineHeight: "var(--text-caption-lh)", letterSpacing: "var(--text-caption-ls)" }
        ]
      },
      maxWidth: {
        container: "var(--container-max)"
      },
      transitionDuration: {
        fast: "var(--duration-fast)",
        base: "var(--duration-base)"
      },
      transitionTimingFunction: {
        lumora: "var(--ease)"
      }
    }
  }
};

export default lumoraPreset;
