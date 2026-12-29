"use client";

import { Archive, Loader2, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { archiveService, cancelPriceChange, saveService, type ServiceInput } from "@/app/admin/actions/services";
import { cn } from "@/components/ui/cn";
import { counted, formatDuration, formatPrice } from "@/lib/format";
import { getDictionary } from "@/lib/i18n";
import { Field, Notice, Sheet } from "./ui";

export type ServiceRow = {
  id: string;
  categoryId: string;
  name: { en: string; de?: string };
  description: { en: string; de?: string } | null;
  durationMinutes: number;
  bufferAfterMinutes: number;
  priceType: "fixed" | "from" | "range" | "on_request";
  priceCents: number | null;
  priceMaxCents: number | null;
  bookingMode: "instant" | "request" | "offline";
  isActive: boolean;
  staffIds: string[];
  pendingChange: { id: string; effectiveFrom: string; label: string } | null;
};

const dict = getDictionary("en");
const euro = (c: number | null) => (c === null ? "" : (c / 100).toString().replace(".", ","));
const MODE: Record<string, string> = { instant: "Instant booking", request: "On request only", offline: "Not bookable online" };

export function ServicesManager({
  categories,
  services,
  staff,
}: {
  categories: { id: string; name: string }[];
  services: ServiceRow[];
  staff: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<ServiceInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const open = (svc?: ServiceRow, categoryId?: string) => {
    setError(null);
    setEditing(
      svc
        ? {
            id: svc.id,
            categoryId: svc.categoryId,
            nameEn: svc.name.en,
            nameDe: svc.name.de ?? "",
            descDe: svc.description?.de ?? "",
            descEn: svc.description?.en ?? "",
            durationMinutes: svc.durationMinutes,
            bufferAfterMinutes: svc.bufferAfterMinutes,
            priceType: svc.priceType,
            price: euro(svc.priceCents),
            priceMax: euro(svc.priceMaxCents),
            bookingMode: svc.bookingMode,
            isActive: svc.isActive,
            staffIds: svc.staffIds,
            effectiveFrom: "",
          }
        : {
            categoryId: categoryId ?? categories[0].id,
            nameDe: "",
            nameEn: "",
            descDe: "",
            descEn: "",
            durationMinutes: 30,
            bufferAfterMinutes: 0,
            priceType: "fixed",
            price: "",
            priceMax: "",
            bookingMode: "instant",
            isActive: true,
            staffIds: staff.map((m) => m.id),
            effectiveFrom: "",
          },
    );
  };

  const save = () =>
    editing &&
    startTransition(async () => {
      const res = await saveService(editing);
      if (!res.ok) return setError(res.error);
      setEditing(null);
      setNotice(res.scheduled ? "Saved. The new price applies from the chosen date." : "Saved. Online booking is up to date.");
      router.refresh();
    });

  const set = <K extends keyof ServiceInput>(key: K, value: ServiceInput[K]) => setEditing((e) => (e ? { ...e, [key]: value } : e));

  return (
    <div className="flex flex-col gap-8 px-4 pb-12 sm:px-8">
      {notice && <Notice kind="ok">{notice}</Notice>}
      {categories.map((c) => (
        <section key={c.id}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-2xl">{c.name}</h2>
            <button type="button" onClick={() => open(undefined, c.id)} className="btn btn-ghost h-9 px-3 text-sm">
              <Plus className="size-4" /> Service
            </button>
          </div>
          <ul className="divide-y divide-fg/[0.06] overflow-hidden rounded-2xl border border-fg/[0.07] bg-panel">
            {services
              .filter((s) => s.categoryId === c.id)
              .map((s) => (
                <li key={s.id} className={cn("flex items-center gap-4 px-4 py-3", !s.isActive && "opacity-50")}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.name.en}</p>
                    <p className="truncate text-xs text-fg-muted">
                      {formatDuration(s.durationMinutes, dict)} · {MODE[s.bookingMode]} · {counted(s.staffIds.length, "person", "people")}
                      {!s.isActive && " · not in online booking"}
                    </p>
                    {s.pendingChange && (
                      <p className="mt-1 text-xs text-accent-strong">
                        From {s.pendingChange.effectiveFrom.split("-").reverse().join(".")}: {s.pendingChange.label}{" "}
                        <button type="button" onClick={() => startTransition(async () => { await cancelPriceChange(s.pendingChange!.id); router.refresh(); })} className="underline">
                          undo
                        </button>
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 font-semibold text-accent-strong tabular-nums">{formatPrice(s, "en", dict)}</span>
                  <button type="button" onClick={() => open(s)} className="btn btn-ghost size-9 shrink-0 px-0" aria-label="Edit">
                    <Pencil className="size-4" />
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}

      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit service" : "New service"}
        wide
        footer={
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={pending} className="btn btn-primary h-11 flex-1">
              {pending && <Loader2 className="size-4 animate-spin" />} Save
            </button>
            {editing?.id && (
              <button
                type="button"
                onClick={() =>
                  confirm("Archive this service? It disappears from booking. Past appointments stay.") &&
                  startTransition(async () => {
                    await archiveService(editing.id!);
                    setEditing(null);
                    router.refresh();
                  })
                }
                className="btn btn-ghost h-11 text-danger"
              >
                <Archive className="size-4" /> Archive
              </button>
            )}
          </div>
        }
      >
        {editing && (
          <div className="flex flex-col gap-5">
            {error && <Notice kind="error">{error}</Notice>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name (English)"><input value={editing.nameEn} onChange={(e) => set("nameEn", e.target.value)} className="input" /></Field>
              <Field label="Name (German)"><input value={editing.nameDe} onChange={(e) => set("nameDe", e.target.value)} className="input" /></Field>
              <Field label="Description (English)"><input value={editing.descEn} onChange={(e) => set("descEn", e.target.value)} className="input" /></Field>
              <Field label="Description (German)"><input value={editing.descDe} onChange={(e) => set("descDe", e.target.value)} className="input" /></Field>
              <Field label="Category">
                <select value={editing.categoryId} onChange={(e) => set("categoryId", e.target.value)} className="input">
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Booking">
                <select value={editing.bookingMode} onChange={(e) => set("bookingMode", e.target.value as ServiceRow["bookingMode"])} className="input">
                  {Object.entries(MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="Duration (minutes)"><input type="number" min={5} step={5} value={editing.durationMinutes} onChange={(e) => set("durationMinutes", Number(e.target.value))} className="input" /></Field>
              <Field label="Buffer afterwards (minutes)" hint="e.g. cleaning up. Blocks the chair, not the client."><input type="number" min={0} step={5} value={editing.bufferAfterMinutes} onChange={(e) => set("bufferAfterMinutes", Number(e.target.value))} className="input" /></Field>
            </div>

            <div className="rounded-2xl border border-fg/[0.07] p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Price type">
                  <select value={editing.priceType} onChange={(e) => set("priceType", e.target.value as ServiceRow["priceType"])} className="input">
                    <option value="fixed">Fixed price</option>
                    <option value="from">from …</option>
                    <option value="range">range</option>
                    <option value="on_request">on request</option>
                  </select>
                </Field>
                {editing.priceType !== "on_request" && (
                  <Field label={editing.priceType === "range" ? "Price from (€)" : "Price (€)"}><input inputMode="decimal" value={editing.price} onChange={(e) => set("price", e.target.value)} className="input" /></Field>
                )}
                {editing.priceType === "range" && (
                  <Field label="Price up to (€)"><input inputMode="decimal" value={editing.priceMax} onChange={(e) => set("priceMax", e.target.value)} className="input" /></Field>
                )}
              </div>
              {editing.id && (
                <Field label="New price applies from (optional)" hint="Empty means now. Booked appointments always keep their price." className="mt-3">
                  <input type="date" value={editing.effectiveFrom} onChange={(e) => set("effectiveFrom", e.target.value)} className="input" />
                </Field>
              )}
            </div>

            <div>
              <p className="text-sm font-semibold text-fg">Who offers this service?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {staff.map((m) => {
                  const on = editing.staffIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => set("staffIds", on ? editing.staffIds.filter((x) => x !== m.id) : [...editing.staffIds, m.id])}
                      className={cn("rounded-full border px-3.5 py-2 text-sm", on ? "border-accent bg-accent font-semibold text-on-accent" : "border-fg/10 text-fg-muted")}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" className="checkbox" checked={editing.isActive} onChange={(e) => set("isActive", e.target.checked)} /> Show in online booking
            </label>
          </div>
        )}
      </Sheet>
    </div>
  );
}
