import Link from "next/link";
import { PageHeader } from "@/components/admin/ui";
import { counted, formatPhoneDisplay } from "@/lib/format";
import { listClients } from "@/server/admin/data";
import { requireUser } from "@/server/auth/session";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: PageProps<"/admin/clients">) {
  await requireUser("clients.view_contact");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const rows = await listClients(q);
  return (
    <>
      <PageHeader
        title="Clients"
        subtitle={`${rows.length}${rows.length === 150 ? "+" : ""} ${rows.length === 1 ? "Client" : "Clients"}`}
        actions={
          <form>
            <input name="q" defaultValue={q} placeholder="Name, phone, email" className="input h-10 min-h-0 sm:w-72" />
          </form>
        }
      />
      <ul className="mx-4 mb-10 divide-y divide-fg/[0.06] overflow-hidden rounded-2xl border border-fg/[0.07] bg-panel sm:mx-8">
        {rows.map(({ client: c, visits, noShows, upcoming }) => (
          <li key={c.id}>
            <Link href={`/admin/clients/${c.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-fg/[0.03]">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-accent/30 font-display text-lg text-accent-strong italic">
                {c.firstName.charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {[c.firstName, c.lastName].filter(Boolean).join(" ")}
                  {c.isBlocked && <span className="ml-2 text-xs text-danger">blocked</span>}
                  {c.requiresApproval && !c.isBlocked && <span className="ml-2 text-xs text-accent-strong">needs approval</span>}
                </span>
                <span className="block truncate text-xs text-fg-muted">{[c.phone && formatPhoneDisplay(c.phone), c.email].filter(Boolean).join(" · ") || "—"}</span>
              </span>
              <span className="hidden shrink-0 text-right text-xs text-fg-muted sm:block">
                {counted(visits, "visit")}{noShows ? ` · ${counted(noShows, "no-show")}` : ""}
                {upcoming ? <span className="block text-accent-strong">{upcoming} planned</span> : null}
              </span>
            </Link>
          </li>
        ))}
        {!rows.length && <li className="px-4 py-10 text-center text-fg-muted">No clients found.</li>}
      </ul>
    </>
  );
}
