/** A salon in Lisbon, on a server that could be anywhere. Against a real Postgres (TEST_DATABASE_URL). */
import { eq } from "drizzle-orm";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localTimeOf, zonedInstant } from "@/lib/time/local";
import { computeAvailability } from "@/server/booking/availability";
import { loadAvailabilityInput } from "@/server/booking/load";
import { createBooking } from "@/server/booking/service";
import { createDb } from "@/server/db/client";
import { resetDatabase, runMigrations } from "@/server/db/migrator";
import * as s from "@/server/db/schema";
import { seedSalon } from "@/server/db/seed-salon";
import { loadSalonInfo } from "@/server/email/outbox";
import { renderEmail, type EmailPayload } from "@/server/email/templates";
import { applyPriceChanges } from "@/server/jobs";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const LISBON = "Europe/Lisbon"; // an hour behind Berlin

suite("a salon in another time zone", () => {
  let ctx: ReturnType<typeof createDb>;
  let service: string;
  let staff: string;

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret";
    process.env.SALON_NOTIFY_EMAIL = "salon@example.test";
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 4, onnotice: () => {} });
    const seeded = await seedSalon(ctx.db, { years: [2027] });
    await ctx.db.update(s.settings).set({ timezone: LISBON });
    service = seeded.services.find((x) => x.slug === "short-cut")!.id;
    staff = seeded.staff.find((x) => x.slug === "mara")!.id;
  });
  afterAll(async () => ctx?.client.end());

  // the clocks change on 28 March 2027
  it.each(["2027-03-24", "2027-03-31"])("opens at the same time on the clock on %s", async (date) => {
    const now = zonedInstant("2027-03-20", "08:00", LISBON);
    const [day] = computeAvailability(await loadAvailabilityInput(ctx.db, { serviceIds: [service], staffId: staff, fromDate: date, toDate: date, channel: "online", now }));
    const [hours] = await ctx.db.select().from(s.staffSchedules).where(eq(s.staffSchedules.staffId, staff));
    expect(localTimeOf(day!.slots[0]!.start, LISBON)).toBe(hours!.startsAt.slice(0, 5));
  });

  it("writes the time in the salon into every email", async () => {
    const startsAt = zonedInstant("2027-03-24", "11:00", LISBON);
    await createBooking(
      ctx.db,
      { serviceIds: [service], staffId: staff, startsAt, client: { firstName: "Ana", email: "ana@example.test", locale: "en" }, source: "online", channel: "online", now: zonedInstant("2027-03-20", "08:00", LISBON) },
      { type: "system" },
    );
    const salon = await loadSalonInfo(ctx.db);
    const mails = await ctx.db.select().from(s.emailOutbox);
    expect(mails).toHaveLength(2);
    for (const mail of mails) {
      const { subject, text } = renderEmail(mail.payload as unknown as EmailPayload, "en", salon);
      expect(`${subject}\n${text}`).toContain("24 March 2027, 11:00");
      expect(`${subject}\n${text}`).not.toContain("12:00");
    }
  });

  it("starts a new price at midnight in the salon", async () => {
    await ctx.db.insert(s.servicePriceChanges).values({ serviceId: service, priceType: "fixed", priceCents: 9900, effectiveFrom: "2027-04-01" });
    expect(await applyPriceChanges(ctx.db, zonedInstant("2027-03-31", "23:30", LISBON))).toBe(0); // it is April in Berlin
    expect(await applyPriceChanges(ctx.db, zonedInstant("2027-04-01", "00:00", LISBON))).toBe(1);
  });
});

it("names a time zone only where the default is set", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."));
  const named = files.filter((f) => readFileSync(join("src", f), "utf8").includes("Europe/Berlin"));
  expect(named.map((f) => f.replaceAll("\\", "/")).sort()).toEqual(["server/db/schema/salon.ts", "server/db/seed-demo.ts"]);
});
