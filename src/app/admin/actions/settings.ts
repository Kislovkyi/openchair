"use server";

import { eq } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/admin/action-form";
import { normalizePhone } from "@/lib/phone";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { SALON_TAG } from "@/server/salon/data";

function isTimeZone(zone: string) {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: zone }));
  } catch {
    return false;
  }
}

const num = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

export async function saveBookingRules(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("settings.manage");
  const parsed = z
    .object({
      slotStepMinutes: z.coerce.number().refine((v) => [5, 10, 15, 20, 30, 60].includes(v)),
      minLeadTimeMinutes: num(0, 2880),
      bookingHorizonDays: num(7, 365),
      freeCancellationHours: num(0, 168),
      maxActiveBookingsPerClient: num(1, 20),
      noShowApprovalThreshold: num(1, 20),
      reminderHoursBefore: num(1, 72),
      notificationDelaySeconds: num(0, 300),
      anyStaffStrategy: z.enum(["balanced", "first_free"]),
      requireEmailVerification: z.boolean(),
      policyDe: z.string().trim().max(600),
      policyEn: z.string().trim().max(600),
    })
    .safeParse({ ...Object.fromEntries(form), requireEmailVerification: form.get("requireEmailVerification") === "on" });
  if (!parsed.success) return { ok: false, message: "Please check the values." };
  const { policyDe, policyEn, ...rules } = parsed.data;
  await db
    .update(s.settings)
    .set({ ...rules, cancellationPolicy: policyEn ? { en: policyEn, ...(policyDe ? { de: policyDe } : {}) } : null, updatedBy: user.id })
    .where(eq(s.settings.id, 1));
  await audit(db, { type: "user", userId: user.id }, "settings.booking", { type: "settings", id: "1" }, { after: rules });
  updateTag(SALON_TAG);
  revalidatePath("/admin/settings");
  return { ok: true, message: "Saved." };
}

export async function saveSalonData(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("settings.manage");
  const parsed = z
    .object({
      salonName: z.string().trim().min(2).max(80),
      phone: z.string().trim().max(30),
      whatsapp: z.string().trim().max(30),
      email: z.union([z.email(), z.literal("")]),
      street: z.string().trim().max(120),
      postalCode: z.string().trim().max(10),
      city: z.string().trim().max(60),
      timezone: z.string().refine(isTimeZone),
      instagramUrl: z.union([z.url(), z.literal("")]),
      googleMapsUrl: z.union([z.url(), z.literal("")]),
      googleReviewUrl: z.union([z.url(), z.literal("")]),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: "Please check the email and links." };
  const d = parsed.data;
  const phone = d.phone ? normalizePhone(d.phone) : null;
  const whatsapp = d.whatsapp ? normalizePhone(d.whatsapp) : null;
  if ((d.phone && !phone) || (d.whatsapp && !whatsapp)) return { ok: false, message: "Invalid phone number." };
  await db
    .update(s.settings)
    .set({ ...d, phone, whatsapp, email: d.email || null, instagramUrl: d.instagramUrl || null, googleMapsUrl: d.googleMapsUrl || null, googleReviewUrl: d.googleReviewUrl || null, updatedBy: user.id })
    .where(eq(s.settings.id, 1));
  await audit(db, { type: "user", userId: user.id }, "settings.salon", { type: "settings", id: "1" });
  updateTag(SALON_TAG);
  revalidatePath("/admin/settings");
  return { ok: true, message: "Saved. Online booking is up to date." };
}

export async function saveOpeningHours(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("settings.manage");
  const rows: { weekday: number; opensAt: string; closesAt: string }[] = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    if (form.get(`open-${weekday}`) !== "on") continue;
    const opensAt = String(form.get(`from-${weekday}`) ?? "");
    const closesAt = String(form.get(`to-${weekday}`) ?? "");
    if (!/^\d{2}:\d{2}$/.test(opensAt) || !/^\d{2}:\d{2}$/.test(closesAt) || closesAt <= opensAt) return { ok: false, message: "Please check the times." };
    rows.push({ weekday, opensAt, closesAt });
  }
  await db.transaction(async (tx) => {
    await tx.delete(s.openingHours);
    if (rows.length) await tx.insert(s.openingHours).values(rows);
    await audit(tx, { type: "user", userId: user.id }, "settings.hours", { type: "settings", id: "1" }, { after: rows });
  });
  updateTag(SALON_TAG);
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Opening hours saved. You may want to adjust the team's working hours too." };
}

export async function addClosure(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("settings.manage");
  const parsed = z
    .object({
      date: z.iso.date(),
      kind: z.enum(["closed", "special_hours"]),
      opensAt: z.string(),
      closesAt: z.string(),
      label: z.string().trim().max(80),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: "Please check the date." };
  const d = parsed.data;
  if (d.kind === "special_hours" && !(d.opensAt && d.closesAt && d.closesAt > d.opensAt)) return { ok: false, message: "Enter the special opening hours." };
  await db
    .insert(s.calendarExceptions)
    .values({
      date: d.date,
      kind: d.kind,
      opensAt: d.kind === "special_hours" ? d.opensAt : null,
      closesAt: d.kind === "special_hours" ? d.closesAt : null,
      label: d.label ? { en: d.label } : null,
      source: "manual",
      createdBy: user.id,
    })
    .onConflictDoUpdate({
      target: s.calendarExceptions.date,
      set: { kind: d.kind, opensAt: d.kind === "special_hours" ? d.opensAt : null, closesAt: d.kind === "special_hours" ? d.closesAt : null, label: d.label ? { en: d.label } : null, source: "manual" },
    });
  await audit(db, { type: "user", userId: user.id }, "settings.closure", { type: "closure", id: d.date }, { after: d });
  updateTag(SALON_TAG);
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Added. Check the calendar for appointments already booked on that day." };
}

export async function removeClosure(form: FormData) {
  const user = await requireUser("settings.manage");
  const id = z.uuid().parse(form.get("id"));
  await db.delete(s.calendarExceptions).where(eq(s.calendarExceptions.id, id));
  await audit(db, { type: "user", userId: user.id }, "settings.closure_removed", { type: "closure", id });
  updateTag(SALON_TAG);
  revalidatePath("/admin", "layout");
}
