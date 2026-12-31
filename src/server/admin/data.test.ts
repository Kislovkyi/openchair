/** What the team sees in the calendar. Against a real Postgres (TEST_DATABASE_URL). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localTimeOf, zonedInstant } from "@/lib/time/local";
import { createBooking } from "@/server/booking/service";
import { createDb } from "@/server/db/client";
import { resetDatabase, runMigrations } from "@/server/db/migrator";
import * as s from "@/server/db/schema";
import { seedSalon } from "@/server/db/seed-salon";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const TZ = "Europe/Berlin";

suite("the day in the calendar", () => {
  let ctx: ReturnType<typeof createDb>;
  let getDayBoard: typeof import("@/server/admin/data").getDayBoard;
  let ilka: string;
  let timo: string;
  let cut: string; // 30 minutes

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret";
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 4, onnotice: () => {} });
    const seeded = await seedSalon(ctx.db, { years: [2027] });
    ilka = seeded.staff.find((x) => x.slug === "ilka")!.id;
    timo = seeded.staff.find((x) => x.slug === "timo")!.id;
    cut = seeded.services.find((x) => x.slug === "short-cut")!.id;
    ({ getDayBoard } = await import("@/server/admin/data"));
  });
  afterAll(async () => ctx?.client.end());

  const absence = (from: [string, string], to: [string, string]) =>
    ctx.db.insert(s.staffAbsences).values({ staffId: ilka, kind: "sick", status: "approved", startsAt: zonedInstant(...from, TZ), endsAt: zonedInstant(...to, TZ) });
  const on = async (date: string) => {
    const member = (await getDayBoard(date)).staff.find((m) => m.id === ilka)!;
    const clock = (w: { start: string; end: string }) => [w.start, w.end].map((t) => localTimeOf(new Date(t), TZ)).join("–");
    return { away: member.absences.map(clock), works: member.windows.map(clock) };
  };

  it("shows only the part of an absence that is on this day", async () => {
    await absence(["2027-03-09", "14:00"], ["2027-03-11", "12:00"]); // Tuesday to Thursday

    expect(await on("2027-03-09")).toEqual({ away: ["14:00–00:00"], works: ["09:00–14:00"] });
    expect(await on("2027-03-10")).toEqual({ away: ["00:00–00:00"], works: [] });
    expect(await on("2027-03-11")).toEqual({ away: ["00:00–12:00"], works: ["12:00–17:00"] });
    expect(await on("2027-03-12")).toEqual({ away: [], works: ["09:00–17:00"] });
  });

  it("keeps the times of an absence within one day", async () => {
    await absence(["2027-03-17", "10:00"], ["2027-03-17", "11:30"]);

    expect(await on("2027-03-17")).toEqual({ away: ["10:00–11:30"], works: ["09:00–10:00", "11:30–17:00"] });
  });

  it.each([
    ["2027-04-06", "18:00", ["09:00", "19:00"]], // the opening hours
    ["2027-04-07", "19:10", ["09:00", "20:00"]],
    ["2027-04-08", "23:30", ["09:00", "24:00"]], // ends at midnight
    ["2027-04-09", "23:45", ["09:00", "24:00"]], // ends on the next day
  ])("shows the opening hours and what is outside of them: %s %s", async (date, time, hours) => {
    await createBooking(
      ctx.db,
      { serviceIds: [cut], staffId: timo, startsAt: zonedInstant(date, time, TZ), client: { firstName: "Greta", locale: "en" }, source: "phone", channel: "staff", force: true, now: zonedInstant("2027-03-20", "08:00", TZ) },
      { type: "system" },
    );
    const { gridFrom, gridTo } = await getDayBoard(date);
    expect([gridFrom, gridTo]).toEqual(hours);
  });
});
