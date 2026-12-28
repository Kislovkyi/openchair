"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { getBookingDictionary } from "@/lib/i18n/booking";
import type { Locale } from "@/lib/i18n/locales";
import { useSalonTimeZone } from "@/components/salon-time";
import { addDays, isoWeekday, localDateOf, localTimeOf } from "@/lib/time/local";

const WINDOW_DAYS = 14;
const HORIZON_DAYS = 56;

type Day = { date: string; slots: string[] };

/** Date strip + grouped time slots, fed by /api/availability. */
export function TimePicker({
  locale,
  serviceIds,
  staffId,
  excludeAppointmentId,
  selected,
  onSelect,
  reloadKey = 0,
}: {
  locale: Locale;
  serviceIds: string[];
  staffId: string | null;
  excludeAppointmentId?: string;
  selected: string | null;
  onSelect: (iso: string) => void;
  reloadKey?: number;
}) {
  const t = getBookingDictionary(locale);
  const tz = useSalonTimeZone();
  const today = useMemo(() => localDateOf(new Date(), tz), [tz]);
  const [windowStart, setWindowStart] = useState(today);
  const [days, setDays] = useState<Day[] | null>(null);
  const [activeDay, setActiveDay] = useState<string | null>(selected ? localDateOf(new Date(selected), tz) : null);
  const [error, setError] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (from: string) => {
      setDays(null);
      setError(false);
      const params = new URLSearchParams({ services: serviceIds.join(","), from, to: addDays(from, WINDOW_DAYS - 1) });
      if (staffId) params.set("staff", staffId);
      if (excludeAppointmentId) params.set("exclude", excludeAppointmentId);
      const res = await fetch(`/api/availability?${params}`, { cache: "no-store" });
      if (!res.ok) return setError(true);
      const json = (await res.json()) as { days: Day[] };
      setDays(json.days);
      setActiveDay((current) => {
        if (current && json.days.some((d) => d.date === current && d.slots.length)) return current;
        return json.days.find((d) => d.slots.length)?.date ?? json.days[0]?.date ?? null;
      });
    },
    [serviceIds, staffId, excludeAppointmentId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching availability on input change
    void load(windowStart);
  }, [load, windowStart, reloadKey]);

  useEffect(() => {
    stripRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [activeDay, days]);

  const weekdays = locale === "de" ? ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const months = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { month: "short", timeZone: "UTC" });
  const day = days?.find((d) => d.date === activeDay);
  const groups = [
    { label: t.time.morning, slots: day?.slots.filter((s) => localTimeOf(new Date(s), tz) < "12:00") ?? [] },
    { label: t.time.afternoon, slots: day?.slots.filter((s) => localTimeOf(new Date(s), tz) >= "12:00" && localTimeOf(new Date(s), tz) < "17:00") ?? [] },
    { label: t.time.evening, slots: day?.slots.filter((s) => localTimeOf(new Date(s), tz) >= "17:00") ?? [] },
  ].filter((g) => g.slots.length);

  const canPrev = windowStart > today;
  const canNext = addDays(windowStart, WINDOW_DAYS) <= addDays(today, HORIZON_DAYS);

  return (
    <div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setWindowStart(addDays(windowStart, -WINDOW_DAYS))}
          disabled={!canPrev}
          className="btn btn-ghost hidden size-11 shrink-0 px-0 disabled:opacity-30 sm:inline-flex"
          aria-label={t.back}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <div ref={stripRef} className="rail min-w-0 flex-1 gap-2 sm:mx-0 sm:px-0" role="listbox" aria-label={t.time.title}>
          {(days ?? Array.from({ length: WINDOW_DAYS }, (_, i) => ({ date: addDays(windowStart, i), slots: [] as string[] }))).map((d) => {
            const [y, m, dd] = d.date.split("-").map(Number);
            const free = d.slots.length > 0;
            const active = d.date === activeDay;
            return (
              <button
                key={d.date}
                type="button"
                disabled={!days || !free}
                aria-pressed={active}
                onClick={() => setActiveDay(d.date)}
                className={cn(
                  "flex w-16 flex-col items-center gap-0.5 rounded-2xl border py-3 transition-colors",
                  active ? "border-accent bg-accent text-on-accent" : "border-line bg-panel",
                  !days && "animate-pulse",
                  days && !free && "opacity-35",
                  days && free && !active && "hover:border-accent/60",
                )}
              >
                <span className={cn("text-[0.7rem] font-semibold", active ? "text-on-accent/75" : "text-fg-faint")}>
                  {weekdays[isoWeekday(d.date) - 1]}
                </span>
                <span className="font-display text-2xl leading-none">{dd}</span>
                <span className={cn("text-[0.7rem]", active ? "text-on-accent/75" : "text-fg-faint")}>{months.format(new Date(Date.UTC(y, m - 1, dd)))}</span>
              </button>
            );
          })}
          {canNext && (
            <button
              type="button"
              onClick={() => setWindowStart(addDays(windowStart, WINDOW_DAYS))}
              className="flex w-16 flex-col items-center justify-center rounded-2xl border border-dashed border-fg/15 text-fg-muted hover:border-accent/60 sm:hidden"
              aria-label={t.next}
            >
              <ChevronRight className="size-5" aria-hidden />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setWindowStart(addDays(windowStart, WINDOW_DAYS))}
          disabled={!canNext}
          className="btn btn-ghost hidden size-11 shrink-0 px-0 disabled:opacity-30 sm:inline-flex"
          aria-label={t.next}
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      <div className="mt-8 min-h-48" aria-live="polite">
        {error && <p className="text-danger">{t.errors.generic}</p>}
        {!days && !error && <p className="text-fg-muted">{t.time.loading}</p>}
        {days && !groups.length && <p className="text-fg-muted">{t.time.none}</p>}
        <div className="flex flex-col gap-7">
          {groups.map((g) => (
            <div key={g.label}>
              <p className="mb-3 text-sm font-semibold">{g.label}</p>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {g.slots.map((iso) => {
                  const active = iso === selected;
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => onSelect(iso)}
                      aria-pressed={active}
                      className={cn(
                        "h-12 rounded-xl border text-[0.95rem] font-semibold tabular-nums transition-colors",
                        active ? "border-accent bg-accent text-on-accent" : "border-line bg-panel hover:border-accent hover:text-accent-strong",
                      )}
                    >
                      {localTimeOf(new Date(iso), tz)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
