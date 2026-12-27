/** What people must not see, change or find again. Against a real Postgres (TEST_DATABASE_URL). */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { zonedInstant } from "@/lib/time/local";
import { checkVerificationCode } from "@/server/booking/verify";
import { hashCode } from "@/server/booking/tokens";
import { anonymizeClientRecord } from "@/server/clients";
import { createDb } from "@/server/db/client";
import { resetDatabase, runMigrations } from "@/server/db/migrator";
import * as s from "@/server/db/schema";
import { seedSalon } from "@/server/db/seed-salon";
import { addressFrom } from "@/server/rate-limit";
import type { SessionUser } from "@/server/auth/session";

let signedIn: SessionUser;
vi.mock("@/server/auth/session", () => ({ requireUser: async () => signedIn, can: (user: SessionUser, permission: never) => user.permissions.includes(permission) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (f: unknown) => f, cacheTag: () => {}, cacheLife: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("privacy", () => {
  let ctx: ReturnType<typeof createDb>;
  let actions: typeof import("@/app/admin/actions/appointments");
  let service: string;
  let staff: Record<string, string>;

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret";
    process.env.SALON_NOTIFY_EMAIL = "salon@example.test";
    process.env.DATABASE_URL = url;
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 20, onnotice: () => {} });
    const seeded = await seedSalon(ctx.db, { years: [2026, 2027] });
    service = seeded.services.find((x) => x.slug === "short-cut")!.id;
    staff = Object.fromEntries(seeded.staff.map((x) => [x.slug, x.id]));
    actions = await import("@/app/admin/actions/appointments");
  });
  afterAll(async () => ctx?.client.end());

  const member = (slug: string, permissions: string[]): SessionUser => ({ id: "00000000-0000-4000-8000-000000000001", name: slug, email: "", role: "staff", staffId: staff[slug]!, permissions: permissions as never });
  const at = (time: string) => zonedInstant("2027-03-10", time, "Europe/Berlin").toISOString();

  it("gives the link of an appointment only to those who may change it", async () => {
    const [user] = await ctx.db.insert(s.users).values({ id: "00000000-0000-4000-8000-000000000001", name: "Mara", email: "mara@example.test" }).returning();
    expect(user).toBeDefined();
    signedIn = member("mara", ["appointments.manage_own"]);
    const booked = await actions.createAppointment({ firstName: "Ada", serviceIds: [service], staffId: staff.mara!, startsAt: at("10:00"), force: true, source: "phone", notify: false });
    if (!booked.ok) throw new Error(booked.error);
    expect((await actions.loadAppointment(booked.id))?.appointment.manageUrl).toContain("/book/manage/");

    signedIn = member("timo", ["appointments.manage_own"]);
    expect(await actions.loadAppointment(booked.id)).toMatchObject({ canManage: false, appointment: { manageUrl: null } });
    expect(await actions.cancelAppointment({ id: booked.id, reason: "other", notify: false })).toMatchObject({ ok: false });
  });

  it("books for a client without letting everybody change who that is", async () => {
    const [client] = await ctx.db.insert(s.clients).values({ firstName: "Grace", email: "grace@example.test", phone: "+493023125100" }).returning();
    const booking = { clientId: client!.id, firstName: "Mallory", email: "mallory@example.test", phone: "030 23125199", serviceIds: [service], staffId: staff.mara!, force: true, source: "phone" as const, notify: false };
    const now = async () => (await ctx.db.select().from(s.clients).where(eq(s.clients.id, client!.id)))[0];

    signedIn = member("mara", ["appointments.manage_own"]);
    expect(await actions.createAppointment({ ...booking, startsAt: at("12:00") })).toMatchObject({ ok: true });
    expect(await now()).toMatchObject({ firstName: "Grace", email: "grace@example.test", phone: "+493023125100" });

    signedIn = member("mara", ["appointments.manage_own", "clients.manage"]);
    expect(await actions.createAppointment({ ...booking, startsAt: at("13:00") })).toMatchObject({ ok: true });
    expect(await now()).toMatchObject({ firstName: "Mallory", email: "mallory@example.test" });
  });

  it("leaves nothing of a client behind who wants to be forgotten", async () => {
    const { createBooking, cancelBooking } = await import("@/server/booking/service");
    const { appointment, client } = await createBooking(
      ctx.db,
      {
        serviceIds: [service], staffId: staff.mara!, startsAt: new Date(at("15:00")), source: "online", channel: "online", customerNote: "Zebra note", internalNote: "Zebra again",
        client: { firstName: "Zebra", lastName: "Zebra", email: "zebra@example.test", phone: "+493023125177", locale: "en" }, now: zonedInstant("2027-03-01", "08:00", "Europe/Berlin"),
      },
      { type: "system" },
    );
    await cancelBooking(ctx.db, appointment.id, { type: "system" }, { reason: "other", note: "Zebra called", notifyClient: true });
    await ctx.db.update(s.clients).set({ notes: "Zebra", blockedReason: "Zebra" }).where(eq(s.clients.id, client.id));
    await ctx.db.insert(s.clientEmailCodes).values({ email: "zebra@example.test", codeHash: "x", expiresAt: new Date() });
    await ctx.db.transaction((tx) => anonymizeClientRecord(tx, client.id));

    // every table, every column, as text
    const tables = await ctx.client<{ name: string }[]>`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`;
    const found: string[] = [];
    for (const { name } of tables) {
      const rows = await ctx.client.unsafe(`select t::text as row from "${name}" t where t::text ~* 'zebra|493023125177'`);
      found.push(...rows.map((r) => `${name}: ${r.row}`));
    }
    expect(found).toEqual([]);
    expect(await ctx.db.$count(s.emailOutbox, eq(s.emailOutbox.status, "pending"))).toBe(0);
  });

  it("counts guesses at a code that arrive at the same moment", async () => {
    const email = "code@example.test";
    await ctx.db.insert(s.clientEmailCodes).values({ email, codeHash: hashCode(email, "123456"), expiresAt: new Date(Date.now() + 60_000) });
    await Promise.all(Array.from({ length: 50 }, (_, i) => checkVerificationCode(ctx.db, email, String(200_000 + i))));
    const [code] = await ctx.db.select().from(s.clientEmailCodes).where(eq(s.clientEmailCodes.email, email));
    expect(code!.attempts).toBe(5);
    expect(await checkVerificationCode(ctx.db, email, "123456")).toBe(false); // too late, even with the right one
  });

  it("accepts a code once", async () => {
    const email = "once@example.test";
    await ctx.db.insert(s.clientEmailCodes).values({ email, codeHash: hashCode(email, "123456"), expiresAt: new Date(Date.now() + 60_000) });
    const answers = await Promise.all(Array.from({ length: 4 }, () => checkVerificationCode(ctx.db, email, "123456")));
    expect(answers.filter(Boolean)).toHaveLength(1);
  });
});

describe("addressFrom", () => {
  const h = (values: Record<string, string>) => new Headers(values);
  it("does not believe what the client has put in front", () => expect(addressFrom(h({ "x-forwarded-for": "1.1.1.1, 9.9.9.9" }), undefined)).toBe("9.9.9.9"));
  it("believes the header of the CDN only if there is one", () => {
    const headers = h({ "x-forwarded-for": "9.9.9.9", "cf-connecting-ip": "1.1.1.1" });
    expect(addressFrom(headers, undefined)).toBe("9.9.9.9");
    expect(addressFrom(headers, "cf-connecting-ip")).toBe("1.1.1.1");
  });
});
