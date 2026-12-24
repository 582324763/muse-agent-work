export type ClassValue = string | false | null | undefined;

/** Minimal className composer for token-driven component styles. */
export function cx(...values: ClassValue[]): string {
  return values.filter(Boolean).join(" ");
}
