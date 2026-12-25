import { TaxEstimateRequestV2Schema, type TaxEstimateRequestV2 } from "@lumora/core/contracts";
import {
  ContractRuleError,
  type TaxEstimateProvider,
  type TaxEstimateResult
} from "@lumora/core/server";
import {
  STRIPE_TAX_CALCULATION_PATH,
  encodeStripeTaxCalculationParams,
  parseStripeTaxCalculation,
  toStripeTaxCalculationParams,
  type StripeTaxCalculationParams
} from "./protocol.js";

/**
 * Test/sandbox-only Stripe Tax adapter implementing the frozen v2 TaxEstimateProvider port
 * (T303, ADR §5.6.1). Live Stripe Tax, production payments and paid services are out of scope.
 */
export const STRIPE_API_BASE_URL = "https://api.stripe.com" as const;
const TEST_SECRET_KEY_PATTERN = /^sk_test_[A-Za-z0-9]+$/;
const STRIPE_VERSION_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:\.[A-Za-z0-9]+)?$/;

function assertPinnedApiVersion(version: unknown): string {
  if (typeof version !== "string") {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Stripe-Version must be explicitly pinned; account default is not allowed"
    );
  }
  const match = STRIPE_VERSION_PATTERN.exec(version);
  if (!match) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid Stripe-Version pin");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    year < 2020 ||
    year > 2100
  ) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid Stripe-Version pin");
  }
  return version;
}

export type StripeTaxFetch = (input: string, init: RequestInit) => Promise<Response>;

export interface StripeTaxAdapterConfig {
  /** Stripe test-mode secret key only (sk_test_*); never pass a live key. */
  apiKey: string;
  /** Required explicit Stripe-Version pin (YYYY-MM-DD[.suffix]); never rely on account default. */
  apiVersion: string;
  /** Injectable HTTP transport; defaults to global fetch. */
  fetch?: StripeTaxFetch;
}

export class StripeTaxEstimateProvider implements TaxEstimateProvider {
  private readonly apiKey: string;
  private readonly transport: StripeTaxFetch;
  private readonly apiVersion: string;

  constructor(config: StripeTaxAdapterConfig) {
    if (!TEST_SECRET_KEY_PATTERN.test(config.apiKey)) {
      throw new ContractRuleError(
        "TAX_CONFIG_UNAVAILABLE",
        "Stripe Tax adapter requires a test-mode sk_test_ key; live keys are out of scope"
      );
    }
    this.apiVersion = assertPinnedApiVersion(config.apiVersion);
    this.apiKey = config.apiKey;
    this.transport = config.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Contract v1 requests carry no per-line allocation; reject to prevent v1/v2 mixing. */
  async estimateTax(): Promise<TaxEstimateResult> {
    throw new ContractRuleError(
      "BAD_REQUEST",
      "Contract v1 estimateTax is unsupported; use estimateTaxV2 with core-generated allocation"
    );
  }

  /** Contract v2 entry: consumes core-generated per-line discount allocation. */
  async estimateTaxV2(request: TaxEstimateRequestV2): Promise<TaxEstimateResult> {
    let req: TaxEstimateRequestV2;
    try {
      req = TaxEstimateRequestV2Schema.parse(request);
    } catch {
      throw new ContractRuleError("BAD_REQUEST", "Invalid contract-v2 tax estimate request");
    }
    return this.calculate(toStripeTaxCalculationParams(req), req);
  }

  private async calculate(
    params: StripeTaxCalculationParams,
    request: TaxEstimateRequestV2
  ): Promise<TaxEstimateResult> {
    const body = encodeStripeTaxCalculationParams(params);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": this.apiVersion
    };

    let response: Response;
    try {
      response = await this.transport(`${STRIPE_API_BASE_URL}${STRIPE_TAX_CALCULATION_PATH}`, {
        method: "POST",
        headers,
        body: body.toString()
      });
    } catch {
      throw new ContractRuleError(
        "TAX_CONFIG_UNAVAILABLE",
        "Stripe Tax calculation transport failed"
      );
    }
    if (!response.ok) {
      throw new ContractRuleError(
        "TAX_CONFIG_UNAVAILABLE",
        `Stripe Tax calculation rejected with HTTP ${response.status}`
      );
    }
    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Stripe Tax response is not JSON");
    }
    return parseStripeTaxCalculation(raw, request);
  }
}
