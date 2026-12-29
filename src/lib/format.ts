import type { Dictionary, Locale } from "@/lib/i18n";

const intlLocale: Record<Locale, string> = { de: "de-DE", en: "en-GB" };

export function formatEuro(cents: number, locale: Locale): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export type PriceInfo = {
  priceType: "fixed" | "from" | "range" | "on_request";
  priceCents: number | null;
  priceMaxCents: number | null;
};

export function formatPrice(p: PriceInfo, locale: Locale, dict: Dictionary): string {
  switch (p.priceType) {
    case "fixed":
      return formatEuro(p.priceCents ?? 0, locale);
    case "from":
      return `${dict.services.from} ${formatEuro(p.priceCents ?? 0, locale)}`;
    case "range":
      return `${formatEuro(p.priceCents ?? 0, locale)} – ${formatEuro(p.priceMaxCents ?? 0, locale)}`;
    case "on_request":
      return dict.services.onRequest;
  }
}

/** "30 Min.", "1 Std. 30 Min." / "30 min", "1 h 30 min" */
export function formatDuration(minutes: number, dict: Dictionary): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} ${dict.services.minutes}`;
  if (m === 0) return `${h} ${dict.services.hours}`;
  return `${h} ${dict.services.hours} ${m} ${dict.services.minutes}`;
}

/** "1 visit", "2 visits". The staff area is only in English, so this is all the grammar it needs. */
export function counted(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Large German cities have a two-digit area code, mobile networks and the rest three or more. */
const TWO_DIGIT_AREA = /^(30|40|69|89)/;

/** "+493023125000" becomes "030 23125000". Numbers from other countries stay as they are. */
export function formatPhoneDisplay(e164: string): string {
  if (!e164.startsWith("+49")) return e164;
  const national = e164.slice(3);
  const split = TWO_DIGIT_AREA.test(national) ? 2 : 3;
  return `0${national.slice(0, split)} ${national.slice(split)}`.trim();
}

export function whatsappUrl(e164: string, text?: string): string {
  const base = `https://wa.me/${e164.replace(/\D/g, "")}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export function trimTime(time: string): string {
  return time.slice(0, 5);
}
