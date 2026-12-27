/** The outbox against a real Postgres, with a mail server that only takes notes. */
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { zonedInstant } from "@/lib/time/local";
import { cancelBooking, createBooking, enqueueReminders, rescheduleBooking } from "@/server/booking/service";
import { createDb } from "@/server/db/client";
import { resetDatabase, runMigrations } from "@/server/db/migrator";
import * as s from "@/server/db/schema";
import { seedSalon } from "@/server/db/seed-salon";
import { enqueueEmail, processOutbox } from "./outbox";

const sent: { to: string; messageId: string }[] = [];
let onSend: () => void | Promise<void> = () => {};
vi.mock("./transport", () => ({
  MAIL_FROM: "Salon <salon@example.test>",
  mailer: () => ({
    sendMail: async (mail: { to: string; messageId: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      sent.push({ to: mail.to, messageId: mail.messageId });
      await onSend();
      return { messageId: mail.messageId };
    },
  }),
}));

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const TZ = "Europe/Berlin";

suite("outbox", () => {
  let ctx: ReturnType<typeof createDb>;
  let service: string;
  let staff: string;

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret";
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 4, onnotice: () => {} });
    const seeded = await seedSalon(ctx.db, { years: [2026, 2027] });
    service = seeded.services.find((x) => x.slug === "short-cut")!.id;
    staff = seeded.staff.find((x) => x.slug === "mara")!.id;
  });
  beforeEach(async () => {
    await ctx.db.delete(s.emailOutbox);
    sent.length = 0;
    onSend = () => {};
  });
  afterAll(async () => ctx?.client.end());

  const put = (to: string) =>
    enqueueEmail(ctx.db, { to, locale: "en", payload: { template: "review_request", firstName: "A", staffName: "B", reviewUrl: "https://x.test", bookUrl: "https://y.test" } });
  const all = () => ctx.db.select().from(s.emailOutbox).orderBy(s.emailOutbox.createdAt);

  it("sends every email once, however many workers there are", async () => {
    for (let i = 0; i < 30; i++) await put(`${i}@example.test`);
    const results = await Promise.all(Array.from({ length: 4 }, () => processOutbox(ctx.db, 30)));
    expect(results.reduce((sum, r) => sum + r.sent, 0)).toBe(30);
    expect(new Set(sent.map((m) => m.to)).size).toBe(30);
    expect(sent).toHaveLength(30);
  });

  it("finds an email again when the worker died while sending it", async () => {
    await put("a@example.test");
    // the mail server has taken the email, and the worker is gone before it can write that down
    await new Promise<void>((died) => {
      onSend = () => {
        died();
        return new Promise(() => {});
      };
      void processOutbox(ctx.db);
    });
    onSend = () => {};
    expect((await all())[0]).toMatchObject({ status: "sending", attempts: 1 });

    expect(await processOutbox(ctx.db)).toEqual({ sent: 0, failed: 0 }); // it could still be alive
    await ctx.db.update(s.emailOutbox).set({ sendAfter: sql`now()` }); // ten minutes later
    expect(await processOutbox(ctx.db)).toEqual({ sent: 1, failed: 0 });
    expect((await all())[0]).toMatchObject({ status: "sent", attempts: 2 });
    expect(new Set(sent.map((m) => m.messageId)).size).toBe(1); // twice in the worst case, but recognisable
  });

  it("stops between two emails when the worker is asked to", async () => {
    for (let i = 0; i < 3; i++) await put(`${i}@example.test`);
    const stopping = new AbortController();
    onSend = () => stopping.abort();
    expect(await processOutbox(ctx.db, 20, stopping.signal)).toEqual({ sent: 1, failed: 0 });
    expect((await all()).map((m) => m.status).sort()).toEqual(["pending", "pending", "sent"]);
  });

  it("gives up after six attempts", async () => {
    await put("a@example.test");
    onSend = () => {
      throw new Error("mailbox full");
    };
    for (let i = 0; i < 8; i++) {
      await processOutbox(ctx.db);
      await ctx.db.update(s.emailOutbox).set({ sendAfter: sql`now()` });
    }
    expect((await all())[0]).toMatchObject({ status: "failed", attempts: 6, lastError: "mailbox full" });
  });

  const NOW = zonedInstant("2026-12-04", "08:00", TZ);
  const book = (time: string, email: string) =>
    createBooking(
      ctx.db,
      { serviceIds: [service], staffId: staff, startsAt: zonedInstant("2026-12-09", time, TZ), client: { firstName: "Max", email, locale: "en" }, source: "online", channel: "online", now: NOW },
      { type: "system" },
    );
  const waiting = async () =>
    (await all()).filter((m) => m.status === "pending").map((m) => [m.template, (m.payload as { booking: { startsAt: string } }).booking.startsAt]);

  it("reminds nobody of an appointment that has been cancelled", async () => {
    const { appointment } = await book("10:00", "cancel@example.test");
    await ctx.db.update(s.emailOutbox).set({ status: "sent" });
    await ctx.db.update(s.appointments).set({ createdAt: NOW }).where(eq(s.appointments.id, appointment.id));
    expect(await enqueueReminders(ctx.db, zonedInstant("2026-12-08", "12:00", TZ))).toBe(1);

    await cancelBooking(ctx.db, appointment.id, { type: "system" }, { reason: "staff_absence", notifyClient: false, now: NOW });
    expect(await waiting()).toEqual([]);
  });

  it("corrects a confirmation that is still waiting when the appointment is moved", async () => {
    const { appointment } = await book("11:00", "move@example.test");
    await ctx.db.delete(s.emailOutbox).where(eq(s.emailOutbox.template, "staff_new_booking"));
    const to = zonedInstant("2026-12-09", "15:00", TZ);
    await rescheduleBooking(ctx.db, appointment.id, { type: "system" }, { startsAt: to, notifyClient: false, now: NOW });
    expect(await waiting()).toEqual([["booking_confirmed", to.toISOString()]]);
  });
});
