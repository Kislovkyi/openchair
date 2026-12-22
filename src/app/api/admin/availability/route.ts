import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { BookingError, getAvailability } from "@/server/booking/load";

const query = z.object({
  services: z.string().min(1).transform((v) => v.split(",").filter(Boolean)).pipe(z.array(z.uuid()).min(1).max(5)),
  staff: z.uuid().optional(),
  date: z.iso.date(),
  exclude: z.uuid().optional(),
});

/** Staff availability for one day, including who is free at each time. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return Response.json({ error: "invalid_request" }, { status: 400 });
  const { services, staff, date, exclude } = parsed.data;
  try {
    const [day] = await getAvailability(db, {
      serviceIds: services,
      staffId: staff ?? null,
      fromDate: date,
      toDate: date,
      channel: "staff",
      excludeAppointmentId: exclude,
    });
    return Response.json(
      { slots: (day?.slots ?? []).map((s) => ({ start: s.start.toISOString(), staffIds: s.options.map((o) => o.staffId) })) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.code }, { status: 422 });
    throw error;
  }
}
