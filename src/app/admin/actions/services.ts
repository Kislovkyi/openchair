"use server";

import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { localDateOf } from "@/lib/time/local";
import { getSettings } from "@/server/admin/data";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { SALON_TAG } from "@/server/salon/data";

const euro = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : Math.round(Number(v.replace(",", ".")) * 100)))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 1_000_000), "Invalid price");

const serviceInput = z.object({
  id: z.uuid().optional(),
  categoryId: z.uuid(),
  nameEn: z.string().trim().min(2).max(80),
  nameDe: z.string().trim().max(80),
  descEn: z.string().trim().max(200),
  descDe: z.string().trim().max(200),
  durationMinutes: z.number().int().min(5).max(600),
  bufferAfterMinutes: z.number().int().min(0).max(60),
  priceType: z.enum(["fixed", "from", "range", "on_request"]),
  price: euro,
  priceMax: euro,
  bookingMode: z.enum(["instant", "request", "offline"]),
  isActive: z.boolean(),
  staffIds: z.array(z.uuid()),
  effectiveFrom: z.union([z.iso.date(), z.literal("")]).optional(),
});
export type ServiceInput = z.input<typeof serviceInput>;

function slugify(v: string) {
  return v
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
}

export async function saveService(raw: ServiceInput): Promise<{ ok: true; scheduled: boolean } | { ok: false; error: string }> {
  const user = await requireUser("services.manage");
  const parsed = serviceInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check your input." };
  const d = parsed.data;
  if ((d.priceType === "fixed" || d.priceType === "from") && d.price === null) return { ok: false, error: "Enter a price." };
  if (d.priceType === "range" && (d.price === null || d.priceMax === null || d.priceMax < d.price)) return { ok: false, error: "Enter a price range." };
  const price = {
    priceType: d.priceType,
    priceCents: d.priceType === "on_request" ? null : d.price,
    priceMaxCents: d.priceType === "range" ? d.priceMax : null,
  };
  const base = {
    categoryId: d.categoryId,
    name: { en: d.nameEn, ...(d.nameDe ? { de: d.nameDe } : {}) },
    description: d.descEn ? { en: d.descEn, ...(d.descDe ? { de: d.descDe } : {}) } : null,
    durationMinutes: d.durationMinutes,
    bufferAfterMinutes: d.bufferAfterMinutes,
    bookingMode: d.bookingMode,
    isActive: d.isActive,
  };
  const today = localDateOf(new Date(), (await getSettings()).timezone);
  let scheduled = false;

  await db.transaction(async (tx) => {
    let id = d.id;
    if (id) {
      const [current] = await tx.select().from(s.services).where(eq(s.services.id, id));
      const priceChanged = current && (current.priceType !== price.priceType || current.priceCents !== price.priceCents || current.priceMaxCents !== price.priceMaxCents);
      if (priceChanged && d.effectiveFrom && d.effectiveFrom > today) {
        await tx.insert(s.servicePriceChanges).values({ serviceId: id, effectiveFrom: d.effectiveFrom, ...price, createdBy: user.id });
        await tx.update(s.services).set(base).where(eq(s.services.id, id));
        scheduled = true;
      } else {
        await tx.update(s.services).set({ ...base, ...price }).where(eq(s.services.id, id));
      }
      await audit(tx, { type: "user", userId: user.id }, "service.updated", { type: "service", id }, { before: current, after: { ...base, ...price } });
    } else {
      const [created] = await tx
        .insert(s.services)
        .values({ ...base, ...price, slug: `${slugify(d.nameEn)}-${Math.random().toString(36).slice(2, 6)}`, sortOrder: 999 })
        .returning();
      id = created.id;
      await audit(tx, { type: "user", userId: user.id }, "service.created", { type: "service", id }, { after: base });
    }
    await tx.delete(s.staffServices).where(and(eq(s.staffServices.serviceId, id), d.staffIds.length ? notInArray(s.staffServices.staffId, d.staffIds) : undefined));
    if (d.staffIds.length) {
      await tx.insert(s.staffServices).values(d.staffIds.map((staffId) => ({ staffId, serviceId: id! }))).onConflictDoNothing();
    }
  });

  updateTag(SALON_TAG);
  revalidatePath("/admin/services");
  return { ok: true, scheduled };
}

export async function archiveService(id: string) {
  const user = await requireUser("services.manage");
  await db.update(s.services).set({ archivedAt: new Date(), isActive: false }).where(eq(s.services.id, z.uuid().parse(id)));
  await audit(db, { type: "user", userId: user.id }, "service.archived", { type: "service", id });
  updateTag(SALON_TAG);
  revalidatePath("/admin/services");
}

export async function cancelPriceChange(id: string) {
  await requireUser("services.manage");
  await db.delete(s.servicePriceChanges).where(and(eq(s.servicePriceChanges.id, z.uuid().parse(id)), isNull(s.servicePriceChanges.appliedAt)));
  revalidatePath("/admin/services");
}

export async function reorderServices(ids: string[]) {
  await requireUser("services.manage");
  const list = z.array(z.uuid()).parse(ids);
  await db.transaction(async (tx) => {
    for (const [i, id] of list.entries()) await tx.update(s.services).set({ sortOrder: i }).where(inArray(s.services.id, [id]));
  });
  updateTag(SALON_TAG);
  revalidatePath("/admin/services");
}
