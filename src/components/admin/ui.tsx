"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/components/ui/cn";
import { useScrollLock } from "@/components/ui/use-scroll-lock";

export const STATUS: Record<string, { label: string; className: string }> = {
  requested: { label: "Request", className: "border-accent/60 bg-accent/15 text-accent-strong" },
  confirmed: { label: "Confirmed", className: "border-fg/15 bg-fg/[0.06] text-fg" },
  arrived: { label: "Arrived", className: "border-sky-400/50 bg-sky-400/20 text-sky-800" },
  in_service: { label: "In progress", className: "border-violet-400/50 bg-violet-400/20 text-violet-800" },
  completed: { label: "Done", className: "border-success/40 bg-success/10 text-success" },
  no_show: { label: "No-show", className: "border-danger/50 bg-danger/10 text-danger" },
  cancelled: { label: "Cancelled", className: "border-danger/40 bg-danger/10 text-danger" },
};

export const SOURCE = {
  online: "Online",
  phone: "Phone",
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  walk_in: "Walk-in",
  in_salon: "Walk-in",
  other: "Other",
} as const;
export type StaffSource = Exclude<keyof typeof SOURCE, "online">;
export const sourceLabel = (s: string) => (SOURCE as Record<string, string>)[s] ?? s;

export const CANCEL_REASON = {
  client_request: "Client cancelled",
  staff_absence: "Team member unavailable",
  salon_closure: "Salon closed",
  salon_other: "Salon, other reason",
  duplicate: "Duplicate booking",
  other: "Other",
} as const;
export type CancelReasonKey = keyof typeof CANCEL_REASON;

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const meta = STATUS[status] ?? { label: status, className: "" };
  return <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold", meta.className, className)}>{meta.label}</span>;
}

/**
 * Panel for details and forms: slides in from the right on desktop, comes up
 * from the bottom on phones. Native <dialog> (top layer, Esc, focus trap).
 */
export function Sheet({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useScrollLock(open);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cn(
        "sheet m-0 max-h-none print:hidden max-w-none bg-transparent p-0 text-fg backdrop:bg-scrim/45 backdrop:backdrop-blur-sm",
        "fixed inset-x-0 top-auto bottom-0 h-[92dvh] w-full lg:inset-y-0 lg:right-0 lg:left-auto lg:h-dvh",
        wide ? "lg:w-[40rem]" : "lg:w-[30rem]",
      )}
    >
      {open && (
        <div className="flex h-full flex-col rounded-t-3xl border-t border-fg/10 bg-panel lg:rounded-none lg:border-t-0 lg:border-l">
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-fg/[0.07] px-5 py-4">
            <div className="min-w-0 flex-1">{typeof title === "string" ? <h2 className="font-display text-2xl">{title}</h2> : title}</div>
            <button type="button" onClick={onClose} autoFocus className="btn btn-ghost size-10 shrink-0 px-0" aria-label="Close">
              <X className="size-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <div className="shrink-0 border-t border-fg/[0.07] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function Field({ label, hint, error, className, children }: { label: string; hint?: string; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-sm font-semibold text-fg">{label}</span>
      {children}
      {error ? <span className="text-sm text-danger">{error}</span> : hint ? <span className="text-xs text-fg-faint">{hint}</span> : null}
    </label>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 px-4 pt-6 pb-4 sm:px-8 sm:pt-8">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-fg-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "error" | "ok"; children: React.ReactNode }) {
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      className={cn(
        "rounded-xl px-4 py-3 text-sm",
        kind === "error" && "bg-danger/10 text-danger",
        kind === "ok" && "bg-success/10 text-success",
        kind === "info" && "bg-accent/10 text-accent-strong",
      )}
    >
      {children}
    </p>
  );
}
