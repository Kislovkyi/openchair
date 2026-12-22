/**
 * "Open now / closed – opens tomorrow at 10:00" for the website, computed
 * from opening hours and calendar exceptions in the salon's time zone.
 */
import { salonWindows, type SalonCalendar } from "@/server/booking/availability";
import { addDays, localDateOf, localTimeOf } from "./local";

export type OpeningStatus =
  | { open: true; closesAt: string }
  | { open: false; next: { date: string; time: string; daysAhead: number } | null };

export function openingStatus(calendar: SalonCalendar, timezone: string, now: Date): OpeningStatus {
  const today = localDateOf(now, timezone);
  for (let day = 0; day < 14; day++) {
    const date = addDays(today, day);
    for (const window of salonWindows(calendar, date, timezone)) {
      if (day === 0 && window.start <= now && now < window.end) {
        return { open: true, closesAt: localTimeOf(window.end, timezone) };
      }
      if (window.start > now) {
        return { open: false, next: { date, time: localTimeOf(window.start, timezone), daysAhead: day } };
      }
    }
  }
  return { open: false, next: null };
}
