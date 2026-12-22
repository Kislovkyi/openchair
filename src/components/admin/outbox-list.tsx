"use client";

import { RotateCw } from "lucide-react";
import { useState, useTransition } from "react";
import { previewEmail, retryEmail } from "@/app/admin/actions/system";
import { cn } from "@/components/ui/cn";
import { Sheet } from "./ui";

export type OutboxRow = { id: string; to: string; template: string; status: string; at: string; error: string | null };

const TEMPLATE: Record<string, string> = {
  booking_confirmed: "Confirmation",
  booking_requested: "Request received",
  booking_rescheduled: "Moved",
  booking_cancelled_by_client: "Cancelled by client",
  booking_cancelled_by_salon: "Cancelled by salon",
  booking_reminder: "Reminder",
  staff_new_booking: "Note to the salon",
};
const STATUS: Record<string, string> = { pending: "waiting", sending: "sending", sent: "sent", failed: "failed", cancelled: "cancelled" };

export function OutboxList({ rows }: { rows: OutboxRow[] }) {
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <ul className="mx-4 mb-10 divide-y divide-fg/[0.06] overflow-hidden rounded-2xl border border-fg/[0.07] bg-panel sm:mx-8">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <button type="button" onClick={() => startTransition(async () => setPreview(await previewEmail(r.id)))} className="min-w-0 flex-1 text-left">
              <span className="block truncate font-medium">{TEMPLATE[r.template] ?? r.template}</span>
              <span className="block truncate text-xs text-fg-muted">
                {r.to} · {r.at}
              </span>
              {r.error && <span className="block truncate text-xs text-danger">{r.error}</span>}
            </button>
            <span className={cn("shrink-0 text-xs", r.status === "sent" ? "text-success" : r.status === "failed" ? "text-danger" : "text-accent-strong")}>{STATUS[r.status] ?? r.status}</span>
            {r.status === "failed" && (
              <button type="button" disabled={pending} onClick={() => startTransition(() => retryEmail(r.id))} className="btn btn-ghost size-8 px-0" aria-label="Send again">
                <RotateCw className="size-3.5" />
              </button>
            )}
          </li>
        ))}
        {!rows.length && <li className="px-4 py-10 text-center text-fg-muted">No emails yet.</li>}
      </ul>
      <Sheet open={preview !== null} onClose={() => setPreview(null)} title={preview?.subject ?? ""} wide>
        {preview && <iframe title="Preview" srcDoc={preview.html} sandbox="" className="h-[calc(92dvh-8rem)] w-full rounded-xl bg-white lg:h-[calc(100dvh-8rem)]" />}
      </Sheet>
    </>
  );
}
