"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/admin/action-form";
import { audit } from "@/server/audit";
import { auth } from "@/server/auth";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { loadSalonInfo } from "@/server/email/outbox";
import { renderEmail, type EmailPayload } from "@/server/email/templates";

export async function previewEmail(id: string) {
  await requireUser("audit.view");
  const [row] = await db.select().from(s.emailOutbox).where(eq(s.emailOutbox.id, z.uuid().parse(id)));
  if (!row) return null;
  const mail = renderEmail(row.payload as unknown as EmailPayload, row.locale === "de" ? "de" : "en", await loadSalonInfo(db));
  return { subject: mail.subject, html: mail.html };
}

export async function retryEmail(id: string) {
  await requireUser("audit.view");
  await db.update(s.emailOutbox).set({ status: "pending", sendAfter: new Date(), lastError: null }).where(eq(s.emailOutbox.id, z.uuid().parse(id)));
  revalidatePath("/admin/outbox");
}

const newUser = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.email(),
  role: z.enum(["owner", "manager", "staff"]),
  password: z.string().min(10, "Password: at least 10 characters"),
  staffId: z.union([z.uuid(), z.literal("")]),
});

export async function createStaffUser(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("staff.manage");
  const parsed = newUser.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Please check your input." };
  const d = parsed.data;
  try {
    const created = await auth.api.createUser({
      body: { email: d.email.toLowerCase(), password: d.password, name: d.name, role: d.role },
      headers: await headers(),
    });
    await db.insert(s.userProfiles).values({ userId: created.user.id }).onConflictDoNothing();
    if (d.staffId) await db.update(s.staff).set({ userId: created.user.id }).where(eq(s.staff.id, d.staffId));
    await audit(db, { type: "user", userId: user.id }, "user.created", { type: "user", id: created.user.id }, { after: { email: d.email, role: d.role } });
  } catch (error) {
    return { ok: false, message: error instanceof Error && /exist/i.test(error.message) ? "This email already has an account." : "The account could not be created." };
  }
  revalidatePath("/admin/accounts");
  return { ok: true, message: "Account created. Hand over the login details in person." };
}

export async function updateStaffUser(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("staff.manage");
  const id = String(form.get("id"));
  const role = z.enum(["owner", "manager", "staff"]).parse(form.get("role"));
  const password = String(form.get("password") ?? "");
  const banned = form.get("banned") === "on";
  const staffId = String(form.get("staffId") ?? "");
  if (id === user.id && (role !== "owner" || banned)) return { ok: false, message: "You cannot downgrade or block yourself." };
  const h = await headers();
  try {
    await auth.api.setRole({ body: { userId: id, role }, headers: h });
    if (password) {
      if (password.length < 10) return { ok: false, message: "Password: at least 10 characters." };
      await auth.api.setUserPassword({ body: { userId: id, newPassword: password }, headers: h });
    }
    if (banned) await auth.api.banUser({ body: { userId: id, banReason: "Account blocked" }, headers: h });
    else await auth.api.unbanUser({ body: { userId: id }, headers: h });
    await db.update(s.staff).set({ userId: null }).where(eq(s.staff.userId, id));
    if (staffId) await db.update(s.staff).set({ userId: id }).where(eq(s.staff.id, staffId));
    await audit(db, { type: "user", userId: user.id }, "user.updated", { type: "user", id }, { after: { role, banned, passwordChanged: Boolean(password) } });
  } catch {
    return { ok: false, message: "That change is not possible." };
  }
  revalidatePath("/admin/accounts");
  return { ok: true, message: "Saved." };
}
