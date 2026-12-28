import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Footer } from "@/components/site/footer";
import { SalonTime } from "@/components/salon-time";
import { Header } from "@/components/site/header";
import { fontVariables } from "@/lib/fonts";
import { getDictionary } from "@/lib/i18n";
import { getBookingDictionary } from "@/lib/i18n/booking";
import { isLocale, LOCALES } from "@/lib/i18n/locales";
import { getSalon } from "@/server/salon/data";
import "../globals.css";

/**
 * Rendered on request, so the image can be built without a database. The salon data itself
 * is cached and refreshed when somebody changes it in the staff area.
 */
export const instant = false;

export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light" };

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  await connection();
  const { settings } = await getSalon();
  const t = getBookingDictionary(lang);
  return {
    metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
    title: { default: `${t.title} | ${settings.salonName}`, template: `%s | ${settings.salonName}` },
    description: t.lead,
    formatDetection: { telephone: false },
  };
}

export default async function SiteLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  await connection();
  const dict = getDictionary(lang);
  const salon = await getSalon();

  return (
    <html lang={lang} className={fontVariables}>
      <body className="min-h-dvh">
        <Header locale={lang} dict={dict} salon={salon} />
        <main id="main">
          <SalonTime timeZone={salon.settings.timezone}>{children}</SalonTime>
        </main>
        <Footer dict={dict} salon={salon} />
      </body>
    </html>
  );
}
