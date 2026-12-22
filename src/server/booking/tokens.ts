import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

function secret(): string {
  const s = process.env.MANAGE_TOKEN_SECRET ?? process.env.BETTER_AUTH_SECRET;
  if (!s) throw new Error("MANAGE_TOKEN_SECRET (or BETTER_AUTH_SECRET) is not set");
  return s;
}

function sign(appointmentId: string): string {
  return createHmac("sha256", secret()).update(`manage:${appointmentId}`).digest("base64url").slice(0, 32);
}

/**
 * Capability token for the client's "manage my appointment" link. Derived
 * from the appointment id with an HMAC, so it can be regenerated at any time
 * (e.g. for the reminder email) without storing it, and cannot be forged.
 */
export function manageToken(appointmentId: string): string {
  return `${appointmentId}.${sign(appointmentId)}`;
}

/** Returns the appointment id if the token is authentic, otherwise null. */
export function verifyManageToken(token: string): string | null {
  const [id, signature] = token.split(".");
  if (!id || !signature || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const expected = Buffer.from(sign(id));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

export function manageUrl(appointmentId: string, locale: string): string {
  const base = process.env.APP_URL ?? "http://localhost:3000";
  const prefix = locale === "en" ? "" : `/${locale}`;
  return `${base}${prefix}/book/manage/${manageToken(appointmentId)}`;
}

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

/** Short, readable booking reference, e.g. "K7M3QX". */
export function bookingReference(): string {
  return Array.from({ length: 6 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join("");
}

export function verificationCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashCode(email: string, code: string): string {
  return createHmac("sha256", secret()).update(`code:${email.toLowerCase()}:${code}`).digest("hex");
}

/** Signed value for the "this device verified this email" cookie. */
export function signVerifiedEmail(email: string): string {
  const e = email.toLowerCase();
  return `${Buffer.from(e).toString("base64url")}.${createHmac("sha256", secret()).update(`verified:${e}`).digest("base64url").slice(0, 32)}`;
}

export function readVerifiedEmail(cookieValue: string | undefined): string | null {
  if (!cookieValue) return null;
  const [encoded, signature] = cookieValue.split(".");
  if (!encoded || !signature) return null;
  const email = Buffer.from(encoded, "base64url").toString();
  return signVerifiedEmail(email) === cookieValue ? email : null;
}
