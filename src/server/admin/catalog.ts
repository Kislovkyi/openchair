import "server-only";
import type { Catalog } from "@/components/admin/new-appointment";
import type { Translated } from "@/lib/i18n/locales";
import { listServicesWithStaff } from "./data";

export async function getCatalog(): Promise<Catalog> {
  const list = await listServicesWithStaff();
  return {
    categories: list.categories.map((c) => ({
      id: c.id,
      name: (c.name as Translated).en,
      services: list.services.filter((s) => s.categoryId === c.id).map((s) => ({ id: s.id, name: (s.name as Translated).en, durationMinutes: s.durationMinutes })),
    })),
    staff: list.staff.map((m) => ({ id: m.id, name: m.displayName, color: m.color, serviceIds: list.offers.filter((o) => o.staffId === m.id).map((o) => o.serviceId) })),
  };
}
