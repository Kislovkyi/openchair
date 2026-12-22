import { eq } from "drizzle-orm";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** GDPR Art. 15 export: everything stored about one client as JSON. */
export async function GET(_req: Request, { params }: RouteContext<"/api/admin/clients/[id]/export">) {
  const user = await getSessionUser();
  if (!user || !user.permissions.includes("clients.privacy")) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const [client] = await db.select().from(s.clients).where(eq(s.clients.id, id));
  if (!client) return new Response("Not found", { status: 404 });
  const appointments = await db.select().from(s.appointments).where(eq(s.appointments.clientId, id));
  const emails = await db
    .select({ to: s.emailOutbox.toEmail, template: s.emailOutbox.template, status: s.emailOutbox.status, sentAt: s.emailOutbox.sentAt })
    .from(s.emailOutbox)
    .where(eq(s.emailOutbox.clientId, id));
  const body = JSON.stringify({ exportedAt: new Date().toISOString(), client, appointments, emails }, null, 2);
  return new Response(body, {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="client-${id}.json"`, "Cache-Control": "no-store" },
  });
}
