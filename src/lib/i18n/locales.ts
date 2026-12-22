export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * Translatable text stored as JSON. English is mandatory, every other locale
 * is optional and falls back to English.
 */
export type Translated = { en: string } & Partial<Record<Exclude<Locale, "en">, string>>;

export function t(value: Translated | null | undefined, locale: Locale): string {
  if (!value) return "";
  return value[locale] ?? value.en;
}
