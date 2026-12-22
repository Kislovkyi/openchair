import "server-only";
import { eq } from "drizzle-orm";
import type { Tx } from "@/server/email/outbox";
import * as s from "@/server/db/schema";

/** GDPR erasure: keeps appointments for the books, removes everything personal. */
export async function anonymizeClientRecord(tx: Tx, id: string, now = new Date()) {
  await tx
    .update(s.clients)
    .set({ firstName: "Deleted", lastName: null, email: null, phone: null, notes: null, tags: [], anonymizedAt: now, reviewRequestConsentAt: null })
    .where(eq(s.clients.id, id));
  await tx.update(s.appointments).set({ customerNote: null, guestName: null }).where(eq(s.appointments.clientId, id));
}
