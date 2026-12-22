import Link from "next/link";
import { AppointmentList } from "@/components/admin/appointment-list";
import { PageHeader } from "@/components/admin/ui";
import { cn } from "@/components/ui/cn";
import { getCatalog } from "@/server/admin/catalog";
import { listAppointments, type AppointmentTab } from "@/server/admin/data";
import { can, requireUser } from "@/server/auth/session";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Appointments" };

const TABS: { key: AppointmentTab; label: string; empty: string }[] = [
  { key: "upcoming", label: "Upcoming", empty: "No upcoming appointments." },
  { key: "requests", label: "Requests", empty: "No open requests." },
  { key: "past", label: "Past", empty: "No past appointments yet." },
  { key: "cancelled", label: "Cancelled", empty: "No cancellations." },
];

export default async function AppointmentsPage({ searchParams }: PageProps<"/admin/appointments">) {
  const user = await requireUser();
  const sp = await searchParams;
  const tab = (TABS.find((t) => t.key === sp.tab)?.key ?? "upcoming") as AppointmentTab;
  const q = typeof sp.q === "string" ? sp.q : "";
  const onlyMine = !can(user, "appointments.manage_all") && user.staffId ? user.staffId : undefined;
  const [rows, catalog] = await Promise.all([listAppointments({ tab, q, staffId: onlyMine }), getCatalog()]);

  return (
    <>
      <PageHeader title="Appointments" subtitle={onlyMine ? "Your appointments" : "All appointments in the salon"} />
      <div className="flex flex-col gap-3 px-4 pb-5 sm:flex-row sm:items-center sm:px-8">
        <nav className="rail sm:mx-0 sm:px-0 flex gap-2" aria-label="Filter">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`/admin/appointments?tab=${t.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={cn("btn h-10 px-4 text-sm", tab === t.key ? "btn-primary" : "btn-ghost")}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <form className="sm:ml-auto">
          <input type="hidden" name="tab" value={tab} />
          <input name="q" defaultValue={q} placeholder="Name, phone, reference" className="input h-10 min-h-0 sm:w-72" />
        </form>
      </div>
      <AppointmentList rows={rows} catalog={catalog} empty={TABS.find((t) => t.key === tab)!.empty} />
    </>
  );
}
