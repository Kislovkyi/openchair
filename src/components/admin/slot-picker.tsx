"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSalonTimeZone } from "@/components/salon-time";
import { cn } from "@/components/ui/cn";
import { localTimeOf } from "@/lib/time/local";

/** Free start times of one staff member on one day (staff view: no lead time, hidden staff included). */
export function SlotPicker({
  date,
  serviceIds,
  staffId,
  excludeId,
  selected,
  onSelect,
}: {
  date: string;
  serviceIds: string[];
  staffId: string;
  excludeId?: string;
  selected: string | null;
  onSelect: (iso: string) => void;
}) {
  const timeZone = useSalonTimeZone();
  const [slots, setSlots] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!date || !staffId || serviceIds.length === 0) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refetch on input change
    setSlots(null);
    setError(null);
    const params = new URLSearchParams({ services: serviceIds.join(","), staff: staffId, date });
    if (excludeId) params.set("exclude", excludeId);
    fetch(`/api/admin/availability?${params}`, { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!alive) return;
        if (!r.ok) return setError(json.error === "staff_unavailable" ? "This person does not offer the service." : "Times could not be loaded.");
        setSlots((json.slots as { start: string }[]).map((s) => s.start));
      })
      .catch(() => alive && setError("Times could not be loaded."));
    return () => {
      alive = false;
    };
  }, [date, staffId, serviceIds, excludeId]);

  if (serviceIds.length === 0) return <p className="text-sm text-fg-faint">Choose a service first.</p>;
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!slots)
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <Loader2 className="size-4 animate-spin" /> Free times …
      </p>
    );
  if (!slots.length) return <p className="text-sm text-fg-muted">This person has nothing free on this day.</p>;
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
      {slots.map((iso) => (
        <button
          key={iso}
          type="button"
          onClick={() => onSelect(iso)}
          aria-pressed={iso === selected}
          className={cn(
            "h-10 rounded-lg border text-sm font-semibold tabular-nums",
            iso === selected ? "border-accent bg-accent text-on-accent" : "border-fg/10 bg-fg/[0.03] hover:border-accent/60",
          )}
        >
          {localTimeOf(new Date(iso), timeZone)}
        </button>
      ))}
    </div>
  );
}
