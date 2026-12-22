"use server";

import { cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { normalizePhone } from "@/lib/phone";
import { db } from "@/server/db/client";
import { BookingError } from "@/server/booking/load";
import { cancelBooking, createBooking, getAppointmentForClient, rescheduleBooking } from "@/server/booking/service";
import { manageToken, readVerifiedEmail, signVerifiedEmail, verifyManageToken } from "@/server/booking/tokens";
import { checkVerificationCode, requestVerificationCode } from "@/server/booking/verify";
import { processOutbox } from "@/server/email/outbox";
import * as s from "@/server/db/schema";
import { allow, clientIp } from "@/server/rate-limit";

const VERIFIED_COOKIE = "hc_verified";
const locale = z.enum(["de", "en"]);

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

function failure(error: unknown): { ok: false; error: string } {
  if (error instanceof BookingError) return { ok: false, error: error.code };
  console.error("[booking]", error);
  return { ok: false, error: "generic" };
}

function sendEmailsSoon() {
  after(async () => {
    await processOutbox(db).catch((e) => console.error("[outbox]", e));
  });
}

async function isVerifiedOnThisDevice(email: string) {
  // the salon can switch the email code off in the settings
  const [settings] = await db.select({ required: s.settings.requireEmailVerification }).from(s.settings).limit(1);
  if (settings && !settings.required) return true;
  const store = await cookies();
  return readVerifiedEmail(store.get(VERIFIED_COOKIE)?.value) === email.trim().toLowerCase();
}

/** Step "details → code": sends a code unless this device already verified the address. */
export async function startVerification(input: { email: string; locale: "de" | "en"; website?: string }): Promise<Result<{ verified: boolean }>> {
  const parsed = z.object({ email: z.email().max(200), locale, website: z.string().max(0).optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: input.website ? "rate_limited" : "invalid_email" }; // honeypot filled: a bot
  try {
    if (await isVerifiedOnThisDevice(parsed.data.email)) return { ok: true, verified: true };
    // only actual code e-mails count: 8 per hour and connection
    if (!allow(`code:${await clientIp()}`, 8, 60 * 60_000)) return { ok: false, error: "rate_limited" };
    await requestVerificationCode(db, parsed.data.email, parsed.data.locale);
    return { ok: true, verified: false };
  } catch (error) {
    return failure(error);
  }
}

const bookingInput = z.object({
  locale,
  serviceIds: z.array(z.uuid()).min(1).max(5),
  staffId: z.uuid().nullable(),
  startsAt: z.iso.datetime(),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.email().max(200),
  phone: z.string().trim().min(5).max(30),
  note: z.string().trim().max(500).optional(),
  policyAccepted: z.literal(true),
  reviewConsent: z.boolean(),
  code: z.string().regex(/^\d{6}$/).optional(),
  website: z.string().max(0).optional(), // honeypot: invisible to people, bots fill it
});

export type BookingInput = z.input<typeof bookingInput>;

export async function submitBooking(
  input: BookingInput,
): Promise<Result<{ reference: string; status: string; startsAt: string; staffName: string; token: string; email: string }>> {
  const parsed = bookingInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: input.website ? "rate_limited" : "invalid_input" };
  if (!allow(`book:${await clientIp()}`, 10, 60 * 60_000)) return { ok: false, error: "rate_limited" };
  const data = parsed.data;
  const phone = normalizePhone(data.phone);
  if (!phone) return { ok: false, error: "invalid_phone" };

  try {
    // Proof of email ownership: a valid code now, or a signed cookie from an earlier verification.
    if (!(await isVerifiedOnThisDevice(data.email))) {
      if (!data.code || !(await checkVerificationCode(db, data.email, data.code))) return { ok: false, error: "invalid_code" };
      (await cookies()).set(VERIFIED_COOKIE, signVerifiedEmail(data.email), {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 180,
        path: "/",
      });
    }

    const { appointment } = await createBooking(
      db,
      {
        serviceIds: data.serviceIds,
        staffId: data.staffId,
        startsAt: new Date(data.startsAt),
        client: { firstName: data.firstName, lastName: data.lastName, email: data.email, phone, locale: data.locale },
        customerNote: data.note,
        reviewConsent: data.reviewConsent,
        source: "online",
        channel: "online",
      },
      { type: "system" },
    );
    sendEmailsSoon();
    const full = await getAppointmentForClient(db, appointment.id);
    return {
      ok: true,
      reference: appointment.reference,
      status: appointment.status,
      startsAt: appointment.startsAt.toISOString(),
      staffName: full.staff.displayName,
      token: manageToken(appointment.id),
      email: data.email,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function cancelByToken(token: string): Promise<Result<{ late: boolean }>> {
  const id = verifyManageToken(token);
  if (!id) return { ok: false, error: "invalid_link" };
  try {
    const { client } = await getAppointmentForClient(db, id);
    const { late } = await cancelBooking(db, id, { type: "client", clientId: client.id }, { reason: "client_request" });
    sendEmailsSoon();
    return { ok: true, late };
  } catch (error) {
    return failure(error);
  }
}

export async function rescheduleByToken(token: string, startsAt: string): Promise<Result<{ startsAt: string }>> {
  const id = verifyManageToken(token);
  const iso = z.iso.datetime().safeParse(startsAt);
  if (!id || !iso.success) return { ok: false, error: "invalid_link" };
  try {
    const { client } = await getAppointmentForClient(db, id);
    const updated = await rescheduleBooking(db, id, { type: "client", clientId: client.id }, { startsAt: new Date(iso.data) });
    sendEmailsSoon();
    return { ok: true, startsAt: updated.startsAt.toISOString() };
  } catch (error) {
    return failure(error);
  }
}
