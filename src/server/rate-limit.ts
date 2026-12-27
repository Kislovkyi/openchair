import "server-only";
import { headers } from "next/headers";

/**
 * Small in-memory rate limiter (one server process). Stops scripts that hammer
 * the booking form – e.g. sending thousands of code e-mails to random
 * addresses – without any third-party captcha or cookie banner.
 */
const hits = new Map<string, number[]>();

export function allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) {
    // forget idle keys so memory stays flat
    for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  }
  return true;
}

/**
 * Address of the client as the reverse proxy saw it. A proxy adds it at the end of
 * X-Forwarded-For, everything in front of that comes from the client and can be made up. Behind a
 * CDN the last address is the one of the CDN, then CLIENT_IP_HEADER names the header to trust,
 * for example cf-connecting-ip.
 */
export function addressFrom(h: Pick<Headers, "get">, trusted = process.env.CLIENT_IP_HEADER): string {
  if (trusted) return h.get(trusted)?.trim() || "unknown";
  return h.get("x-forwarded-for")?.split(",").at(-1)?.trim() || h.get("x-real-ip")?.trim() || "unknown";
}

export async function clientIp(): Promise<string> {
  return addressFrom(await headers());
}
