/**
 * Calendar helpers. Dates are plain "YYYY-MM-DD" strings and times "HH:MM"
 * (or "HH:MM:SS" as Postgres returns them): wall-clock values in the salon's
 * time zone. Instants are JS Dates (UTC). Conversions go through @date-fns/tz
 * so daylight saving time is handled correctly.
 */
import { TZDate } from "@date-fns/tz";

export type LocalDate = string; // YYYY-MM-DD
export type LocalTime = string; // HH:MM or HH:MM:SS

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

export function parseLocalDate(date: LocalDate): { year: number; month: number; day: number } {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`Invalid date: ${date}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function parseLocalTime(time: LocalTime): { hours: number; minutes: number } {
  const m = TIME_RE.exec(time);
  if (!m) throw new Error(`Invalid time: ${time}`);
  return { hours: Number(m[1]), minutes: Number(m[2]) };
}

/** Minutes since midnight for "HH:MM". */
export function timeToMinutes(time: LocalTime): number {
  const { hours, minutes } = parseLocalTime(time);
  return hours * 60 + minutes;
}

/** The instant at which the given wall-clock time occurs in `timeZone`. */
export function zonedInstant(date: LocalDate, time: LocalTime, timeZone: string): Date {
  const { year, month, day } = parseLocalDate(date);
  const { hours, minutes } = parseLocalTime(time);
  return new Date(new TZDate(year, month - 1, day, hours, minutes, 0, 0, timeZone).getTime());
}

/** Wall-clock date of an instant in `timeZone`. */
export function localDateOf(instant: Date, timeZone: string): LocalDate {
  const d = new TZDate(instant.getTime(), timeZone);
  return formatDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** Wall-clock time ("HH:MM") of an instant in `timeZone`. */
export function localTimeOf(instant: Date, timeZone: string): LocalTime {
  const d = new TZDate(instant.getTime(), timeZone);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Minutes since midnight on a day. What is before or after this day counts as its start or its end,
 * so something until midnight ends after 1440 minutes and not after 0.
 */
export function minutesOnDay(instant: Date, date: LocalDate, timeZone: string): number {
  const day = localDateOf(instant, timeZone);
  if (day !== date) return day < date ? 0 : 24 * 60;
  return timeToMinutes(localTimeOf(instant, timeZone));
}

/** ISO weekday (1 = Monday … 7 = Sunday). Independent of time zones. */
export function isoWeekday(date: LocalDate): number {
  const { year, month, day } = parseLocalDate(date);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0 = Sunday
  return dow === 0 ? 7 : dow;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const { year, month, day } = parseLocalDate(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function* eachDate(from: LocalDate, to: LocalDate): Generator<LocalDate> {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}

export function formatDate(year: number, month: number, day: number): LocalDate {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
