"use client";

import { CalendarDays, ChevronLeft, ChevronRight, Columns3, List, MessageSquareText, Plus, Printer, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cn } from "@/components/ui/cn";
import { StaffAvatar } from "@/components/ui/staff-avatar";
import { counted } from "@/lib/format";
import { addDays, isoWeekday, localDateOf, localTimeOf, timeToMinutes } from "@/lib/time/local";
import type { Board, BoardAppointment, WeekDay } from "@/server/admin/data";
import { AppointmentSheet } from "./appointment-sheet";
import { choiceFor, daysFor, rowFor, slotFor } from "./keyboard";
import { NewAppointmentSheet, type Catalog } from "./new-appointment";
import { StatusBadge } from "./ui";

/**
 * The salon's day, built the way calendar apps work on phones:
 * week strip (swipe for the next week) → who (everyone or one person) →
 * the day as a list with free gaps, or as a timeline. Days switch instantly
 * (data comes from /api/admin/board, neighbours are prefetched).
 *
 * With the keyboard the week, the people and the appointments are one tab stop
 * each, and the arrow keys move inside of them, see keyboard.ts.
 *
 * On paper it is always the timeline of whoever is chosen, on one sheet: only
 * the length of a minute changes, see `--minute`.
 */

export type CalendarView = "list" | "grid";
export type CalendarPref = { view: CalendarView | null; staff: string | null };
type Staff = Board["staff"][number];

const PX_PER_MIN = 1.6; // 96 px per hour
const PREF_COOKIE = "hc_cal";

const STATUS_STYLE: Record<string, string> = {
  requested: "outline-2 -outline-offset-2 outline-dashed outline-accent bg-panel",
  confirmed: "",
  arrived: "bg-sky-500/20",
  in_service: "bg-violet-500/20",
  completed: "opacity-75",
  no_show: "bg-danger/15 opacity-80",
};
const ABSENCE: Record<string, string> = { sick: "Ill", vacation: "Holiday", block: "Blocked" };
const ACTIVE = "bg-accent/20 text-accent-strong";

function savePref(pref: CalendarPref) {
  document.cookie = `${PREF_COOKIE}=${encodeURIComponent(JSON.stringify(pref))}; path=/admin; max-age=31536000; samesite=lax`;
}

export function DayCalendar({
  board: initialBoard,
  week: initialWeek,
  catalog,
  myStaffId,
  canManageAll,
  pref,
}: {
  board: Board;
  week: WeekDay[];
  catalog: Catalog;
  myStaffId: string | null;
  canManageAll: boolean;
  pref: CalendarPref;
}) {
  const [board, setBoard] = useState(initialBoard);
  const [week, setWeek] = useState(initialWeek);
  const [date, setDate] = useState(initialBoard.date);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ staffId: string | null; time: string | null } | null>(null);

  const saved = pref.staff && (pref.staff === "all" || initialBoard.staff.some((m) => m.id === pref.staff)) ? pref.staff : null;
  // team members start with their own day, owner and front desk with everyone
  const [staffFilter, setStaffFilter] = useState<string>(saved ?? (myStaffId && !canManageAll ? myStaffId : "all"));
  const [view, setView] = useState<CalendarView | null>(pref.view);

  const tz = board.timezone;
  const cache = useRef(new Map<string, { board: Board; week: WeekDay[] }>());
  const current = useRef(date);
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined);

  const fetchDay = useCallback(async (d: string) => {
    const res = await fetch(`/api/admin/board?d=${d}`, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { board: Board; week: WeekDay[] };
    cache.current.set(d, data);
    return data;
  }, []);

  const load = useCallback(
    async (d: string) => {
      setLoading(true);
      try {
        const data = await fetchDay(d);
        if (current.current === d) {
          setBoard(data.board);
          setWeek(data.week);
        }
      } catch {
        // offline or signed out: keep what is on screen
      } finally {
        if (current.current === d) setLoading(false);
      }
    },
    [fetchDay],
  );

  const goTo = useCallback(
    // a key that is held down passes 30 days in a second, only the last one has to be asked for
    (d: string, wait = 0) => {
      current.current = d;
      setDate(d);
      const hit = cache.current.get(d);
      if (hit) {
        setBoard(hit.board);
        setWeek(hit.week);
      }
      window.history.replaceState(null, "", `/admin?d=${d}`);
      const ask = () => {
        void load(d);
        // warm the neighbours so the next tap or swipe feels instant
        for (const n of [addDays(d, -1), addDays(d, 1)]) if (!cache.current.has(n)) fetchDay(n).catch(() => {});
      };
      clearTimeout(pending.current);
      if (wait) pending.current = setTimeout(ask, wait);
      else ask();
    },
    [fetchDay, load],
  );

  // live: re-fetch every 30 s while visible and on focus, tick the "now" line every minute
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const clock = setInterval(tick, 60_000);
    const poll = setInterval(() => document.visibilityState === "visible" && load(current.current), 30_000);
    const onFocus = () => load(current.current);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const today = now ? localDateOf(new Date(now), tz) : null;
  const minutesOf = useCallback((iso: string) => timeToMinutes(localTimeOf(new Date(iso), tz)), [tz]);

  const ordered = useMemo(() => [...board.staff].sort((a, b) => (a.id === myStaffId ? -1 : b.id === myStaffId ? 1 : 0)), [board.staff, myStaffId]);
  const columns = staffFilter === "all" ? ordered : ordered.filter((m) => m.id === staffFilter);
  const visible = new Set(columns.map((m) => m.id));
  const appointments = board.appointments.filter((a) => visible.has(a.staffId));
  const count = appointments.filter((a) => a.status !== "no_show").length;
  const single = staffFilter !== "all" ? (columns[0] ?? null) : null;
  const dayCount = (id: string) => board.appointments.filter((a) => a.staffId === id && a.status !== "no_show").length;
  // a day that is not loaded yet must never show the previous day's appointments
  const stale = board.date !== date;

  const choose = (next: Partial<CalendarPref>) => {
    const p: CalendarPref = { view, staff: staffFilter, ...next };
    if (next.staff !== undefined) setStaffFilter(next.staff ?? "all");
    if (next.view !== undefined) setView(next.view);
    savePref(p);
  };
  const who = ["all", ...ordered.map((m) => m.id)];
  const chooseByKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const next = choiceFor(e, who.indexOf(staffFilter), who.length);
    if (next === null) return;
    e.preventDefault();
    choose({ staff: who[next] });
    focusOn(e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]);
  };
  const newDraft = () => setDraft({ staffId: single?.id ?? null, time: null });

  const noon = new Date(`${date}T12:00:00Z`);
  const dayTitle = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(noon);
  const monthTitle = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(noon);

  return (
    <div className="flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] flex-col lg:h-dvh lg:min-h-0 print:block print:h-auto print:min-h-0 print:[page:day]">
      {/* ── Header: month, week strip, who ─────────────────────────── */}
      <div className="sticky top-0 z-30 border-b border-fg/[0.07] bg-page/95 pt-[env(safe-area-inset-top)] backdrop-blur-xl print:hidden">
        <div className="flex items-center gap-2 px-4 pt-3 sm:px-6">
          <label className="relative -ml-2 flex min-w-0 cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-fg/[0.04]">
            <CalendarDays className="size-4 shrink-0 text-accent" aria-hidden />
            <span className="truncate font-display text-xl capitalize">{monthTitle}</span>
            <input
              type="date"
              value={date}
              onChange={(e) => e.target.value && goTo(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
              aria-label="Choose a date"
            />
          </label>
          <div className="ml-auto flex items-center gap-2">
            {today && date !== today && (
              <button type="button" onClick={() => goTo(today)} className="btn btn-ghost h-9 min-h-0 px-3.5 text-sm">
                Today
              </button>
            )}
            <div className="flex rounded-full border border-fg/10 p-0.5" role="group" aria-label="View">
              {/* without a saved choice: list on phones, timeline on desktop */}
              <button
                type="button"
                onClick={() => choose({ view: "list" })}
                aria-label="List"
                title="List"
                className={cn("flex size-8 items-center justify-center rounded-full text-fg-muted", view === "list" && ACTIVE, view === null && "max-lg:bg-accent/20 max-lg:text-accent-strong")}
              >
                <List className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => choose({ view: "grid" })}
                aria-label="Timeline"
                title="Timeline"
                className={cn("flex size-8 items-center justify-center rounded-full text-fg-muted", view === "grid" && ACTIVE, view === null && "lg:bg-accent/20 lg:text-accent-strong")}
              >
                <Columns3 className="size-4" />
              </button>
            </div>
            <button type="button" onClick={() => window.print()} className="btn btn-ghost hidden size-10 min-h-0 rounded-full px-0 text-fg-muted lg:inline-flex" aria-label="Print the day" title="Print the day">
              <Printer className="size-4" />
            </button>
            <button type="button" onClick={newDraft} className="btn btn-primary hidden h-10 min-h-0 px-4 text-sm lg:inline-flex">
              <Plus className="size-4" /> Appointment
            </button>
          </div>
        </div>

        <WeekStrip week={week} date={date} today={today} staffFilter={staffFilter} onPick={goTo} />

        {/* loading: a thin bar instead of a spinner that pushes the header around */}
        <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden transition-opacity", loading ? "opacity-100" : "opacity-0")}>
          <div className="h-full w-1/3 animate-[loading-bar_1.1s_ease-in-out_infinite] bg-accent" />
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-1 pb-3 sm:px-6" role="radiogroup" aria-label="Who" onKeyDown={chooseByKey}>
          <Chip active={staffFilter === "all"} onClick={() => choose({ staff: "all" })} count={board.appointments.filter((a) => a.status !== "no_show").length}>
            <span className="flex size-7 items-center justify-center rounded-full bg-fg/[0.06]">
              <Users className="size-3.5" aria-hidden />
            </span>
            Everyone
          </Chip>
          {ordered.map((m) => (
            <Chip key={m.id} active={staffFilter === m.id} onClick={() => choose({ staff: m.id })} count={dayCount(m.id)} muted={m.windows.length === 0}>
              <StaffAvatar name={m.name} photoUrl={m.photoUrl} color={m.color} size={28} />
              {m.id === myStaffId ? "Me" : m.name}
            </Chip>
          ))}
        </div>
      </div>

      {/* ── Day ──────────────────────────────────────────────────────── */}
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4 pb-2 sm:px-6 print:p-0">
        <h1 className="font-display text-2xl capitalize print:text-xl">
          {dayTitle}
          <span className="hidden print:inline"> {date.slice(0, 4)}</span>
        </h1>
        <p className="shrink-0 text-sm text-fg-faint">
          {stale ? "…" : board.closed ? `Closed${board.closedLabel ? ` · ${board.closedLabel.en}` : ""}` : counted(count, "appointment")}
        </p>
      </div>

      {stale && (
        <div className="flex flex-col gap-2 px-4 sm:px-6 print:hidden" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[4.5rem] animate-pulse rounded-2xl bg-fg/[0.04]" />
          ))}
        </div>
      )}

      <div className={cn("flex-1 print:hidden", (stale || view === "grid") && "hidden", view === null && "lg:hidden")}>
        <Agenda
          board={board}
          columns={columns}
          appointments={appointments}
          single={single}
          isToday={today === date}
          isPast={today !== null && date < today}
          now={now}
          minutesOf={minutesOf}
          onOpen={setOpenId}
          onGap={(staffId, time) => setDraft({ staffId, time })}
          onNew={newDraft}
        />
      </div>
      <div className={cn("min-h-0 flex-1", (stale || view === "list") && "hidden", view === null && "max-lg:hidden", !stale && "print:block")}>
        <Timeline board={board} columns={columns} now={now} isToday={today === date} minutesOf={minutesOf} onOpen={setOpenId} onSlot={(staffId, time) => setDraft({ staffId, time })} />
      </div>

      {/* thumb-zone "new appointment" */}
      <button
        type="button"
        onClick={newDraft}
        className="btn btn-primary fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 size-14 rounded-full px-0 shadow-lg lg:hidden print:hidden"
        aria-label="New appointment"
      >
        <Plus className="size-6" />
      </button>

      <AppointmentSheet id={openId} onClose={() => setOpenId(null)} catalog={catalog} onChanged={() => load(current.current)} />
      <NewAppointmentSheet
        open={draft !== null}
        onClose={() => setDraft(null)}
        catalog={catalog}
        date={date}
        initialStaffId={draft?.staffId ?? null}
        initialTime={draft?.time ?? null}
        tz={tz}
        onCreated={() => load(current.current)}
      />
    </div>
  );
}

function Chip({ active, onClick, count, muted, children }: { active: boolean; onClick: () => void; count: number; muted?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      tabIndex={active ? 0 : -1}
      onClick={onClick}
      className={cn(
        "flex h-10 shrink-0 items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm font-semibold transition-colors",
        active ? "border-accent/70 bg-accent/15 text-fg" : "border-fg/10 text-fg-muted hover:text-fg",
        muted && !active && "opacity-60",
      )}
    >
      {children}
      <span className={cn("min-w-5 rounded-full px-1.5 text-center text-xs tabular-nums", active ? "bg-accent/25 text-accent-strong" : "bg-fg/[0.06]")}>{count}</span>
    </button>
  );
}

function WeekStrip({ week, date, today, staffFilter, onPick }: { week: WeekDay[]; date: string; today: string | null; staffFilter: string; onPick: (d: string, wait?: number) => void }) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const shift = (days: number) => onPick(addDays(date, days));
  const short = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
  const long = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  // the days are known before their numbers are loaded
  const weekday = isoWeekday(date) - 1;
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(date, i - weekday));
  const goByKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const by = daysFor(e, weekday);
    if (by === null) return;
    e.preventDefault();
    if (by === 0) return;
    onPick(addDays(date, by), 150);
    (e.currentTarget.children[(weekday + by + 7) % 7] as HTMLElement).focus();
  };
  return (
    <div
      className="flex items-center gap-1 px-2 py-2 sm:px-4"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start) return;
        const dx = e.changedTouches[0].clientX - start.x;
        const dy = e.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 7 : -7);
      }}
    >
      <button type="button" onClick={() => shift(-7)} className="flex size-9 shrink-0 items-center justify-center rounded-full text-fg-faint hover:bg-fg/[0.05]" aria-label="Previous week">
        <ChevronLeft className="size-4" />
      </button>
      <div className="grid flex-1 grid-cols-7 gap-1" role="radiogroup" aria-label="Day" onKeyDown={goByKey}>
        {days.map((day, i) => {
          const d = week.find((w) => w.date === day);
          const n = d ? (staffFilter === "all" ? d.total : (d.byStaff[staffFilter] ?? 0)) : 0;
          const selected = day === date;
          const isToday = day === today;
          const noon = new Date(`${day}T12:00:00Z`);
          return (
            <button
              key={i} // the focus stays where it is when the week changes
              type="button"
              role="radio"
              onClick={() => onPick(day)}
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              aria-label={`${long.format(noon)}${!d ? "" : d.closed ? ", closed" : `, ${counted(n, "appointment")}`}`}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-2xl py-1.5 transition-colors",
                selected ? "bg-accent text-on-accent" : "hover:bg-fg/[0.05]",
                d?.closed && !selected && "opacity-40",
              )}
            >
              <span className={cn("text-[0.65rem] font-semibold", selected ? "text-on-accent/75" : "text-fg-faint")}>
                {short.format(noon).replace(".", "")}
              </span>
              <span className={cn("flex size-7 items-center justify-center rounded-full text-base font-semibold tabular-nums", isToday && !selected && "text-accent-strong ring-1 ring-accent")}>
                {Number(day.slice(8))}
              </span>
              <span className={cn("h-3 text-[0.65rem] leading-3 tabular-nums", selected ? "text-on-accent/75" : "text-fg-faint")}>{d?.closed ? "–" : n || ""}</span>
            </button>
          );
        })}
      </div>
      <button type="button" onClick={() => shift(7)} className="flex size-9 shrink-0 items-center justify-center rounded-full text-fg-faint hover:bg-fg/[0.05]" aria-label="Next week">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

/**
 * Many things and one tab stop: the one that had the focus last, or `first`. The arrow keys go to
 * the others, which are found by their `data-key`.
 */
function useOneTabStop(box: RefObject<HTMLElement | null>, keys: string[], first: string | undefined) {
  const [last, setLast] = useState<string | null>(null);
  const stop = last !== null && keys.includes(last) ? last : first;
  return {
    tabIndex: (key: string) => (key === stop ? 0 : -1),
    onFocus: (e: React.FocusEvent) => setLast(keyOf(e) ?? last),
    focus: (key: string) => focusOn(box.current?.querySelector<HTMLElement>(`[data-key="${key}"]`)),
  };
}

/** The focus alone does not scroll to something that is already half visible. */
function focusOn(element: HTMLElement | null | undefined) {
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

const keyOf = (e: React.SyntheticEvent) => (e.target as HTMLElement).closest<HTMLElement>("[data-key]")?.dataset.key;

type AgendaRow =
  | { kind: "appt"; at: number; a: BoardAppointment }
  | { kind: "gap"; at: number; end: number; staffId: string }
  | { kind: "now"; at: number };

function Agenda({
  board,
  columns,
  appointments,
  single,
  isToday,
  isPast,
  now,
  minutesOf,
  onOpen,
  onGap,
  onNew,
}: {
  board: Board;
  columns: Staff[];
  appointments: BoardAppointment[];
  single: Staff | null;
  isToday: boolean;
  isPast: boolean;
  now: number | null;
  minutesOf: (iso: string) => number;
  onOpen: (id: string) => void;
  onGap: (staffId: string, time: string) => void;
  onNew: () => void;
}) {
  const nowMin = now && isToday ? minutesOf(new Date(now).toISOString()) : null;
  const staffById = new Map(board.staff.map((m) => [m.id, m]));

  const rows: AgendaRow[] = appointments.map((a) => ({ kind: "appt", at: minutesOf(a.startsAt), a }));
  // free gaps of the selected person (today from now on, future days whole) – tap to book
  if (single && !isPast) {
    const busy = appointments.map((a) => [minutesOf(a.startsAt), minutesOf(a.endsAt)] as const).sort((x, y) => x[0] - y[0]);
    for (const w of single.windows) {
      let cursor = Math.max(minutesOf(w.start), nowMin !== null ? Math.ceil(nowMin / 15) * 15 : 0);
      const end = minutesOf(w.end) || 24 * 60;
      for (const [s, e] of busy) {
        if (e <= cursor || s >= end) continue;
        if (s - cursor >= 15) rows.push({ kind: "gap", at: cursor, end: s, staffId: single.id });
        cursor = Math.max(cursor, e);
      }
      if (end - cursor >= 15) rows.push({ kind: "gap", at: cursor, end, staffId: single.id });
    }
  }
  if (nowMin !== null) rows.push({ kind: "now", at: nowMin });
  rows.sort((x, y) => x.at - y.at || (x.kind === "now" ? -1 : y.kind === "now" ? 1 : 0));

  const absences = columns.flatMap((m) => m.absences.map((a) => ({ ...a, staff: m })));
  const hasContent = rows.some((r) => r.kind !== "now");

  const box = useRef<HTMLDivElement>(null);
  const stops = rows.flatMap((r) => (r.kind === "now" ? [] : [{ key: r.kind === "gap" ? `gap-${r.at}` : r.a.id, end: r.kind === "gap" ? r.end : minutesOf(r.a.endsAt) }]));
  const keys = stops.map((s) => s.key);
  const { tabIndex, onFocus, focus } = useOneTabStop(box, keys, (stops.find((s) => nowMin !== null && s.end > nowMin) ?? stops[0])?.key);
  const goByKey = (e: React.KeyboardEvent) => {
    const next = rowFor(e, keys.indexOf(keyOf(e) ?? ""), keys.length);
    if (next === null) return;
    e.preventDefault();
    focus(keys[next]);
  };

  return (
    // the margins keep a focused row clear of the header above and the bar below
    <div ref={box} onFocus={onFocus} onKeyDown={goByKey} className="flex flex-col gap-2 px-4 pb-28 sm:px-6 lg:pb-8 [&_[data-key]]:scroll-mt-56 [&_[data-key]]:scroll-mb-36 lg:[&_[data-key]]:scroll-mb-4">
      {absences.map((a) => (
        <div key={a.id} className="flex items-center gap-3 rounded-2xl border border-danger/25 bg-danger/[0.07] px-4 py-3 text-sm">
          <StaffAvatar name={a.staff.name} photoUrl={a.staff.photoUrl} color={a.staff.color} size={28} />
          <span className="font-semibold">{a.staff.name}</span>
          <span className="text-danger">{ABSENCE[a.kind] ?? "Away"}</span>
          <span className="ml-auto text-xs text-fg-faint tabular-nums">
            {minutesOf(a.start) === 0 && minutesOf(a.end) === 0 ? "all day" : `${hhmm(minutesOf(a.start), "start")}–${hhmm(minutesOf(a.end), "end")}`}
          </span>
        </div>
      ))}

      {!hasContent && (
        <div className="mt-6 flex flex-col items-center gap-4 rounded-3xl border border-dashed border-fg/10 px-6 py-12 text-center">
          <p className="text-fg-muted">
            {board.closed ? "The salon is closed on this day." : single && single.windows.length === 0 ? `${single.name} is not working on this day.` : "No appointments on this day."}
          </p>
          {!board.closed && !isPast && (
            <button type="button" onClick={onNew} className="btn btn-ghost h-11 text-sm">
              <Plus className="size-4" /> Add appointment
            </button>
          )}
        </div>
      )}

      {rows.map((r) => {
        if (r.kind === "now") {
          return (
            <div key="now" className="flex items-center gap-2 py-1 text-xs font-semibold text-danger" aria-label="Now">
              <span className="size-2 rounded-full bg-danger" />
              {hhmm(r.at, "start")}
              <span className="h-px flex-1 bg-danger/60" />
            </div>
          );
        }
        if (r.kind === "gap") {
          return (
            <button
              key={`gap-${r.at}`}
              type="button"
              data-key={`gap-${r.at}`}
              tabIndex={tabIndex(`gap-${r.at}`)}
              onClick={() => onGap(r.staffId, hhmm(r.at, "start"))}
              className="flex items-center gap-3 rounded-2xl border border-dashed border-fg/10 px-4 py-2.5 text-left text-sm text-fg-faint transition-colors hover:border-accent/40 hover:text-fg"
            >
              <span className="w-12 shrink-0 tabular-nums">{hhmm(r.at, "start")}</span>
              <span>
                Free until {hhmm(r.end, "end")} · {duration(r.end - r.at)}
              </span>
              <Plus className="ml-auto size-4 text-accent" aria-hidden />
            </button>
          );
        }
        const a = r.a;
        const m = staffById.get(a.staffId);
        const start = minutesOf(a.startsAt);
        const end = minutesOf(a.endsAt);
        const done = a.status === "completed" || a.status === "no_show";
        return (
          <button
            key={a.id}
            type="button"
            data-appt
            data-key={a.id}
            tabIndex={tabIndex(a.id)}
            onClick={() => onOpen(a.id)}
            className={cn(
              "flex items-stretch gap-3 rounded-2xl border border-fg/[0.08] bg-panel/80 p-3 pr-4 text-left transition-colors hover:border-fg/20 active:scale-[0.99]",
              a.status === "requested" && "border-dashed border-accent/60 bg-accent/[0.07]",
              done && "opacity-60",
            )}
          >
            <span className="flex w-12 shrink-0 flex-col pt-0.5 tabular-nums">
              <span className="font-semibold">{hhmm(start, "start")}</span>
              <span className="text-xs text-fg-faint">{hhmm(end, "end")}</span>
            </span>
            <span className="w-1 shrink-0 rounded-full" style={{ background: m?.color ?? "#888" }} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate font-semibold">
                  {a.clientName}
                  {a.guestName ? ` (${a.guestName})` : ""}
                </span>
                {(a.customerNote || a.internalNote) && <MessageSquareText className="size-3.5 shrink-0 text-accent" aria-label="Note" />}
              </span>
              <span className="mt-0.5 block max-w-full truncate text-sm text-fg-muted">
                {a.services.join(" + ")} · {duration(end - start)}
              </span>
              {!single && m && (
                <span className="mt-1.5 flex items-center gap-1.5 text-xs text-fg-faint">
                  <StaffAvatar name={m.name} photoUrl={m.photoUrl} color={m.color} size={18} />
                  {m.name}
                </span>
              )}
            </span>
            {a.status !== "confirmed" && <StatusBadge status={a.status} className="self-start" />}
          </button>
        );
      })}
    </div>
  );
}

function Timeline({
  board,
  columns,
  now,
  isToday,
  minutesOf,
  onOpen,
  onSlot,
}: {
  board: Board;
  columns: Staff[];
  now: number | null;
  isToday: boolean;
  minutesOf: (iso: string) => number;
  onOpen: (id: string) => void;
  onSlot: (staffId: string, time: string) => void;
}) {
  const tz = board.timezone;
  const startMin = timeToMinutes(board.gridFrom);
  const endMin = timeToMinutes(board.gridTo === "24:00" ? "23:59" : board.gridTo);
  const height = length(endMin - startMin);
  const hours = Array.from({ length: Math.ceil((endMin - startMin) / 60) + 1 }, (_, i) => startMin + i * 60).filter((m) => m <= endMin);
  const nowMin = now && isToday ? minutesOf(new Date(now).toISOString()) : null;
  const scroller = useRef<HTMLDivElement>(null);
  const firstStart = board.appointments[0] ? minutesOf(board.appointments[0].startsAt) : null;
  const focus = nowMin ?? firstStart;

  // open at the current time (or the first appointment), not at the top of the day – once per day
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || scrolledFor.current === board.date || focus === null) return;
    scrolledFor.current = board.date;
    el.scrollTop = Math.max(0, (focus - startMin - 45) * PX_PER_MIN);
  }, [board.date, focus, startMin]);

  const slots = columns.map((m) =>
    board.appointments.filter((a) => a.staffId === m.id).map((a) => ({ id: a.id, start: minutesOf(a.startsAt), end: minutesOf(a.endsAt) || 24 * 60 })),
  );
  const byTime = slots.flat().sort((a, b) => a.start - b.start);
  const { tabIndex, onFocus, focus: goToSlot } = useOneTabStop(
    scroller,
    byTime.map((s) => s.id),
    (byTime.find((s) => nowMin !== null && s.end > nowMin) ?? byTime[0])?.id,
  );
  // the time of day that left and right hold on to, see slotFor
  const held = useRef<{ id: string; at: number } | null>(null);
  const goByKey = (e: React.KeyboardEvent) => {
    const from = byTime.find((s) => s.id === keyOf(e));
    if (!from) return;
    const at = held.current?.id === from.id ? held.current.at : from.start;
    const next = slotFor(e, slots, from.id, at);
    if (!next) return;
    e.preventDefault();
    held.current = e.key === "ArrowLeft" || e.key === "ArrowRight" ? { id: next, at } : null;
    goToSlot(next);
  };

  const clickColumn = (staffId: string, e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const minutes = Math.floor((startMin + e.nativeEvent.offsetY / PX_PER_MIN) / 15) * 15;
    onSlot(staffId, hhmm(minutes, "start"));
  };

  return (
    <div
      ref={scroller}
      onFocus={onFocus}
      onKeyDown={goByKey}
      // on paper a day is as high as the sheet leaves room for, and an appointment of a few minutes does not grow into the next one
      className="h-[calc(100dvh-17.5rem-env(safe-area-inset-bottom))] scroll-pt-14 scroll-pr-2 scroll-pb-2 scroll-pl-16 overflow-auto overscroll-contain [--least:22px] [--minute:var(--minute-on-screen)] lg:h-full print:h-auto print:overflow-visible print:[--least:0px] print:[--minute:calc(170mm/var(--minutes))]"
      style={{ "--minute-on-screen": `${PX_PER_MIN}px`, "--minutes": endMin - startMin } as React.CSSProperties}
    >
      <div className="relative flex w-max min-w-full print:w-full print:border-b print:border-fg/30">
        <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-fg/[0.07] bg-page print:static print:w-11 print:border-fg/30 print:bg-transparent">
          <div className="sticky top-0 z-10 h-12 border-b border-fg/[0.07] bg-page print:static print:h-8 print:border-fg/30 print:bg-transparent" />
          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <span key={m} className={cn("absolute right-2 text-[0.7rem] text-fg-faint tabular-nums", m === startMin ? "mt-1" : "-translate-y-1/2", m === endMin && "print:-translate-y-full")} style={{ top: length(m - startMin) }}>
                {hhmm(m, "start")}
              </span>
            ))}
          </div>
        </div>

        {columns.map((m) => (
          <div key={m.id} role="group" aria-label={m.name} className={cn("border-r border-fg/[0.07] print:min-w-0 print:flex-1 print:border-fg/30", columns.length === 1 ? "flex-1" : "flex-[1_0_11.5rem] sm:flex-[1_0_13rem]")}>
            <div className="sticky top-0 z-10 flex h-12 items-center gap-2 border-b border-fg/[0.07] bg-page/95 px-3 backdrop-blur print:static print:h-8 print:border-fg/30 print:bg-transparent print:px-2">
              <span className="contents print:hidden">
                <StaffAvatar name={m.name} photoUrl={m.photoUrl} color={m.color} size={26} />
              </span>
              <span className="truncate text-sm font-semibold">{m.name}</span>
            </div>
            <div
              className="relative cursor-copy print:[print-color-adjust:exact]"
              style={{
                height,
                backgroundImage: `repeating-linear-gradient(to bottom, rgba(16,38,46,0.11) 0 1px, transparent 1px ${length(60)}), repeating-linear-gradient(to bottom, rgba(16,38,46,0.045) 0 1px, transparent 1px ${length(15)})`,
              }}
              onClick={(e) => clickColumn(m.id, e)}
            >
              <OffHours windows={m.windows} startMin={startMin} endMin={endMin} toMin={minutesOf} />
              {m.absences.map((a) => {
                const from = Math.max(startMin, minutesOf(a.start));
                const to = Math.min(endMin, minutesOf(a.end) || 24 * 60);
                if (to <= from) return null; // before or after the hours that are shown
                return (
                  <div
                    key={a.id}
                    className="pointer-events-none absolute inset-x-1 flex items-start justify-center rounded-lg border border-danger/30 bg-danger/10 pt-1 text-xs font-semibold text-danger print:border-0 print:bg-transparent"
                    style={{ top: length(from - startMin), height: length(to - from) }}
                  >
                    {ABSENCE[a.kind] ?? "Away"}
                  </div>
                );
              })}
              {board.appointments
                .filter((a) => a.staffId === m.id)
                .map((a) => (
                  <AppointmentBlock key={a.id} a={a} from={minutesOf(a.startsAt) - startMin} minutes={minutesOf(a.endsAt) - minutesOf(a.startsAt)} color={m.color} tabIndex={tabIndex(a.id)} onOpen={() => onOpen(a.id)} tz={tz} />
                ))}
            </div>
          </div>
        ))}

        {nowMin !== null && nowMin >= startMin && nowMin <= endMin && (
          <div className="pointer-events-none absolute right-0 left-14 z-10 h-0.5 bg-danger print:hidden" style={{ top: 48 + (nowMin - startMin) * PX_PER_MIN }} />
        )}
      </div>
    </div>
  );
}

function OffHours({ windows, startMin, endMin, toMin }: { windows: { start: string; end: string }[]; startMin: number; endMin: number; toMin: (iso: string) => number }) {
  const segments: { from: number; to: number }[] = [];
  let cursor = startMin;
  for (const w of [...windows].sort((a, b) => toMin(a.start) - toMin(b.start))) {
    const s = toMin(w.start);
    if (s > cursor) segments.push({ from: cursor, to: s });
    cursor = Math.max(cursor, toMin(w.end));
  }
  if (cursor < endMin) segments.push({ from: cursor, to: endMin });
  return (
    <>
      {segments.map((seg) => (
        <div
          key={seg.from}
          aria-hidden
          className="pointer-events-none absolute inset-x-0"
          style={{
            top: length(seg.from - startMin),
            height: length(seg.to - seg.from),
            backgroundImage: "repeating-linear-gradient(135deg, rgba(16,38,46,0.05) 0 6px, transparent 6px 12px)",
            backgroundColor: "rgba(16,38,46,0.035)",
          }}
        />
      ))}
    </>
  );
}

function AppointmentBlock({ a, from, minutes, color, tabIndex, onOpen, tz }: { a: BoardAppointment; from: number; minutes: number; color: string; tabIndex: number; onOpen: () => void; tz: string }) {
  const compact = minutes * PX_PER_MIN < 52;
  return (
    <button
      type="button"
      data-appt
      data-key={a.id}
      tabIndex={tabIndex}
      onClick={onOpen}
      className={cn(
        "absolute inset-x-1 overflow-hidden rounded-lg px-2.5 text-left transition-shadow hover:z-10 hover:shadow-md focus-visible:z-[5] max-lg:scroll-mb-36",
        STATUS_STYLE[a.status],
        compact ? "flex items-center gap-2 py-0.5" : "flex flex-col items-start justify-start py-1.5",
        // no ink for the background, and room to write below the text
        "print:items-start print:justify-start print:rounded-sm print:border print:border-fg/40 print:bg-white! print:px-1.5 print:py-0 print:opacity-100",
        a.status === "no_show" && "print:line-through",
      )}
      style={{
        top: length(from),
        height: `max(${length(minutes)}, var(--least))`,
        borderLeft: `4px solid ${color}`,
        ...((a.status === "confirmed" || a.status === "completed") && { background: `color-mix(in oklab, ${color} 18%, white)` }),
      }}
    >
      {/* on paper this is running text, so that the services find room behind the name */}
      <span className="contents print:block print:w-full print:text-[8.5pt] print:leading-[1.25]">
        <span className={cn("block max-w-full truncate text-[0.72rem] text-fg-muted tabular-nums print:mr-0.5 print:inline print:text-[length:inherit]", compact && "shrink-0")}>
          {localTimeOf(new Date(a.startsAt), tz)}–{localTimeOf(new Date(a.endsAt), tz)}
        </span>{" "}
        <span className="block max-w-full truncate text-sm leading-tight font-semibold print:mr-0.5 print:inline print:text-[length:inherit] print:whitespace-normal">
          {a.status === "requested" && "? "}
          {a.clientName}
          {a.guestName ? ` (${a.guestName})` : ""}
        </span>{" "}
        <span className={cn("max-w-full truncate text-xs text-fg-muted print:inline print:text-[length:inherit] print:whitespace-normal", compact ? "hidden" : "block")}>{a.services.join(" + ")}</span>
      </span>
    </button>
  );
}

/** How long some minutes are in the timeline. What a minute is differs between the screen and paper. */
function length(minutes: number) {
  return `calc(${minutes} * var(--minute))`;
}

/** Minutes since midnight → "HH:MM" ("end" shows 24:00 instead of 00:00). */
function hhmm(minutes: number, edge: "start" | "end") {
  const m = edge === "end" && minutes === 0 ? 24 * 60 : minutes;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function duration(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
