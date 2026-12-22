/**
 * Integration tests against a real Postgres (TEST_DATABASE_URL). They prove
 * that double bookings are impossible at the database level, independent of
 * application code.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client";
import { resetDatabase, runMigrations } from "./migrator";
import * as s from "./schema";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const EXCLUSION_VIOLATION = "23P01";
const CHECK_VIOLATION = "23514";

function pgCode(error: unknown): string | undefined {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

async function expectPgError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (error) {
    expect(pgCode(error)).toBe(code);
    return;
  }
  throw new Error(`Expected Postgres error ${code}, but the statement succeeded`);
}

suite("booking integrity (Postgres)", () => {
  let ctx: ReturnType<typeof createDb>;
  let clientId: string;
  let staffA: string;
  let staffB: string;

  beforeAll(async () => {
    await resetDatabase(url!);
    await runMigrations(url!);
    ctx = createDb(url!, { max: 4, onnotice: () => {} });

    const [client] = await ctx.db.insert(s.clients).values({ firstName: "Test" }).returning();
    const [a] = await ctx.db.insert(s.staff).values({ displayName: "A", slug: "a" }).returning();
    const [b] = await ctx.db.insert(s.staff).values({ displayName: "B", slug: "b" }).returning();
    clientId = client.id;
    staffA = a.id;
    staffB = b.id;
  });

  afterAll(async () => {
    await ctx?.client.end();
  });

  const book = (staffId: string, from: string, to: string, busyUntil = to, extra: Partial<typeof s.appointments.$inferInsert> = {}) =>
    ctx.db
      .insert(s.appointments)
      .values({
        reference: randomUUID().slice(0, 8),
        clientId,
        staffId,
        startsAt: new Date(from),
        endsAt: new Date(to),
        busyUntil: new Date(busyUntil),
        source: "online",
        createdByType: "client",
        ...extra,
      })
      .returning();

  it("rejects an overlapping appointment for the same staff member", async () => {
    await book(staffA, "2027-01-04T09:00Z", "2027-01-04T09:30Z");
    await expectPgError(book(staffA, "2027-01-04T09:15Z", "2027-01-04T09:45Z"), EXCLUSION_VIOLATION);
  });

  it("allows back-to-back appointments", async () => {
    await book(staffA, "2027-01-05T09:00Z", "2027-01-05T09:30Z");
    await expect(book(staffA, "2027-01-05T09:30Z", "2027-01-05T10:00Z")).resolves.toHaveLength(1);
  });

  it("allows the same time with another staff member", async () => {
    await book(staffA, "2027-01-06T09:00Z", "2027-01-06T09:30Z");
    await expect(book(staffB, "2027-01-06T09:00Z", "2027-01-06T09:30Z")).resolves.toHaveLength(1);
  });

  it("blocks the cleanup buffer", async () => {
    await book(staffA, "2027-01-07T09:00Z", "2027-01-07T09:30Z", "2027-01-07T09:40Z");
    await expectPgError(book(staffA, "2027-01-07T09:30Z", "2027-01-07T10:00Z"), EXCLUSION_VIOLATION);
    await expect(book(staffA, "2027-01-07T09:40Z", "2027-01-07T10:10Z")).resolves.toHaveLength(1);
  });

  it("frees the chair when an appointment is cancelled or marked no-show", async () => {
    const [first] = await book(staffA, "2027-01-08T09:00Z", "2027-01-08T09:30Z");
    await ctx.db
      .update(s.appointments)
      .set({ status: "cancelled", cancelledAt: new Date(), cancelledByType: "client", cancelReason: "client_request" })
      .where(eq(s.appointments.id, first.id));
    const [second] = await book(staffA, "2027-01-08T09:00Z", "2027-01-08T09:30Z");

    await ctx.db.update(s.appointments).set({ status: "no_show", noShowAt: new Date() }).where(eq(s.appointments.id, second.id));
    await expect(book(staffA, "2027-01-08T09:10Z", "2027-01-08T09:40Z")).resolves.toHaveLength(1);
  });

  it("lets exactly one of two simultaneous bookings for the same slot win", async () => {
    const results = await Promise.allSettled([
      book(staffB, "2027-01-11T09:00Z", "2027-01-11T09:30Z"),
      book(staffB, "2027-01-11T09:00Z", "2027-01-11T09:30Z"),
      book(staffB, "2027-01-11T09:15Z", "2027-01-11T09:45Z"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect(pgCode(r.reason)).toBe(EXCLUSION_VIOLATION);
  });

  it("rejects inconsistent rows", async () => {
    // cancelled without a cancellation time
    await expectPgError(book(staffA, "2027-01-12T09:00Z", "2027-01-12T09:30Z", undefined, { status: "cancelled" }), CHECK_VIOLATION);
    // ends before it starts
    await expectPgError(book(staffA, "2027-01-12T10:00Z", "2027-01-12T09:30Z"), CHECK_VIOLATION);
    // a price range whose maximum is below the minimum
    const [category] = await ctx.db.insert(s.serviceCategories).values({ slug: "x", name: { en: "X" } }).returning();
    await expectPgError(
      ctx.db.insert(s.services).values({
        categoryId: category.id,
        slug: "bad",
        name: { en: "Bad" },
        durationMinutes: 30,
        priceType: "range",
        priceCents: 12000,
        priceMaxCents: 10000,
      }),
      CHECK_VIOLATION,
    );
  });
});
