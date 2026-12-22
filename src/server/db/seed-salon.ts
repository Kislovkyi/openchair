/**
 * An invented salon for local development and demos. Names, prices, address and phone
 * number are made up. The phone number is from the range that the German regulator keeps
 * free for fiction, so it never belongs to anybody.
 */
import type { Translated } from "@/lib/i18n/locales";
import { publicHolidays } from "@/lib/time/holidays";
import type { Database } from "./client";
import * as s from "./schema";

type Category = "cuts" | "colour" | "care";

type ServiceSeed = {
  slug: string;
  category: Category;
  name: Translated;
  description?: Translated;
  duration: number;
  price: { type: "fixed" | "from" | "range" | "on_request"; cents?: number; maxCents?: number };
  mode?: "instant" | "request";
};

export const CATEGORIES: { slug: Category; name: Translated; sortOrder: number }[] = [
  { slug: "cuts", name: { en: "Cuts", de: "Schnitt" }, sortOrder: 0 },
  { slug: "colour", name: { en: "Colour", de: "Farbe" }, sortOrder: 1 },
  { slug: "care", name: { en: "Styling and care", de: "Styling und Pflege" }, sortOrder: 2 },
];

export const SERVICES: ServiceSeed[] = [
  { slug: "short-cut", category: "cuts", name: { en: "Short cut", de: "Kurzhaarschnitt" }, duration: 30, price: { type: "fixed", cents: 3200 } },
  { slug: "long-cut", category: "cuts", name: { en: "Cut for long hair", de: "Langhaarschnitt" }, description: { en: "With wash and blow-dry", de: "Mit Waschen und Föhnen" }, duration: 60, price: { type: "fixed", cents: 5800 } },
  { slug: "fringe-trim", category: "cuts", name: { en: "Fringe trim", de: "Pony schneiden" }, duration: 15, price: { type: "fixed", cents: 1000 } },
  { slug: "kids-cut", category: "cuts", name: { en: "Kids' cut, up to 12", de: "Kinderschnitt bis 12" }, duration: 30, price: { type: "fixed", cents: 2200 } },
  { slug: "beard-trim", category: "cuts", name: { en: "Beard trim", de: "Bart trimmen" }, duration: 15, price: { type: "fixed", cents: 1600 } },
  { slug: "root-touch-up", category: "colour", name: { en: "Root touch-up", de: "Ansatzfarbe" }, duration: 75, price: { type: "from", cents: 5400 } },
  { slug: "full-colour", category: "colour", name: { en: "Full colour", de: "Komplettfarbe" }, duration: 120, price: { type: "from", cents: 8900 } },
  { slug: "highlights", category: "colour", name: { en: "Highlights", de: "Strähnen" }, duration: 150, price: { type: "range", cents: 11000, maxCents: 17000 } },
  { slug: "colour-correction", category: "colour", name: { en: "Colour correction", de: "Farbkorrektur" }, description: { en: "We call you first to talk it through", de: "Wir rufen vorher kurz an" }, duration: 210, price: { type: "on_request" }, mode: "request" },
  { slug: "blow-dry", category: "care", name: { en: "Wash and blow-dry", de: "Waschen und Föhnen" }, duration: 45, price: { type: "fixed", cents: 2900 } },
  { slug: "treatment", category: "care", name: { en: "Repair treatment", de: "Aufbaupflege" }, duration: 30, price: { type: "fixed", cents: 2400 } },
  { slug: "updo", category: "care", name: { en: "Updo", de: "Hochsteckfrisur" }, duration: 90, price: { type: "from", cents: 7500 } },
];

export const STAFF: { slug: string; displayName: string; title: Translated | null; color: string; categories: Category[]; days: number[]; from: string; to: string }[] = [
  { slug: "mara", displayName: "Mara", title: { en: "Owner", de: "Inhaberin" }, color: "#0a7ea4", categories: ["cuts", "colour", "care"], days: [2, 3, 4, 5, 6], from: "09:00", to: "18:00" },
  { slug: "jonte", displayName: "Jonte", title: { en: "Short cuts", de: "Kurzhaar" }, color: "#d9822b", categories: ["cuts", "care"], days: [1, 2, 3, 4, 5], from: "10:00", to: "19:00" },
  { slug: "ilka", displayName: "Ilka", title: { en: "Colourist", de: "Coloristin" }, color: "#a2477f", categories: ["colour", "care"], days: [2, 3, 4, 5, 6], from: "09:00", to: "17:00" },
  { slug: "timo", displayName: "Timo", title: null, color: "#4f8a3c", categories: ["cuts", "colour", "care"], days: [1, 3, 4, 5, 6], from: "10:00", to: "19:00" },
];

export const CANCELLATION_POLICY: Translated = {
  en: "You can move or cancel free of charge until 24 hours before your appointment. After that we may charge half of the price.",
  de: "Bis 24 Stunden vor dem Termin kannst du kostenlos verschieben oder absagen. Danach können wir die Hälfte des Preises berechnen.",
};

const OPENING_HOURS = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: "09:00", closesAt: weekday === 6 ? "16:00" : "19:00" }));

/** Inserts the salon's base data into an empty database. */
export async function seedSalon(db: Database, { years }: { years: number[] }) {
  await db.insert(s.settings).values({
    salonName: "Salon Nordlicht",
    phone: "+493023125000",
    whatsapp: "+493023125000",
    street: "Musterstraße 12",
    postalCode: "12345",
    city: "Musterstadt",
    freeCancellationHours: 24,
    cancellationPolicy: CANCELLATION_POLICY,
  });

  await db.insert(s.openingHours).values(OPENING_HOURS);

  await db.insert(s.calendarExceptions).values(
    years.flatMap((year) =>
      publicHolidays(year).map((h) => ({ date: h.date, kind: "closed" as const, label: h.name, source: "holiday" as const })),
    ),
  );

  const categories = await db.insert(s.serviceCategories).values(CATEGORIES).returning();
  const categoryId = Object.fromEntries(categories.map((c) => [c.slug, c.id]));

  const services = await db
    .insert(s.services)
    .values(
      SERVICES.map((svc, i) => ({
        categoryId: categoryId[svc.category],
        slug: svc.slug,
        name: svc.name,
        description: svc.description ?? null,
        durationMinutes: svc.duration,
        priceType: svc.price.type,
        priceCents: svc.price.cents ?? null,
        priceMaxCents: svc.price.maxCents ?? null,
        bookingMode: svc.mode ?? "instant",
        sortOrder: i,
      })),
    )
    .returning();

  const staff = await db
    .insert(s.staff)
    .values(STAFF.map((m, i) => ({ slug: m.slug, displayName: m.displayName, title: m.title, color: m.color, sortOrder: i })))
    .returning();

  const bySlug = new Map(STAFF.map((m) => [m.slug, m]));
  await db.insert(s.staffSchedules).values(
    staff.flatMap((m) => {
      const { days, from, to } = bySlug.get(m.slug)!;
      return days.map((weekday) => ({
        staffId: m.id,
        weekday,
        startsAt: from,
        endsAt: weekday === 6 ? "16:00" : to,
        validFrom: `${years[0]}-01-01`,
      }));
    }),
  );

  const categoryOfService = new Map(SERVICES.map((svc) => [svc.slug, svc.category]));
  await db.insert(s.staffServices).values(
    staff.flatMap((m) =>
      services
        .filter((svc) => bySlug.get(m.slug)!.categories.includes(categoryOfService.get(svc.slug)!))
        .map((svc) => ({ staffId: m.id, serviceId: svc.id })),
    ),
  );

  return { services, staff, categories };
}
