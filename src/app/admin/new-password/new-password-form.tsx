"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { resetPassword } from "../actions/auth";

export function NewPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token");
  const [state, action, pending] = useActionState(resetPassword, { error: null });

  if (!token || params.get("error")) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          The link has expired or was already used.
        </p>
        <Link href="/admin/forgot-password" className="btn btn-primary h-12">Request a new link</Link>
      </div>
    );
  }
  return (
    <form action={action} className="mt-6 flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="username" autoComplete="username" />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-semibold">New password</span>
        <input name="password" type="password" autoComplete="new-password" minLength={10} required className="input" />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Repeat it</span>
        <input name="repeat" type="password" autoComplete="new-password" minLength={10} required className="input" />
      </label>
      {state.error && <p className="text-sm text-danger" role="alert">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn btn-primary mt-2 h-12">
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Save
      </button>
    </form>
  );
}
