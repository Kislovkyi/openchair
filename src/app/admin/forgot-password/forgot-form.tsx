"use client";

import { Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { requestReset } from "../actions/auth";

export function ForgotForm() {
  const [state, action, pending] = useActionState(requestReset, { error: null });
  if (state.ok) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <p role="status" className="flex gap-3 rounded-xl bg-success/10 px-4 py-3 text-sm text-success">
          <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          If the address belongs to an account, the email is on its way. Check the spam folder too.
        </p>
        <Link href="/admin/login" className="btn btn-ghost h-12">Back to sign-in</Link>
      </div>
    );
  }
  return (
    <form action={action} className="mt-6 flex flex-col gap-4">
      <label className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Email</span>
        <input name="email" type="email" autoComplete="username" autoCapitalize="none" required className="input" />
      </label>
      {state.error && <p className="text-sm text-danger" role="alert">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn btn-primary mt-2 h-12">
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Send link
      </button>
      <Link href="/admin/login" className="text-center text-sm text-fg-muted underline-offset-4 hover:underline">Back to sign-in</Link>
    </form>
  );
}
