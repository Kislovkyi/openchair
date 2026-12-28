"use client";

import { Check, Loader2, MessageCircle, Search, UserPlus } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { createAppointment, findClients } from "@/app/admin/actions/appointments";
import { cn } from "@/components/ui/cn";
import { whatsappUrl } from "@/lib/format";
import { formatWhen } from "@/lib/time/format-when";
import { zonedInstant } from "@/lib/time/local";
import { SlotPicker } from "./slot-picker";
import { Field, Notice, Sheet, SOURCE, type StaffSource } from "./ui";

export type Catalog = {
  categories: { id: string; name: string; services: { id: string; name: string; durationMinutes: number }[] }[];
  staff: { id: string; name: string; color: string; serviceIds: string[] }[];
};

type FoundClient = { id: string; name: string; phone: string | null; email: string | null; isBlocked: boolean };

export function NewAppointmentSheet({
  open,
  onClose,
  catalog,
  date,
  initialStaffId,
  initialTime,
  tz,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  catalog: Catalog;
  date: string;
  initialStaffId: string | null;
  initialTime: string | null;
  tz: string;
  onCreated: () => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundClient[]>([]);
  const [client, setClient] = useState<FoundClient | null>(null);
  const [newClient, setNewClient] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [staffId, setStaffId] = useState("");
  const [day, setDay] = useState(date);
  const [slot, setSlot] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [manualTime, setManualTime] = useState("");
  const [source, setSource] = useState<StaffSource>("phone");
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ reference: string; manageUrl: string; startsAt: string; staff: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // reset whenever the sheet opens
  useEffect(() => {
    if (!open) return;
    /* eslint-disable react-hooks/set-state-in-effect -- form reset on open */
    setQuery("");
    setFound([]);
    setClient(null);
    setNewClient(false);
    setFirstName("");
    setLastName("");
    setPhone("");
    setEmail("");
    setServiceIds([]);
    setStaffId(initialStaffId ?? "");
    setDay(date);
    setSlot(null);
    setManual(Boolean(initialTime));
    setManualTime(initialTime ?? "");
    setSource("phone");
    setNote("");
    setNotify(true);
    setError(null);
    setCreated(null);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [open, date, initialStaffId, initialTime]);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const t = setTimeout(() => findClients(query).then(setFound), 250);
    return () => clearTimeout(t);
  }, [query]);

  const eligibleStaff = catalog.staff.filter((m) => serviceIds.every((id) => m.serviceIds.includes(id)));
  const staffOk = eligibleStaff.some((m) => m.id === staffId);
  const hasEmail = Boolean(client?.email || (newClient && email));
  const startsAt = manual ? (manualTime ? zonedInstant(day, manualTime, tz).toISOString() : null) : slot;
  const ready = (client || (newClient && firstName.trim())) && serviceIds.length && staffOk && startsAt;

  const toggle = (id: string) => {
    setSlot(null);
    setServiceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  };

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const res = await createAppointment({
        clientId: client?.id,
        firstName: newClient ? firstName : undefined,
        lastName: newClient ? lastName : undefined,
        phone: newClient ? phone : undefined,
        email: newClient ? email : undefined,
        serviceIds,
        staffId,
        startsAt: startsAt!,
        force: manual,
        source,
        note: note || undefined,
        notify: notify && hasEmail,
      });
      if (!res.ok) return setError(res.error);
      setCreated({ reference: res.reference, manageUrl: res.manageUrl, startsAt: startsAt!, staff: catalog.staff.find((m) => m.id === staffId)?.name ?? "" });
      onCreated();
    });

  const clientPhone = client?.phone ?? (newClient ? phone : null);
  const clientFirst = client ? client.name.split(" ")[0] : firstName;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New appointment"
      wide
      footer={
        !created && (
          <button type="button" onClick={submit} disabled={!ready || pending} className="btn btn-primary h-12 w-full disabled:opacity-40">
            {pending && <Loader2 className="size-4 animate-spin" />} Add appointment
          </button>
        )
      }
    >
      {created ? (
        <div className="flex flex-col items-start gap-4">
          <span className="flex size-14 items-center justify-center rounded-full bg-accent text-on-accent">
            <Check className="size-7" strokeWidth={2.5} />
          </span>
          <p className="font-display text-2xl">Added</p>
          <p className="text-fg-muted">
            {formatWhen(created.startsAt, "en", tz)} · {created.staff} · <span className="font-mono">{created.reference}</span>
          </p>
          {hasEmail && notify && <Notice kind="ok">The confirmation email is on its way.</Notice>}
          {clientPhone && (
            <a
              href={whatsappUrl(clientPhone, `Hi ${clientFirst}, your appointment is booked: ${formatWhen(created.startsAt, "en", tz)} with ${created.staff}. View or cancel it here: ${created.manageUrl}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost"
            >
              <MessageCircle className="size-4" /> Send confirmation on WhatsApp
            </a>
          )}
          <button type="button" onClick={onClose} className="btn btn-primary">
            Done
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-7">
          {/* Client */}
          <section className="flex flex-col gap-3">
            <p className="text-sm font-semibold">Client</p>
            {client ? (
              <div className="flex items-center justify-between rounded-xl border border-accent/40 bg-accent/10 px-4 py-3">
                <div>
                  <p className="font-semibold">{client.name}</p>
                  <p className="text-xs text-fg-muted">{[client.phone, client.email].filter(Boolean).join(" · ")}</p>
                  {client.isBlocked && <p className="text-xs text-danger">Blocked from online booking</p>}
                </div>
                <button type="button" onClick={() => setClient(null)} className="text-sm text-accent-strong">
                  Change
                </button>
              </div>
            ) : newClient ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="First name">
                  <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className="input" autoFocus />
                </Field>
                <Field label="Last name">
                  <input value={lastName} onChange={(e) => setLastName(e.target.value)} className="input" />
                </Field>
                <Field label="Phone">
                  <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" placeholder="0176 …" />
                </Field>
                <Field label="Email (optional)">
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
                </Field>
                <button type="button" onClick={() => setNewClient(false)} className="col-span-2 justify-self-start text-sm text-accent-strong">
                  Search existing clients
                </button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-fg-faint" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone or email" className="input pl-10" />
                </div>
                {query.trim().length >= 2 && (
                  <ul className="flex flex-col gap-1">
                    {found.map((c) => (
                      <li key={c.id}>
                        <button type="button" onClick={() => setClient(c)} className="w-full rounded-xl px-3 py-2.5 text-left hover:bg-fg/5">
                          <span className="font-medium">{c.name}</span>
                          <span className="block text-xs text-fg-faint">{[c.phone, c.email].filter(Boolean).join(" · ")}</span>
                        </button>
                      </li>
                    ))}
                    {!found.length && <li className="px-3 text-sm text-fg-faint">No match.</li>}
                  </ul>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setNewClient(true);
                    const looksLikePhone = /\d{4,}/.test(query);
                    if (looksLikePhone) setPhone(query);
                    else setFirstName(query.split(" ")[0] ?? "");
                    if (!looksLikePhone) setLastName(query.split(" ").slice(1).join(" "));
                  }}
                  className="btn btn-ghost h-10 self-start text-sm"
                >
                  <UserPlus className="size-4" /> New client
                </button>
              </>
            )}
          </section>

          {/* Services */}
          <section className="flex flex-col gap-3">
            <p className="text-sm font-semibold">Service</p>
            {catalog.categories.map((c) => (
              <div key={c.id}>
                <p className="mb-2 text-sm text-fg-muted">{c.name}</p>
                <div className="flex flex-wrap gap-2">
                  {c.services.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggle(s.id)}
                      aria-pressed={serviceIds.includes(s.id)}
                      className={cn(
                        "rounded-full border px-3.5 py-2 text-sm",
                        serviceIds.includes(s.id) ? "border-accent bg-accent font-semibold text-on-accent" : "border-fg/10 text-fg-muted hover:text-fg",
                      )}
                    >
                      {s.name} <span className="opacity-60">· {s.durationMinutes}′</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>

          {/* Who & when */}
          <section className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="With">
                <select value={staffId} onChange={(e) => { setStaffId(e.target.value); setSlot(null); }} className="input">
                  <option value="">Choose</option>
                  {catalog.staff.map((m) => (
                    <option key={m.id} value={m.id} disabled={serviceIds.length > 0 && !eligibleStaff.includes(m)}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Date">
                <input type="date" value={day} onChange={(e) => { setDay(e.target.value); setSlot(null); }} className="input" />
              </Field>
            </div>
            {staffId && serviceIds.length > 0 && !staffOk && <Notice kind="error">This person does not offer all the selected services.</Notice>}
            {manual ? (
              <Field label="Time" hint="Also possible outside free times. Overlaps are impossible.">
                <input type="time" step={300} value={manualTime} onChange={(e) => setManualTime(e.target.value)} className="input" />
              </Field>
            ) : (
              staffOk && <SlotPicker date={day} serviceIds={serviceIds} staffId={staffId} selected={slot} onSelect={setSlot} />
            )}
            <button type="button" onClick={() => setManual((v) => !v)} className="self-start text-sm text-accent-strong">
              {manual ? "Show free times" : "Enter the time by hand"}
            </button>
          </section>

          <section className="grid grid-cols-2 gap-3">
            <Field label="Source">
              <select value={source} onChange={(e) => setSource(e.target.value as StaffSource)} className="input">
                {Object.entries(SOURCE)
                  .filter(([k]) => k !== "online")
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Note (internal)">
              <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
            </Field>
            {hasEmail && (
              <label className="col-span-2 flex items-center gap-3 text-sm">
                <input type="checkbox" className="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Send a confirmation email
              </label>
            )}
          </section>

          {error && <Notice kind="error">{error}</Notice>}
        </div>
      )}
    </Sheet>
  );
}
