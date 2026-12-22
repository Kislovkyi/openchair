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

/** Client IP as seen by the reverse proxy (Caddy / Cloudflare put it first in X-Forwarded-For). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "unknown";
}
