import "server-only";
/** Read models for the staff area (always fresh, never cached). */
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Catalog } from "@/components/admin/new-appointment";
import type { Translated } from "@/lib/i18n/locales";
import { addDays, isoWeekday, localTimeOf, zonedInstant } from "@/lib/time/local";
import { salonWindows, workingWindows } from "@/server/booking/availability";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { subtract } from "@/lib/time/intervals";

export async function getSettings() {
  const [settings] = await db.select().from(s.settings).limit(1);
  return settings;
}

export type BoardAppointment = {
  id: string;
  reference: string;
  staffId: string;
  startsAt: string;
  endsAt: string;
  status: string;
  source: string;
  clientId: string;
  clientName: string;
  guestName: string | null;
  services: string[];
  customerNote: string | null;
  internalNote: string | null;
  isLateCancellation: boolean;
};

export type Board = Awaited<ReturnType<typeof getDayBoard>>;

/** Everything the day calendar needs for one date. */
export async function getDayBoard(date: string) {
  const settings = await getSettings();
  const tz = settings.timezone;
  const dayStart = zonedInstant(date, "00:00", tz);
  const dayEnd = zonedInstant(addDays(date, 1), "00:00", tz);

  const [staff, appointments, absences, schedules, openingHours, exceptions] = await Promise.all([
    db.select().from(s.staff).where(isNull(s.staff.archivedAt)).orderBy(asc(s.staff.sortOrder)),
    db
      .select({ a: s.appointments, c: s.clients })
      .from(s.appointments)
      .innerJoin(s.clients, eq(s.clients.id, s.appointments.clientId))
      .where(and(gte(s.appointments.startsAt, dayStart), lt(s.appointments.startsAt, dayEnd), ne(s.appointments.status, "cancelled")))
      .orderBy(asc(s.appointments.startsAt)),
    db
      .select()
      .from(s.staffAbsences)
      .where(and(eq(s.staffAbsences.status, "approved"), lt(s.staffAbsences.startsAt, dayEnd), gt(s.staffAbsences.endsAt, dayStart))),
    db.select().from(s.staffSchedules),
    db.select().from(s.openingHours),
    db.select().from(s.calendarExceptions).where(eq(s.calendarExceptions.date, date)),
  ]);

  const items = appointments.length
    ? await db
        .select()
        .from(s.appointmentItems)
        .where(inArray(s.appointmentItems.appointmentId, appointments.map((x) => x.a.id)))
        .orderBy(asc(s.appointmentItems.position))
    : [];

  const open = salonWindows(
    { openingHours, exceptions: exceptions.map((e) => ({ date: e.date, kind: e.kind, opensAt: e.opensAt, closesAt: e.closesAt })) },
    date,
    tz,
  );

  const staffBoard = staff.map((m) => {
    const work = workingWindows(
      schedules.filter((r) => r.staffId === m.id).map((r) => ({ weekday: r.weekday, startsAt: r.startsAt, endsAt: r.endsAt, validFrom: r.validFrom, validTo: r.validTo })),
      date,
      tz,
    );
    const away = absences.filter((a) => a.staffId === m.id);
    const windows = subtract(work, away.map((a) => ({ start: a.startsAt, end: a.endsAt })));
    return {
      id: m.id,
      name: m.displayName,
      color: m.color,
      photoUrl: m.photoUrl,
      userId: m.userId,
      windows: windows.map((w) => ({ start: w.start.toISOString(), end: w.end.toISOString() })),
      // only the part on this day: the calendar shows the time and not the date
      absences: away.map((a) => ({
        id: a.id,
        kind: a.kind,
        start: (a.startsAt < dayStart ? dayStart : a.startsAt).toISOString(),
        end: (a.endsAt > dayEnd ? dayEnd : a.endsAt).toISOString(),
        note: a.note,
      })),
    };
  });

  // Visible range: opening hours, extended by any appointment outside them.
  const times = [
    ...open.flatMap((w) => [w.start, w.end]),
    ...appointments.flatMap(({ a }) => [a.startsAt, a.busyUntil]),
  ].map((d) => localTimeOf(d, tz));
  const from = times.length ? times.reduce((m, t) => (t < m ? t : m)) : "09:00";
  const to = times.length ? times.reduce((m, t) => (t > m ? t : m)) : "20:00";

  return {
    date,
    timezone: tz,
    closed: open.length === 0,
    closedLabel: exceptions[0]?.label as Translated | null | undefined,
    gridFrom: `${from.slice(0, 2)}:00`, // round down to the hour
    gridTo: `${String(Math.min(24, Number(to.slice(0, 2)) + (to.endsWith(":00") ? 0 : 1))).padStart(2, "0")}:00`, // round up
    staff: staffBoard,
    appointments: appointments.map<BoardAppointment>(({ a, c }) => ({
      id: a.id,
      reference: a.reference,
      staffId: a.staffId,
      startsAt: a.startsAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      status: a.status,
      source: a.source,
      clientId: c.id,
      clientName: [c.firstName, c.lastName].filter(Boolean).join(" "),
      guestName: a.guestName,
      services: items.filter((i) => i.appointmentId === a.id).map((i) => (i.name as Translated).en),
      customerNote: a.customerNote,
      internalNote: a.internalNote,
      isLateCancellation: a.isLateCancellation,
    })),
  };
}

export type WeekDay = { date: string; closed: boolean; total: number; byStaff: Record<string, number> };

/** Monday–Sunday around `date`: how busy each day is (for the week strip). */
export async function getWeekOverview(date: string): Promise<WeekDay[]> {
  const settings = await getSettings();
  const tz = settings.timezone;
  const monday = addDays(date, 1 - isoWeekday(date));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const [rows, openingHours, exceptions] = await Promise.all([
    db
      .select({
        day: sql<string>`to_char(${s.appointments.startsAt} at time zone ${tz}, 'YYYY-MM-DD')`,
        staffId: s.appointments.staffId,
        n: count(),
      })
      .from(s.appointments)
      .where(
        and(
          gte(s.appointments.startsAt, zonedInstant(monday, "00:00", tz)),
          lt(s.appointments.startsAt, zonedInstant(addDays(monday, 7), "00:00", tz)),
          sql`${s.appointments.status} not in ('cancelled', 'no_show')`,
        ),
      )
      .groupBy(sql`1`, s.appointments.staffId),
    db.select().from(s.openingHours),
    db.select().from(s.calendarExceptions).where(and(gte(s.calendarExceptions.date, monday), lt(s.calendarExceptions.date, addDays(monday, 7)))),
  ]);
  const salon = { openingHours, exceptions: exceptions.map((e) => ({ date: e.date, kind: e.kind, opensAt: e.opensAt, closesAt: e.closesAt })) };
  return days.map((d) => {
    const mine = rows.filter((r) => r.day === d);
    return {
      date: d,
      closed: salonWindows(salon, d, tz).length === 0,
      total: mine.reduce((sum, r) => sum + r.n, 0),
      byStaff: Object.fromEntries(mine.map((r) => [r.staffId, r.n])),
    };
  });
}

export async function getAppointmentDetail(id: string) {
  const [row] = await db
    .select({ a: s.appointments, c: s.clients, m: s.staff })
    .from(s.appointments)
    .innerJoin(s.clients, eq(s.clients.id, s.appointments.clientId))
    .innerJoin(s.staff, eq(s.staff.id, s.appointments.staffId))
    .where(eq(s.appointments.id, id));
  if (!row) return null;
  const [items, [{ visits }], [{ noShows }], history] = await Promise.all([
    db.select().from(s.appointmentItems).where(eq(s.appointmentItems.appointmentId, id)).orderBy(asc(s.appointmentItems.position)),
    db.select({ visits: count() }).from(s.appointments).where(and(eq(s.appointments.clientId, row.c.id), eq(s.appointments.status, "completed"))),
    db.select({ noShows: count() }).from(s.appointments).where(and(eq(s.appointments.clientId, row.c.id), eq(s.appointments.status, "no_show"))),
    db
      .select({ log: s.auditLog, user: s.users.name })
      .from(s.auditLog)
      .leftJoin(s.users, eq(s.users.id, s.auditLog.actorUserId))
      .where(and(eq(s.auditLog.entityType, "appointment"), eq(s.auditLog.entityId, id)))
      .orderBy(desc(s.auditLog.occurredAt))
      .limit(20),
  ]);
  return { appointment: row.a, client: row.c, staff: row.m, items, visits, noShows, history };
}

export async function searchClients(q: string) {
  const term = `%${q.trim()}%`;
  const digits = q.replace(/\D/g, "");
  return db
    .select()
    .from(s.clients)
    .where(
      and(
        isNull(s.clients.anonymizedAt),
        isNull(s.clients.mergedIntoId),
        or(
          ilike(s.clients.firstName, term),
          ilike(s.clients.lastName, term),
          ilike(sql`${s.clients.firstName} || ' ' || coalesce(${s.clients.lastName}, '')`, term),
          ilike(s.clients.email, term),
          digits.length >= 4 ? ilike(s.clients.phone, `%${digits.slice(-8)}%`) : undefined,
        ),
      ),
    )
    .orderBy(desc(s.clients.lastVisitAt))
    .limit(12);
}

export async function listServicesWithStaff() {
  const [categories, services, offers, staff] = await Promise.all([
    db.select().from(s.serviceCategories).orderBy(asc(s.serviceCategories.sortOrder)),
    db.select().from(s.services).where(isNull(s.services.archivedAt)).orderBy(asc(s.services.sortOrder)),
    db.select().from(s.staffServices),
    db.select().from(s.staff).where(isNull(s.staff.archivedAt)).orderBy(asc(s.staff.sortOrder)),
  ]);
  return { categories, services, offers, staff };
}

/** Services and who offers them, as the "new appointment" and "move" forms need them. */
export async function getCatalog(): Promise<Catalog> {
  const { categories, services, offers, staff } = await listServicesWithStaff();
  return {
    categories: categories.map((c) => ({
      id: c.id,
      name: (c.name as Translated).en,
      services: services.filter((svc) => svc.categoryId === c.id).map((svc) => ({ id: svc.id, name: (svc.name as Translated).en, durationMinutes: svc.durationMinutes })),
    })),
    staff: staff.map((m) => ({ id: m.id, name: m.displayName, color: m.color, serviceIds: offers.filter((o) => o.staffId === m.id).map((o) => o.serviceId) })),
  };
}

export type AppointmentTab = "upcoming" | "requests" | "past" | "cancelled";

export async function listAppointments(opts: { tab: AppointmentTab; staffId?: string; q?: string }) {
  const now = new Date();
  const conditions = [];
  if (opts.tab === "upcoming") conditions.push(gte(s.appointments.startsAt, now), ne(s.appointments.status, "cancelled"));
  if (opts.tab === "requests") conditions.push(eq(s.appointments.status, "requested"));
  if (opts.tab === "past") conditions.push(lt(s.appointments.startsAt, now), ne(s.appointments.status, "cancelled"));
  if (opts.tab === "cancelled") conditions.push(eq(s.appointments.status, "cancelled"));
  if (opts.staffId) conditions.push(eq(s.appointments.staffId, opts.staffId));
  if (opts.q?.trim()) {
    const term = `%${opts.q.trim()}%`;
    conditions.push(
      or(
        ilike(s.clients.firstName, term),
        ilike(s.clients.lastName, term),
        ilike(s.clients.email, term),
        ilike(s.clients.phone, `%${opts.q.replace(/\D/g, "").slice(-8) || "§"}%`),
        ilike(s.appointments.reference, term),
      ),
    );
  }
  const rows = await db
    .select({ a: s.appointments, c: s.clients, m: s.staff })
    .from(s.appointments)
    .innerJoin(s.clients, eq(s.clients.id, s.appointments.clientId))
    .innerJoin(s.staff, eq(s.staff.id, s.appointments.staffId))
    .where(and(...conditions))
    .orderBy(opts.tab === "past" || opts.tab === "cancelled" ? desc(s.appointments.startsAt) : asc(s.appointments.startsAt))
    .limit(200);
  const items = rows.length
    ? await db.select().from(s.appointmentItems).where(inArray(s.appointmentItems.appointmentId, rows.map((r) => r.a.id)))
    : [];
  return rows.map(({ a, c, m }) => ({
    id: a.id,
    reference: a.reference,
    startsAt: a.startsAt.toISOString(),
    status: a.status,
    source: a.source,
    staffName: m.displayName,
    staffColor: m.color,
    clientName: [c.firstName, c.lastName].filter(Boolean).join(" "),
    services: items.filter((i) => i.appointmentId === a.id).map((i) => (i.name as Translated).en),
    isLateCancellation: a.isLateCancellation,
  }));
}

export async function listClients(q?: string) {
  const term = q?.trim() ? `%${q.trim()}%` : null;
  const rows = await db
    .select({
      client: s.clients,
      visits: sql<number>`count(*) filter (where ${s.appointments.status} = 'completed')`.mapWith(Number),
      noShows: sql<number>`count(*) filter (where ${s.appointments.status} = 'no_show')`.mapWith(Number),
      upcoming: sql<number>`count(*) filter (where ${s.appointments.startsAt} > now() and ${s.appointments.status} in ('requested','confirmed'))`.mapWith(Number),
    })
    .from(s.clients)
    .leftJoin(s.appointments, eq(s.appointments.clientId, s.clients.id))
    .where(
      and(
        isNull(s.clients.anonymizedAt),
        isNull(s.clients.mergedIntoId),
        term
          ? or(
              ilike(s.clients.firstName, term),
              ilike(s.clients.lastName, term),
              ilike(s.clients.email, term),
              ilike(s.clients.phone, `%${q!.replace(/\D/g, "").slice(-8) || "§"}%`),
            )
          : undefined,
      ),
    )
    .groupBy(s.clients.id)
    .orderBy(desc(s.clients.updatedAt))
    .limit(150);
  return rows;
}

export async function getClientDetail(id: string) {
  const [client] = await db.select().from(s.clients).where(eq(s.clients.id, id));
  if (!client) return null;
  const history = await db
    .select({ a: s.appointments, m: s.staff })
    .from(s.appointments)
    .innerJoin(s.staff, eq(s.staff.id, s.appointments.staffId))
    .where(eq(s.appointments.clientId, id))
    .orderBy(desc(s.appointments.startsAt))
    .limit(100);
  const items = history.length
    ? await db.select().from(s.appointmentItems).where(inArray(s.appointmentItems.appointmentId, history.map((h) => h.a.id)))
    : [];
  return {
    client,
    history: history.map(({ a, m }) => ({
      id: a.id,
      startsAt: a.startsAt.toISOString(),
      status: a.status,
      staffName: m.displayName,
      services: items.filter((i) => i.appointmentId === a.id).map((i) => (i.name as Translated).en),
      isLateCancellation: a.isLateCancellation,
    })),
  };
}
