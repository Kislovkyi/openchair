/**
 * Availability engine: which start times can be offered for a set of
 * services, per staff member. Pure function, no I/O: the caller loads
 * schedules, absences and existing appointments and passes them in.
 *
 * Rules:
 *  - a slot must fit completely inside the staff member's working time,
 *    which is clipped to the salon's opening hours / exceptions of that day;
 *  - approved absences (sick, vacation, blocks) remove working time;
 *  - the service plus its cleanup buffer must not overlap another
 *    appointment (the buffer may run past closing time, e.g. sweeping up);
 *  - start times lie on a grid anchored at local midnight (every 15 min …);
 *  - nothing earlier than now + lead time, nothing beyond the booking horizon.
 *
 * The database exclusion constraint remains the final guarantee against
 * double bookings; this engine only decides what to offer.
 */
import { intersect, normalize, overlaps, subtract, type Interval } from "@/lib/time/intervals";
import {
  addDays,
  eachDate,
  isoWeekday,
  localDateOf,
  zonedInstant,
  type LocalDate,
  type LocalTime,
} from "@/lib/time/local";

const MINUTE = 60_000;

export type ScheduleRule = {
  weekday: number; // ISO 1–7
  startsAt: LocalTime;
  endsAt: LocalTime;
  validFrom: LocalDate;
  validTo: LocalDate | null; // inclusive
};

export type StaffInput = {
  staffId: string;
  sortOrder: number;
  bookableFrom: LocalDate | null;
  schedules: ScheduleRule[];
  absences: Interval[]; // approved absences and blocks
  busy: Interval[]; // active appointments: [startsAt, busyUntil)
  durationMinutes: number; // total duration of the requested services for this person
  bufferAfterMinutes: number;
};

export type SalonCalendar = {
  openingHours: { weekday: number; opensAt: LocalTime; closesAt: LocalTime }[];
  exceptions: {
    date: LocalDate;
    kind: "closed" | "special_hours";
    opensAt: LocalTime | null;
    closesAt: LocalTime | null;
  }[];
};

export type AvailabilityRules = {
  timezone: string;
  slotStepMinutes: number;
  minLeadTimeMinutes: number;
  bookingHorizonDays: number;
};

export type SlotOption = { staffId: string; start: Date; end: Date; busyUntil: Date };
export type Slot = { start: Date; options: SlotOption[] };
export type DayAvailability = { date: LocalDate; slots: Slot[] };

export type AvailabilityInput = {
  staff: StaffInput[];
  salon: SalonCalendar;
  rules: AvailabilityRules;
  fromDate: LocalDate;
  toDate: LocalDate;
  now: Date;
};

export function computeAvailability(input: AvailabilityInput): DayAvailability[] {
  const { staff, salon, rules, now } = input;
  const stepMs = rules.slotStepMinutes * MINUTE;
  const earliest = new Date(now.getTime() + rules.minLeadTimeMinutes * MINUTE);
  const today = localDateOf(now, rules.timezone);
  const lastDay = addDays(today, rules.bookingHorizonDays);
  const fromDate = input.fromDate < today ? today : input.fromDate;
  const toDate = input.toDate > lastDay ? lastDay : input.toDate;

  const days: DayAvailability[] = [];
  for (const date of eachDate(fromDate, toDate)) {
    const open = salonWindows(salon, date, rules.timezone);
    if (open.length === 0) {
      days.push({ date, slots: [] });
      continue;
    }
    const anchor = zonedInstant(date, "00:00", rules.timezone).getTime();
    const byStart = new Map<number, SlotOption[]>();

    for (const member of staff) {
      if (member.bookableFrom && date < member.bookableFrom) continue;
      const durationMs = member.durationMinutes * MINUTE;
      const bufferMs = member.bufferAfterMinutes * MINUTE;
      const working = subtract(
        intersect(workingWindows(member.schedules, date, rules.timezone), open),
        member.absences,
      );

      for (const window of working) {
        const firstStep = Math.ceil((window.start.getTime() - anchor) / stepMs);
        for (let t = anchor + firstStep * stepMs; t + durationMs <= window.end.getTime(); t += stepMs) {
          if (t < earliest.getTime()) continue;
          const start = new Date(t);
          const end = new Date(t + durationMs);
          const busyUntil = new Date(t + durationMs + bufferMs);
          if (member.busy.some((b) => overlaps({ start, end: busyUntil }, b))) continue;
          const options = byStart.get(t) ?? [];
          options.push({ staffId: member.staffId, start, end, busyUntil });
          byStart.set(t, options);
        }
      }
    }

    const slots = [...byStart.entries()]
      .sort(([a], [b]) => a - b)
      .map(([t, options]) => ({ start: new Date(t), options }));
    days.push({ date, slots });
  }
  return days;
}

/** Opening windows of the salon on a date, honouring holidays and special hours. */
export function salonWindows(salon: SalonCalendar, date: LocalDate, timezone: string): Interval[] {
  const exception = salon.exceptions.find((e) => e.date === date);
  if (exception?.kind === "closed") return [];
  if (exception?.kind === "special_hours" && exception.opensAt && exception.closesAt) {
    return [{ start: zonedInstant(date, exception.opensAt, timezone), end: zonedInstant(date, exception.closesAt, timezone) }];
  }
  const weekday = isoWeekday(date);
  return normalize(
    salon.openingHours
      .filter((h) => h.weekday === weekday)
      .map((h) => ({ start: zonedInstant(date, h.opensAt, timezone), end: zonedInstant(date, h.closesAt, timezone) })),
  );
}

/** Working windows of one staff member on a date according to the schedule template. */
export function workingWindows(schedules: ScheduleRule[], date: LocalDate, timezone: string): Interval[] {
  const weekday = isoWeekday(date);
  return normalize(
    schedules
      .filter((s) => s.weekday === weekday && s.validFrom <= date && (s.validTo === null || date <= s.validTo))
      .map((s) => ({ start: zonedInstant(date, s.startsAt, timezone), end: zonedInstant(date, s.endsAt, timezone) })),
  );
}

export type AssignmentStrategy = "balanced" | "first_free";

/**
 * Chooses a staff member for a slot when the client picked "egal / anyone".
 * balanced   → least booked minutes that day (spreads the work fairly)
 * first_free → lowest sort order (e.g. senior stylists first)
 */
export function pickStaff(
  slot: Slot,
  strategy: AssignmentStrategy,
  staff: Pick<StaffInput, "staffId" | "sortOrder" | "busy">[],
  date: LocalDate,
  timezone: string,
): SlotOption {
  if (slot.options.length === 0) throw new Error("Slot has no options");
  const info = new Map(staff.map((s) => [s.staffId, s]));
  const bookedMinutes = (staffId: string) =>
    (info.get(staffId)?.busy ?? [])
      .filter((b) => localDateOf(b.start, timezone) === date)
      .reduce((sum, b) => sum + (b.end.getTime() - b.start.getTime()) / MINUTE, 0);
  const order = (staffId: string) => info.get(staffId)?.sortOrder ?? Number.MAX_SAFE_INTEGER;

  return [...slot.options].sort((a, b) => {
    if (strategy === "balanced") {
      const diff = bookedMinutes(a.staffId) - bookedMinutes(b.staffId);
      if (diff !== 0) return diff;
    }
    return order(a.staffId) - order(b.staffId);
  })[0];
}
