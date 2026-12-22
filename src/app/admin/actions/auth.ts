"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/server/auth";

export async function signIn(_prev: { error: string | null }, formData: FormData): Promise<{ error: string | null }> {
  const parsed = z.object({ email: z.email(), password: z.string().min(1) }).safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "Enter your email and password." };
  try {
    await auth.api.signInEmail({ body: parsed.data, headers: await headers() });
  } catch {
    return { error: "Wrong email or password." };
  }
  redirect("/admin");
}

type FormState = { error: string | null; ok?: boolean };

/** Always answers the same way, so nobody can probe which addresses have a login. */
export async function requestReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = z.email().safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!email.success) return { error: "Enter a valid email address." };
  try {
    await auth.api.requestPasswordReset({ body: { email: email.data, redirectTo: "/admin/new-password" }, headers: await headers() });
  } catch {
    // unknown address or rate limit: same answer
  }
  return { error: null, ok: true };
}

const newPassword = z
  .object({ password: z.string().min(10, "At least 10 characters."), repeat: z.string() })
  .refine((d) => d.password === d.repeat, { message: "The two passwords do not match.", path: ["repeat"] });

export async function resetPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newPassword.safeParse({ password: formData.get("password"), repeat: formData.get("repeat") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const token = String(formData.get("token") ?? "");
  try {
    await auth.api.resetPassword({ body: { newPassword: parsed.data.password, token }, headers: await headers() });
  } catch {
    return { error: "The link has expired or was already used. Please request a new one." };
  }
  redirect("/admin/login?reset=1");
}

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newPassword.safeParse({ password: formData.get("password"), repeat: formData.get("repeat") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    await auth.api.changePassword({
      body: { currentPassword: String(formData.get("current") ?? ""), newPassword: parsed.data.password, revokeOtherSessions: true },
      headers: await headers(),
    });
  } catch {
    return { error: "The current password is wrong." };
  }
  return { error: null, ok: true };
}

export async function signOut() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/admin/login");
}
