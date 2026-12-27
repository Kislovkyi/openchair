import "server-only";
import { and, eq, inArray, or } from "drizzle-orm";
import type { Tx } from "@/server/email/outbox";
import * as s from "@/server/db/schema";

/**
 * GDPR erasure: keeps appointments for the books, removes everything personal. The emails count as
 * well: their address, their text, and what the salon was told about a new booking.
 */
export async function anonymizeClientRecord(tx: Tx, id: string, now = new Date()) {
  const [client] = await tx.select({ email: s.clients.email }).from(s.clients).where(eq(s.clients.id, id)).for("update");
  if (client?.email) await tx.delete(s.clientEmailCodes).where(eq(s.clientEmailCodes.email, client.email));
  await tx
    .update(s.clients)
    .set({ firstName: "Deleted", lastName: null, email: null, phone: null, notes: null, blockedReason: null, tags: [], anonymizedAt: now, reviewRequestConsentAt: null })
    .where(eq(s.clients.id, id));
  const theirs = tx.select({ id: s.appointments.id }).from(s.appointments).where(eq(s.appointments.clientId, id));
  const emails = or(eq(s.emailOutbox.clientId, id), inArray(s.emailOutbox.appointmentId, theirs));
  await tx.update(s.emailOutbox).set({ status: "cancelled" }).where(and(emails, inArray(s.emailOutbox.status, ["pending", "sending"])));
  await tx.update(s.emailOutbox).set({ toEmail: "", payload: {}, lastError: null }).where(emails);
  await tx.update(s.appointments).set({ customerNote: null, internalNote: null, cancelNote: null, guestName: null }).where(eq(s.appointments.clientId, id));
}
