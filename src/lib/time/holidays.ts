/**
 * Public holidays that apply in all of Germany. Regional ones differ by state and can be
 * added by hand in the settings. Easter Sunday and Whit Sunday are left out because they
 * are Sundays anyway.
 */
import type { Translated } from "@/lib/i18n/locales";
import { addDays, formatDate, type LocalDate } from "./local";

export type Holiday = { date: LocalDate; name: Translated };

/** Easter Sunday (Gregorian calendar, Meeus/Jones/Butcher algorithm). */
export function easterSunday(year: number): LocalDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatDate(year, month, day);
}

export function publicHolidays(year: number): Holiday[] {
  const easter = easterSunday(year);
  return [
    { date: formatDate(year, 1, 1), name: { de: "Neujahr", en: "New Year's Day" } },
    { date: addDays(easter, -2), name: { de: "Karfreitag", en: "Good Friday" } },
    { date: addDays(easter, 1), name: { de: "Ostermontag", en: "Easter Monday" } },
    { date: formatDate(year, 5, 1), name: { de: "Tag der Arbeit", en: "Labour Day" } },
    { date: addDays(easter, 39), name: { de: "Christi Himmelfahrt", en: "Ascension Day" } },
    { date: addDays(easter, 50), name: { de: "Pfingstmontag", en: "Whit Monday" } },
    { date: formatDate(year, 10, 3), name: { de: "Tag der Deutschen Einheit", en: "German Unity Day" } },
    { date: formatDate(year, 12, 25), name: { de: "1. Weihnachtstag", en: "Christmas Day" } },
    { date: formatDate(year, 12, 26), name: { de: "2. Weihnachtstag", en: "Boxing Day" } },
  ].sort((a, b) => a.date.localeCompare(b.date));
}
