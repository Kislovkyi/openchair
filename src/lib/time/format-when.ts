/** "Montag, 7. Dezember 2026, 10:00 Uhr" / "Monday, 7 December 2026, 10:00" in salon time. */
export function formatWhen(iso: string, locale: "de" | "en", timeZone = "Europe/Berlin"): string {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(d);
  const time = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone }).format(d);
  return locale === "de" ? `${date}, ${time} Uhr` : `${date}, ${time}`;
}
