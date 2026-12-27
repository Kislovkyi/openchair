import "server-only";
/**
 * Booking use cases: create, cancel, reschedule, change status. Every use case
 * runs in one transaction: availability re-check → write → emails to the
 * outbox → audit log. The appointments_no_overlap exclusion constraint makes
 * overlaps impossible (SQLSTATE 23P01 → "slot_taken"), and a lock per person
 * makes the losers of a race wait in line instead of for each other.
 */
import { and, count, eq, gt, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { formatEuro, formatPrice } from "@/lib/format";
import { getDictionary } from "@/lib/i18n";
import type { Translated } from "@/lib/i18n/locales";
import { localDateOf } from "@/lib/time/local";
import type { Actor } from "@/server/audit";
import { audit } from "@/server/audit";
import type { Database } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { enqueueEmail, withdrawEmails, type Tx } from "@/server/email/outbox";
import type { BookingSnapshot } from "@/server/email/templates";
import { computeAvailability, pickStaff } from "./availability";
import { BookingError, loadAvailabilityInput } from "./load";
import { bookingReference, manageUrl } from "./tokens";

type BookingSource = (typeof s.bookingSource.enumValues)[number];
type Status = (typeof s.appointmentStatus.enumValues)[number];
type CancelReason = (typeof s.cancelReason.enumValues)[number];

const ACTIVE: Status[] = ["requested", "confirmed", "arrived", "in_service"];

export type ClientInput = {
  id?: string;
  firstName: string;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  locale: "de" | "en";
};

export type CreateBookingInput = {
  serviceIds: string[];
  staffId: string | null;
  startsAt: Date;
  client: ClientInput;
  customerNote?: string | null;
  internalNote?: string | null;
  reviewConsent?: boolean;
  source: BookingSource;
  channel: "online" | "staff";
  /** Staff only: book even if the time is not an offered slot (overlaps are still impossible). */
  force?: boolean;
  /** Staff bookings: send the confirmation email to the client (if an email is known). */
  notifyClient?: boolean;
  now?: Date;
};

function pgCode(error: unknown): string | undefined {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

/**
 * Changes to the calendar of one person happen one after the other. The constraint alone would keep
 * the calendar correct, but two inserts can each wait for the other to finish. Postgres notices
 * that after a second and ends one of them as a deadlock. See bench/race.ts.
 */
async function lockCalendar(tx: Tx, staffId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${staffId}, 0))`);
}

async function settingsOf(db: Database | Tx) {
  const [settings] = await db.select().from(s.settings).limit(1);
  if (!settings) throw new BookingError("not_configured", "Salon settings missing");
  return settings;
}

/** Duration, buffer and frozen prices of the services for one staff member. */
async function resolveServices(db: Database | Tx, serviceIds: string[], staffId: string) {
  const services = await db.select().from(s.services).where(inArray(s.services.id, serviceIds));
  const overrides = await db
    .select()
    .from(s.staffServices)
    .where(and(eq(s.staffServices.staffId, staffId), inArray(s.staffServices.serviceId, serviceIds)));
  if (services.length !== new Set(serviceIds).size || overrides.length !== services.length) {
    throw new BookingError("staff_unavailable", "Staff member does not offer all selected services");
  }
  // keep the order the client chose
  const ordered = serviceIds.map((id) => services.find((x) => x.id === id)!);
  const items = ordered.map((svc, position) => {
    const o = overrides.find((x) => x.serviceId === svc.id)!;
    return {
      serviceId: svc.id,
      position,
      name: svc.name,
      durationMinutes: o.durationMinutes ?? svc.durationMinutes,
      priceType: svc.priceType,
      priceCents: o.priceCents ?? svc.priceCents,
      priceMaxCents: o.priceMaxCents ?? svc.priceMaxCents,
      bookingMode: svc.bookingMode,
      bufferAfterMinutes: svc.bufferAfterMinutes,
    };
  });
  const duration = items.reduce((sum, i) => sum + i.durationMinutes, 0);
  const buffer = Math.max(0, ...items.map((i) => i.bufferAfterMinutes));
  const allFixed = items.every((i) => i.priceType === "fixed");
  return {
    items,
    duration,
    buffer,
    totalPriceCents: items.reduce((sum, i) => sum + (i.priceCents ?? 0), 0),
    totalPriceMaxCents: allFixed ? null : items.reduce((sum, i) => sum + (i.priceMaxCents ?? i.priceCents ?? 0), 0),
    hasPriceOnRequest: items.some((i) => i.priceType === "on_request"),
    needsApproval: items.some((i) => i.bookingMode === "request"),
  };
}

async function upsertClient(tx: Tx, input: ClientInput, reviewConsent: boolean) {
  const email = input.email?.trim().toLowerCase() || null;
  const phone = input.phone?.trim() || null;
  const values = {
    firstName: input.firstName.trim(),
    lastName: input.lastName?.trim() || null,
    locale: input.locale,
    ...(phone ? { phone } : {}),
    ...(reviewConsent ? { reviewRequestConsentAt: new Date() } : {}),
  };

  if (input.id) {
    // existing client picked by staff: only fill in what was actually entered
    const patch = {
      ...(input.firstName.trim() ? { firstName: input.firstName.trim() } : {}),
      ...(input.lastName?.trim() ? { lastName: input.lastName.trim() } : {}),
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      ...(reviewConsent ? { reviewRequestConsentAt: new Date() } : {}),
    };
    const [client] = Object.keys(patch).length
      ? await tx.update(s.clients).set(patch).where(eq(s.clients.id, input.id)).returning()
      : await tx.select().from(s.clients).where(eq(s.clients.id, input.id));
    if (!client) throw new BookingError("not_found", "Client not found");
    return client;
  }
  if (email) {
    const [existing] = await tx
      .select()
      .from(s.clients)
      .where(and(eq(s.clients.email, email), isNull(s.clients.mergedIntoId), isNull(s.clients.anonymizedAt)))
      .limit(1);
    if (existing) {
      const [client] = await tx.update(s.clients).set(values).where(eq(s.clients.id, existing.id)).returning();
      return client;
    }
  } else if (phone) {
    // phone-only client (taken by phone / walk-in): same number and same first
    // name is the same person – a parent booking for a child keeps two profiles
    const [existing] = await tx
      .select()
      .from(s.clients)
      .where(
        and(
          eq(s.clients.phone, phone),
          sql`lower(${s.clients.firstName}) = ${values.firstName.toLowerCase()}`,
          isNull(s.clients.mergedIntoId),
          isNull(s.clients.anonymizedAt),
        ),
      )
      .limit(1);
    if (existing) {
      const patch = { ...(values.lastName ? { lastName: values.lastName } : {}), ...(reviewConsent ? { reviewRequestConsentAt: new Date() } : {}) };
      if (!Object.keys(patch).length) return existing;
      const [client] = await tx.update(s.clients).set(patch).where(eq(s.clients.id, existing.id)).returning();
      return client;
    }
  }
  const [client] = await tx
    .insert(s.clients)
    .values({ ...values, email, phone })
    .returning();
  return client;
}

export function snapshot(
  appt: { reference: string; startsAt: Date; endsAt: Date; status: Status; id: string },
  items: { name: Translated; priceType: "fixed" | "from" | "range" | "on_request"; priceCents: number | null; priceMaxCents: number | null }[],
  staffName: string,
  clientFirstName: string,
  locale: "de" | "en",
): BookingSnapshot {
  const dict = getDictionary(locale);
  const allFixed = items.every((i) => i.priceType === "fixed");
  return {
    reference: appt.reference,
    startsAt: appt.startsAt.toISOString(),
    endsAt: appt.endsAt.toISOString(),
    staffName,
    clientFirstName,
    services: items.map((i) => ({ name: i.name, price: formatPrice(i, locale, dict) })),
    total: allFixed && items.length > 1 ? formatEuro(items.reduce((sum, i) => sum + (i.priceCents ?? 0), 0), locale) : null,
    manageUrl: manageUrl(appt.id, locale),
    status: appt.status === "requested" ? "requested" : appt.status === "cancelled" ? "cancelled" : "confirmed",
  };
}

export async function createBooking(db: Database, input: CreateBookingInput, actor: Actor) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await tryToBook(db, input, actor);
    } catch (error) {
      if (attempt === MAX_TRIES || !worthAnotherTry(error, input)) throw error;
    }
  }
}

/** Every try sees what the others have booked since, so ten people at the same moment end up with ten different hairdressers. */
const MAX_TRIES = 10;

function worthAnotherTry(error: unknown, input: CreateBookingInput): boolean {
  // the client takes anyone, so somebody else may still be free at that time
  if (error instanceof BookingError) return error.code === "slot_taken" && !input.staffId;
  // two first bookings with the same new email address: the next try finds the client
  return pgCode(error) === "23505";
}

async function tryToBook(db: Database, input: CreateBookingInput, actor: Actor) {
  const now = input.now ?? new Date();
  const settings = await settingsOf(db);
  const tz = settings.timezone;
  const date = localDateOf(input.startsAt, tz);

  // 1. Which staff member, and is the time really free?
  let staffId = input.staffId;
  if (!input.force) {
    const availability = await loadAvailabilityInput(db, {
      serviceIds: input.serviceIds,
      staffId: input.staffId,
      fromDate: date,
      toDate: date,
      channel: input.channel,
      now,
    });
    const [day] = computeAvailability(availability);
    const slot = day?.slots.find((x) => x.start.getTime() === input.startsAt.getTime());
    if (!slot) throw new BookingError("slot_unavailable", "This time is no longer available");
    const option = input.staffId
      ? slot.options.find((o) => o.staffId === input.staffId)
      : pickStaff(slot, settings.anyStaffStrategy, availability.staff, date, tz);
    if (!option) throw new BookingError("slot_unavailable", "This time is no longer available");
    staffId = option.staffId;
  }
  if (!staffId) throw new BookingError("staff_unavailable", "No staff member selected");

  const resolved = await resolveServices(db, input.serviceIds, staffId);
  const endsAt = new Date(input.startsAt.getTime() + resolved.duration * 60_000);
  const busyUntil = new Date(endsAt.getTime() + resolved.buffer * 60_000);
  const [member] = await db.select().from(s.staff).where(eq(s.staff.id, staffId));

  try {
    return await db.transaction(async (tx) => {
      const client = await upsertClient(tx, input.client, Boolean(input.reviewConsent));

      let status: Status = "confirmed";
      if (input.channel === "online") {
        if (client.isBlocked) throw new BookingError("client_blocked", "Online booking is not possible for this client");
        const [{ active }] = await tx
          .select({ active: count() })
          .from(s.appointments)
          .where(and(eq(s.appointments.clientId, client.id), inArray(s.appointments.status, ACTIVE), gt(s.appointments.startsAt, now)));
        if (active >= settings.maxActiveBookingsPerClient) {
          throw new BookingError("too_many_bookings", "Too many open appointments");
        }
        const [{ noShows }] = await tx
          .select({ noShows: count() })
          .from(s.appointments)
          .where(and(eq(s.appointments.clientId, client.id), eq(s.appointments.status, "no_show")));
        if (resolved.needsApproval || client.requiresApproval || noShows >= settings.noShowApprovalThreshold) {
          status = "requested";
        }
      }

      await lockCalendar(tx, staffId);
      const [appointment] = await tx
        .insert(s.appointments)
        .values({
          reference: bookingReference(), // if it exists already, the whole booking is tried again
          clientId: client.id,
          staffId,
          staffRequested: Boolean(input.staffId),
          startsAt: input.startsAt,
          endsAt,
          busyUntil,
          status,
          source: input.source,
          locale: input.client.locale,
          customerNote: input.customerNote?.trim() || null,
          internalNote: input.internalNote?.trim() || null,
          totalPriceCents: resolved.totalPriceCents,
          totalPriceMaxCents: resolved.totalPriceMaxCents,
          hasPriceOnRequest: resolved.hasPriceOnRequest,
          confirmedAt: status === "confirmed" ? now : null,
          createdByType: actor.type,
          createdBy: actor.type === "user" ? actor.userId : null,
        })
        .returning();

      await tx.insert(s.appointmentItems).values(
        resolved.items.map((i) => ({
          appointmentId: appointment.id,
          serviceId: i.serviceId,
          position: i.position,
          name: i.name,
          durationMinutes: i.durationMinutes,
          priceType: i.priceType,
          priceCents: i.priceCents,
          priceMaxCents: i.priceMaxCents,
        })),
      );

      const snap = snapshot(appointment, resolved.items, member.displayName, client.firstName, input.client.locale);
      if (client.email && (input.channel === "online" || input.notifyClient)) {
        await enqueueEmail(tx, {
          to: client.email,
          locale: input.client.locale,
          payload: { template: status === "requested" ? "booking_requested" : "booking_confirmed", booking: snap },
          appointmentId: appointment.id,
          clientId: client.id,
        });
      }
      if (input.channel === "online" && process.env.SALON_NOTIFY_EMAIL) {
        await enqueueEmail(tx, {
          to: process.env.SALON_NOTIFY_EMAIL,
          locale: "en",
          payload: {
            template: "staff_new_booking",
            booking: snap,
            clientName: [client.firstName, client.lastName].filter(Boolean).join(" "),
            clientPhone: client.phone,
            source: input.source,
          },
          appointmentId: appointment.id,
        });
      }
      await audit(tx, actor.type === "client" ? { type: "client", clientId: client.id } : actor, "appointment.created", { type: "appointment", id: appointment.id }, {
        after: { startsAt: appointment.startsAt, staffId, status, services: input.serviceIds },
      });

      return { appointment, client, manageUrl: snap.manageUrl };
    });
  } catch (error) {
    if (pgCode(error) === "23P01") throw new BookingError("slot_taken", "Someone just booked this time");
    throw error;
  }
}

async function loadFull(db: Database | Tx, appointmentId: string, { lock = false } = {}) {
  const query = db
    .select({ appointment: s.appointments, client: s.clients, staff: s.staff })
    .from(s.appointments)
    .innerJoin(s.clients, eq(s.clients.id, s.appointments.clientId))
    .innerJoin(s.staff, eq(s.staff.id, s.appointments.staffId))
    .where(eq(s.appointments.id, appointmentId));
  const [row] = await (lock ? query.for("update", { of: s.appointments }) : query);
  if (!row) throw new BookingError("not_found", "Appointment not found");
  const items = await db
    .select()
    .from(s.appointmentItems)
    .where(eq(s.appointmentItems.appointmentId, appointmentId))
    .orderBy(s.appointmentItems.position);
  return { ...row, items };
}

/**
 * Every change to an appointment starts here: two people who change the same one at the same
 * moment have to queue, and the second decides on what the first has left behind.
 */
const lockFull = (tx: Tx, appointmentId: string) => loadFull(tx, appointmentId, { lock: true });

export async function getAppointmentForClient(db: Database, appointmentId: string) {
  return loadFull(db, appointmentId);
}

export async function cancelBooking(
  db: Database,
  appointmentId: string,
  actor: Actor,
  opts: { reason: CancelReason; note?: string | null; notifyClient?: boolean; now?: Date },
) {
  const now = opts.now ?? new Date();
  const settings = await settingsOf(db);
  return db.transaction(async (tx) => {
    const { appointment: appt, client, staff, items } = await lockFull(tx, appointmentId);
    if (!ACTIVE.includes(appt.status)) throw new BookingError("not_allowed", "This appointment can no longer be cancelled");
    if (actor.type === "client" && appt.startsAt <= now) throw new BookingError("too_late", "The appointment has already started");

    const late = actor.type === "client" && appt.startsAt.getTime() - now.getTime() < settings.freeCancellationHours * 3_600_000;
    const [updated] = await tx
      .update(s.appointments)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelledByType: actor.type,
        cancelledBy: actor.type === "user" ? actor.userId : null,
        cancelReason: opts.reason,
        cancelNote: opts.note?.trim() || null,
        isLateCancellation: late,
        version: sql`${s.appointments.version} + 1`,
      })
      .where(eq(s.appointments.id, appt.id))
      .returning();

    const locale = appt.locale === "de" ? "de" : "en";
    const snap = snapshot(updated, items, staff.displayName, client.firstName, locale);
    await withdrawEmails(tx, appt.id);
    if (client.email && (actor.type === "client" || opts.notifyClient)) {
      const base = process.env.APP_URL ?? "http://localhost:3000";
      await enqueueEmail(tx, {
        to: client.email,
        locale,
        payload:
          actor.type === "client"
            ? { template: "booking_cancelled_by_client", booking: snap, late }
            : { template: "booking_cancelled_by_salon", booking: snap, message: opts.note ?? null, rebookUrl: `${base}${locale === "en" ? "" : "/de"}/` },
        appointmentId: appt.id,
        clientId: client.id,
        // staff actions get a short undo window before the client is notified
        sendAfter: actor.type === "user" ? new Date(now.getTime() + settings.notificationDelaySeconds * 1000) : now,
      });
    }
    await audit(tx, actor, "appointment.cancelled", { type: "appointment", id: appt.id }, { before: { status: appt.status }, after: { status: "cancelled", reason: opts.reason, late } });
    return { appointment: updated, late };
  });
}

export async function rescheduleBooking(
  db: Database,
  appointmentId: string,
  actor: Actor,
  opts: { startsAt: Date; staffId?: string | null; force?: boolean; notifyClient?: boolean; now?: Date },
) {
  const now = opts.now ?? new Date();
  const settings = await settingsOf(db);
  const tz = settings.timezone;
  const current = await loadFull(db, appointmentId);
  const appt = current.appointment;
  if (!ACTIVE.includes(appt.status)) throw new BookingError("not_allowed", "This appointment can no longer be moved");
  if (actor.type === "client" && appt.startsAt.getTime() - now.getTime() < settings.freeCancellationHours * 3_600_000) {
    throw new BookingError("too_late", "Too late to move this appointment online");
  }

  const serviceIds = current.items.map((i) => i.serviceId);
  // Client: keep the same person if they chose them, otherwise anyone who is free.
  const wantedStaff = opts.staffId !== undefined ? opts.staffId : appt.staffRequested || actor.type === "user" ? appt.staffId : null;
  let staffId = wantedStaff;
  if (!opts.force) {
    const date = localDateOf(opts.startsAt, tz);
    const availability = await loadAvailabilityInput(db, {
      serviceIds,
      staffId: wantedStaff,
      fromDate: date,
      toDate: date,
      channel: actor.type === "client" ? "online" : "staff",
      now,
      excludeAppointmentId: appt.id,
    });
    const [day] = computeAvailability(availability);
    const slot = day?.slots.find((x) => x.start.getTime() === opts.startsAt.getTime());
    const option = slot && (wantedStaff ? slot.options.find((o) => o.staffId === wantedStaff) : pickStaff(slot, settings.anyStaffStrategy, availability.staff, date, tz));
    if (!option) throw new BookingError("slot_unavailable", "This time is not available");
    staffId = option.staffId;
  }
  if (!staffId) throw new BookingError("staff_unavailable", "No staff member selected");
  await resolveServices(db, serviceIds, staffId); // throws if this person does not offer all of them
  // it takes as long as it was booked for, even if the service has got longer since
  const endsAt = new Date(opts.startsAt.getTime() + (appt.endsAt.getTime() - appt.startsAt.getTime()));
  const busyUntil = new Date(endsAt.getTime() + (appt.busyUntil.getTime() - appt.endsAt.getTime()));

  try {
    return await db.transaction(async (tx) => {
      const { appointment: latest } = await lockFull(tx, appt.id);
      if (latest.version !== appt.version) throw new BookingError("changed", "Somebody else has just changed this appointment");
      await lockCalendar(tx, staffId);
      const [updated] = await tx
        .update(s.appointments)
        .set({ startsAt: opts.startsAt, endsAt, busyUntil, staffId, reminderSentAt: null, version: sql`${s.appointments.version} + 1` })
        .where(eq(s.appointments.id, appt.id))
        .returning();
      const [member] = await tx.select().from(s.staff).where(eq(s.staff.id, staffId));
      const locale = appt.locale === "de" ? "de" : "en";
      const snap = snapshot(updated, current.items, member.displayName, current.client.firstName, locale);
      await withdrawEmails(tx, appt.id, snap);
      if (current.client.email && (actor.type === "client" || opts.notifyClient)) {
        await enqueueEmail(tx, {
          to: current.client.email,
          locale,
          payload: { template: "booking_rescheduled", booking: snap },
          appointmentId: appt.id,
          clientId: current.client.id,
          sendAfter: actor.type === "user" ? new Date(now.getTime() + settings.notificationDelaySeconds * 1000) : now,
        });
      }
      await audit(
        tx,
        actor,
        "appointment.moved",
        { type: "appointment", id: appt.id },
        { before: { startsAt: appt.startsAt, staffId: appt.staffId }, after: { startsAt: opts.startsAt, staffId } },
      );
      return updated;
    });
  } catch (error) {
    if (pgCode(error) === "23P01") throw new BookingError("slot_taken", "This time overlaps another appointment");
    throw error;
  }
}

const TRANSITIONS: Record<Status, Status[]> = {
  requested: ["confirmed"],
  confirmed: ["arrived", "in_service", "completed", "no_show"],
  arrived: ["in_service", "completed", "confirmed"],
  in_service: ["completed", "arrived"],
  completed: ["confirmed"], // undo a mis-click
  no_show: ["confirmed"],
  cancelled: [],
};

export async function setAppointmentStatus(db: Database, appointmentId: string, status: Status, actor: Actor, now = new Date()) {
  return db.transaction(async (tx) => {
    const { appointment: appt, client, staff, items } = await lockFull(tx, appointmentId);
    if (!TRANSITIONS[appt.status].includes(status)) {
      throw new BookingError("not_allowed", `Cannot change status from ${appt.status} to ${status}`);
    }
    if (appt.status === "no_show") await lockCalendar(tx, appt.staffId); // it takes its time back
    const stamps: Partial<typeof s.appointments.$inferInsert> = {};
    if (status === "confirmed" && appt.status === "requested") stamps.confirmedAt = now;
    if (status === "arrived") stamps.arrivedAt = now;
    if (status === "in_service") stamps.startedAt = now;
    if (status === "completed") stamps.completedAt = now;
    if (status === "no_show") stamps.noShowAt = now;
    const [updated] = await tx
      .update(s.appointments)
      .set({ status, ...stamps, version: sql`${s.appointments.version} + 1` })
      .where(eq(s.appointments.id, appt.id))
      .returning()
      .catch((error) => {
        // taking back a no-show whose time has been given to somebody else
        if (pgCode(error) === "23P01") throw new BookingError("slot_taken", "This time has been given to somebody else");
        throw error;
      });
    if (status === "completed") {
      await tx.update(s.clients).set({ lastVisitAt: now }).where(eq(s.clients.id, client.id));
    }
    if (status === "confirmed" && appt.status === "requested" && client.email) {
      const locale = appt.locale === "de" ? "de" : "en";
      await enqueueEmail(tx, {
        to: client.email,
        locale,
        payload: { template: "booking_confirmed", booking: snapshot(updated, items, staff.displayName, client.firstName, locale) },
        appointmentId: appt.id,
        clientId: client.id,
      });
    }
    await audit(tx, actor, "appointment.status", { type: "appointment", id: appt.id }, { before: { status: appt.status }, after: { status } });
    return updated;
  });
}

/** Reminders for appointments starting within the configured window (idempotent via dedupe key). */
export async function enqueueReminders(db: Database, now = new Date()) {
  const settings = await settingsOf(db);
  const until = new Date(now.getTime() + settings.reminderHoursBefore * 3_600_000);
  const isDue = and(
    eq(s.appointments.status, "confirmed"),
    isNull(s.appointments.reminderSentAt),
    gt(s.appointments.startsAt, new Date(now.getTime() + 2 * 3_600_000)), // not for same-hour bookings
    lte(s.appointments.startsAt, until),
    lt(s.appointments.createdAt, new Date(now.getTime() - 3_600_000)), // booked > 1h ago
  );
  const due = await db.select({ id: s.appointments.id }).from(s.appointments).where(isDue);
  let queued = 0;
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      // look again while nobody can change it, it may have been cancelled a moment ago
      const [still] = await tx.select({ id: s.appointments.id }).from(s.appointments).where(and(eq(s.appointments.id, id), isDue)).for("update");
      if (!still) return;
      const { appointment, client, staff, items } = await loadFull(tx, id);
      if (!client.email) return;
      const locale = appointment.locale === "de" ? "de" : "en";
      await enqueueEmail(tx, {
        to: client.email,
        locale,
        payload: { template: "booking_reminder", booking: snapshot(appointment, items, staff.displayName, client.firstName, locale) },
        appointmentId: appointment.id,
        clientId: client.id,
        dedupeKey: `reminder:${appointment.id}:${appointment.startsAt.toISOString()}`,
      });
      await tx.update(s.appointments).set({ reminderSentAt: now }).where(eq(s.appointments.id, appointment.id));
      queued++;
    });
  }
  return queued;
}

/** Marks past confirmed/arrived appointments as completed (staff forgot to tap "done"). */
export async function autoCompletePast(db: Database, now = new Date()) {
  const cutoff = new Date(now.getTime() - 60 * 60_000);
  const rows = await db
    .update(s.appointments)
    .set({ status: "completed", completedAt: now })
    .where(and(inArray(s.appointments.status, ["confirmed", "arrived", "in_service"]), lt(s.appointments.endsAt, cutoff)))
    .returning({ id: s.appointments.id, clientId: s.appointments.clientId });
  for (const r of rows) await db.update(s.clients).set({ lastVisitAt: now }).where(eq(s.clients.id, r.clientId));
  return rows.length;
}

