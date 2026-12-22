import "server-only";
/** Email ownership check before an online booking: 6-digit code by email. */
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { sendNow } from "@/server/email/outbox";
import { BookingError } from "./load";
import { hashCode, verificationCode } from "./tokens";

const CODE_TTL_MINUTES = 15;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

export async function requestVerificationCode(db: Database, rawEmail: string, locale: "de" | "en") {
  const email = rawEmail.trim().toLowerCase();
  const [{ recent }] = await db
    .select({ recent: count() })
    .from(s.clientEmailCodes)
    .where(and(eq(s.clientEmailCodes.email, email), gt(s.clientEmailCodes.createdAt, new Date(Date.now() - 3_600_000))));
  if (recent >= MAX_CODES_PER_HOUR) throw new BookingError("rate_limited", "Too many codes requested");

  const code = verificationCode();
  await db.insert(s.clientEmailCodes).values({
    email,
    codeHash: hashCode(email, code),
    expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
  });
  await sendNow(db, email, locale, { template: "verification_code", code });
}

export async function checkVerificationCode(db: Database, rawEmail: string, code: string): Promise<boolean> {
  const email = rawEmail.trim().toLowerCase();
  const [latest] = await db
    .select()
    .from(s.clientEmailCodes)
    .where(and(eq(s.clientEmailCodes.email, email), isNull(s.clientEmailCodes.consumedAt), gt(s.clientEmailCodes.expiresAt, new Date())))
    .orderBy(desc(s.clientEmailCodes.createdAt))
    .limit(1);
  if (!latest || latest.attempts >= MAX_ATTEMPTS) return false;
  if (latest.codeHash !== hashCode(email, code.trim())) {
    await db
      .update(s.clientEmailCodes)
      .set({ attempts: sql`${s.clientEmailCodes.attempts} + 1` })
      .where(eq(s.clientEmailCodes.id, latest.id));
    return false;
  }
  await db.update(s.clientEmailCodes).set({ consumedAt: new Date() }).where(eq(s.clientEmailCodes.id, latest.id));
  await db.update(s.clients).set({ emailVerifiedAt: new Date() }).where(eq(s.clients.email, email));
  return true;
}
