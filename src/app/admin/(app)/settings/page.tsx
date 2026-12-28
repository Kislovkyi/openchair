import { asc, gte } from "drizzle-orm";
import { Trash2 } from "lucide-react";
import { addClosure, removeClosure, saveBookingRules, saveOpeningHours, saveSalonData } from "@/app/admin/actions/settings";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader } from "@/components/admin/ui";
import { formatPhoneDisplay } from "@/lib/format";
import type { Translated } from "@/lib/i18n/locales";
import { localDateOf } from "@/lib/time/local";
import { getSettings } from "@/server/admin/data";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Settings" };
// The selects on this page have a key, because React resets a form after its action, and a select
// goes back to the value it was created with. Saving a second time would undo the first.

/** The one that is set may have an old name that the list does not have. */
const timeZones = (current: string) => [...new Set([current, ...Intl.supportedValuesOf("timeZone")])].sort();
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default async function SettingsPage() {
  await requireUser("settings.manage");
  const settings = await getSettings();
  const today = localDateOf(new Date(), settings.timezone);
  const [hours, closures] = await Promise.all([
    db.select().from(s.openingHours),
    db.select().from(s.calendarExceptions).where(gte(s.calendarExceptions.date, today)).orderBy(asc(s.calendarExceptions.date)),
  ]);
  const policy = settings.cancellationPolicy as Translated | null;

  return (
    <>
      <PageHeader title="Settings" subtitle="Rules for online booking, opening hours and salon details." />
      <div className="grid gap-6 px-4 pb-12 sm:px-8 xl:grid-cols-2">
        <section className="card p-5 sm:p-6">
          <h2 className="font-display text-xl">Online booking</h2>
          <ActionForm action={saveBookingRules} className="mt-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Slot length (min)">
                <select key={settings.slotStepMinutes} name="slotStepMinutes" defaultValue={settings.slotStepMinutes} className="input">
                  {[5, 10, 15, 20, 30, 60].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </Field>
              <Field label="Lead time (min)" hint="Earliest bookable time from now"><input name="minLeadTimeMinutes" type="number" defaultValue={settings.minLeadTimeMinutes} className="input" /></Field>
              <Field label="Bookable ahead (days)"><input name="bookingHorizonDays" type="number" defaultValue={settings.bookingHorizonDays} className="input" /></Field>
              <Field label="Free cancellation until (hours before)"><input name="freeCancellationHours" type="number" defaultValue={settings.freeCancellationHours} className="input" /></Field>
              <Field label="Open appointments per client"><input name="maxActiveBookingsPerClient" type="number" defaultValue={settings.maxActiveBookingsPerClient} className="input" /></Field>
              <Field label="Manual approval after … no-shows"><input name="noShowApprovalThreshold" type="number" defaultValue={settings.noShowApprovalThreshold} className="input" /></Field>
              <Field label="Reminder (hours before)"><input name="reminderHoursBefore" type="number" defaultValue={settings.reminderHoursBefore} className="input" /></Field>
              <Field label="Undo window (sec)" hint="Pause before clients are notified"><input name="notificationDelaySeconds" type="number" defaultValue={settings.notificationDelaySeconds} className="input" /></Field>
              <Field label="“Anyone” goes to" className="col-span-2">
                <select key={settings.anyStaffStrategy} name="anyStaffStrategy" defaultValue={settings.anyStaffStrategy} className="input">
                  <option value="balanced">whoever has the least to do</option>
                  <option value="first_free">the first free person in team order</option>
                </select>
              </Field>
            </div>
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" name="requireEmailVerification" defaultChecked={settings.requireEmailVerification} className="checkbox" /> Confirm the email address with a code on the first booking
            </label>
            <Field label="Cancellation policy (English)"><textarea name="policyEn" rows={3} defaultValue={policy?.en ?? ""} className="input h-auto py-2.5" /></Field>
            <Field label="Cancellation policy (German)"><textarea name="policyDe" rows={3} defaultValue={policy?.de ?? ""} className="input h-auto py-2.5" /></Field>
          </ActionForm>
        </section>

        <div className="flex flex-col gap-6">
          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-xl">Opening hours</h2>
            <ActionForm action={saveOpeningHours} className="mt-5">
              <ul className="flex flex-col gap-2">
                {WEEKDAYS.map((day, i) => {
                  const h = hours.find((x) => x.weekday === i + 1);
                  return (
                    <li key={day} className="flex items-center gap-3">
                      <label className="flex w-32 items-center gap-2 text-sm">
                        <input type="checkbox" name={`open-${i + 1}`} defaultChecked={Boolean(h)} className="checkbox" /> {day}
                      </label>
                      <input type="time" name={`from-${i + 1}`} defaultValue={h?.opensAt.slice(0, 5) ?? "10:00"} className="input h-10 min-h-0 w-auto" />
                      <span className="text-fg-faint">–</span>
                      <input type="time" name={`to-${i + 1}`} defaultValue={h?.closesAt.slice(0, 5) ?? "20:00"} className="input h-10 min-h-0 w-auto" />
                    </li>
                  );
                })}
              </ul>
            </ActionForm>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-xl">Holidays and closures</h2>
            <p className="mt-1 text-sm text-fg-muted">Nationwide public holidays in Germany are added automatically.</p>
            <ul className="mt-4 flex flex-col divide-y divide-fg/[0.06]">
              {closures.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-24 tabular-nums">{c.date.split("-").reverse().join(".")}</span>
                  <span className="flex-1 text-fg-muted">
                    {(c.label as Translated | null)?.en ?? (c.kind === "closed" ? "Closed" : "Special hours")}
                    {c.kind === "special_hours" && ` · ${c.opensAt?.slice(0, 5)}–${c.closesAt?.slice(0, 5)}`}
                  </span>
                  <form action={removeClosure}>
                    <input type="hidden" name="id" value={c.id} />
                    <button type="submit" className="btn btn-ghost size-8 px-0" aria-label="Remove"><Trash2 className="size-3.5" /></button>
                  </form>
                </li>
              ))}
            </ul>
            <ActionForm action={addClosure} submitLabel="Add" className="mt-5">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Date"><input type="date" name="date" required className="input" /></Field>
                <Field label="Type">
                  <select name="kind" className="input">
                    <option value="closed">Closed</option>
                    <option value="special_hours">Special hours</option>
                  </select>
                </Field>
                <Field label="from (special hours)"><input type="time" name="opensAt" className="input" /></Field>
                <Field label="to"><input type="time" name="closesAt" className="input" /></Field>
                <Field label="Label" className="col-span-2"><input name="label" placeholder="e.g. Christmas Eve, team outing" className="input" /></Field>
              </div>
            </ActionForm>
          </section>
        </div>

        <section className="card p-5 sm:p-6 xl:col-span-2">
          <h2 className="font-display text-xl">Salon details</h2>
          <ActionForm action={saveSalonData} className="mt-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Name"><input name="salonName" defaultValue={settings.salonName} className="input" /></Field>
              <Field label="Phone"><input name="phone" defaultValue={settings.phone ? formatPhoneDisplay(settings.phone) : ""} className="input" /></Field>
              <Field label="WhatsApp"><input name="whatsapp" defaultValue={settings.whatsapp ? formatPhoneDisplay(settings.whatsapp) : ""} className="input" /></Field>
              <Field label="Email"><input name="email" type="email" defaultValue={settings.email ?? ""} className="input" /></Field>
              <Field label="Street"><input name="street" defaultValue={settings.street ?? ""} className="input" /></Field>
              <Field label="Postcode and city">
                <div className="flex gap-2">
                  <input name="postalCode" defaultValue={settings.postalCode ?? ""} className="input w-24" />
                  <input name="city" defaultValue={settings.city ?? ""} className="input" />
                </div>
              </Field>
              <Field label="Time zone" hint="Opening hours and all times are meant in it">
                <select key={settings.timezone} name="timezone" defaultValue={settings.timezone} className="input">
                  {timeZones(settings.timezone).map((zone) => <option key={zone}>{zone}</option>)}
                </select>
              </Field>
              <Field label="Instagram link"><input name="instagramUrl" defaultValue={settings.instagramUrl ?? ""} className="input" /></Field>
              <Field label="Map link"><input name="googleMapsUrl" defaultValue={settings.googleMapsUrl ?? ""} className="input" /></Field>
              <Field label="Review link"><input name="googleReviewUrl" defaultValue={settings.googleReviewUrl ?? ""} className="input" /></Field>
            </div>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
