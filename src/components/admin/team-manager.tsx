"use client";

import { CalendarOff, Check, Clock, Loader2, MessageCircle, Pencil, Plus, Trash2, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addAbsence,
  archiveStaff,
  cancelForAbsence,
  deleteAbsence,
  getAffectedForAbsence,
  reassignAppointment,
  saveSchedule,
  saveStaff,
  type AbsenceInput,
  type AffectedAppointment,
  type ScheduleInput,
  type StaffInput,
} from "@/app/admin/actions/team";
import { cn } from "@/components/ui/cn";
import { counted, whatsappUrl } from "@/lib/format";
import { useSalonTimeZone } from "@/components/salon-time";
import { formatWhen } from "@/lib/time/format-when";
import { StaffAvatar } from "@/components/ui/staff-avatar";
import { cancelAllQuestion, cancelledText } from "./affected";
import { PhotoUpload } from "./photo-upload";
import { Field, Notice, Sheet } from "./ui";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const KIND: Record<string, string> = { sick: "Ill", vacation: "Holiday", training: "Training", block: "Blocked", other: "Other" };

export type TeamMember = {
  id: string;
  name: string;
  titleDe: string;
  titleEn: string;
  color: string;
  photoUrl: string | null;
  isBookableOnline: boolean;
  bookableFrom: string;
  hasLogin: boolean;
  schedule: ScheduleInput["days"];
  scheduleSummary: string;
  absences: { id: string; kind: string; label: string }[];
  upcoming: number;
};

export function TeamManager({ members, today, canEditStaff }: { members: TeamMember[]; today: string; canEditStaff: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [staffForm, setStaffForm] = useState<StaffInput | null>(null);
  const [schedule, setSchedule] = useState<{ member: TeamMember; input: ScheduleInput } | null>(null);
  const [absence, setAbsence] = useState<{ member: TeamMember; input: AbsenceInput } | null>(null);
  const [affected, setAffected] = useState<{ name: string; list: AffectedAppointment[] } | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: () => void) =>
    startTransition(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) return setError(res.error ?? "Error");
      done?.();
      router.refresh();
    });

  return (
    <div className="px-4 pb-12 sm:px-8">
      {error && !staffForm && !schedule && !absence && <Notice kind="error">{error}</Notice>}
      <div className="mt-2 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {members.map((m) => (
          <article key={m.id} className="card flex flex-col p-5">
            <div className="flex items-start gap-3">
              <StaffAvatar name={m.name} photoUrl={m.photoUrl} color={m.color} size={56} />
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-2xl leading-tight">{m.name}</h2>
                <p className="text-xs text-fg-muted">
                  {m.titleEn || "Team"} · {m.isBookableOnline ? "bookable online" : "not bookable online"}
                  {m.hasLogin ? ", has an account" : ""}
                </p>
              </div>
              {canEditStaff && (
                <button
                  type="button"
                  onClick={() => { setError(null); setStaffForm({ id: m.id, displayName: m.name, titleDe: m.titleDe, titleEn: m.titleEn, color: m.color, isBookableOnline: m.isBookableOnline, bookableFrom: m.bookableFrom }); }}
                  className="btn btn-ghost size-9 px-0"
                  aria-label="Edit"
                >
                  <Pencil className="size-4" />
                </button>
              )}
            </div>
            <p className="mt-4 flex items-start gap-2 text-sm text-fg-muted">
              <Clock className="mt-0.5 size-4 shrink-0 text-accent" /> {m.scheduleSummary}
            </p>
            {m.absences.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1.5">
                {m.absences.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 rounded-lg bg-danger/10 px-3 py-1.5 text-xs text-danger">
                    <CalendarOff className="size-3.5 shrink-0" />
                    <span className="flex-1">{KIND[a.kind]} · {a.label}</span>
                    <button type="button" onClick={() => startTransition(async () => setAffected({ name: m.name, list: await getAffectedForAbsence(a.id) }))} className="underline">
                      Appointments
                    </button>
                    <button type="button" onClick={() => confirm("Delete this absence?") && run(() => deleteAbsence(a.id))} aria-label="Delete">
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-fg-faint">{m.upcoming} upcoming appointments</p>
            <div className="mt-auto flex flex-wrap gap-2 pt-5">
              <button type="button" onClick={() => { setError(null); setSchedule({ member: m, input: { staffId: m.id, validFrom: today, days: m.schedule } }); }} className="btn btn-ghost h-10 px-3 text-sm">
                <Clock className="size-4" /> Working hours
              </button>
              <button
                type="button"
                onClick={() => { setError(null); setAbsence({ member: m, input: { staffId: m.id, kind: "sick", startDate: today, endDate: today, allDay: true, startTime: "", endTime: "", note: "" } }); }}
                className="btn btn-ghost h-10 px-3 text-sm"
              >
                <UserX className="size-4" /> Absence
              </button>
            </div>
          </article>
        ))}
        {canEditStaff && (
          <button
            type="button"
            onClick={() => { setError(null); setStaffForm({ displayName: "", titleDe: "", titleEn: "", color: "#0A7EA4", isBookableOnline: true, bookableFrom: today }); }}
            className="card flex min-h-48 flex-col items-center justify-center gap-2 border-dashed text-fg-muted hover:text-fg"
          >
            <Plus className="size-6" /> New team member
          </button>
        )}
      </div>

      {/* Staff */}
      <Sheet
        open={staffForm !== null}
        onClose={() => setStaffForm(null)}
        title={staffForm?.id ? "Edit team member" : "New team member"}
        footer={
          <div className="flex gap-2">
            <button type="button" disabled={pending} onClick={() => staffForm && run(() => saveStaff(staffForm), () => setStaffForm(null))} className="btn btn-primary h-11 flex-1">
              {pending && <Loader2 className="size-4 animate-spin" />} Save
            </button>
            {staffForm?.id && (
              <button type="button" onClick={() => confirm("Archive this person? They disappear from booking. The history stays.") && run(() => archiveStaff(staffForm.id!), () => setStaffForm(null))} className="btn btn-ghost h-11 text-danger">
                Archive
              </button>
            )}
          </div>
        }
      >
        {staffForm && (
          <div className="flex flex-col gap-4">
            {error && <Notice kind="error">{error}</Notice>}
            {staffForm.id && (() => {
              const member = members.find((x) => x.id === staffForm.id);
              return member ? <PhotoUpload staffId={member.id} name={member.name} color={member.color} photoUrl={member.photoUrl} /> : null;
            })()}
            <Field label="Name"><input value={staffForm.displayName} onChange={(e) => setStaffForm({ ...staffForm, displayName: e.target.value })} className="input" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Title (English)"><input value={staffForm.titleEn} onChange={(e) => setStaffForm({ ...staffForm, titleEn: e.target.value })} className="input" placeholder="e.g. Colourist" /></Field>
              <Field label="Title (German)"><input value={staffForm.titleDe} onChange={(e) => setStaffForm({ ...staffForm, titleDe: e.target.value })} className="input" /></Field>
              <Field label="Calendar colour"><input type="color" value={staffForm.color} onChange={(e) => setStaffForm({ ...staffForm, color: e.target.value })} className="input h-12 p-1" /></Field>
              <Field label="Bookable from"><input type="date" value={staffForm.bookableFrom} onChange={(e) => setStaffForm({ ...staffForm, bookableFrom: e.target.value })} className="input" /></Field>
            </div>
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" className="checkbox" checked={staffForm.isBookableOnline} onChange={(e) => setStaffForm({ ...staffForm, isBookableOnline: e.target.checked })} /> Bookable online
            </label>
            {!staffForm.id && <p className="text-xs text-fg-faint">Working hours start out as the opening hours. Assign services under Services.</p>}
          </div>
        )}
      </Sheet>

      {/* Schedule */}
      <Sheet
        open={schedule !== null}
        onClose={() => setSchedule(null)}
        title={schedule ? `Arbeitszeiten · ${schedule.member.name}` : ""}
        wide
        footer={
          <button type="button" disabled={pending} onClick={() => schedule && run(() => saveSchedule(schedule.input), () => setSchedule(null))} className="btn btn-primary h-11 w-full">
            {pending && <Loader2 className="size-4 animate-spin" />} Save
          </button>
        }
      >
        {schedule && (
          <div className="flex flex-col gap-4">
            {error && <Notice kind="error">{error}</Notice>}
            <Field label="Applies from" hint="Earlier weeks stay as they are (e.g. “from next month only Mon to Wed”).">
              <input type="date" value={schedule.input.validFrom} onChange={(e) => setSchedule({ ...schedule, input: { ...schedule.input, validFrom: e.target.value } })} className="input" />
            </Field>
            <ul className="flex flex-col gap-2">
              {schedule.input.days.map((d, i) => {
                const update = (patch: Partial<typeof d>) =>
                  setSchedule({ ...schedule, input: { ...schedule.input, days: schedule.input.days.map((x, j) => (j === i ? { ...x, ...patch } : x)) } });
                return (
                  <li key={d.weekday} className={cn("rounded-xl border border-fg/[0.07] p-3", !d.enabled && "opacity-60")}>
                    <label className="flex items-center gap-3">
                      <input type="checkbox" className="checkbox" checked={d.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
                      <span className="w-28 font-semibold">{WEEKDAYS[d.weekday - 1]}</span>
                      {!d.enabled && <span className="text-sm text-fg-faint">off</span>}
                    </label>
                    {d.enabled && (
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <Field label="Start"><input type="time" step={900} value={d.start} onChange={(e) => update({ start: e.target.value })} className="input h-11 min-h-0" /></Field>
                        <Field label="End"><input type="time" step={900} value={d.end} onChange={(e) => update({ end: e.target.value })} className="input h-11 min-h-0" /></Field>
                        <Field label="Break from"><input type="time" step={900} value={d.breakStart} onChange={(e) => update({ breakStart: e.target.value })} className="input h-11 min-h-0" /></Field>
                        <Field label="Break until"><input type="time" step={900} value={d.breakEnd} onChange={(e) => update({ breakEnd: e.target.value })} className="input h-11 min-h-0" /></Field>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Sheet>

      {/* Absence */}
      <Sheet
        open={absence !== null}
        onClose={() => setAbsence(null)}
        title={absence ? `Absence: ${absence.member.name}` : ""}
        footer={
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              absence &&
              startTransition(async () => {
                setError(null);
                const res = await addAbsence(absence.input);
                if (!res.ok) return setError(res.error);
                const name = absence.member.name;
                setAbsence(null);
                setAffected({ name, list: res.affected });
                router.refresh();
              })
            }
            className="btn btn-primary h-11 w-full"
          >
            {pending && <Loader2 className="size-4 animate-spin" />} Add
          </button>
        }
      >
        {absence && (
          <div className="flex flex-col gap-4">
            {error && <Notice kind="error">{error}</Notice>}
            <div className="flex flex-wrap gap-2">
              {Object.entries(KIND).map(([k, v]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setAbsence({ ...absence, input: { ...absence.input, kind: k as AbsenceInput["kind"] } })}
                  className={cn("rounded-full border px-3.5 py-2 text-sm", absence.input.kind === k ? "border-accent bg-accent font-semibold text-on-accent" : "border-fg/10 text-fg-muted")}
                >
                  {v}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" className="checkbox" checked={absence.input.allDay} onChange={(e) => setAbsence({ ...absence, input: { ...absence.input, allDay: e.target.checked } })} /> All day
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From"><input type="date" value={absence.input.startDate} onChange={(e) => setAbsence({ ...absence, input: { ...absence.input, startDate: e.target.value, endDate: e.target.value > absence.input.endDate ? e.target.value : absence.input.endDate } })} className="input" /></Field>
              <Field label="To"><input type="date" value={absence.input.endDate} onChange={(e) => setAbsence({ ...absence, input: { ...absence.input, endDate: e.target.value } })} className="input" /></Field>
              {!absence.input.allDay && (
                <>
                  <Field label="from time"><input type="time" step={900} value={absence.input.startTime} onChange={(e) => setAbsence({ ...absence, input: { ...absence.input, startTime: e.target.value } })} className="input" /></Field>
                  <Field label="until time"><input type="time" step={900} value={absence.input.endTime} onChange={(e) => setAbsence({ ...absence, input: { ...absence.input, endTime: e.target.value } })} className="input" /></Field>
                </>
              )}
            </div>
            <Field label="Note (internal)"><input value={absence.input.note} onChange={(e) => setAbsence({ ...absence, input: { ...absence.input, note: e.target.value } })} className="input" /></Field>
            <p className="text-xs text-fg-faint">Next you will see every affected appointment and who could take it over.</p>
          </div>
        )}
      </Sheet>

      {/* Affected appointments assistant */}
      <Sheet open={affected !== null} onClose={() => setAffected(null)} title={affected ? `Affected appointments: ${affected.name}` : ""} wide>
        {affected && <AffectedList list={affected.list} onDone={() => router.refresh()} />}
      </Sheet>
    </div>
  );
}

function AffectedList({ list, onDone }: { list: AffectedAppointment[]; onDone: () => void }) {
  const tz = useSalonTimeZone();
  const [done, setDone] = useState<Record<string, { text: string; cancelled: boolean }>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(list.map((a) => [a.id, a.alternatives[0]?.staffId ?? ""])));
  const [message, setMessage] = useState("Your stylist is unexpectedly away. Please book a new appointment, we look forward to seeing you!");
  const [pending, startTransition] = useTransition();

  if (!list.length) return <Notice kind="ok">No appointments affected. All done.</Notice>;
  const open = list.filter((a) => !done[a.id]);

  const handle = (id: string, fn: () => Promise<{ ok: boolean; error?: string }>, result: { text: string; cancelled: boolean }) =>
    startTransition(async () => {
      const res = await fn();
      // what failed stays open, so that it can be tried again or solved in another way
      setErrors((e) => ({ ...e, [id]: res.ok ? "" : (res.error ?? "Something went wrong.") }));
      if (res.ok) setDone((d) => ({ ...d, [id]: result }));
      onDone();
    });
  const cancel = (a: AffectedAppointment) => handle(a.id, () => cancelForAbsence(a.id, message, a.hasEmail), { text: cancelledText(a), cancelled: true });
  const handOver = (a: AffectedAppointment) => {
    const colleague = a.alternatives.find((x) => x.staffId === pick[a.id])?.name;
    handle(a.id, () => reassignAppointment(a.id, pick[a.id], a.hasEmail), { text: `Handed to ${colleague}${a.hasEmail ? ", client told" : ""}`, cancelled: false });
  };

  /** For clients the system cannot write to. Still there after cancelling, because then it is needed most. */
  const whatsapp = (a: AffectedAppointment) =>
    !a.hasEmail &&
    a.phone && (
      <a href={whatsappUrl(a.phone, `Hi ${a.clientName.split(" ")[0]}, ${message}`)} target="_blank" rel="noopener noreferrer" className="btn btn-ghost h-10 px-3 text-sm">
        <MessageCircle className="size-4" /> WhatsApp
      </a>
    );

  return (
    <div className="flex flex-col gap-5">
      <Notice>{counted(list.length, "appointment")} affected. Hand over to a colleague or cancel with a message.</Notice>
      <Field label="Message when cancelling">
        <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} className="input h-auto py-2.5" />
      </Field>
      {open.length > 1 && (
        <button
          type="button"
          disabled={pending}
          onClick={() => confirm(cancelAllQuestion(open)) && open.forEach(cancel)}
          className="btn btn-ghost h-10 self-start text-sm text-danger"
        >
          Cancel all open ones
        </button>
      )}
      <ul className="flex flex-col gap-3">
        {list.map((a) => (
          <li key={a.id} className={cn("rounded-2xl border border-fg/[0.07] p-4", done[a.id] && "opacity-70")}>
            <p className="font-semibold">{formatWhen(a.startsAt, "en", tz)}</p>
            <p className="text-sm text-fg-muted">
              {a.clientName} · {a.services.join(" + ")}
            </p>
            {errors[a.id] && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {errors[a.id]}
              </p>
            )}
            {done[a.id] ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="flex items-center gap-2 text-sm text-success">
                  <Check className="size-4 shrink-0" /> {done[a.id].text}
                </p>
                {done[a.id].cancelled && whatsapp(a)}
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {a.alternatives.length > 0 ? (
                  <>
                    <select value={pick[a.id]} onChange={(e) => setPick({ ...pick, [a.id]: e.target.value })} className="input h-10 min-h-0 w-auto py-0 text-sm">
                      {a.alternatives.map((alt) => (
                        <option key={alt.staffId} value={alt.staffId}>
                          to {alt.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => handOver(a)}
                      className="btn btn-primary h-10 px-4 text-sm"
                    >
                      Hand over
                    </button>
                  </>
                ) : (
                  <span className="text-sm text-fg-faint">Nobody is free at that time.</span>
                )}
                <button type="button" disabled={pending} onClick={() => cancel(a)} className="btn btn-ghost h-10 px-4 text-sm text-danger">
                  Cancel
                </button>
                {whatsapp(a)}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
