import "server-only";
/** Periodic maintenance jobs run by the worker process. */
import { and, eq, gte, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { publicHolidays } from "@/lib/time/holidays";
import { localDateOf } from "@/lib/time/local";
import { anonymizeClientRecord } from "@/server/clients";
import { enqueueEmail } from "@/server/email/outbox";
import { audit } from "@/server/audit";
import type { Database } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** Applies scheduled price-list changes whose effective date has arrived. Returns the number applied. */
export async function applyPriceChanges(db: Database, now = new Date()) {
  const [settings] = await db.select({ timezone: s.settings.timezone }).from(s.settings).limit(1);
  if (!settings) return 0; // the salon has not been set up yet
  const today = localDateOf(now, settings.timezone);
  const due = await db
    .select()
    .from(s.servicePriceChanges)
    .where(and(isNull(s.servicePriceChanges.appliedAt), lte(s.servicePriceChanges.effectiveFrom, today)))
    .orderBy(s.servicePriceChanges.effectiveFrom);
  for (const change of due) {
    await db.transaction(async (tx) => {
      const price = {
        priceCents: change.priceCents,
        priceMaxCents: change.priceMaxCents,
        ...(change.durationMinutes ? { durationMinutes: change.durationMinutes } : {}),
      };
      if (change.staffId) {
        await tx
          .update(s.staffServices)
          .set(price)
          .where(and(eq(s.staffServices.serviceId, change.serviceId), eq(s.staffServices.staffId, change.staffId)));
      } else {
        await tx.update(s.services).set({ ...price, priceType: change.priceType }).where(eq(s.services.id, change.serviceId));
      }
      await tx.update(s.servicePriceChanges).set({ appliedAt: now }).where(eq(s.servicePriceChanges.id, change.id));
      await audit(tx, { type: "system" }, "service.price_applied", { type: "service", id: change.serviceId }, { after: price });
    });
  }
  return due.length;
}

/** Makes sure the public holidays exist as closures for this and next year. */
export async function ensureHolidays(db: Database, now = new Date()) {
  const year = now.getFullYear();
  const rows = [year, year + 1].flatMap((y) =>
    publicHolidays(y).map((h) => ({ date: h.date, kind: "closed" as const, label: h.name, source: "holiday" as const })),
  );
  const inserted = await db.insert(s.calendarExceptions).values(rows).onConflictDoNothing({ target: s.calendarExceptions.date }).returning();
  return inserted.length;
}

/**
 * One review request per client, ever – only with consent given at booking,
 * a few hours after a completed visit, and only if a review link is set.
 */
export async function enqueueReviewRequests(db: Database, now = new Date()) {
  const [settings] = await db.select().from(s.settings).limit(1);
  if (!settings?.googleReviewUrl) return 0;
  const rows = await db
    .select({ appointment: s.appointments, client: s.clients, staff: s.staff })
    .from(s.appointments)
    .innerJoin(s.clients, eq(s.clients.id, s.appointments.clientId))
    .innerJoin(s.staff, eq(s.staff.id, s.appointments.staffId))
    .where(
      and(
        eq(s.appointments.status, "completed"),
        lt(s.appointments.endsAt, new Date(now.getTime() - 3 * 3_600_000)),
        gte(s.appointments.endsAt, new Date(now.getTime() - 48 * 3_600_000)),
        isNotNull(s.clients.reviewRequestConsentAt),
        isNotNull(s.clients.email),
        isNull(s.clients.anonymizedAt),
      ),
    );
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  let queued = 0;
  for (const { appointment, client, staff } of rows) {
    const locale = appointment.locale === "de" ? "de" : "en";
    const before = await db.$count(s.emailOutbox, eq(s.emailOutbox.dedupeKey, `review:${client.id}`));
    if (before) continue;
    await enqueueEmail(db, {
      to: client.email!,
      locale,
      payload: { template: "review_request", firstName: client.firstName, staffName: staff.displayName, reviewUrl: settings.googleReviewUrl, bookUrl: `${base}${locale === "de" ? "/de" : ""}/book?staff=${staff.slug}` },
      appointmentId: appointment.id,
      clientId: client.id,
      dedupeKey: `review:${client.id}`,
    });
    queued++;
  }
  return queued;
}

/** Privacy promise: clients without a visit for 36 months are anonymised automatically. */
export async function anonymizeInactiveClients(db: Database, now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - 36);
  const stale = await db
    .select({ id: s.clients.id })
    .from(s.clients)
    .where(
      and(
        isNull(s.clients.anonymizedAt),
        lt(s.clients.createdAt, cutoff),
        sql`not exists (select 1 from ${s.appointments} a where a.client_id = ${s.clients.id} and a.starts_at >= ${cutoff.toISOString()})`,
      ),
    );
  for (const { id } of stale) {
    await db.transaction(async (tx) => {
      await anonymizeClientRecord(tx, id, now);
      await audit(tx, { type: "system" }, "client.anonymized", { type: "client", id }, { after: { reason: "36 months without a visit" } });
    });
  }
  return stale.length;
}

/** Tells the Next.js server to drop cached public pages (prices, team, hours changed). */
export async function revalidateSite() {
  const base = process.env.INTERNAL_APP_URL ?? process.env.APP_URL ?? "http://localhost:3000";
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) return;
  await fetch(`${base}/api/internal/revalidate`, { method: "POST", headers: { authorization: `Bearer ${secret}` } }).catch(() => {});
}
