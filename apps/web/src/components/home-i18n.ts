import enMessages from "../messages/en.json";

/** PLAN v1.2: en-US is the only message catalog shipped; no other locale is loaded. */
export const LOCKED_MESSAGE_LOCALE = "en-US" as const;

/** Neutral placeholder used when a key is absent; never render a bare key path. */
export const NEUTRAL_FALLBACK = "…";

function lookup(path: string): unknown {
  return path.split(".").reduce<unknown>((node, segment) => {
    if (node === null || typeof node !== "object") return undefined;
    const record = node as Record<string, unknown>;
    return Object.hasOwn(record, segment) ? record[segment] : undefined;
  }, enMessages);
}

/** Missing-key fallback: en-US message when present, otherwise neutral placeholder. */
export function getMessageFallback(path: string): string {
  const value = lookup(path);
  return typeof value === "string" && value.trim().length > 0 ? value : NEUTRAL_FALLBACK;
}

export function hasMessage(path: string): boolean {
  return getMessageFallback(path) !== NEUTRAL_FALLBACK;
}

export function t(path: string): string {
  return getMessageFallback(path);
}

export function formatTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : NEUTRAL_FALLBACK
  );
}

export interface HomeNavItem {
  label: string;
  href: string;
  current?: boolean;
}

export interface HomeFooterLink {
  label: string;
  href: string;
}

export interface HomeFooterColumn {
  id: string;
  label: string;
  links: readonly HomeFooterLink[];
}

export interface HomeTrustItem {
  id: string;
  title: string;
  body: string;
}

function objectArray(path: string): readonly Record<string, unknown>[] {
  const value = lookup(path);
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> => item !== null && typeof item === "object"
  );
}

export function getNavItems(path: string): readonly HomeNavItem[] {
  return objectArray(path).flatMap((item) => {
    if (typeof item.label !== "string" || typeof item.href !== "string") return [];
    return [
      {
        label: item.label,
        href: item.href,
        ...(item.current === true ? { current: true } : {})
      }
    ];
  });
}

export function getFooterColumns(path: string): readonly HomeFooterColumn[] {
  return objectArray(path).flatMap((item) => {
    if (
      typeof item.id !== "string" ||
      typeof item.label !== "string" ||
      !Array.isArray(item.links)
    ) {
      return [];
    }
    const links = item.links.flatMap((link): readonly HomeFooterLink[] => {
      if (link === null || typeof link !== "object") return [];
      const record = link as Record<string, unknown>;
      if (typeof record.label !== "string" || typeof record.href !== "string") return [];
      return [{ label: record.label, href: record.href }];
    });
    return [{ id: item.id, label: item.label, links }];
  });
}

export function getTrustItems(path: string): readonly HomeTrustItem[] {
  return objectArray(path).flatMap((item) => {
    if (
      typeof item.id !== "string" ||
      typeof item.title !== "string" ||
      typeof item.body !== "string"
    ) {
      return [];
    }
    return [{ id: item.id, title: item.title, body: item.body }];
  });
}
