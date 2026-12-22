"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/admin/action-form";
import { normalizePhone } from "@/lib/phone";
import { audit } from "@/server/audit";
import { anonymizeClientRecord } from "@/server/clients";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

const profile = z.object({
  id: z.uuid(),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60),
  email: z.union([z.email(), z.literal("")]),
  phone: z.string().trim().max(30),
  notes: z.string().max(2000),
  requiresApproval: z.boolean(),
  isBlocked: z.boolean(),
  blockedReason: z.string().max(300),
});

export async function saveClient(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("clients.manage");
  const parsed = profile.safeParse({
    id: form.get("id"),
    firstName: form.get("firstName"),
    lastName: form.get("lastName") ?? "",
    email: String(form.get("email") ?? "").trim().toLowerCase(),
    phone: form.get("phone") ?? "",
    notes: form.get("notes") ?? "",
    requiresApproval: form.get("requiresApproval") === "on",
    isBlocked: form.get("isBlocked") === "on",
    blockedReason: form.get("blockedReason") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Please check the first name and email." };
  const d = parsed.data;
  const phone = d.phone ? normalizePhone(d.phone) : null;
  if (d.phone && !phone) return { ok: false, message: "The phone number is invalid." };
  try {
    await db
      .update(s.clients)
      .set({
        firstName: d.firstName,
        lastName: d.lastName || null,
        email: d.email || null,
        phone,
        notes: d.notes || null,
        requiresApproval: d.requiresApproval,
        isBlocked: d.isBlocked,
        blockedReason: d.isBlocked ? d.blockedReason || null : null,
      })
      .where(eq(s.clients.id, d.id));
  } catch {
    return { ok: false, message: "This email already belongs to another client." };
  }
  await audit(db, { type: "user", userId: user.id }, "client.updated", { type: "client", id: d.id });
  revalidatePath(`/admin/clients/${d.id}`);
  return { ok: true, message: "Saved." };
}

/** GDPR erasure: keeps appointments for the books, removes everything personal. */
export async function anonymizeClient(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("clients.privacy");
  const id = z.uuid().parse(form.get("id"));
  if (form.get("confirm") !== "DELETE") return { ok: false, message: "Type DELETE to confirm." };
  await db.transaction(async (tx) => {
    await anonymizeClientRecord(tx, id);
    await audit(tx, { type: "user", userId: user.id }, "client.anonymized", { type: "client", id });
  });
  redirect("/admin/clients");
}
