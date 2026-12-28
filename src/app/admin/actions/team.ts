"use server";

import { and, asc, eq, gt, gte, inArray, isNull, lt, or } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import type { Translated } from "@/lib/i18n/locales";
import { addDays, localDateOf, zonedInstant } from "@/lib/time/local";
import { getSettings } from "@/server/admin/data";
import { audit } from "@/server/audit";
import { can, requireUser } from "@/server/auth/session";
import { computeAvailability } from "@/server/booking/availability";
import { BookingError, loadAvailabilityInput } from "@/server/booking/load";
import { cancelBooking, rescheduleBooking } from "@/server/booking/service";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { processOutbox } from "@/server/email/outbox";
import { deleteMedia, saveStaffPortrait } from "@/server/media";
import { SALON_TAG } from "@/server/salon/data";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function slugify(v: string) {
  return v.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const staffInput = z.object({
  id: z.uuid().optional(),
  displayName: z.string().trim().min(2).max(40),
  titleDe: z.string().trim().max(60),
  titleEn: z.string().trim().max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  isBookableOnline: z.boolean(),
  bookableFrom: z.union([z.iso.date(), z.literal("")]),
});
export type StaffInput = z.input<typeof staffInput>;

export async function saveStaff(raw: StaffInput): Promise<Result> {
  const user = await requireUser("staff.manage");
  const parsed = staffInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Please check the name and colour." };
  const d = parsed.data;
  const values = {
    displayName: d.displayName,
    title: d.titleEn ? ({ en: d.titleEn, ...(d.titleDe ? { de: d.titleDe } : {}) } as Translated) : null,
    color: d.color,
    isBookableOnline: d.isBookableOnline,
    bookableFrom: d.bookableFrom || null,
  };
  if (d.id) {
    await db.update(s.staff).set(values).where(eq(s.staff.id, d.id));
    await audit(db, { type: "user", userId: user.id }, "staff.updated", { type: "staff", id: d.id });
  } else {
    const [created] = await db
      .insert(s.staff)
      .values({ ...values, slug: `${slugify(d.displayName)}-${Math.random().toString(36).slice(2, 5)}`, sortOrder: 99 })
      .returning();
    // new colleague: same opening hours as the salon by default, editable afterwards
    const [hours, { timezone }] = await Promise.all([db.select().from(s.openingHours), getSettings()]);
    if (hours.length) {
      await db.insert(s.staffSchedules).values(
        hours.map((h) => ({ staffId: created.id, weekday: h.weekday, startsAt: h.opensAt, endsAt: h.closesAt, validFrom: d.bookableFrom || localDateOf(new Date(), timezone) })),
      );
    }
    await audit(db, { type: "user", userId: user.id }, "staff.created", { type: "staff", id: created.id });
  }
  updateTag(SALON_TAG);
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function archiveStaff(id: string): Promise<Result> {
  const user = await requireUser("staff.manage");
  const future = await db
    .select({ id: s.appointments.id })
    .from(s.appointments)
    .where(and(eq(s.appointments.staffId, id), gt(s.appointments.startsAt, new Date()), inArray(s.appointments.status, ["requested", "confirmed"])))
    .limit(1);
  if (future.length) return { ok: false, error: "There are upcoming appointments. Add an absence first and reschedule them." };
  await db.update(s.staff).set({ archivedAt: new Date(), isBookableOnline: false }).where(eq(s.staff.id, id));
  await audit(db, { type: "user", userId: user.id }, "staff.archived", { type: "staff", id });
  updateTag(SALON_TAG);
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Portrait for website, booking and calendar. The owner sets anyone's, each team member their own. */
export async function setStaffPhoto(form: FormData): Promise<Result<{ photoUrl: string | null }>> {
  const user = await requireUser();
  const staffId = z.uuid().safeParse(form.get("staffId"));
  if (!staffId.success) return { ok: false, error: "Unknown team member." };
  if (!can(user, "staff.manage") && user.staffId !== staffId.data) return { ok: false, error: "Not allowed." };
  const [member] = await db.select().from(s.staff).where(eq(s.staff.id, staffId.data));
  if (!member) return { ok: false, error: "Unknown team member." };

  let photoUrl: string | null = null;
  if (form.get("remove") !== "1") {
    const file = form.get("photo");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a photo." };
    if (file.size > 8 * 1024 * 1024) return { ok: false, error: "The photo is too large (8 MB at most)." };
    try {
      photoUrl = await saveStaffPortrait(member.slug, await file.arrayBuffer());
    } catch {
      return { ok: false, error: "The image could not be read. Choose a JPG or PNG." };
    }
  }
  await db.update(s.staff).set({ photoUrl }).where(eq(s.staff.id, member.id));
  await deleteMedia(member.photoUrl);
  await audit(db, { type: "user", userId: user.id }, photoUrl ? "staff.photo_set" : "staff.photo_removed", { type: "staff", id: member.id });
  updateTag(SALON_TAG);
  revalidatePath("/admin", "layout");
  return { ok: true, photoUrl };
}

const time = z.string().regex(/^\d{2}:\d{2}$/);
const scheduleInput = z.object({
  staffId: z.uuid(),
  validFrom: z.iso.date(),
  days: z.array(
    z.object({
      weekday: z.number().int().min(1).max(7),
      enabled: z.boolean(),
      start: time,
      end: time,
      breakStart: z.union([time, z.literal("")]),
      breakEnd: z.union([time, z.literal("")]),
    }),
  ),
});
export type ScheduleInput = z.input<typeof scheduleInput>;

/** Saves a new version of the weekly template, effective from `validFrom` (history is kept). */
export async function saveSchedule(raw: ScheduleInput): Promise<Result> {
  const user = await requireUser("schedules.manage");
  const parsed = scheduleInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Please check the times." };
  const { staffId, validFrom, days } = parsed.data;
  const rows: { weekday: number; startsAt: string; endsAt: string }[] = [];
  for (const d of days.filter((x) => x.enabled)) {
    if (d.end <= d.start) return { ok: false, error: "The end of the shift must be after the start." };
    if (d.breakStart && d.breakEnd) {
      if (!(d.start < d.breakStart && d.breakStart < d.breakEnd && d.breakEnd < d.end)) return { ok: false, error: "The break must be within working hours." };
      rows.push({ weekday: d.weekday, startsAt: d.start, endsAt: d.breakStart }, { weekday: d.weekday, startsAt: d.breakEnd, endsAt: d.end });
    } else rows.push({ weekday: d.weekday, startsAt: d.start, endsAt: d.end });
  }
  await db.transaction(async (tx) => {
    // versions starting on/after the new date are replaced, the running one ends the day before
    await tx.delete(s.staffSchedules).where(and(eq(s.staffSchedules.staffId, staffId), gte(s.staffSchedules.validFrom, validFrom)));
    await tx
      .update(s.staffSchedules)
      .set({ validTo: addDays(validFrom, -1) })
      .where(and(eq(s.staffSchedules.staffId, staffId), or(isNull(s.staffSchedules.validTo), gte(s.staffSchedules.validTo, validFrom))));
    if (rows.length) await tx.insert(s.staffSchedules).values(rows.map((r) => ({ ...r, staffId, validFrom })));
    await audit(tx, { type: "user", userId: user.id }, "staff.schedule", { type: "staff", id: staffId }, { after: { validFrom, rows } });
  });
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export type AffectedAppointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  clientName: string;
  hasEmail: boolean;
  phone: string | null;
  services: string[];
  alternatives: { staffId: string; name: string }[];
};

/** Active appointments of a staff member within a time range, with colleagues free at the same time. */
async function affectedAppointments(staffId: string, from: Date, to: Date): Promise<AffectedAppointment[]> {
  const rows = await db
    .select({ a: s.appointments, c: s.clients })
    .from(s.appointments)
    .innerJoin(s.clients, eq(s.clients.id, s.appointments.clientId))
    .where(
      and(
        eq(s.appointments.staffId, staffId),
        inArray(s.appointments.status, ["requested", "confirmed"]),
        lt(s.appointments.startsAt, to),
        gt(s.appointments.endsAt, from),
        gt(s.appointments.startsAt, new Date()),
      ),
    )
    .orderBy(asc(s.appointments.startsAt));
  const staff = await db.select().from(s.staff).where(isNull(s.staff.archivedAt));
  const { timezone } = await getSettings();
  const result: AffectedAppointment[] = [];
  for (const { a, c } of rows) {
    const items = await db.select().from(s.appointmentItems).where(eq(s.appointmentItems.appointmentId, a.id)).orderBy(asc(s.appointmentItems.position));
    const date = localDateOf(a.startsAt, timezone);
    let alternatives: { staffId: string; name: string }[] = [];
    try {
      const input = await loadAvailabilityInput(db, { serviceIds: items.map((i) => i.serviceId), staffId: null, fromDate: date, toDate: date, channel: "staff" });
      const [day] = computeAvailability(input);
      const slot = day?.slots.find((x) => x.start.getTime() === a.startsAt.getTime());
      alternatives = (slot?.options ?? [])
        .filter((o) => o.staffId !== staffId)
        .map((o) => ({ staffId: o.staffId, name: staff.find((m) => m.id === o.staffId)?.displayName ?? "?" }));
    } catch (error) {
      if (!(error instanceof BookingError)) throw error;
    }
    result.push({
      id: a.id,
      startsAt: a.startsAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      clientName: [c.firstName, c.lastName].filter(Boolean).join(" "),
      hasEmail: Boolean(c.email),
      phone: c.phone,
      services: items.map((i) => (i.name as Translated).en),
      alternatives,
    });
  }
  return result;
}

const absenceInput = z.object({
  staffId: z.uuid(),
  kind: z.enum(["sick", "vacation", "training", "block", "other"]),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  allDay: z.boolean(),
  startTime: z.union([time, z.literal("")]),
  endTime: z.union([time, z.literal("")]),
  note: z.string().trim().max(200),
});
export type AbsenceInput = z.input<typeof absenceInput>;

export async function addAbsence(raw: AbsenceInput): Promise<Result<{ affected: AffectedAppointment[] }>> {
  const user = await requireUser("absences.manage");
  const parsed = absenceInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Please check the period." };
  const d = parsed.data;
  const { timezone } = await getSettings();
  const start = zonedInstant(d.startDate, d.allDay ? "00:00" : d.startTime || "00:00", timezone);
  const end = d.allDay ? zonedInstant(addDays(d.endDate, 1), "00:00", timezone) : zonedInstant(d.endDate, d.endTime || "23:59", timezone);
  if (end <= start) return { ok: false, error: "The end must be after the start." };
  const [absence] = await db
    .insert(s.staffAbsences)
    .values({ staffId: d.staffId, kind: d.kind, status: "approved", startsAt: start, endsAt: end, note: d.note || null, requestedBy: user.id, decidedBy: user.id, decidedAt: new Date() })
    .returning();
  await audit(db, { type: "user", userId: user.id }, "staff.absence", { type: "staff", id: d.staffId }, { after: { kind: d.kind, start, end } });
  revalidatePath("/admin", "layout");
  return { ok: true, affected: await affectedAppointments(d.staffId, absence.startsAt, absence.endsAt) };
}

export async function getAffectedForAbsence(absenceId: string): Promise<AffectedAppointment[]> {
  await requireUser("absences.manage");
  const [absence] = await db.select().from(s.staffAbsences).where(eq(s.staffAbsences.id, absenceId));
  return absence ? affectedAppointments(absence.staffId, absence.startsAt, absence.endsAt) : [];
}

export async function deleteAbsence(id: string): Promise<Result> {
  const user = await requireUser("absences.manage");
  await db.delete(s.staffAbsences).where(eq(s.staffAbsences.id, id));
  await audit(db, { type: "user", userId: user.id }, "staff.absence_removed", { type: "absence", id });
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Hands an appointment over to a colleague at the same time (client is informed by email). */
export async function reassignAppointment(appointmentId: string, staffId: string, notify: boolean): Promise<Result> {
  const user = await requireUser("absences.manage");
  try {
    const [a] = await db.select().from(s.appointments).where(eq(s.appointments.id, appointmentId));
    await rescheduleBooking(db, appointmentId, { type: "user", userId: user.id }, { startsAt: a.startsAt, staffId, notifyClient: notify });
    after(() => processOutbox(db).catch(() => {}));
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof BookingError ? "This person is no longer free." : "Something went wrong." };
  }
}

export async function cancelForAbsence(appointmentId: string, message: string, notify: boolean): Promise<Result> {
  const user = await requireUser("absences.manage");
  try {
    await cancelBooking(db, appointmentId, { type: "user", userId: user.id }, { reason: "staff_absence", note: message, notifyClient: notify });
    after(() => processOutbox(db).catch(() => {}));
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch {
    return { ok: false, error: "Cancelling is not possible." };
  }
}
