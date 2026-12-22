import { and, isNull } from "drizzle-orm";
import { PageHeader } from "@/components/admin/ui";
import { ServicesManager, type ServiceRow } from "@/components/admin/services-manager";
import { formatPrice } from "@/lib/format";
import { getDictionary } from "@/lib/i18n";
import type { Translated } from "@/lib/i18n/locales";
import { listServicesWithStaff } from "@/server/admin/data";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Services" };

export default async function ServicesPage() {
  await requireUser("services.manage");
  const [list, pending] = await Promise.all([
    listServicesWithStaff(),
    db.select().from(s.servicePriceChanges).where(and(isNull(s.servicePriceChanges.appliedAt), isNull(s.servicePriceChanges.staffId))),
  ]);
  const dict = getDictionary("en");
  const rows: ServiceRow[] = list.services.map((svc) => {
    const change = pending.filter((p) => p.serviceId === svc.id).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
    return {
      id: svc.id,
      categoryId: svc.categoryId,
      name: svc.name as ServiceRow["name"],
      description: svc.description as ServiceRow["description"],
      durationMinutes: svc.durationMinutes,
      bufferAfterMinutes: svc.bufferAfterMinutes,
      priceType: svc.priceType,
      priceCents: svc.priceCents,
      priceMaxCents: svc.priceMaxCents,
      bookingMode: svc.bookingMode,
      isActive: svc.isActive,
      staffIds: list.offers.filter((o) => o.serviceId === svc.id).map((o) => o.staffId),
      pendingChange: change ? { id: change.id, effectiveFrom: change.effectiveFrom, label: formatPrice(change, "en", dict) } : null,
    };
  });
  return (
    <>
      <PageHeader title="Services and prices" subtitle="Changes show up in online booking right away." />
      <ServicesManager
        categories={list.categories.map((c) => ({ id: c.id, name: (c.name as Translated).en }))}
        services={rows}
        staff={list.staff.map((m) => ({ id: m.id, name: m.displayName }))}
      />
    </>
  );
}
