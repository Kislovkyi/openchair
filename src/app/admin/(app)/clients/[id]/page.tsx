import { Download } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { anonymizeClient, saveClient } from "@/app/admin/actions/clients";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, StatusBadge } from "@/components/admin/ui";
import { counted, formatPhoneDisplay } from "@/lib/format";
import { formatWhen } from "@/lib/time/format-when";
import { getClientDetail, getSettings } from "@/server/admin/data";
import { can, requireUser } from "@/server/auth/session";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Client" };

export default async function ClientPage({ params }: PageProps<"/admin/clients/[id]">) {
  const user = await requireUser("clients.view_contact");
  const { id } = await params;
  const [data, { timezone }] = await Promise.all([getClientDetail(id), getSettings()]);
  if (!data) notFound();
  const { client: c, history } = data;
  const editable = can(user, "clients.manage");

  return (
    <>
      <PageHeader
        title={[c.firstName, c.lastName].filter(Boolean).join(" ")}
        subtitle={
          <>
            Client since {new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: timezone }).format(c.createdAt)} ·{" "}
            {counted(history.filter((h) => h.status === "completed").length, "visit")}, {counted(history.filter((h) => h.status === "no_show").length, "no-show")}
          </>
        }
        actions={<Link href="/admin/clients" className="btn btn-ghost h-10 text-sm">All clients</Link>}
      />
      <div className="grid gap-8 px-4 pb-12 sm:px-8 lg:grid-cols-2">
        <section className="card p-5 sm:p-6">
          <h2 className="font-display text-xl">Profile</h2>
          {editable ? (
            <ActionForm action={saveClient} className="mt-5">
              <input type="hidden" name="id" value={c.id} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="First name"><input name="firstName" defaultValue={c.firstName} className="input" required /></Field>
                <Field label="Last name"><input name="lastName" defaultValue={c.lastName ?? ""} className="input" /></Field>
                <Field label="Phone"><input name="phone" type="tel" defaultValue={c.phone ? formatPhoneDisplay(c.phone) : ""} className="input" /></Field>
                <Field label="Email"><input name="email" type="email" defaultValue={c.email ?? ""} className="input" /></Field>
              </div>
              <Field label="Notes" hint="Preferences, clipper guards, colour formula …">
                <textarea name="notes" rows={4} defaultValue={c.notes ?? ""} className="input h-auto py-2.5" />
              </Field>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" name="requiresApproval" defaultChecked={c.requiresApproval} className="checkbox" />
                <span>Online bookings need approval first</span>
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" name="isBlocked" defaultChecked={c.isBlocked} className="checkbox" />
                <span>Block online booking</span>
              </label>
              <Field label="Reason for the block (internal)"><input name="blockedReason" defaultValue={c.blockedReason ?? ""} className="input" /></Field>
            </ActionForm>
          ) : (
            <p className="mt-4 text-sm text-fg-muted">{[c.phone && formatPhoneDisplay(c.phone), c.email].filter(Boolean).join(" · ")}</p>
          )}
        </section>

        <section>
          <h2 className="font-display text-xl">Appointments</h2>
          <ul className="mt-4 divide-y divide-fg/[0.06] overflow-hidden rounded-2xl border border-fg/[0.07] bg-panel">
            {history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block">{formatWhen(h.startsAt, "en", timezone)}</span>
                  <span className="block truncate text-xs text-fg-muted">{h.services.join(" + ")} · {h.staffName}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <StatusBadge status={h.status} />
                  {h.isLateCancellation && <span className="text-[0.65rem] text-danger">short notice</span>}
                </span>
              </li>
            ))}
            {!history.length && <li className="px-4 py-6 text-center text-fg-muted">No appointments yet.</li>}
          </ul>

          {can(user, "clients.privacy") && (
            <div className="card mt-8 p-5">
              <h3 className="font-display text-lg">Privacy (GDPR)</h3>
              <p className="mt-1 text-sm text-fg-muted">Access (Art. 15) or erasure (Art. 17) at the client’s request.</p>
              <a href={`/api/admin/clients/${c.id}/export`} className="btn btn-ghost mt-4 h-10 text-sm">
                <Download className="size-4" /> Export data (JSON)
              </a>
              <ActionForm action={anonymizeClient} submitLabel="Anonymise client" danger className="mt-6">
                <input type="hidden" name="id" value={c.id} />
                <Field label="Type DELETE to confirm" hint="Name and contact details are removed. Appointments stay without a name, for the books.">
                  <input name="confirm" className="input" autoComplete="off" />
                </Field>
              </ActionForm>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
