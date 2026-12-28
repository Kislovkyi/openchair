import { desc, eq } from "drizzle-orm";
import { PageHeader } from "@/components/admin/ui";
import { getSettings } from "@/server/admin/data";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Activity" };

const ACTION: Record<string, string> = {
  "appointment.created": "Appointment created",
  "appointment.moved": "Appointment moved",
  "appointment.cancelled": "Appointment cancelled",
  "appointment.status": "Appointment status changed",
  "appointment.notes": "Note changed",
  "client.updated": "Client edited",
  "client.anonymized": "Client anonymised",
  "service.created": "Service created",
  "service.updated": "Service changed",
  "service.archived": "Service archived",
  "service.price_applied": "New price in effect",
  "staff.created": "Team member added",
  "staff.updated": "Team member changed",
  "staff.archived": "Team member archived",
  "staff.schedule": "Working hours changed",
  "staff.absence": "Absence added",
  "staff.absence_removed": "Absence deleted",
  "settings.booking": "Booking rules changed",
  "settings.salon": "Salon details changed",
  "settings.hours": "Opening hours changed",
  "settings.closure": "Closure added",
  "settings.closure_removed": "Closure removed",
  "user.created": "Account created",
  "user.updated": "Account changed",
};

export default async function JournalPage() {
  await requireUser("audit.view");
  const rows = await db
    .select({ log: s.auditLog, user: s.users.name, client: s.clients.firstName })
    .from(s.auditLog)
    .leftJoin(s.users, eq(s.users.id, s.auditLog.actorUserId))
    .leftJoin(s.clients, eq(s.clients.id, s.auditLog.actorClientId))
    .orderBy(desc(s.auditLog.occurredAt))
    .limit(250);
  const { timezone } = await getSettings();
  const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "medium", timeZone: timezone });
  return (
    <>
      <PageHeader title="Activity" subtitle="Who changed what, and when. The last 250 entries." />
      <ul className="mx-4 mb-10 divide-y divide-fg/[0.06] overflow-hidden rounded-2xl border border-fg/[0.07] bg-panel text-sm sm:mx-8">
        {rows.map(({ log, user, client }) => (
          <li key={log.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5">
            <span className="w-36 shrink-0 text-xs text-fg-faint tabular-nums">{fmt.format(log.occurredAt)}</span>
            <span className="font-medium">{ACTION[log.action] ?? log.action}</span>
            <span className="text-fg-muted">· {user ?? (client ? `Client ${client} (online)` : "System")}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
