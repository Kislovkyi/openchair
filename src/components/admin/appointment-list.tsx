"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSalonTimeZone } from "@/components/salon-time";
import { AppointmentSheet } from "./appointment-sheet";
import type { Catalog } from "./new-appointment";
import { StatusBadge, sourceLabel } from "./ui";

export type ListRow = {
  id: string;
  reference: string;
  startsAt: string;
  status: string;
  source: string;
  staffName: string;
  staffColor: string;
  clientName: string;
  services: string[];
  isLateCancellation: boolean;
};

/** Rows grouped by day; tapping a row opens the appointment sheet. */
export function AppointmentList({ rows, catalog, empty }: { rows: ListRow[]; catalog: Catalog; empty: string }) {
  const router = useRouter();
  const timeZone = useSalonTimeZone();
  const [openId, setOpenId] = useState<string | null>(null);
  const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone }).format(new Date(iso));
  const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));
  const groups = rows.reduce<Record<string, ListRow[]>>((acc, r) => {
    (acc[day(r.startsAt)] ??= []).push(r);
    return acc;
  }, {});

  if (!rows.length) return <p className="px-4 py-12 text-center text-fg-muted sm:px-8">{empty}</p>;
  return (
    <div className="flex flex-col gap-6 px-4 pb-10 sm:px-8">
      {Object.entries(groups).map(([label, list]) => (
        <section key={label}>
          <h2 className="mb-2 text-sm font-semibold">{label}</h2>
          <ul className="divide-y divide-fg/[0.06] overflow-hidden rounded-2xl border border-fg/[0.07] bg-panel">
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpenId(r.id)} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-fg/[0.03]">
                  <span className="w-12 shrink-0 font-semibold tabular-nums">{time(r.startsAt)}</span>
                  <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: r.staffColor }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.clientName}</span>
                    <span className="block truncate text-xs text-fg-muted">
                      {r.services.join(" + ")} · {r.staffName} · {sourceLabel(r.source)}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge status={r.status} />
                    {r.isLateCancellation && <span className="text-[0.65rem] text-danger">short notice</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <AppointmentSheet id={openId} onClose={() => setOpenId(null)} catalog={catalog} onChanged={() => router.refresh()} />
    </div>
  );
}
