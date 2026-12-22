/** Maintenance jobs against a real Postgres (TEST_DATABASE_URL). */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zonedInstant } from "@/lib/time/local";
import { createBooking, setAppointmentStatus } from "@/server/booking/service";
import { createDb } from "@/server/db/client";
import { resetDatabase, runMigrations } from "@/server/db/migrator";
import * as s from "@/server/db/schema";
import { seedSalon } from "@/server/db/seed-salon";
import { anonymizeInactiveClients, enqueueReviewRequests } from "./jobs";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const TZ = "Europe/Berlin";

suite("maintenance jobs", () => {
  let ctx: ReturnType<typeof createDb>;
  let service: Record<string, string>;
  let staff: Record<string, string>;

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret";
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 4, onnotice: () => {} });
    const seeded = await seedSalon(ctx.db, { years: [2023, 2024, 2025, 2026, 2027] });
    service = Object.fromEntries(seeded.services.map((x) => [x.slug, x.id]));
    staff = Object.fromEntries(seeded.staff.map((x) => [x.slug, x.id]));
  });
  afterAll(async () => ctx?.client.end());

  const visit = (startsAt: Date, client: { firstName: string; email?: string | null; phone?: string | null }, reviewConsent = false) =>
    createBooking(
      ctx.db,
      {
        serviceIds: [service["short-cut"]],
        staffId: staff.timo,
        startsAt,
        client: { lastName: null, email: null, phone: null, ...client, locale: "de" },
        source: "phone",
        channel: "staff",
        force: true,
        reviewConsent,
        now: startsAt,
      },
      { type: "system" },
    );

  it("asks for a review once, only with consent and a review link", async () => {
    const now = zonedInstant("2026-12-08", "20:00", TZ);
    const fan = await visit(zonedInstant("2026-12-08", "12:00", TZ), { firstName: "Fan", email: "fan@example.test" }, true);
    const quiet = await visit(zonedInstant("2026-12-08", "13:00", TZ), { firstName: "Quiet", email: "quiet@example.test" }, false);
    for (const b of [fan, quiet]) await setAppointmentStatus(ctx.db, b.appointment.id, "completed", { type: "system" }, now);

    expect(await enqueueReviewRequests(ctx.db, now)).toBe(0); // no review link configured yet
    await ctx.db.update(s.settings).set({ googleReviewUrl: "https://g.page/r/example/review" });
    expect(await enqueueReviewRequests(ctx.db, now)).toBe(1);
    expect(await enqueueReviewRequests(ctx.db, now)).toBe(0);
    const [mail] = await ctx.db.select().from(s.emailOutbox).where(eq(s.emailOutbox.dedupeKey, `review:${fan.client.id}`));
    expect(mail.toEmail).toBe("fan@example.test");
  });

  it("anonymises clients without a visit for 36 months, keeps the others", async () => {
    const now = zonedInstant("2026-12-08", "12:00", TZ);
    const gone = await visit(zonedInstant("2023-06-05", "11:00", TZ), { firstName: "Gone", phone: "+493023125102" });
    const back = await visit(zonedInstant("2023-06-05", "12:00", TZ), { firstName: "Back", phone: "+493023125103" });
    await visit(zonedInstant("2026-11-30", "12:00", TZ), { firstName: "Back", phone: "+493023125103" });
    const old = zonedInstant("2023-06-01", "10:00", TZ);
    for (const id of [gone.client.id, back.client.id]) await ctx.db.update(s.clients).set({ createdAt: old }).where(eq(s.clients.id, id));

    expect(await anonymizeInactiveClients(ctx.db, now)).toBe(1);
    const [g] = await ctx.db.select().from(s.clients).where(eq(s.clients.id, gone.client.id));
    const [b] = await ctx.db.select().from(s.clients).where(eq(s.clients.id, back.client.id));
    expect(g.anonymizedAt).not.toBeNull();
    expect(g.phone).toBeNull();
    expect(b.anonymizedAt).toBeNull();
    // the appointment itself stays for the books
    expect(await ctx.db.$count(s.appointments, eq(s.appointments.clientId, gone.client.id))).toBe(1);
  });
});
