/**
 * Loads everything the availability engine needs from the database for a
 * given set of services and a date range.
 */
import { and, eq, gt, gte, inArray, isNull, lt, lte, ne, notInArray, or } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { addDays, zonedInstant, type LocalDate } from "@/lib/time/local";
import { computeAvailability, type AvailabilityInput, type StaffInput } from "./availability";

export type AvailabilityRequest = {
  serviceIds: string[];
  staffId?: string | null; // null / undefined = anyone
  fromDate: LocalDate;
  toDate: LocalDate;
  channel: "online" | "staff"; // staff may book people hidden from online booking
  now?: Date;
  excludeAppointmentId?: string; // when moving an appointment it must not block itself
};

export class BookingError extends Error {
  constructor(
    public readonly code:
      | "no_services"
      | "service_unavailable"
      | "staff_unavailable"
      | "not_configured"
      | "slot_unavailable"
      | "slot_taken"
      | "changed"
      | "client_blocked"
      | "too_many_bookings"
      | "not_found"
      | "not_allowed"
      | "too_late"
      | "invalid_code"
      | "rate_limited",
    message: string,
  ) {
    super(message);
  }
}

export async function loadAvailabilityInput(db: Database, req: AvailabilityRequest): Promise<AvailabilityInput> {
  if (req.serviceIds.length === 0) throw new BookingError("no_services", "No services selected");
  const now = req.now ?? new Date();

  const [settings] = await db.select().from(s.settings).limit(1);
  if (!settings) throw new BookingError("not_configured", "Salon settings missing");
  const tz = settings.timezone;

  const services = await db
    .select()
    .from(s.services)
    .where(and(inArray(s.services.id, req.serviceIds), eq(s.services.isActive, true), isNull(s.services.archivedAt)));
  const unavailable =
    services.length !== new Set(req.serviceIds).size ||
    (req.channel === "online" && services.some((svc) => svc.bookingMode === "offline"));
  if (unavailable) throw new BookingError("service_unavailable", "A selected service cannot be booked");

  const staffConditions = [isNull(s.staff.archivedAt)];
  if (req.channel === "online") staffConditions.push(eq(s.staff.isBookableOnline, true));
  if (req.staffId) staffConditions.push(eq(s.staff.id, req.staffId));
  const staffRows = await db.select().from(s.staff).where(and(...staffConditions));

  const offers = staffRows.length
    ? await db
        .select()
        .from(s.staffServices)
        .where(
          and(
            inArray(s.staffServices.serviceId, req.serviceIds),
            inArray(
              s.staffServices.staffId,
              staffRows.map((m) => m.id),
            ),
          ),
        )
    : [];

  // Only staff who perform every requested service.
  const candidates = staffRows.filter((m) =>
    services.every((svc) => offers.some((o) => o.staffId === m.id && o.serviceId === svc.id)),
  );
  if (req.staffId && candidates.length === 0) {
    throw new BookingError("staff_unavailable", "This staff member does not offer the selected services");
  }
  const ids = candidates.map((m) => m.id);
  const rangeStart = zonedInstant(req.fromDate, "00:00", tz);
  const rangeEnd = zonedInstant(addDays(req.toDate, 1), "00:00", tz);

  const [schedules, absences, busy, openingHours, exceptions] = ids.length
    ? await Promise.all([
        db
          .select()
          .from(s.staffSchedules)
          .where(
            and(
              inArray(s.staffSchedules.staffId, ids),
              lte(s.staffSchedules.validFrom, req.toDate),
              or(isNull(s.staffSchedules.validTo), gte(s.staffSchedules.validTo, req.fromDate)),
            ),
          ),
        db
          .select()
          .from(s.staffAbsences)
          .where(
            and(
              inArray(s.staffAbsences.staffId, ids),
              eq(s.staffAbsences.status, "approved"),
              lt(s.staffAbsences.startsAt, rangeEnd),
              gt(s.staffAbsences.endsAt, rangeStart),
            ),
          ),
        db
          .select({ staffId: s.appointments.staffId, start: s.appointments.startsAt, end: s.appointments.busyUntil })
          .from(s.appointments)
          .where(
            and(
              inArray(s.appointments.staffId, ids),
              notInArray(s.appointments.status, ["cancelled", "no_show"]),
              lt(s.appointments.startsAt, rangeEnd),
              gt(s.appointments.busyUntil, rangeStart),
              req.excludeAppointmentId ? ne(s.appointments.id, req.excludeAppointmentId) : undefined,
            ),
          ),
        db.select().from(s.openingHours),
        db
          .select()
          .from(s.calendarExceptions)
          .where(and(gte(s.calendarExceptions.date, req.fromDate), lte(s.calendarExceptions.date, req.toDate))),
      ])
    : [[], [], [], [], []];

  const staff: StaffInput[] = candidates.map((m) => {
    const own = offers.filter((o) => o.staffId === m.id);
    const durationMinutes = services.reduce(
      (sum, svc) => sum + (own.find((o) => o.serviceId === svc.id)?.durationMinutes ?? svc.durationMinutes),
      0,
    );
    return {
      staffId: m.id,
      sortOrder: m.sortOrder,
      bookableFrom: m.bookableFrom,
      schedules: schedules
        .filter((r) => r.staffId === m.id)
        .map((r) => ({ weekday: r.weekday, startsAt: r.startsAt, endsAt: r.endsAt, validFrom: r.validFrom, validTo: r.validTo })),
      absences: absences.filter((a) => a.staffId === m.id).map((a) => ({ start: a.startsAt, end: a.endsAt })),
      busy: busy.filter((b) => b.staffId === m.id).map((b) => ({ start: b.start, end: b.end })),
      durationMinutes,
      bufferAfterMinutes: Math.max(0, ...services.map((svc) => svc.bufferAfterMinutes)),
    };
  });

  return {
    staff,
    salon: {
      openingHours: openingHours.map((h) => ({ weekday: h.weekday, opensAt: h.opensAt, closesAt: h.closesAt })),
      exceptions: exceptions.map((e) => ({ date: e.date, kind: e.kind, opensAt: e.opensAt, closesAt: e.closesAt })),
    },
    rules: {
      timezone: tz,
      slotStepMinutes: settings.slotStepMinutes,
      minLeadTimeMinutes: req.channel === "online" ? settings.minLeadTimeMinutes : 0,
      bookingHorizonDays: req.channel === "online" ? settings.bookingHorizonDays : 366,
    },
    fromDate: req.fromDate,
    toDate: req.toDate,
    now,
  };
}

export async function getAvailability(db: Database, req: AvailabilityRequest) {
  return computeAvailability(await loadAvailabilityInput(db, req));
}
