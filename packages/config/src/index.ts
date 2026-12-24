/**
 * @lumora/config — lowest-layer placeholder (T101).
 * Lists environment variable names and validates shapes only;
 * contains NO real values, secrets or business logic (ADR §3).
 */
import { z } from "zod";

export const PUBLIC_ENV_KEYS = [
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SENTRY_DSN"
] as const;

export const SERVER_ENV_KEYS = [
  "NODE_ENV",
  "PORT",
  "ADMIN_APP_URL",
  "DATABASE_URL",
  "AUTH_SECRET",
  "AUTH_TRUST_HOST",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_API_VERSION",
  "STRIPE_TAX_ENABLED",
  "PAYPAL_ENABLED",
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_NAME",
  "R2_PUBLIC_BASE_URL",
  "SENTRY_DSN",
  "PLAUSIBLE_SITE_ID",
  "VERCEL_TOKEN"
] as const;

const optionalString = z.string().min(1).optional();

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  PORT: z.string().regex(/^\d+$/).optional(),
  NEXT_PUBLIC_APP_URL: optionalString,
  ADMIN_APP_URL: optionalString,
  DATABASE_URL: optionalString,
  AUTH_SECRET: optionalString,
  AUTH_TRUST_HOST: optionalString,
  STRIPE_SECRET_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: optionalString,
  STRIPE_API_VERSION: optionalString,
  STRIPE_TAX_ENABLED: optionalString,
  PAYPAL_ENABLED: optionalString,
  RESEND_API_KEY: optionalString,
  RESEND_FROM_EMAIL: optionalString,
  R2_ACCOUNT_ID: optionalString,
  R2_ACCESS_KEY_ID: optionalString,
  R2_SECRET_ACCESS_KEY: optionalString,
  R2_BUCKET_NAME: optionalString,
  R2_PUBLIC_BASE_URL: optionalString,
  SENTRY_DSN: optionalString,
  NEXT_PUBLIC_SENTRY_DSN: optionalString,
  PLAUSIBLE_SITE_ID: optionalString,
  VERCEL_TOKEN: optionalString
});

export type Env = z.infer<typeof envSchema>;

/** Caller passes process.env; never logs the parsed result or raw secret values. */
export function parseEnv(input: Record<string, string | undefined>): Env {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(input)) {
    normalized[key] = value === "" ? undefined : value;
  }
  return envSchema.parse(normalized);
}
