/**
 * Demo bookings: two weeks of history, today and the days ahead, made through the real
 * booking service, so they follow the same rules as everything else. Deterministic: the
 * same day always produces the same calendar.
 */
import { BookingError, getAvailability } from "@/server/booking/load";
import { autoCompletePast, createBooking, setAppointmentStatus } from "@/server/booking/service";
import { addDays, isoWeekday, localDateOf, zonedInstant } from "@/lib/time/local";
import type { Database } from "./client";

type Staff = { id: string; slug: string };
type Service = { id: string; slug: string };

/* invented people, no email addresses, phone numbers from the range reserved for fiction */
const CLIENTS = [
  "Alma Brandt", "Bennet Kroll", "Cleo Hagen", "Darius Vogt", "Edda Lorenz", "Finn Arndt", "Greta Moll", "Henri Pohl",
  "Ida Steiner", "Janosch Reuter", "Kaja Lindner", "Levi Ott", "Marlene Fuchs", "Nils Ebert", "Olivia Kern", "Piet Sommer",
  "Romy Albers", "Silas Thiel", "Tessa Wulf", "Valentin Horn", "Wanda Seidel", "Yara Busch", "Zoe Petersen", "Anton Graf",
].map((name, i) => {
  const [firstName, lastName] = name.split(" ");
  return { firstName, lastName, phone: `+4930231250${String(i + 10)}` };
});

/** Service mixes and how often they occur. */
const MIXES: { services: string[]; weight: number }[] = [
  { services: ["short-cut"], weight: 30 },
  { services: ["long-cut"], weight: 18 },
  { services: ["short-cut", "beard-trim"], weight: 10 },
  { services: ["kids-cut"], weight: 8 },
  { services: ["fringe-trim"], weight: 5 },
  { services: ["root-touch-up"], weight: 10 },
  { services: ["full-colour"], weight: 7 },
  { services: ["highlights"], weight: 6 },
  { services: ["blow-dry"], weight: 7 },
  { services: ["treatment"], weight: 5 },
  { services: ["updo"], weight: 3 },
];
const SOURCES = ["online", "online", "online", "phone", "phone", "instagram", "whatsapp", "walk_in"] as const;

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seedDemoBookings(
  db: Database,
  {
    services,
    staff,
    now = new Date(),
    timezone = "Europe/Berlin",
    days = [-14, 10],
  }: { services: Service[]; staff: Staff[]; now?: Date; timezone?: string; days?: [from: number, to: number] },
) {
  const random = rng(20261206);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const pickMix = () => {
    let r = random() * MIXES.reduce((a, m) => a + m.weight, 0);
    for (const m of MIXES) if ((r -= m.weight) < 0) return m;
    return MIXES[0];
  };
  const serviceId = new Map(services.map((x) => [x.slug, x.id]));
  const actor = { type: "system" } as const;
  const today = localDateOf(now, timezone);
  let created = 0;

  for (let offset = days[0]; offset <= days[1]; offset++) {
    const date = addDays(today, offset);
    if (isoWeekday(date) === 7) continue; // closed on Sundays
    // Pretend every day up to today is still ahead, so the engine offers its slots like it would have back then.
    const clock = offset <= 0 ? zonedInstant(date, "06:00", timezone) : now;
    const target = offset <= 1 ? 19 + Math.floor(random() * 6) : Math.max(4, 20 - offset * 1.6 + random() * 4);

    const expected = [...CLIENTS]; // nobody gets their hair cut twice a day

    for (let i = 0; i < target && expected.length; i++) {
      const mix = pickMix();
      const serviceIds = mix.services.map((slug) => serviceId.get(slug)!);
      const wanted = random() < 0.6 ? pick(staff).id : null;
      const client = pick(expected);
      try {
        const [day] = await getAvailability(db, { serviceIds, staffId: wanted, fromDate: date, toDate: date, channel: "staff", now: clock });
        if (!day?.slots.length) continue;
        const booking = await createBooking(
          db,
          {
            serviceIds,
            staffId: wanted,
            startsAt: pick(day.slots).start,
            client: { ...client, locale: "en" },
            source: pick(SOURCES),
            channel: "staff",
            now: clock,
          },
          actor,
        );
        created++;
        expected.splice(expected.indexOf(client), 1);
        if (offset < 0 && random() < 0.05) await setAppointmentStatus(db, booking.appointment.id, "no_show", actor, now);
      } catch (error) {
        if (!(error instanceof BookingError)) throw error; // slot taken or nobody qualified: try the next one
      }
    }
  }
  await autoCompletePast(db, now);
  return { created };
}
