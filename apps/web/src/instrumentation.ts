/**
 * Next.js startup hook: dispatch Node-only startup work behind a runtime guard
 * so edge compilation never traces @lumora/db or pg.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNode } = await import("./instrumentation-node");
    await registerNode();
  }
}
