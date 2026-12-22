"use client";

import { Loader2 } from "lucide-react";
import { useActionState } from "react";
import { changePassword } from "@/app/admin/actions/auth";
import { Field, Notice } from "@/components/admin/ui";

export function ChangePasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(changePassword, { error: null });
  return (
    <form action={action} className="mt-5 flex flex-col gap-4">
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <Field label="Current password">
        <input name="current" type="password" autoComplete="current-password" required className="input" />
      </Field>
      <Field label="New password" hint="At least 10 characters.">
        <input name="password" type="password" autoComplete="new-password" minLength={10} required className="input" />
      </Field>
      <Field label="Repeat the new password">
        <input name="repeat" type="password" autoComplete="new-password" minLength={10} required className="input" />
      </Field>
      {state.error && <Notice kind="error">{state.error}</Notice>}
      {state.ok && <Notice kind="ok">Saved. The new password is active now.</Notice>}
      <button type="submit" disabled={pending} className="btn btn-primary h-12 self-start px-6">
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Save password
      </button>
    </form>
  );
}
