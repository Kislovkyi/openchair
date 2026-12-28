"use client";

import { CalendarPlus, Check, Phone } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { cancelByToken, rescheduleByToken } from "@/app/[lang]/book/actions";
import { cn } from "@/components/ui/cn";
import { format, localizedPath } from "@/lib/i18n";
import { formatPhoneDisplay } from "@/lib/format";
import { getBookingDictionary } from "@/lib/i18n/booking";
import type { Locale } from "@/lib/i18n/locales";
import { useSalonTimeZone } from "@/components/salon-time";
import { formatWhen } from "@/lib/time/format-when";
import { TimePicker } from "./time-picker";

type Appointment = {
  id: string;
  reference: string;
  status: string;
  startsAt: string;
  staffId: string;
  staffRequested: boolean;
  staffName: string;
  services: string[];
  serviceIds: string[];
};

export function ManageAppointment({
  locale,
  token,
  phone,
  freeCancellationHours,
  appointment,
}: {
  locale: Locale;
  token: string;
  phone: string | null;
  freeCancellationHours: number;
  appointment: Appointment;
}) {
  const t = getBookingDictionary(locale);
  const tz = useSalonTimeZone();
  const [appt, setAppt] = useState(appointment);
  const [mode, setMode] = useState<"view" | "cancel" | "move">("view");
  const [newSlot, setNewSlot] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  // eslint-disable-next-line react-hooks/purity -- render-time clock is fine for this hint
  const now = Date.now();

  const start = new Date(appt.startsAt).getTime();
  const active = ["requested", "confirmed"].includes(appt.status);
  const past = start <= now;
  const late = start - now < freeCancellationHours * 3_600_000;

  const cancel = () =>
    startTransition(async () => {
      const res = await cancelByToken(token);
      if (res.ok) {
        setAppt({ ...appt, status: "cancelled" });
        setMode("view");
        setMessage({ kind: "ok", text: t.manage.cancelled });
      } else setMessage({ kind: "error", text: t.errors[res.error] ?? t.errors.generic });
    });

  const move = () =>
    newSlot &&
    startTransition(async () => {
      const res = await rescheduleByToken(token, newSlot);
      if (res.ok) {
        setAppt({ ...appt, startsAt: res.startsAt });
        setMode("view");
        setNewSlot(null);
        setMessage({ kind: "ok", text: t.manage.rescheduled });
      } else setMessage({ kind: "error", text: t.errors[res.error] ?? t.errors.generic });
    });

  return (
    <div>
      <p className="eyebrow">{t.manage.title}</p>
      <div className="card mt-6 overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-fg/[0.07] px-6 py-4">
          <span className="font-mono text-sm tracking-[0.2em] text-fg-muted">{appt.reference}</span>
          <span
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold",
              appt.status === "cancelled" ? "bg-danger/15 text-danger" : appt.status === "requested" ? "bg-accent/15 text-accent-strong" : "bg-success/15 text-success",
            )}
          >
            {t.manage.status[appt.status] ?? appt.status}
          </span>
        </div>
        <div className="p-6">
          <p className={cn("font-display text-3xl leading-tight sm:text-4xl", appt.status === "cancelled" ? "text-fg-faint line-through" : "text-accent-strong")}>
            {formatWhen(appt.startsAt, locale, tz)}
          </p>
          <p className="mt-3 text-lg">{appt.services.join(" + ")}</p>
          <p className="mt-1 text-fg-muted">{appt.staffName}</p>
        </div>
      </div>

      {message && (
        <p role="status" className={cn("mt-6 flex items-start gap-2 rounded-xl px-4 py-3 text-sm", message.kind === "ok" ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>
          {message.kind === "ok" && <Check className="mt-0.5 size-4 shrink-0" aria-hidden />}
          {message.text}
        </p>
      )}

      {active && !past && mode === "view" && (
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <a href={`/api/ics/${token}`} className="btn btn-ghost">
            <CalendarPlus className="size-4" aria-hidden /> {t.done.calendar}
          </a>
          {!late && (
            <button type="button" onClick={() => { setMessage(null); setMode("move"); }} className="btn btn-primary">
              {t.manage.reschedule}
            </button>
          )}
          <button type="button" onClick={() => { setMessage(null); setMode("cancel"); }} className="btn btn-ghost text-danger hover:!border-danger hover:!text-danger">
            {t.manage.cancel}
          </button>
        </div>
      )}

      {active && !past && late && mode === "view" && phone && (
        <p className="mt-6 text-sm text-fg-muted">
          {t.manage.tooLate}{" "}
          <a href={`tel:${phone}`} className="inline-flex items-center gap-1 text-accent-strong">
            <Phone className="size-3.5" aria-hidden /> {formatPhoneDisplay(phone)}
          </a>
        </p>
      )}

      {mode === "cancel" && (
        <div className="card mt-8 p-6">
          <p className="font-display text-2xl">{t.manage.cancelConfirm}</p>
          {late && <p className="mt-3 text-sm text-accent-strong">{t.manage.cancelLate}</p>}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={cancel} disabled={pending} className="btn bg-danger font-semibold text-on-accent hover:brightness-110">
              {t.manage.cancelYes}
            </button>
            <button type="button" onClick={() => setMode("view")} className="btn btn-ghost">
              {t.manage.keep}
            </button>
          </div>
        </div>
      )}

      {mode === "move" && (
        <div className="mt-10">
          <h2 className="heading-md mb-6">{t.manage.pickNew}</h2>
          <TimePicker
            locale={locale}
            serviceIds={appt.serviceIds}
            staffId={appt.staffRequested ? appt.staffId : null}
            excludeAppointmentId={appt.id}
            selected={newSlot}
            onSelect={setNewSlot}
          />
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={move} disabled={!newSlot || pending} className="btn btn-primary disabled:opacity-40">
              {newSlot ? format(t.manage.confirmMove, { when: formatWhen(newSlot, locale, tz) }) : t.manage.pickNew}
            </button>
            <button type="button" onClick={() => setMode("view")} className="btn btn-ghost">
              {t.back}
            </button>
          </div>
        </div>
      )}

      {(!active || past) && (
        <Link href={localizedPath(locale, "/")} className="btn btn-primary mt-8">
          {t.manage.bookAgain}
        </Link>
      )}
    </div>
  );
}
