import "server-only";
import { eq, sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { icsEvent } from "@/server/booking/ics";
import { renderEmail, type EmailPayload, type Locale, type SalonInfo } from "./templates";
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
  };
}

const MAX_ATTEMPTS = 6;

/**
 * Sends due emails. Rows are claimed with FOR UPDATE SKIP LOCKED, so several
 * workers (or the request that just enqueued a mail) can run concurrently.
 * Failures are retried with exponential backoff.
 */
export async function processOutbox(db: Database, limit = 20): Promise<{ sent: number; failed: number }> {
  const claimed = await db.execute<{ id: string }>(sql`
    update ${s.emailOutbox} set status = 'sending', attempts = attempts + 1
    where id in (
      select id from ${s.emailOutbox}
      where status = 'pending' and send_after <= now()
      order by send_after
      limit ${limit}
      for update skip locked
    )
    returning id`);
  if (claimed.length === 0) return { sent: 0, failed: 0 };

  const salon = await loadSalonInfo(db);
  let sent = 0;
  let failed = 0;
  for (const { id } of claimed) {
    const [row] = await db.select().from(s.emailOutbox).where(eq(s.emailOutbox.id, id));
    if (!row) continue;
    try {
      const payload = row.payload as unknown as EmailPayload;
      const locale = (row.locale === "de" ? "de" : "en") as Locale;
      const mail = renderEmail(payload, locale, salon);
      const booking = "booking" in payload ? payload.booking : null;
      const withIcs = booking && ["booking_confirmed", "booking_rescheduled", "booking_reminder"].includes(payload.template);
      const info = await mailer().sendMail({
        from: MAIL_FROM,
        to: row.toEmail,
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
      await db
        .update(s.emailOutbox)
        .set({ status: "sent", sentAt: new Date(), providerMessageId: info.messageId ?? null, lastError: null })
        .where(eq(s.emailOutbox.id, id));
      sent++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const giveUp = row.attempts >= MAX_ATTEMPTS;
      await db
        .update(s.emailOutbox)
        .set({
          status: giveUp ? "failed" : "pending",
          lastError: message.slice(0, 500),
          sendAfter: new Date(Date.now() + 2 ** row.attempts * 60_000),
        })
        .where(eq(s.emailOutbox.id, id));
      failed++;
    }
  }
  return { sent, failed };
}

/** Sends one email right away (verification codes must not wait for the worker). */
export async function sendNow(db: Database, to: string, locale: string, payload: EmailPayload) {
  const salon = await loadSalonInfo(db);
  const mail = renderEmail(payload, locale === "de" ? "de" : "en", salon);
  await mailer().sendMail({ from: MAIL_FROM, to, subject: mail.subject, html: mail.html, text: mail.text });
}
