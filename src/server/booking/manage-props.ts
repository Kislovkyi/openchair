import "server-only";
import { t as tr, type Locale } from "@/lib/i18n/locales";
import { db } from "@/server/db/client";
import { getSalon } from "@/server/salon/data";
import { getAppointmentForClient } from "./service";
import { verifyManageToken } from "./tokens";

/** The appointment behind a "manage my appointment" link, or null if the link is not genuine. */
export async function manageProps(token: string, locale: Locale) {
  const id = verifyManageToken(token);
  const data = id ? await getAppointmentForClient(db, id).catch(() => null) : null;
  if (!data) return null;
  const { settings } = await getSalon();
  const { appointment, staff, items } = data;
  return {
    locale,
    token,
    phone: settings.phone,
    freeCancellationHours: settings.freeCancellationHours,
    appointment: {
      id: appointment.id,
      reference: appointment.reference,
      status: appointment.status,
      startsAt: appointment.startsAt.toISOString(),
      staffId: appointment.staffId,
      staffRequested: appointment.staffRequested,
      staffName: staff.displayName,
      services: items.map((i) => tr(i.name, locale)),
      serviceIds: items.map((i) => i.serviceId),
    },
  };
}
