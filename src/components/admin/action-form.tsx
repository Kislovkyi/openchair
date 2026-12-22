"use client";

import { Loader2 } from "lucide-react";
import { useActionState } from "react";
import { cn } from "@/components/ui/cn";

export type FormState = { ok: boolean; message: string | null };

/** <form> bound to a server action with pending state and inline result message. */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  className,
  danger,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel?: string;
  className?: string;
  danger?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: true, message: null });
  return (
    <form action={formAction} className={cn("flex flex-col gap-4", className)}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={cn("btn h-11", danger ? "bg-danger font-semibold text-on-accent" : "btn-primary")}>
          {pending && <Loader2 className="size-4 animate-spin" />} {submitLabel}
        </button>
        {state.message && (
          <span role="status" className={cn("text-sm", state.ok ? "text-success" : "text-danger")}>
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}
