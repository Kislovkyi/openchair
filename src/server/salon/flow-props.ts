import type { FlowCategory, FlowStaff } from "@/components/booking/booking-flow";
import type { SalonData } from "./data";

/** What the booking page needs to know about the salon. Nothing else leaves the server. */
export function flowProps(salon: SalonData) {
  return {
    phone: salon.settings.phone,
    cancellationPolicy: salon.settings.cancellationPolicy,
    categories: salon.categories.map<FlowCategory>((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      services: c.services.map((s) => ({
        id: s.id,
        slug: s.slug,
        name: s.name,
        description: s.description,
        durationMinutes: s.durationMinutes,
        priceType: s.priceType,
        priceCents: s.priceCents,
        priceMaxCents: s.priceMaxCents,
        bookingMode: s.bookingMode,
      })),
    })),
    staff: salon.staff
      .filter((m) => m.isBookableOnline)
      .map<FlowStaff>((m) => ({ id: m.id, slug: m.slug, displayName: m.displayName, title: m.title, photoUrl: m.photoUrl, color: m.color, serviceIds: m.serviceIds })),
  };
}
