import { db } from "@/server/db/client";
import { icsEvent } from "@/server/booking/ics";
import { getAppointmentForClient } from "@/server/booking/service";
import { manageUrl, verifyManageToken } from "@/server/booking/tokens";
import { loadSalonInfo } from "@/server/email/outbox";

/** "Add to calendar" download for the client's appointment. */
export async function GET(_request: Request, { params }: RouteContext<"/api/ics/[token]">) {
  const { token } = await params;
  const id = verifyManageToken(token);
  if (!id) return new Response("Not found", { status: 404 });
  const { appointment, staff } = await getAppointmentForClient(db, id).catch(() => ({ appointment: null, staff: null }));
  if (!appointment || !staff) return new Response("Not found", { status: 404 });
  const salon = await loadSalonInfo(db);
  const body = icsEvent({
    uid: appointment.reference,
    start: appointment.startsAt,
    end: appointment.endsAt,
    title: `${salon.name} – ${staff.displayName}`,
    description: appointment.reference,
    location: salon.address,
    url: manageUrl(appointment.id, appointment.locale),
    cancelled: appointment.status === "cancelled",
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="appointment-${appointment.reference}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
