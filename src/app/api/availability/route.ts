import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/server/db/client";
import { BookingError, getAvailability } from "@/server/booking/load";

const query = z.object({
  services: z.string().min(1).transform((v) => v.split(",").filter(Boolean)).pipe(z.array(z.uuid()).min(1).max(5)),
  staff: z.uuid().optional(),
  from: z.iso.date(),
  to: z.iso.date(),
  exclude: z.uuid().optional(),
});

/**
 * Public availability: start times per day. Never reveals which staff member
 * is free when the client chose "anyone".
 */
export async function GET(request: NextRequest) {
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return Response.json({ error: "invalid_request" }, { status: 400 });
  const { services, staff, from, to, exclude } = parsed.data;
  // cap the range to 31 days per request
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 31) return Response.json({ error: "range_too_large" }, { status: 400 });

  try {
    const days = await getAvailability(db, {
      serviceIds: services,
      staffId: staff ?? null,
      fromDate: from,
      toDate: to,
      channel: "online",
      excludeAppointmentId: exclude,
    });
    return Response.json(
      { days: days.map((d) => ({ date: d.date, slots: d.slots.map((s) => s.start.toISOString()) })) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.code }, { status: 422 });
    throw error;
  }
}
