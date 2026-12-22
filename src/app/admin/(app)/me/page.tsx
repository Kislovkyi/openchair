import { eq } from "drizzle-orm";
import { PhotoUpload } from "@/components/admin/photo-upload";
import { PageHeader } from "@/components/admin/ui";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { ChangePasswordForm } from "./change-password-form";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "My account" };

const ROLE = { owner: "Owner", manager: "Front desk", staff: "Team" } as const;

export default async function AccountPage() {
  const user = await requireUser();
  const [member] = user.staffId ? await db.select().from(s.staff).where(eq(s.staff.id, user.staffId)) : [];
  return (
    <>
      <PageHeader title="My account" subtitle={`${user.name} · ${user.email} · ${ROLE[user.role]}`} />
      <div className="grid gap-6 px-4 pb-12 sm:px-8 xl:grid-cols-2">
        {member && (
          <section className="card p-6 xl:col-span-2">
            <h2 className="font-display text-2xl">Your photo</h2>
            <p className="mt-1 mb-5 text-sm text-fg-muted">Clients see it while booking, so they recognise you even if they forgot your name.</p>
            <PhotoUpload staffId={member.id} name={member.displayName} color={member.color} photoUrl={member.photoUrl} />
          </section>
        )}
        <section className="card p-6">
          <h2 className="font-display text-2xl">Change password</h2>
          <p className="mt-1 text-sm text-fg-muted">You will be signed out on all other devices.</p>
          <ChangePasswordForm email={user.email} />
        </section>
        <section className="card p-6 text-sm leading-relaxed text-fg-muted">
          <h2 className="font-display text-2xl text-fg">Forgot your password?</h2>
          <p className="mt-2">
            Use “Forgot?” on the sign-in page to get a link by email. The owner can set a new password under Accounts at any time.
          </p>
        </section>
      </div>
    </>
  );
}
