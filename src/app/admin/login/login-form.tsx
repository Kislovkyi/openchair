"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { signIn } from "../actions/auth";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, { error: null });
  return (
    <form action={action} className="mt-6 flex flex-col gap-4">
      <label className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Email</span>
        <input name="email" type="email" autoComplete="username" autoCapitalize="none" required className="input" />
      </label>
      <label className="flex flex-col gap-2">
        <span className="flex items-baseline justify-between text-sm font-semibold">
          Password
          <Link href="/admin/forgot-password" className="text-xs font-normal text-accent-strong underline-offset-4 hover:underline">
            Forgot?
          </Link>
        </span>
        <input name="password" type="password" autoComplete="current-password" required className="input" />
      </label>
      {state.error && <p className="text-sm text-danger" role="alert">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn btn-primary mt-2 h-12">
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Sign in
      </button>
    </form>
  );
}

export function ResetNotice() {
  if (useSearchParams().get("reset") !== "1") return null;
  return (
    <p role="status" className="mt-5 rounded-xl bg-success/10 px-4 py-3 text-sm text-success">
      New password saved. Sign in with it now.
    </p>
  );
}
