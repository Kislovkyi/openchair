/** End-to-end availability on the demo salon (Postgres integration test). */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localTimeOf, zonedInstant } from "@/lib/time/local";
import { createDb } from "@/server/db/client";
import { resetDatabase, runMigrations } from "@/server/db/migrator";
import * as s from "@/server/db/schema";
import { seedSalon } from "@/server/db/seed-salon";
import { BookingError, getAvailability } from "./load";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const TZ = "Europe/Berlin";
const NOW = zonedInstant("2026-12-04", "04:41", TZ); // Friday morning
const WED = "2026-12-09"; // the one day the whole team works

suite("getAvailability with the demo salon", () => {
  let ctx: ReturnType<typeof createDb>;
  let service: Record<string, string>;
  let staff: Record<string, string>;

  beforeAll(async () => {
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 2, onnotice: () => {} });
    const seeded = await seedSalon(ctx.db, { years: [2026, 2027] });
    service = Object.fromEntries(seeded.services.map((x) => [x.slug, x.id]));
    staff = Object.fromEntries(seeded.staff.map((x) => [x.slug, x.id]));
  });

  afterAll(async () => {
    await ctx?.client.end();
  });

  const nameOf = (id: string) => Object.entries(staff).find(([, v]) => v === id)![0];
  const day = async (serviceSlugs: string[], date = WED, staffSlug?: string) => {
    const [result] = await getAvailability(ctx.db, {
      serviceIds: serviceSlugs.map((x) => service[x]),
      staffId: staffSlug ? staff[staffSlug] : null,
      fromDate: date,
      toDate: date,
      channel: "online",
      now: NOW,
    });
    return result;
  };

  const at = (slots: Awaited<ReturnType<typeof day>>["slots"], time: string) => slots.find((x) => localTimeOf(x.start, TZ) === time)!;

  it("offers a short cut every 15 minutes, with everyone who cuts", async () => {
    const d = await day(["short-cut"]);
    expect(d.slots).toHaveLength(39); // 09:00 to 18:30
    expect(at(d.slots, "09:00").options.map((o) => nameOf(o.staffId))).toEqual(["mara"]); // the others start at 10
    expect(at(d.slots, "10:00").options.map((o) => nameOf(o.staffId)).sort()).toEqual(["jonte", "mara", "timo"]);
  });

  it("offers colour only with people who colour", async () => {
    const d = await day(["full-colour"]);
    expect(at(d.slots, "10:00").options.map((o) => nameOf(o.staffId)).sort()).toEqual(["ilka", "mara", "timo"]);
    expect(localTimeOf(d.slots.at(-1)!.start, TZ)).toBe("17:00"); // two hours, and the last shift ends at 19:00
  });

  it("chains a cut and a treatment into one appointment", async () => {
    const d = await day(["long-cut", "treatment"], WED, "mara");
    const last = d.slots.at(-1)!;
    expect(localTimeOf(last.start, TZ)).toBe("16:30");
    expect(last.options[0].end.getTime() - last.options[0].start.getTime()).toBe(90 * 60_000);
  });

  it("does not offer long appointments too late in the day", async () => {
    const d = await day(["highlights"]);
    expect(localTimeOf(d.slots.at(-1)!.start, TZ)).toBe("16:30");
  });

  it("is closed on public holidays", async () => {
    expect((await day(["short-cut"], "2026-12-25")).slots).toHaveLength(0);
  });

  it("refuses a staff member who does not offer the service", async () => {
    await expect(day(["short-cut"], WED, "ilka")).rejects.toBeInstanceOf(BookingError);
  });

  it("reflects existing appointments and sick days", async () => {
    const [client] = await ctx.db.insert(s.clients).values({ firstName: "Max" }).returning();
    await ctx.db.insert(s.appointments).values({
      reference: "TEST01",
      clientId: client.id,
      staffId: staff.mara,
      startsAt: zonedInstant(WED, "12:00", TZ),
      endsAt: zonedInstant(WED, "12:30", TZ),
      busyUntil: zonedInstant(WED, "12:30", TZ),
      source: "phone",
      createdByType: "user",
    });
    await ctx.db.insert(s.staffAbsences).values({
      staffId: staff.timo,
      kind: "sick",
      startsAt: zonedInstant(WED, "00:00", TZ),
      endsAt: zonedInstant("2026-12-10", "00:00", TZ),
    });

    const d = await day(["short-cut"]);
    expect(at(d.slots, "12:00").options.map((o) => nameOf(o.staffId))).toEqual(["jonte"]);
    expect(at(d.slots, "12:30").options.map((o) => nameOf(o.staffId))).toContain("mara");
  });

  it("hides staff who are not bookable online", async () => {
    await ctx.db.update(s.staff).set({ isBookableOnline: false }).where(eq(s.staff.id, staff.jonte));
    const d = await day(["kids-cut"]);
    expect(d.slots.flatMap((x) => x.options.map((o) => nameOf(o.staffId)))).not.toContain("jonte");
  });
});
