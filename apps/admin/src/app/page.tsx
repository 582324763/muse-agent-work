import type { Env } from "@lumora/config";
import type { Locale } from "@lumora/core/contracts";

const DEFAULT_LOCALE: Locale = "en";
const ADMIN_URL_KEY: keyof Pick<Env, "ADMIN_APP_URL"> = "ADMIN_APP_URL";

export default function AdminHomePage() {
  return (
    <main className="p-8">
      <h1 className="text-xl font-semibold">Lumora Admin Placeholder</h1>
      <p>T101 scaffold only; no business logic or auth.</p>
      <p>Default locale: {DEFAULT_LOCALE}</p>
      <p>Admin URL env key: {ADMIN_URL_KEY}</p>
    </main>
  );
}
