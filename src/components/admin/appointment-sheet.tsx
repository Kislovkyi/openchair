"use client";

import { CalendarClock, Check, Copy, Loader2, Mail, MessageCircle, Phone, UserRound, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import {
  cancelAppointment,
  changeStatus,
  loadAppointment,
  moveAppointment,
  saveNotes,
  type LoadedAppointment,
} from "@/app/admin/actions/appointments";
import { cn } from "@/components/ui/cn";
import { formatEuro, formatPhoneDisplay, whatsappUrl } from "@/lib/format";
import { useSalonTimeZone } from "@/components/salon-time";
import { formatWhen } from "@/lib/time/format-when";
import { localDateOf, localTimeOf, zonedInstant } from "@/lib/time/local";
import type { Catalog } from "./new-appointment";
import { SlotPicker } from "./slot-picker";
import { CANCEL_REASON, Field, Notice, Sheet, sourceLabel, StatusBadge, type CancelReasonKey } from "./ui";


export function AppointmentSheet({ id, onClose, catalog, onChanged }: { id: string | null; onClose: () => void; catalog: Catalog; onChanged: () => void }) {
  const tz = useSalonTimeZone();
  const [data, setData] = useState<LoadedAppointment | null>(null);
  const [mode, setMode] = useState<"view" | "move" | "cancel">("view");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // move
  const [moveDate, setMoveDate] = useState("");
  const [moveStaff, setMoveStaff] = useState("");
  const [moveSlot, setMoveSlot] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [manualTime, setManualTime] = useState("");
  const [notify, setNotify] = useState(true);
  // cancel
  const [reason, setReason] = useState<CancelReasonKey>("client_request");
  const [cancelNote, setCancelNote] = useState("");
  // notes
  const [internalNote, setInternalNote] = useState("");
  const [clientNotes, setClientNotes] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when another appointment opens
    setData(null);
    setMode("view");
    setError(null);
    loadAppointment(id).then((d) => {
      if (!alive || !d) return;
      setData(d);
      setInternalNote(d.appointment.internalNote ?? "");
      setClientNotes(d.client.notes ?? "");
      setMoveDate(localDateOf(new Date(d.appointment.startsAt), tz));
      setMoveStaff(d.appointment.staffId);
      setNotify(Boolean(d.client.email));
    });
    return () => {
      alive = false;
    };
  }, [id, tz]);

  const reload = async () => {
    if (!id) return;
    const d = await loadAppointment(id);
    if (d) setData(d);
    onChanged();
  };

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    startTransition(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) return setError(res.error ?? "Error");
      after?.();
      await reload();
    });

  const a = data?.appointment;
  const serviceIds = data?.items.map((i) => i.serviceId) ?? [];
  const eligibleStaff = catalog.staff.filter((m) => serviceIds.every((sid) => m.serviceIds.includes(sid)));
  const active = a && ["requested", "confirmed", "arrived", "in_service"].includes(a.status);
  const total = data?.items.every((i) => i.priceType === "fixed") ? formatEuro(data.items.reduce((s, i) => s + (i.priceCents ?? 0), 0), "en") : null;
  const waText = a && data ? `Hi ${data.client.firstName}, your appointment: ${formatWhen(a.startsAt, "en", tz)} with ${a.staffName}.${a.manageUrl ? ` View or cancel it here: ${a.manageUrl}` : ""}` : "";

  return (
    <Sheet
      open={id !== null}
      onClose={onClose}
      title={
        a && data ? (
          <div>
            <div className="flex items-center gap-2">
              <StatusBadge status={a.status} />
              <span className="font-mono text-xs tracking-[0.18em] text-fg-faint">{a.reference}</span>
            </div>
            <h2 className="mt-2 truncate font-display text-2xl">{data.client.name}</h2>
          </div>
        ) : (
          <h2 className="font-display text-2xl">Appointment</h2>
        )
      }
      footer={
        data?.canManage && active && mode === "view" ? (
          <div className="grid grid-cols-2 gap-2">
            {a!.status === "requested" && (
              <button type="button" disabled={pending} onClick={() => run(() => changeStatus(a!.id, "confirmed"))} className="btn btn-primary col-span-2 h-11">
                <Check className="size-4" /> Confirm request
              </button>
            )}
            {a!.status === "confirmed" && (
              <button type="button" disabled={pending} onClick={() => run(() => changeStatus(a!.id, "arrived"))} className="btn btn-ghost h-11">
                Arrived
              </button>
            )}
            {["confirmed", "arrived", "in_service"].includes(a!.status) && (
              <button type="button" disabled={pending} onClick={() => run(() => changeStatus(a!.id, "completed"))} className="btn btn-primary h-11">
                <Check className="size-4" /> Done
              </button>
            )}
            <button type="button" onClick={() => setMode("move")} className="btn btn-ghost h-11">
              <CalendarClock className="size-4" /> Move
            </button>
            <button type="button" onClick={() => setMode("cancel")} className="btn btn-ghost h-11 text-danger">
              <XCircle className="size-4" /> Cancel
            </button>
            {a!.status === "confirmed" && (
              <button type="button" disabled={pending} onClick={() => run(() => changeStatus(a!.id, "no_show"))} className="btn btn-ghost col-span-2 h-10 text-sm text-fg-muted">
                No-show
              </button>
            )}
          </div>
        ) : data?.canManage && a && ["completed", "no_show"].includes(a.status) && mode === "view" ? (
          <button type="button" disabled={pending} onClick={() => run(() => changeStatus(a.id, "confirmed"))} className="btn btn-ghost h-11 w-full text-sm">
            Reset status
          </button>
        ) : null
      }
    >
      {!data && (
        <div className="flex items-center gap-2 text-fg-muted">
          <Loader2 className="size-4 animate-spin" /> Loading …
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}

      {data && a && mode === "view" && (
        <div className="flex flex-col gap-6">
          <section>
            <p className="font-display text-2xl text-accent-strong">{formatWhen(a.startsAt, "en", tz)}</p>
            <p className="mt-1 text-sm text-fg-muted">
              to {localTimeOf(new Date(a.endsAt), tz)} with <span className="text-fg">{a.staffName}</span> · {sourceLabel(a.source)}
            </p>
            <ul className="mt-4 divide-y divide-fg/[0.07] rounded-xl border border-fg/[0.07]">
              {data.items.map((i) => (
                <li key={i.serviceId} className="flex justify-between px-4 py-2.5 text-sm">
                  <span>{i.name}</span>
                  <span className="text-fg-muted">{i.durationMinutes} min</span>
                </li>
              ))}
              {total && (
                <li className="flex justify-between px-4 py-2.5 text-sm font-semibold">
                  <span>Total</span>
                  <span className="text-accent-strong">{total}</span>
                </li>
              )}
            </ul>
            {a.customerNote && <Notice>“{a.customerNote}”</Notice>}
          </section>

          <section className="rounded-2xl border border-fg/[0.07] p-4">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 font-semibold">
                <UserRound className="size-4 text-accent" /> {data.client.name}
              </p>
              <Link href={`/admin/clients/${data.client.id}`} className="text-xs text-accent-strong">
                Open profile
              </Link>
            </div>
            <p className="mt-1 text-xs text-fg-faint">
              {data.client.visits} visit{data.client.visits === 1 ? "" : "s"} · {data.client.noShows} no-shows
              {data.client.isBlocked && <span className="text-danger"> (blocked)</span>}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {data.client.phone && (
                <>
                  <a href={`tel:${data.client.phone}`} className="btn btn-ghost h-10 px-3 text-sm">
                    <Phone className="size-4" /> {formatPhoneDisplay(data.client.phone)}
                  </a>
                  <a href={whatsappUrl(data.client.phone, waText)} target="_blank" rel="noopener noreferrer" className="btn btn-ghost h-10 px-3 text-sm">
                    <MessageCircle className="size-4" /> WhatsApp
                  </a>
                </>
              )}
              {data.client.email && (
                <a href={`mailto:${data.client.email}`} className="btn btn-ghost h-10 max-w-full px-3 text-sm">
                  <Mail className="size-4 shrink-0" /> <span className="truncate">{data.client.email}</span>
                </a>
              )}
              {a.manageUrl && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(a.manageUrl!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="btn btn-ghost h-10 px-3 text-sm"
                >
                  <Copy className="size-4" /> {copied ? "Copied" : "Copy link"}
                </button>
              )}
            </div>
          </section>

          {data.canManage && (
            <section className="flex flex-col gap-4">
              <Field label="Internal note on this appointment" hint="Only the team sees this.">
                <textarea rows={2} value={internalNote} onChange={(e) => setInternalNote(e.target.value)} className="input h-auto py-2.5" />
              </Field>
              <Field label="Note on the client" hint="e.g. clipper guards, formula, preferences. Stays with the client.">
                <textarea rows={2} value={clientNotes} onChange={(e) => setClientNotes(e.target.value)} className="input h-auto py-2.5" />
              </Field>
              <button
                type="button"
                disabled={pending || (internalNote === (a.internalNote ?? "") && clientNotes === (data.client.notes ?? ""))}
                onClick={() => run(() => saveNotes({ id: a.id, internalNote, clientNotes }))}
                className="btn btn-ghost h-10 self-start text-sm disabled:opacity-40"
              >
                Save notes
              </button>
            </section>
          )}

          <section>
            <p className="text-sm font-semibold">History</p>
            <ul className="mt-2 flex flex-col gap-1.5 text-xs text-fg-muted">
              {data.history.map((h, i) => (
                <li key={i}>
                  {new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short", timeZone: tz }).format(new Date(h.at))} · {HISTORY[h.action] ?? h.action} · {h.by}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {data && a && mode === "move" && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <input type="date" value={moveDate} onChange={(e) => { setMoveDate(e.target.value); setMoveSlot(null); }} className="input" />
            </Field>
            <Field label="With">
              <select value={moveStaff} onChange={(e) => { setMoveStaff(e.target.value); setMoveSlot(null); }} className="input">
                {eligibleStaff.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {!manual ? (
            <SlotPicker date={moveDate} serviceIds={serviceIds} staffId={moveStaff} excludeId={a.id} selected={moveSlot} onSelect={setMoveSlot} />
          ) : (
            <Field label="Time (by hand)" hint="Also outside free times. Overlaps are still impossible.">
              <input type="time" step={300} value={manualTime} onChange={(e) => setManualTime(e.target.value)} className="input" />
            </Field>
          )}
          <button type="button" onClick={() => setManual((v) => !v)} className="self-start text-sm text-accent-strong">
            {manual ? "Show free times" : "Enter the time by hand"}
          </button>
          {data.client.email && (
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" className="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Tell the client by email
            </label>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending || (!manual && !moveSlot) || (manual && !manualTime)}
              onClick={() =>
                run(
                  () =>
                    moveAppointment({
                      id: a.id,
                      startsAt: manual ? zonedInstant(moveDate, manualTime, tz).toISOString() : moveSlot!,
                      staffId: moveStaff,
                      force: manual,
                      notify,
                    }),
                  () => setMode("view"),
                )
              }
              className="btn btn-primary h-11 flex-1 disabled:opacity-40"
            >
              {pending && <Loader2 className="size-4 animate-spin" />} Move
            </button>
            <button type="button" onClick={() => setMode("view")} className="btn btn-ghost h-11">
              Back
            </button>
          </div>
        </div>
      )}

      {data && a && mode === "cancel" && (
        <div className="flex flex-col gap-5">
          <Field label="Reason">
            <select value={reason} onChange={(e) => setReason(e.target.value as CancelReasonKey)} className="input">
              {Object.entries(CANCEL_REASON).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Message to the client (optional)">
            <textarea rows={3} value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} className="input h-auto py-2.5" placeholder="e.g. Your stylist is ill today …" />
          </Field>
          {data.client.email ? (
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" className="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Tell the client by email (with a link to rebook)
            </label>
          ) : (
            data.client.phone && (
              <a href={whatsappUrl(data.client.phone, `Hi ${data.client.firstName}, unfortunately we have to cancel your appointment on ${formatWhen(a.startsAt, "en", tz)}. ${cancelNote}`)} target="_blank" rel="noopener noreferrer" className="text-sm text-accent-strong">
                No email. Tell them on WhatsApp
              </a>
            )
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => cancelAppointment({ id: a.id, reason, note: cancelNote, notify }), () => setMode("view"))}
              className={cn("btn h-11 flex-1 bg-danger font-semibold text-on-accent")}
            >
              {pending && <Loader2 className="size-4 animate-spin" />} Cancel appointment
            </button>
            <button type="button" onClick={() => setMode("view")} className="btn btn-ghost h-11">
              Back
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

const HISTORY: Record<string, string> = {
  "appointment.created": "angelegt",
  "appointment.moved": "verschoben",
  "appointment.cancelled": "abgesagt",
  "appointment.status": "Status changed",
  "appointment.notes": "Note changed",
};
