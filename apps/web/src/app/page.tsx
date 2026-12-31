import type { CurrencyCode } from "@lumora/core/contracts";
import { PUBLIC_ENV_KEYS } from "@lumora/config";
import { observePageRender } from "../lib/observability/page-lifecycle";

const SETTLEMENT_CURRENCY: CurrencyCode = "USD";

function HomePageContent() {
  return (
    <main className="p-8">
      <h1 className="text-xl font-semibold">Lumora Web Placeholder</h1>
      <p>T101 scaffold only; no business logic.</p>
      <p>Settlement currency: {SETTLEMENT_CURRENCY}</p>
      <p>Public config keys: {PUBLIC_ENV_KEYS.length}</p>
    </main>
  );
}

export default function HomePage() {
  return observePageRender("/", () => HomePageContent());
}
