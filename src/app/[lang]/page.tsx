import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BookingFlow } from "@/components/booking/booking-flow";
import { alternatesFor } from "@/lib/i18n";
import { getBookingDictionary } from "@/lib/i18n/booking";
import { isLocale, type Locale } from "@/lib/i18n/locales";
import { getSalon, type SalonData } from "@/server/salon/data";

export const instant = false; // see layout.tsx

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getBookingDictionary(lang);
  return { description: t.lead, alternates: alternatesFor(lang, "/") };
}

export default async function BookingPage({ params, searchParams }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  await connection();
  const t = getBookingDictionary(lang);
  const salon = await getSalon();
  return (
    <div className="container-site max-w-6xl pt-8 sm:pt-14">
      <h1 className="heading-lg">{t.title}</h1>
      <p className="mt-3 max-w-xl text-lg text-fg-muted">{t.lead}</p>
      <div className="mt-8 sm:mt-12">
        <Suspense fallback={<Flow locale={lang} salon={salon} />}>
          <FlowWithParams locale={lang} salon={salon} searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

async function FlowWithParams({ locale, salon, searchParams }: { locale: Locale; salon: SalonData; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <Flow locale={locale} salon={salon} service={one(sp.service)} staff={one(sp.staff)} />;
}

function Flow({ locale, salon, service, staff }: { locale: Locale; salon: SalonData; service?: string; staff?: string }) {
  return (
    <BookingFlow
      locale={locale}
      phone={salon.settings.phone}
      cancellationPolicy={salon.settings.cancellationPolicy}
      initialServiceSlug={service}
      initialStaffSlug={staff}
      categories={salon.categories.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        services: c.services.map((s) => ({
          id: s.id,
          slug: s.slug,
          name: s.name,
          description: s.description,
          durationMinutes: s.durationMinutes,
          priceType: s.priceType,
          priceCents: s.priceCents,
          priceMaxCents: s.priceMaxCents,
          bookingMode: s.bookingMode,
        })),
      }))}
      staff={salon.staff
        .filter((m) => m.isBookableOnline)
        .map((m) => ({ id: m.id, slug: m.slug, displayName: m.displayName, title: m.title, photoUrl: m.photoUrl, color: m.color, serviceIds: m.serviceIds }))}
    />
  );
}
