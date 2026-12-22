/**
 * Cached read model for the booking page. Everything here is prerendered
 * into the static shell and refreshed on demand (`updateTag("salon")`) when
 * the admin changes prices, staff or opening hours.
 */
import { asc, gte, isNull } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { localDateOf } from "@/lib/time/local";

export const SALON_TAG = "salon";

export async function getSalon() {
  "use cache";
  cacheLife("days");
  cacheTag(SALON_TAG);

  const [settings] = await db.select().from(s.settings).limit(1);
  if (!settings) throw new Error("Salon settings missing, run the seed");

  const [categories, services, staff, offers, openingHours] = await Promise.all([
    db.select().from(s.serviceCategories).orderBy(asc(s.serviceCategories.sortOrder)),
    db
      .select()
      .from(s.services)
      .where(isNull(s.services.archivedAt))
      .orderBy(asc(s.services.sortOrder)),
    db.select().from(s.staff).where(isNull(s.staff.archivedAt)).orderBy(asc(s.staff.sortOrder)),
    db.select().from(s.staffServices),
    db.select().from(s.openingHours).orderBy(asc(s.openingHours.weekday)),
  ]);

  const activeServices = services.filter((svc) => svc.isActive);
  const categoryOfService = new Map(activeServices.map((svc) => [svc.id, svc.categoryId]));
  const slugOfCategory = new Map(categories.map((c) => [c.id, c.slug]));

  return {
    settings,
    year: new Date().getFullYear(),
    openingHours,
    categories: categories.map((c) => ({
      ...c,
      services: activeServices.filter((svc) => svc.categoryId === c.id),
    })),
    staff: staff.map((m) => ({
      ...m,
      serviceIds: offers.filter((o) => o.staffId === m.id && categoryOfService.has(o.serviceId)).map((o) => o.serviceId),
      categorySlugs: [
        ...new Set(
          offers
            .filter((o) => o.staffId === m.id && categoryOfService.has(o.serviceId))
            .map((o) => slugOfCategory.get(categoryOfService.get(o.serviceId)!)!),
        ),
      ].sort((a, b) => categories.findIndex((c) => c.slug === a) - categories.findIndex((c) => c.slug === b)),
    })),
  };
}

export type SalonData = Awaited<ReturnType<typeof getSalon>>;

/** Exceptions (holidays, special hours) for the next weeks. Cached per day. */
export async function getUpcomingExceptions(today: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(SALON_TAG);
  return db
    .select()
    .from(s.calendarExceptions)
    .where(gte(s.calendarExceptions.date, today))
    .orderBy(asc(s.calendarExceptions.date))
    .limit(30);
}

export function todayInSalon(timezone = "Europe/Berlin", now = new Date()) {
  return localDateOf(now, timezone);
}

