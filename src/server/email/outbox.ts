import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { icsEvent } from "@/server/booking/ics";
import { renderEmail, type BookingSnapshot, type EmailPayload, type Locale, type SalonInfo } from "./templates";
import { MAIL_FROM, mailer } from "./transport";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbOrTx = Database | Tx;

export async function enqueueEmail(
  db: DbOrTx,
  email: {
    to: string;
    locale: string;
    payload: EmailPayload;
    appointmentId?: string | null;
    clientId?: string | null;
    sendAfter?: Date;
    dedupeKey?: string;
  },
) {
  await db
    .insert(s.emailOutbox)
    .values({
      toEmail: email.to,
      template: email.payload.template,
      locale: email.locale,
      payload: email.payload as unknown as Record<string, unknown>,
      appointmentId: email.appointmentId ?? null,
      clientId: email.clientId ?? null,
      sendAfter: email.sendAfter ?? new Date(),
      dedupeKey: email.dedupeKey ?? null,
    })
    .onConflictDoNothing({ target: s.emailOutbox.dedupeKey });
}

export async function loadSalonInfo(db: DbOrTx): Promise<SalonInfo> {
  const [settings] = await db.select().from(s.settings).limit(1);
  return {
    name: settings?.salonName ?? "openchair",
    address: settings ? `${settings.street}, ${settings.postalCode} ${settings.city}` : "",
    phone: settings?.phone ? settings.phone.replace(/^\+49/, "0") : null,
    mapsUrl: settings?.googleMapsUrl ?? null,
    policy: settings?.cancellationPolicy ?? null,
    timeZone: settings?.timezone ?? "UTC",
  };
}

/**
 * Takes back what has not been sent yet and is no longer true. Without this, somebody who cancels
 * right after the reminder was queued is reminded of an appointment that does not exist.
 *
 * A confirmation that is still waiting is corrected instead, because it is the first the client
 * hears of the appointment. The salon still learns that there was a booking at all.
 */
export async function withdrawEmails(tx: DbOrTx, appointmentId: string, moved?: BookingSnapshot) {
  const waiting = and(eq(s.emailOutbox.appointmentId, appointmentId), eq(s.emailOutbox.status, "pending"), ne(s.emailOutbox.template, "staff_new_booking"));
  if (moved) {
    await tx
      .update(s.emailOutbox)
      .set({ payload: sql`jsonb_set(${s.emailOutbox.payload}, '{booking}', ${JSON.stringify(moved)}::jsonb)` })
      .where(and(waiting, inArray(s.emailOutbox.template, ["booking_confirmed", "booking_requested"])));
  }
  await tx
    .update(s.emailOutbox)
    // the key would stop a new reminder if the appointment is moved back to the same time
    .set({ status: "cancelled", dedupeKey: null })
    .where(moved ? and(waiting, inArray(s.emailOutbox.template, ["booking_rescheduled", "booking_reminder"])) : waiting);
}

const MAX_ATTEMPTS = 6;
/** Longer than any mail server needs. After this time a worker that has not reported back is considered dead. */
const LEASE = sql`interval '10 minutes'`;

/**
 * Sends due emails, one after the other. A row is claimed with FOR UPDATE SKIP LOCKED, so several
 * workers can run at the same time, and only for a while: if a worker dies in the middle, the next
 * one finds the email again when the lease is over. In the worst case it arrives twice, with the
 * same Message-ID, but it is never lost. Failures are retried with exponential backoff.
 */
export async function processOutbox(db: Database, limit = 20, stop?: AbortSignal): Promise<{ sent: number; failed: number }> {
  let salon: SalonInfo | undefined;
  let sent = 0;
  let failed = 0;
  while (sent + failed < limit && !stop?.aborted) {
    const [claimed] = await db.execute<{ id: string }>(sql`
      update ${s.emailOutbox} set status = 'sending', attempts = attempts + 1, send_after = now() + ${LEASE}
      where id = (
        select id from ${s.emailOutbox}
        where status in ('pending', 'sending') and send_after <= now()
        order by send_after
        limit 1
        for update skip locked
      )
      returning id`);
    if (!claimed) break;
    const [row] = await db.select().from(s.emailOutbox).where(eq(s.emailOutbox.id, claimed.id));
    if (!row) continue;
    try {
      if (row.attempts > MAX_ATTEMPTS) throw new Error(row.lastError ?? "The worker stopped every time it tried to send this");
      salon ??= await loadSalonInfo(db);
      const info = await send(row, salon);
      await db
        .update(s.emailOutbox)
        .set({ status: "sent", sentAt: new Date(), providerMessageId: info.messageId ?? null, lastError: null })
        .where(eq(s.emailOutbox.id, row.id));
      sent++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await db
        .update(s.emailOutbox)
        .set({
          status: row.attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          lastError: message.slice(0, 500),
          sendAfter: new Date(Date.now() + 2 ** row.attempts * 60_000),
        })
        .where(eq(s.emailOutbox.id, row.id));
      failed++;
    }
  }
  return { sent, failed };
}

async function send(row: typeof s.emailOutbox.$inferSelect, salon: SalonInfo) {
  const payload = row.payload as unknown as EmailPayload;
  const mail = renderEmail(payload, (row.locale === "de" ? "de" : "en") as Locale, salon);
  const booking = "booking" in payload ? payload.booking : null;
  const withIcs = booking && ["booking_confirmed", "booking_rescheduled", "booking_reminder"].includes(payload.template);
  return mailer().sendMail({
    from: MAIL_FROM,
    to: row.toEmail,
    // the same on every attempt, so that mailboxes can recognise a duplicate
    messageId: `<${row.id}@${MAIL_FROM.replace(/^.*@|>.*$/g, "")}>`,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    icalEvent: withIcs
      ? {
          filename: "appointment.ics",
          method: "PUBLISH",
          content: icsEvent({
            uid: booking.reference,
            start: new Date(booking.startsAt),
            end: new Date(booking.endsAt),
            title: `${salon.name} – ${booking.staffName}`,
            description: `${booking.reference}\n${booking.manageUrl}`,
            location: salon.address,
            url: booking.manageUrl,
          }),
        }
      : undefined,
  });
}

/** Sends one email right away (verification codes must not wait for the worker). */
export async function sendNow(db: Database, to: string, locale: string, payload: EmailPayload) {
  const salon = await loadSalonInfo(db);
  const mail = renderEmail(payload, locale === "de" ? "de" : "en", salon);
  await mailer().sendMail({ from: MAIL_FROM, to, subject: mail.subject, html: mail.html, text: mail.text });
}
