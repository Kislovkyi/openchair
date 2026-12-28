/**
 * The server of the demo. The frames send it their actions and requests, and it answers
 * with the code that also runs on a real server.
 */
import * as bookingActions from "@/app/[lang]/book/actions?server";
import * as appointmentActions from "@/app/admin/actions/appointments?server";
import { GET as staffAvailability } from "@/app/api/admin/availability/route";
import { GET as board } from "@/app/api/admin/board/route";
import { GET as availability } from "@/app/api/availability/route";
import { GET as calendarFile } from "@/app/api/ics/[token]/route";
import type { Locale } from "@/lib/i18n/locales";
import { addDays, localDateOf, localTimeOf } from "@/lib/time/local";
import { getCatalog, getDayBoard, getSettings, getWeekOverview } from "@/server/admin/data";
import { manageProps } from "@/server/booking/manage-props";
import { getAvailability } from "@/server/booking/load";
import * as schema from "@/server/db/schema";
import { seedDemoBookings } from "@/server/db/seed-demo";
import { seedSalon } from "@/server/db/seed-salon";
import { getSalon } from "@/server/salon/data";
import { db } from "./database";
import { OWNER } from "./session";

const actions: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>> = {
  "src/app/[lang]/book/actions.ts": bookingActions,
  "src/app/admin/actions/appointments.ts": appointmentActions,
};

type Handler = (request: never, context: never) => Promise<Response>;
const routes: [RegExp, Handler][] = [
  [/^\/api\/availability$/, availability as Handler],
  [/^\/api\/admin\/availability$/, staffAvailability as Handler],
  [/^\/api\/admin\/board$/, board as Handler],
  [/^\/api\/ics\/(?<token>.+)$/, calendarFile as Handler],
];

export const server = {
  action(name: string, args: unknown[]) {
    const [file, action] = name.split("#");
    return actions[file][action](...args);
  },

  async request(path: string) {
    const nextUrl = new URL(path, "http://openchair");
    for (const [pattern, handler] of routes) {
      const match = pattern.exec(nextUrl.pathname);
      if (match) return handler({ nextUrl } as never, { params: Promise.resolve(match.groups ?? {}) } as never);
    }
    return new Response("Not found", { status: 404 });
  },

  salon: getSalon,
  manage: (token: string, locale: Locale) => manageProps(token, locale),

  async calendar(date: string) {
    const [day, week, catalog] = await Promise.all([getDayBoard(date), getWeekOverview(date), getCatalog()]);
    return { board: day, week, catalog };
  },
};

export type Server = typeof server;

/**
 * An invented salon with a few busy days, booked through the booking service like everything
 * else. Returns a day and a person with enough free times for people to fight over.
 */
export async function openSalon() {
  const year = new Date().getFullYear();
  await db.insert(schema.users).values({ id: OWNER.id, name: OWNER.name, email: OWNER.email });
  const { services, staff } = await seedSalon(db, { years: [year, year + 1] });
  await seedDemoBookings(db, { services, staff, days: [0, 5] });

  const { timezone } = await getSettings();
  const tomorrow = addDays(localDateOf(new Date(), timezone), 1);
  const cut = services.find((s) => s.slug === "short-cut")!.id;
  const offers = await Promise.all(
    staff.map(async (person) => ({
      person: person.displayName,
      days: await getAvailability(db, { serviceIds: [cut], staffId: person.id, fromDate: tomorrow, toDate: addDays(tomorrow, 13), channel: "online" }).catch(() => []),
    })),
  );
  const choices = offers.flatMap(({ person, days }) => days.map((d) => ({ person, day: d.date, slots: d.slots })));
  const busy = choices.filter((c) => c.slots.length >= 4).sort((a, b) => a.day.localeCompare(b.day) || b.slots.length - a.slots.length)[0];
  // one after the other, so that a second race is about a different time
  const times: string[] = [];
  let free = 0;
  for (const { start } of busy.slots) {
    if (start.getTime() < free) continue;
    times.push(localTimeOf(start, timezone));
    free = start.getTime() + 30 * 60_000;
  }
  return { day: busy.day, person: busy.person, times: [...times.slice(1), times[0]] };
}
