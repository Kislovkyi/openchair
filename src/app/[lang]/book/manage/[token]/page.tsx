import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ManageAppointment } from "@/components/booking/manage-appointment";
import { localizedPath } from "@/lib/i18n";
import { getBookingDictionary } from "@/lib/i18n/booking";
import { isLocale, t as tr, type Locale } from "@/lib/i18n/locales";
import { db } from "@/server/db/client";
import { getAppointmentForClient } from "@/server/booking/service";
import { verifyManageToken } from "@/server/booking/tokens";
import { getSalon } from "@/server/salon/data";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * One page per secret token, opened from an e-mail link: there is no useful
 * static shell (the token is unknown at build time, and the layout reads the
 * pathname), so the route renders on request.
 */
export const instant = false;

export default async function ManagePage({ params }: PageProps<"/[lang]/book/manage/[token]">) {
  return (
    <div className="container-site max-w-3xl pt-[calc(var(--header-h)+2.5rem)] pb-24">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-fg/5" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}

async function Content({ params }: { params: Promise<{ lang: string; token: string }> }) {
  const { lang, token } = await params;
  if (!isLocale(lang)) notFound();
  const locale: Locale = lang;
  const t = getBookingDictionary(locale);
  const id = verifyManageToken(token);
  const data = id ? await getAppointmentForClient(db, id).catch(() => null) : null;
  if (!data) {
    return (
      <div className="card p-8 text-center">
        <p className="text-lg">{t.manage.invalid}</p>
        <Link href={localizedPath(locale, "/")} className="btn btn-primary mt-6">
          {t.manage.bookAgain}
        </Link>
      </div>
    );
  }
  const { settings } = await getSalon();
  const { appointment, staff, items } = data;
  return (
    <ManageAppointment
      locale={locale}
      token={token}
      phone={settings.phone}
      freeCancellationHours={settings.freeCancellationHours}
      appointment={{
        id: appointment.id,
        reference: appointment.reference,
        status: appointment.status,
        startsAt: appointment.startsAt.toISOString(),
        staffId: appointment.staffId,
        staffRequested: appointment.staffRequested,
        staffName: staff.displayName,
        services: items.map((i) => tr(i.name, locale)),
        serviceIds: items.map((i) => i.serviceId),
      }}
    />
  );
}
