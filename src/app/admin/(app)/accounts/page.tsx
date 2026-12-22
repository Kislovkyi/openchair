import { asc, isNull } from "drizzle-orm";
import { createStaffUser, updateStaffUser } from "@/app/admin/actions/system";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader } from "@/components/admin/ui";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Accounts" };
const ROLE = { owner: "Owner: everything", manager: "Front desk: appointments, clients, team", staff: "Team member: own calendar" };

export default async function UsersPage() {
  const me = await requireUser("staff.manage");
  const [users, staff] = await Promise.all([
    db.select().from(s.users).orderBy(asc(s.users.createdAt)),
    db.select().from(s.staff).where(isNull(s.staff.archivedAt)).orderBy(asc(s.staff.sortOrder)),
  ]);
  return (
    <>
      <PageHeader title="Accounts" subtitle="Who can sign in here, and what they get to see." />
      <div className="grid gap-6 px-4 pb-12 sm:px-8 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          {users.map((u) => {
            const linked = staff.find((m) => m.userId === u.id);
            return (
              <details key={u.id} className="card group p-5">
                <summary className="flex cursor-pointer list-none items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      {u.name} {u.id === me.id && <span className="text-xs text-accent-strong">(you)</span>}
                    </span>
                    <span className="block truncate text-xs text-fg-muted">
                      {u.email} · {ROLE[(u.role ?? "staff") as keyof typeof ROLE]?.split(" – ")[0]}
                      {linked ? ` · ${linked.displayName}` : ""}
                      {u.banned && <span className="text-danger"> (blocked)</span>}
                    </span>
                  </span>
                  <span className="text-xs text-accent-strong group-open:hidden">Edit</span>
                </summary>
                <ActionForm action={updateStaffUser} className="mt-5">
                  <input type="hidden" name="id" value={u.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Role">
                      <select name="role" defaultValue={u.role ?? "staff"} className="input">
                        {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </Field>
                    <Field label="Calendar column">
                      <select name="staffId" defaultValue={linked?.id ?? ""} className="input">
                        <option value="">Nobody</option>
                        {staff.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
                      </select>
                    </Field>
                    <Field label="New password (optional)" className="sm:col-span-2"><input name="password" type="password" autoComplete="new-password" className="input" /></Field>
                  </div>
                  <label className="flex items-center gap-3 text-sm">
                    <input type="checkbox" name="banned" defaultChecked={Boolean(u.banned)} className="checkbox" /> Block this account (signs out immediately)
                  </label>
                </ActionForm>
              </details>
            );
          })}
        </div>
        <section className="card h-fit p-5 sm:p-6">
          <h2 className="font-display text-xl">New account</h2>
          <ActionForm action={createStaffUser} submitLabel="Create account" className="mt-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name"><input name="name" required className="input" /></Field>
              <Field label="Email"><input name="email" type="email" required className="input" /></Field>
              <Field label="Role">
                <select name="role" defaultValue="staff" className="input">
                  {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="Calendar column">
                <select name="staffId" className="input">
                  <option value="">Nobody</option>
                  {staff.filter((m) => !m.userId).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
                </select>
              </Field>
              <Field label="First password" hint="At least 10 characters. Ask them to change it after the first sign-in." className="sm:col-span-2"><input name="password" type="text" autoComplete="off" required className="input" /></Field>
            </div>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
