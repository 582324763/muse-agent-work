// T102 bridge: packages/ui ships token-driven source styles and components.
// Root next.config.mjs / pnpm-lock.yaml are outside W1's writable boundary,
// so apps/web consumes the shared source directly until W2/Codex adds
// "@lumora/ui" to transpilePackages and regenerates the lockfile.
import "../../../../../packages/ui/src/styles.css";

export * from "../../../../../packages/ui/src/index";
