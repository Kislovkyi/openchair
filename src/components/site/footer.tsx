import Link from "next/link";
import { formatPhoneDisplay, trimTime } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { SalonData } from "@/server/salon/data";

export function Footer({ dict, salon }: { dict: Dictionary; salon: SalonData }) {
  const { settings, openingHours } = salon;
  return (
    <footer className="mt-16 border-t border-line bg-panel pb-28 lg:pb-0">
      <div className="container-site grid gap-8 py-10 text-sm text-fg-muted sm:grid-cols-[1fr_auto]">
        <div className="space-y-1">
          <p className="font-semibold text-fg">{settings.salonName}</p>
          <p>{settings.street}</p>
          <p>
            {settings.postalCode} {settings.city}
          </p>
          {settings.phone && <p>{formatPhoneDisplay(settings.phone)}</p>}
          <p className="pt-4">
            <Link href="/admin" className="underline-offset-4 hover:text-fg hover:underline">
              {dict.site.staffArea}
            </Link>
          </p>
        </div>
        <div>
          <p className="font-semibold text-fg">{dict.site.hours}</p>
          <dl className="mt-2 grid grid-cols-[auto_auto] gap-x-6 gap-y-0.5 tabular-nums">
            {dict.site.days.map((day, i) => {
              const open = openingHours.find((h) => h.weekday === i + 1);
              return (
                <div key={day} className="contents">
                  <dt>{day}</dt>
                  <dd>{open ? `${trimTime(open.opensAt)} – ${trimTime(open.closesAt)}` : dict.site.closed}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      </div>
    </footer>
  );
}
