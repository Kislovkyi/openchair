/** Booking use cases against a real Postgres (TEST_DATABASE_URL). */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zonedInstant } from "@/lib/time/local";
import { createDb } from "@/server/db/client";
import { resetDatabase, runMigrations } from "@/server/db/migrator";
import * as s from "@/server/db/schema";
import { seedSalon } from "@/server/db/seed-salon";
import { computeAvailability } from "./availability";
import { BookingError, loadAvailabilityInput } from "./load";
import { cancelBooking, createBooking, enqueueReminders, rescheduleBooking, setAppointmentStatus } from "./service";
import { manageToken, verifyManageToken } from "./tokens";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const TZ = "Europe/Berlin";
const NOW = zonedInstant("2026-12-04", "08:00", TZ);
const at = (date: string, time: string) => zonedInstant(date, time, TZ);

suite("booking service", () => {
  let ctx: ReturnType<typeof createDb>;
  let service: Record<string, string>;
  let staff: Record<string, string>;

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret";
    process.env.SALON_NOTIFY_EMAIL = "salon@example.test";
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 12, onnotice: () => {} });
    const seeded = await seedSalon(ctx.db, { years: [2026, 2027] });
    service = Object.fromEntries(seeded.services.map((x) => [x.slug, x.id]));
    staff = Object.fromEntries(seeded.staff.map((x) => [x.slug, x.id]));
  });
  afterAll(async () => ctx?.client.end());

  const client = (email: string) => ({ firstName: "Max", lastName: "Muster", email, phone: "+493023125100", locale: "de" as const });
  const book = (opts: Partial<Parameters<typeof createBooking>[1]> & { email?: string }) =>
    createBooking(
      ctx.db,
      {
        serviceIds: [service["short-cut"]],
        staffId: staff.mara,
        startsAt: at("2026-12-09", "10:00"),
        client: client(opts.email ?? "max@example.test"),
        source: "online",
        channel: "online",
        now: NOW,
        ...opts,
      },
      { type: "system" },
    );

  it("books an online appointment, confirms it and queues the emails", async () => {
    const { appointment, client: c, manageUrl } = await book({});
    expect(appointment.status).toBe("confirmed");
    expect(appointment.endsAt.getTime() - appointment.startsAt.getTime()).toBe(30 * 60_000);
    expect(appointment.totalPriceCents).toBe(3200);
    expect(c.email).toBe("max@example.test");
    expect(manageUrl).toContain("/book/manage/");
    const mails = await ctx.db.select().from(s.emailOutbox).where(eq(s.emailOutbox.appointmentId, appointment.id));
    expect(mails.map((m) => m.template).sort()).toEqual(["booking_confirmed", "staff_new_booking"]);
  });

  it("refuses the same slot twice and a time that is not offered", async () => {
    await expect(book({ email: "other@example.test" })).rejects.toMatchObject({ code: "slot_unavailable" });
    await expect(book({ startsAt: at("2026-12-09", "10:07"), email: "x@example.test" })).rejects.toBeInstanceOf(BookingError);
  });

  it("lets exactly one of two simultaneous bookings win", async () => {
    const results = await Promise.allSettled([
      book({ startsAt: at("2026-12-08", "11:00"), email: "a@example.test" }),
      book({ startsAt: at("2026-12-08", "11:00"), email: "b@example.test" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(["slot_taken", "slot_unavailable"]).toContain((rejected.reason as BookingError).code);
  });

  it("never answers a race with a deadlock", async () => {
    // Without the lock in service.ts, some of these rounds end with 40P01 after many seconds.
    for (let round = 0; round < 60; round++) {
      const startsAt = new Date(at("2027-02-01", "00:00").getTime() + round * 3_600_000);
      const results = await Promise.allSettled(
        Array.from({ length: 12 }, (_, i) => book({ startsAt, channel: "staff", source: "phone", force: true, email: `${i}@race.test` })),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "slot_taken" });
    }
  }, 60_000);

  it("gives everybody who takes anyone a different person, as long as there are some", async () => {
    const startsAt = at("2026-12-15", "11:00");
    const day = { fromDate: "2026-12-15", toDate: "2026-12-15" };
    const [offered] = computeAvailability(await loadAvailabilityInput(ctx.db, { serviceIds: [service["short-cut"]!], staffId: null, ...day, channel: "online", now: NOW }));
    const free = offered!.slots.find((slot) => slot.start.getTime() === startsAt.getTime())!.options.length;
    expect(free).toBeGreaterThan(1);

    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => book({ staffId: null, startsAt, email: `any${i}@example.test` })));
    const booked = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.appointment.staffId] : []));
    expect(new Set(booked).size).toBe(booked.length);
    expect(booked).toHaveLength(free);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(BookingError);
  });

  it("makes one client of two first bookings with the same address", async () => {
    const results = await Promise.all(
      ["13:00", "14:00"].map((time) => book({ startsAt: at("2026-12-15", time), email: "New@Example.test" })),
    );
    expect(results[0]!.client.id).toBe(results[1]!.client.id);
  });

  it("assigns someone when the client picks 'anyone'", async () => {
    const { appointment } = await book({ staffId: null, startsAt: at("2026-12-09", "10:00"), email: "anyone@example.test" });
    expect(appointment.staffId).not.toBe(staff.mara); // Mara is taken at 10:00
    expect(appointment.staffRequested).toBe(false);
  });

  it("reuses the client record for the same email", async () => {
    const first = await book({ startsAt: at("2026-12-09", "12:00"), email: "Repeat@Example.test" });
    const second = await book({ startsAt: at("2026-12-10", "12:00"), email: "repeat@example.test" });
    expect(second.client.id).toBe(first.client.id);
  });

  it("recognises phone-only clients by number and first name", async () => {
    const byPhone = (firstName: string, time: string) =>
      book({
        startsAt: at("2026-12-12", time),
        client: { firstName, lastName: null, email: null, phone: "+493023125101", locale: "de" },
        source: "phone",
        channel: "staff",
      });
    const first = await byPhone("Ali", "10:00");
    const again = await byPhone("ali", "11:00");
    const child = await byPhone("Sami", "12:00");
    expect(again.client.id).toBe(first.client.id);
    expect(child.client.id).not.toBe(first.client.id);
  });

  it("limits open online bookings per client", async () => {
    const email = "busy@example.test";
    await book({ startsAt: at("2026-12-11", "10:00"), email });
    await book({ startsAt: at("2026-12-11", "11:00"), email });
    await book({ startsAt: at("2026-12-11", "12:00"), email });
    await expect(book({ startsAt: at("2026-12-11", "13:00"), email })).rejects.toMatchObject({ code: "too_many_bookings" });
  });

  it("turns 'request' services into requests that staff confirm", async () => {
    const { appointment } = await book({ serviceIds: [service["colour-correction"]], staffId: staff.ilka, startsAt: at("2026-12-09", "12:00"), email: "req@example.test" });
    expect(appointment.status).toBe("requested");
    const confirmed = await setAppointmentStatus(ctx.db, appointment.id, "confirmed", { type: "system" });
    expect(confirmed.status).toBe("confirmed");
    await expect(setAppointmentStatus(ctx.db, appointment.id, "requested", { type: "system" })).rejects.toMatchObject({ code: "not_allowed" });
  });

  it("flags late cancellations by the client", async () => {
    const { appointment } = await book({ startsAt: at("2026-12-04", "16:00"), email: "late@example.test" });
    const { late } = await cancelBooking(ctx.db, appointment.id, { type: "client", clientId: appointment.clientId }, { reason: "client_request", now: NOW });
    expect(late).toBe(true); // 8 hours before, the policy says 24
    const [row] = await ctx.db.select().from(s.appointments).where(eq(s.appointments.id, appointment.id));
    expect(row.status).toBe("cancelled");
    // the slot is free again
    await expect(book({ startsAt: at("2026-12-04", "16:00"), email: "late2@example.test" })).resolves.toBeTruthy();
  });

  it("moves an appointment into its own neighbouring slot", async () => {
    const { appointment } = await book({ staffId: staff.timo, startsAt: at("2026-12-14", "10:00"), email: "move@example.test" });
    const moved = await rescheduleBooking(ctx.db, appointment.id, { type: "client", clientId: appointment.clientId }, { startsAt: at("2026-12-14", "10:15"), now: NOW });
    expect(moved.startsAt.toISOString()).toBe(at("2026-12-14", "10:15").toISOString());
    expect(moved.staffId).toBe(staff.timo); // same person kept
    expect(moved.version).toBe(2);
  });

  it("lets only one of two simultaneous changes through", async () => {
    const mailsOf = async (id: string) => (await ctx.db.select().from(s.emailOutbox).where(eq(s.emailOutbox.appointmentId, id))).map((m) => m.template);
    for (let i = 0; i < 8; i++) {
      const { appointment } = await book({ staffId: staff.timo, startsAt: at("2026-12-16", `${10 + i}:00`), email: `both${i}@example.test` });
      const actor = { type: "client", clientId: appointment.clientId } as const;
      const [moved, cancelled] = await Promise.allSettled([
        rescheduleBooking(ctx.db, appointment.id, actor, { startsAt: at("2026-12-17", `${10 + i}:00`), now: NOW }),
        cancelBooking(ctx.db, appointment.id, actor, { reason: "client_request", now: NOW }),
      ]);
      // either it is moved first and then cancelled, or it is cancelled and cannot be moved any more
      expect(cancelled.status).toBe("fulfilled");
      const [row] = await ctx.db.select().from(s.appointments).where(eq(s.appointments.id, appointment.id));
      expect(row.status).toBe("cancelled");
      expect((await mailsOf(appointment.id)).includes("booking_rescheduled")).toBe(moved.status === "fulfilled");
      if (moved.status === "rejected") expect(["changed", "not_allowed"]).toContain(moved.reason.code);
    }

    const { appointment } = await book({ staffId: staff.timo, startsAt: at("2026-12-18", "10:00"), email: "twice@example.test" });
    const cancel = () => cancelBooking(ctx.db, appointment.id, { type: "client", clientId: appointment.clientId }, { reason: "client_request", now: NOW });
    const results = await Promise.allSettled([cancel(), cancel(), cancel()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await mailsOf(appointment.id)).filter((t) => t === "booking_cancelled_by_client")).toHaveLength(1);
  });

  it("keeps the booked duration when an appointment is moved", async () => {
    const { appointment } = await book({ staffId: staff.timo, startsAt: at("2026-12-19", "10:00"), email: "longer@example.test" });
    await ctx.db.update(s.services).set({ durationMinutes: 45 }).where(eq(s.services.id, service["short-cut"]));
    try {
      const moved = await rescheduleBooking(ctx.db, appointment.id, { type: "system" }, { startsAt: at("2026-12-19", "12:00"), now: NOW });
      expect(moved.endsAt.getTime() - moved.startsAt.getTime()).toBe(30 * 60_000);
    } finally {
      await ctx.db.update(s.services).set({ durationMinutes: 30 }).where(eq(s.services.id, service["short-cut"]));
    }
  });

  it("does not take back a no-show whose time has been given away", async () => {
    const { appointment } = await book({ staffId: staff.timo, startsAt: at("2026-12-19", "14:00"), email: "absent@example.test" });
    await setAppointmentStatus(ctx.db, appointment.id, "no_show", { type: "system" });
    await book({ staffId: staff.timo, startsAt: at("2026-12-19", "14:00"), email: "instead@example.test" });
    await expect(setAppointmentStatus(ctx.db, appointment.id, "confirmed", { type: "system" })).rejects.toMatchObject({ code: "slot_taken" });
  });

  it("queues each reminder only once", async () => {
    const { appointment } = await book({ staffId: staff.timo, startsAt: at("2026-12-05", "15:00"), email: "remind@example.test", now: at("2026-12-03", "08:00") });
    // booked two days earlier (createdAt defaults to the real clock)
    await ctx.db.update(s.appointments).set({ createdAt: at("2026-12-03", "08:00") }).where(eq(s.appointments.id, appointment.id));
    const later = at("2026-12-04", "16:00"); // 23h before
    expect(await enqueueReminders(ctx.db, later)).toBeGreaterThanOrEqual(1);
    expect(await enqueueReminders(ctx.db, later)).toBe(0);
    const mails = await ctx.db.select().from(s.emailOutbox).where(eq(s.emailOutbox.appointmentId, appointment.id));
    expect(mails.filter((m) => m.template === "booking_reminder")).toHaveLength(1);
  });

  it("issues manage tokens that cannot be forged", () => {
    const id = "6f1c2c1e-7a0e-4b8e-9d55-1f0b8b0f3a11";
    const token = manageToken(id);
    expect(verifyManageToken(token)).toBe(id);
    expect(verifyManageToken(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(verifyManageToken(`${id}.forged`)).toBeNull();
  });
});
