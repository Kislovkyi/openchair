import type { Locale } from "./locales";

/** Words shared by the booking page, the staff area and emails. */
export type Dictionary = {
  services: { from: string; onRequest: string; minutes: string; hours: string };
  site: { hours: string; closed: string; call: string; staffArea: string; days: readonly string[] };
};

export const dictionaries: Record<Locale, Dictionary> = {
  en: {
    services: { from: "from", onRequest: "on request", minutes: "min", hours: "h" },
    site: {
      hours: "Opening hours",
      closed: "closed",
      call: "Call us",
      staffArea: "Staff sign-in",
      days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
  },
  de: {
    services: { from: "ab", onRequest: "auf Anfrage", minutes: "Min.", hours: "Std." },
    site: {
      hours: "Öffnungszeiten",
      closed: "geschlossen",
      call: "Anrufen",
      staffArea: "Team-Login",
      days: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
    },
  },
};
