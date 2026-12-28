"use client";

import { ArrowLeft, ArrowRight, CalendarPlus, Check, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { startVerification, submitBooking } from "@/app/[lang]/book/actions";
import { StaffAvatar } from "@/components/ui/staff-avatar";
import { cn } from "@/components/ui/cn";
import { formatDuration, formatEuro, formatPhoneDisplay, formatPrice } from "@/lib/format";
import { format, getDictionary, localizedPath } from "@/lib/i18n";
import { getBookingDictionary } from "@/lib/i18n/booking";
import { t as tr, type Locale, type Translated } from "@/lib/i18n/locales";
import { useSalonTimeZone } from "@/components/salon-time";
import { formatWhen } from "@/lib/time/format-when";
import { localTimeOf } from "@/lib/time/local";
import { TimePicker } from "./time-picker";

export type FlowService = {
  id: string;
  slug: string;
  name: Translated;
  description: Translated | null;
  durationMinutes: number;
  priceType: "fixed" | "from" | "range" | "on_request";
  priceCents: number | null;
  priceMaxCents: number | null;
  bookingMode: "instant" | "request" | "offline";
};
export type FlowCategory = { id: string; slug: string; name: Translated; services: FlowService[] };
export type FlowStaff = { id: string; slug: string; displayName: string; title: Translated | null; photoUrl: string | null; color: string; serviceIds: string[] };

type Step = 0 | 1 | 2 | 3 | 4 | 5; // services, staff, time, details, code, done

type Form = { firstName: string; lastName: string; email: string; phone: string; note: string; policy: boolean; review: boolean; website: string };

export function BookingFlow({
  locale,
  categories,
  staff,
  initialServiceSlug,
  initialStaffSlug,
  phone,
  cancellationPolicy,
}: {
  locale: Locale;
  categories: FlowCategory[];
  staff: FlowStaff[];
  initialServiceSlug?: string;
  initialStaffSlug?: string;
  phone: string | null;
  cancellationPolicy: Translated | null;
}) {
  const t = getBookingDictionary(locale);
  const tz = useSalonTimeZone();
  const dict = getDictionary(locale);
  const allServices = useMemo(() => categories.flatMap((c) => c.services), [categories]);
  const initialService = allServices.find((s) => s.slug === initialServiceSlug);
  const initialStaff = staff.find((m) => m.slug === initialStaffSlug);

  const [step, setStep] = useState<Step>(0);
  const [category, setCategory] = useState(
    categories.find((c) => c.services.some((s) => s.id === initialService?.id))?.slug ?? categories[0]?.slug,
  );
  const [serviceIds, setServiceIds] = useState<string[]>(initialService ? [initialService.id] : []);
  const [staffId, setStaffId] = useState<string | null>(initialStaff?.id ?? null);
  const [staffChosen, setStaffChosen] = useState(Boolean(initialStaff));
  const [slot, setSlot] = useState<string | null>(null);
  const [form, setForm] = useState<Form>({ firstName: "", lastName: "", email: "", phone: "", note: "", policy: false, review: false, website: "" });
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Partial<Record<keyof Form | "code" | "form", string>>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ reference: string; status: string; startsAt: string; staffName: string; token: string; email: string } | null>(null);

  const selected = serviceIds.map((id) => allServices.find((s) => s.id === id)!).filter(Boolean);
  const eligibleStaff = staff.filter((m) => serviceIds.every((id) => m.serviceIds.includes(id)));
  const duration = selected.reduce((sum, s) => sum + s.durationMinutes, 0);
  const allFixed = selected.every((s) => s.priceType === "fixed");
  const total = selected.reduce((sum, s) => sum + (s.priceCents ?? 0), 0);
  const priceLabel = !selected.length
    ? ""
    : allFixed
      ? formatEuro(total, locale)
      : `${dict.services.from} ${formatEuro(total, locale)}`;
  const staffName = staffId ? staff.find((m) => m.id === staffId)?.displayName : null;

  const toggleService = (id: string) => {
    setSlot(null);
    setServiceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    if (staffId && !staff.find((m) => m.id === staffId)?.serviceIds.includes(id)) {
      setStaffId(null);
      setStaffChosen(false);
    }
  };

  const goto = (s: Step) => {
    setNotice(null);
    setStep(s);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const validateDetails = () => {
    const e: typeof errors = {};
    if (!form.firstName.trim()) e.firstName = t.details.required;
    if (!form.lastName.trim()) e.lastName = t.details.required;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) e.email = t.details.invalidEmail;
    if (form.phone.replace(/\D/g, "").length < 6) e.phone = t.details.invalidPhone;
    if (!form.policy) e.policy = t.details.required;
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const book = (withCode?: string) =>
    startTransition(async () => {
      const res = await submitBooking({
        locale,
        serviceIds,
        staffId,
        startsAt: slot!,
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        phone: form.phone,
        note: form.note || undefined,
        policyAccepted: form.policy as true,
        reviewConsent: form.review,
        code: withCode,
        website: form.website || undefined,
      });
      if (res.ok) {
        setResult(res);
        goto(5);
        return;
      }
      if (res.error === "invalid_code") return setErrors({ code: t.code.wrong });
      if (res.error === "invalid_phone") {
        setErrors({ phone: t.details.invalidPhone });
        return goto(3);
      }
      if (res.error === "slot_taken" || res.error === "slot_unavailable") {
        setSlot(null);
        setReloadKey((k) => k + 1);
        goto(2);
        setNotice(t.errors[res.error]);
        return;
      }
      setErrors({ form: t.errors[res.error] ?? t.errors.generic });
    });

  const submitDetails = () => {
    if (!validateDetails()) return;
    startTransition(async () => {
      const res = await startVerification({ email: form.email, locale, website: form.website || undefined });
      if (!res.ok) return setErrors({ form: t.errors[res.error] ?? t.details.invalidEmail });
      if (res.verified) return book();
      setCode("");
      goto(4);
    });
  };

  const resend = () =>
    startTransition(async () => {
      const res = await startVerification({ email: form.email, locale, website: form.website || undefined });
      setNotice(res.ok ? t.code.resent : (t.errors[res.error] ?? t.errors.generic));
    });

  // ── Done ───────────────────────────────────────────────────────────────
  if (step === 5 && result) {
    const requested = result.status === "requested";
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <span className="mx-auto flex size-20 items-center justify-center rounded-full bg-accent text-on-accent">
          <Check className="size-9" strokeWidth={2.5} aria-hidden />
        </span>
        <h1 className="heading-lg mt-8">{requested ? t.done.requestedTitle : t.done.title}</h1>
        <p className="mt-4 text-lg text-fg-muted">{format(requested ? t.done.requestedLead : t.done.lead, { email: result.email })}</p>
        <div className="card mt-10 p-6 text-left">
          <p className="font-display text-2xl text-accent-strong">{formatWhen(result.startsAt, locale, tz)}</p>
          <p className="mt-2 text-fg-muted">
            {selected.map((s) => tr(s.name, locale)).join(" + ")} · {result.staffName}
          </p>
          <p className="mt-4 text-sm text-fg-faint">
            {t.done.reference}: <span className="font-mono tracking-[0.2em] text-fg">{result.reference}</span>
          </p>
        </div>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <a href={`/api/ics/${result.token}`} className="btn btn-primary h-13">
            <CalendarPlus className="size-4" aria-hidden /> {t.done.calendar}
          </a>
          <Link href={localizedPath(locale, `/book/manage/${result.token}`)} className="btn btn-ghost h-13">
            {t.done.manage}
          </Link>
        </div>
        <Link href={localizedPath(locale, "/")} className="mt-8 inline-block text-sm text-fg-muted underline-offset-4 hover:underline">
          {t.done.home}
        </Link>
      </div>
    );
  }

  // ── Steps ──────────────────────────────────────────────────────────────
  const stepIndex = Math.min(step, 3);
  const canContinue =
    (step === 0 && selected.length > 0 && eligibleStaff.length > 0) || (step === 1 && staffChosen) || (step === 2 && Boolean(slot));
  const primary =
    step < 3
      ? { label: t.next, onClick: () => goto((step + 1) as Step), disabled: !canContinue }
      : step === 3
        ? { label: t.details.submit, onClick: submitDetails, disabled: pending }
        : { label: t.code.submit, onClick: () => book(code), disabled: pending || code.length !== 6 };

  const summaryNode = (
      <div className="mt-4 flex flex-col gap-4 text-sm">
        {selected.length === 0 && <p className="text-fg-faint">—</p>}
        {selected.map((s) => (
          <div key={s.id} className="flex justify-between gap-4">
            <span>{tr(s.name, locale)}</span>
            <span className="shrink-0 text-accent-strong tabular-nums">{formatPrice(s, locale, dict)}</span>
          </div>
        ))}
        {selected.length > 0 && (
          <div className="flex justify-between border-t border-fg/10 pt-4 text-fg-muted">
            <span>{t.summary.duration}</span>
            <span>{formatDuration(duration, dict)}</span>
          </div>
        )}
        {staffChosen && (
          <div className="flex justify-between text-fg-muted">
            <span>{t.steps[1]}</span>
            <span className="text-fg">{staffName ?? t.staff.any.split(",")[0]}</span>
          </div>
        )}
        {slot && (
          <div className="rounded-xl bg-accent/10 px-3 py-2 text-accent-strong">{formatWhen(slot, locale, tz)}</div>
        )}
        {selected.length > 0 && (
          <div className="flex justify-between border-t border-fg/10 pt-4 text-base font-semibold">
            <span>{t.summary.total}</span>
            <span className="text-accent-strong">{priceLabel}</span>
          </div>
        )}
      </div>
    );

  return (
    <div className="grid grid-cols-1 gap-10 pb-36 lg:grid-cols-12 lg:pb-10">
      <div className="min-w-0 lg:col-span-8">
        {/* Stepper */}
        <ol className="flex items-center gap-2" aria-label={t.title}>
          {t.steps.map((label, i) => {
            const done = i < stepIndex;
            const current = i === stepIndex;
            return (
              <li key={label} className="flex flex-1 items-center gap-2">
                <button
                  type="button"
                  disabled={!done}
                  onClick={() => goto(i as Step)}
                  className={cn("flex items-center gap-2 text-sm", current ? "text-fg" : done ? "text-accent" : "text-fg-faint")}
                  aria-current={current ? "step" : undefined}
                >
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
                      current ? "border-accent bg-accent text-on-accent" : done ? "border-accent/50 text-accent" : "border-fg/15",
                    )}
                  >
                    {done ? <Check className="size-4" aria-hidden /> : i + 1}
                  </span>
                  <span className={cn("hidden font-semibold sm:inline", !current && "sm:hidden md:inline")}>{label}</span>
                </button>
                {i < 3 && <span className={cn("h-px flex-1", done ? "bg-accent/50" : "bg-fg/10")} aria-hidden />}
              </li>
            );
          })}
        </ol>

        {step > 0 && (
          <button type="button" onClick={() => goto((step === 4 ? 3 : step - 1) as Step)} className="mt-8 inline-flex items-center gap-2 text-sm text-fg-muted hover:text-fg">
            <ArrowLeft className="size-4" aria-hidden /> {t.back}
          </button>
        )}

        {notice && (
          <p role="status" className="mt-6 rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm text-accent-strong">
            {notice}
          </p>
        )}

        {/* 1 – Services */}
        {step === 0 && (
          <section className="mt-8">
            <h2 className="heading-md">{t.service.title}</h2>
            <p className="mt-2 text-sm text-fg-muted">{t.service.hint}</p>
            <div className="mt-6 flex gap-2" role="tablist">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={category === c.slug}
                  onClick={() => setCategory(c.slug)}
                  className={cn(
                    "h-11 rounded-full border px-5 text-sm font-semibold transition-colors",
                    category === c.slug ? "border-fg bg-fg text-panel" : "border-line bg-panel text-fg-muted hover:text-fg",
                  )}
                >
                  {tr(c.name, locale)}
                  {c.services.some((s) => serviceIds.includes(s.id)) && category !== c.slug && <span className="ml-2 inline-block size-1.5 rounded-full bg-accent align-middle" />}
                </button>
              ))}
            </div>
            <ul className="card mt-5 divide-y divide-line overflow-hidden">
              {categories
                .find((c) => c.slug === category)
                ?.services.filter((s) => s.bookingMode !== "offline")
                .map((s) => {
                  const on = serviceIds.includes(s.id);
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => toggleService(s.id)}
                        className={cn("flex w-full items-center gap-4 px-4 py-4 text-left transition-colors sm:px-5", on ? "bg-accent/[0.07]" : "hover:bg-page")}
                      >
                        <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border", on ? "border-accent bg-accent text-on-accent" : "border-fg/25")}>
                          {on && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{tr(s.name, locale)}</span>
                          <span className="mt-0.5 block text-sm text-fg-faint">
                            {formatDuration(s.durationMinutes, dict)}
                            {s.description && <> · {tr(s.description, locale)}</>}
                          </span>
                          {on && s.bookingMode === "request" && <span className="mt-1 block text-xs text-accent-strong">{t.service.requestNote}</span>}
                        </span>
                        <span className="shrink-0 font-semibold whitespace-nowrap text-accent-strong tabular-nums">{formatPrice(s, locale, dict)}</span>
                      </button>
                    </li>
                  );
                })}
            </ul>
            {selected.length > 0 && eligibleStaff.length === 0 && <p className="mt-4 text-sm text-danger">{t.service.noCommonStaff}</p>}
          </section>
        )}

        {/* 2 – Staff */}
        {step === 1 && (
          <section className="mt-8">
            <h2 className="heading-md">{t.staff.title}</h2>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {[{ id: null as string | null, label: t.staff.any, sub: t.staff.anyHint, member: null as FlowStaff | null }, ...eligibleStaff.map((m) => ({ id: m.id as string | null, label: m.displayName, sub: m.title ? tr(m.title, locale) : "", member: m as FlowStaff | null }))].map(
                (o) => {
                  const on = staffChosen && staffId === o.id;
                  return (
                    <li key={o.id ?? "any"} className={o.id === null ? "sm:col-span-2" : undefined}>
                      <button
                        type="button"
                        onClick={() => {
                          setStaffId(o.id);
                          setStaffChosen(true);
                          setSlot(null);
                          goto(2);
                        }}
                        className={cn("card flex w-full items-center gap-4 p-4 text-left transition-colors", on ? "border-accent" : "hover:border-accent/50")}
                      >
                        {o.member ? (
                          <StaffAvatar name={o.member.displayName} photoUrl={o.member.photoUrl} color={o.member.color} size={64} />
                        ) : (
                          <span className="flex size-16 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-panel text-accent-strong">
                            <Sparkles className="size-6" aria-hidden />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block font-display text-xl">{o.label}</span>
                          {o.sub && <span className="block text-sm text-fg-muted">{o.sub}</span>}
                        </span>
                        <ArrowRight className="size-4 text-fg-faint" aria-hidden />
                      </button>
                    </li>
                  );
                },
              )}
            </ul>
          </section>
        )}

        {/* 3 – Time */}
        {step === 2 && (
          <section className="mt-8">
            <h2 className="heading-md mb-6">{t.time.title}</h2>
            <TimePicker
              locale={locale}
              serviceIds={serviceIds}
              staffId={staffId}
              selected={slot}
              reloadKey={reloadKey}
              onSelect={(iso) => {
                setSlot(iso);
                goto(3);
              }}
            />
          </section>
        )}

        {/* 4 – Details */}
        {step === 3 && (
          <form
            className="mt-8"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submitDetails();
            }}
          >
            <h2 className="heading-md">{t.details.title}</h2>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <Field label={t.details.firstName} error={errors.firstName}>
                <input autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="input" required />
              </Field>
              <Field label={t.details.lastName} error={errors.lastName}>
                <input autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="input" required />
              </Field>
              <Field label={t.details.email} hint={t.details.emailHint} error={errors.email}>
                <input type="email" inputMode="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="input" required />
              </Field>
              <Field label={t.details.phone} hint={t.details.phoneHint} error={errors.phone}>
                <input type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input" placeholder="+49 …" required />
              </Field>
              <Field label={t.details.note} className="sm:col-span-2">
                <textarea rows={3} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className="input h-auto py-3" placeholder={t.details.notePlaceholder} />
              </Field>
            </div>
            <div className="mt-6 flex flex-col gap-4">
              <label className="flex gap-3 text-sm leading-relaxed text-fg-muted">
                <input type="checkbox" checked={form.policy} onChange={(e) => setForm({ ...form, policy: e.target.checked })} className="checkbox" />
                <span>
                  {t.details.policy}
                  {cancellationPolicy && <span className="mt-1 block text-fg-faint">{tr(cancellationPolicy, locale)}</span>}
                  {errors.policy && <span className="block text-danger">{errors.policy}</span>}
                </span>
              </label>
              {/* honeypot: off-screen for people, irresistible for form-filling bots */}
              <div aria-hidden className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden">
                <label>
                  Website
                  <input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
                </label>
              </div>
              <label className="flex gap-3 text-sm leading-relaxed text-fg-muted">
                <input type="checkbox" checked={form.review} onChange={(e) => setForm({ ...form, review: e.target.checked })} className="checkbox" />
                <span>{t.details.review}</span>
              </label>
            </div>
            {errors.form && <p className="mt-5 text-sm text-danger" role="alert">{errors.form}</p>}
            <button type="submit" className="hidden" />
          </form>
        )}

        {/* 5 – Code */}
        {step === 4 && (
          <form
            className="mt-8 max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 6) book(code);
            }}
          >
            <h2 className="heading-md">{t.code.title}</h2>
            <p className="mt-2 text-fg-muted">{format(t.code.lead, { email: form.email })}</p>
            <Field label={t.code.label} error={errors.code} className="mt-6">
              <input
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="input h-16 text-center font-mono text-3xl tracking-[0.5em]"
              />
            </Field>
            {errors.form && <p className="mt-4 text-sm text-danger" role="alert">{errors.form}</p>}
            <button type="button" onClick={resend} disabled={pending} className="mt-5 text-sm text-accent-strong underline-offset-4 hover:underline">
              {t.code.resend}
            </button>
          </form>
        )}
      </div>

      {/* Summary (desktop card, mobile bottom bar) */}
      <aside className="lg:col-span-4">
        <div className="card sticky top-28 hidden p-6 lg:block">
          <h3 className="text-xs font-semibold text-fg-muted">{t.summary.title}</h3>
          {summaryNode}
          <button type="button" onClick={primary.onClick} disabled={primary.disabled} className="btn btn-primary mt-6 h-13 w-full disabled:opacity-40">
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {primary.label}
          </button>
          <p className="mt-4 text-center text-xs text-fg-faint">{t.summary.payInSalon}</p>
        </div>
      </aside>

      <div className="float-bar fixed inset-x-0 bottom-0 z-40 lg:hidden">
        {selected.length > 0 && (
          <p className="mb-2 flex justify-between text-sm">
            <span className="truncate text-fg-muted">
              {t.service.selected(selected.length)} · {formatDuration(duration, dict)}
              {slot && ` · ${localTimeOf(new Date(slot), tz)}`}
            </span>
            <span className="font-semibold text-accent-strong">{priceLabel}</span>
          </p>
        )}
        {step !== 1 && step !== 2 ? (
          <button
            type="button"
            onClick={primary.onClick}
            disabled={primary.disabled}
            className="btn btn-primary h-13 w-full text-base disabled:bg-well disabled:bg-none disabled:text-fg-faint disabled:shadow-none"
          >
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {primary.label}
          </button>
        ) : (
          phone && (
            <a href={`tel:${phone}`} className="block py-2 text-center text-sm text-fg-muted">
              {formatPhoneDisplay(phone)}
            </a>
          )
        )}
      </div>
    </div>
  );

}

function Field({ label, hint, error, className, children }: { label: string; hint?: string; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-2", className)}>
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {error ? <span className="text-sm text-danger">{error}</span> : hint ? <span className="text-xs text-fg-faint">{hint}</span> : null}
    </label>
  );
}
