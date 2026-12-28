import { Suspense } from "react";
import { SalonTime } from "@/components/salon-time";
import { AdminShell, type NavKey } from "@/components/admin/shell";
import { getSettings } from "@/server/admin/data";
import { can, requireUser } from "@/server/auth/session";

/** Everything below reads the session and live data, so it streams behind this boundary. */
export default function AdminAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center text-fg-faint">Loading …</div>}>
      <Frame>{children}</Frame>
    </Suspense>
  );
}

async function Frame({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const allowed: NavKey[] = ["calendar", "appointments"];
  if (can(user, "clients.view_contact")) allowed.push("clients");
  if (can(user, "services.manage")) allowed.push("services");
  if (can(user, "schedules.manage") || can(user, "absences.manage")) allowed.push("team");
  if (can(user, "settings.manage")) allowed.push("settings");
  if (can(user, "audit.view")) allowed.push("outbox", "audit");
  if (can(user, "staff.manage")) allowed.push("users");
  const { timezone } = await getSettings();
  return (
    <SalonTime timeZone={timezone}>
    <AdminShell allowed={allowed} user={{ name: user.name, role: user.role }}>
      {children}
    </AdminShell>
    </SalonTime>
  );
}
