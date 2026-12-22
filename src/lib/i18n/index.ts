import { dictionaries, type Dictionary } from "./dictionaries";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./locales";

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}

export function resolveLocale(value: string): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** English lives at "/", every other locale under "/{locale}". */
export function localizedPath(locale: Locale, path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return clean;
  return clean === "/" ? `/${locale}` : `/${locale}${clean}`;
}

/** Replaces {placeholders} in a dictionary string. */
export function format(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`));
}

export type { Dictionary, Locale };

/** Canonical + hreflang alternates for a page path (e.g. "/"). */
export function alternatesFor(locale: Locale, path: string) {
  return {
    canonical: localizedPath(locale, path),
    languages: { de: localizedPath("de", path), en: localizedPath("en", path), "x-default": localizedPath("en", path) },
  };
}
