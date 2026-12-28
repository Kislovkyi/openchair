import { desc } from "drizzle-orm";
import { OutboxList } from "@/components/admin/outbox-list";
import { PageHeader } from "@/components/admin/ui";
import { getSettings } from "@/server/admin/data";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "E-Mails" };

export default async function OutboxPage() {
  await requireUser("audit.view");
  const rows = await db.select().from(s.emailOutbox).orderBy(desc(s.emailOutbox.createdAt)).limit(150);
  const { timezone } = await getSettings();
  const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short", timeZone: timezone });
  return (
    <>
      <PageHeader title="E-Mails" subtitle="Every message the system sent. Open one to preview it." />
      <OutboxList rows={rows.map((r) => ({ id: r.id, to: r.toEmail, template: r.template, status: r.status, at: fmt.format(r.sentAt ?? r.createdAt), error: r.lastError }))} />
    </>
  );
}
