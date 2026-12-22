import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { formatPhoneDisplay } from "@/lib/format";
import { localizedPath, type Dictionary } from "@/lib/i18n";
import { LOCALES, type Locale } from "@/lib/i18n/locales";
import type { SalonData } from "@/server/salon/data";

const LANGUAGE: Record<Locale, string> = { en: "English", de: "Deutsch" };

export function Header({ locale, dict, salon }: { locale: Locale; dict: Dictionary; salon: SalonData }) {
  const { settings } = salon;
  return (
    <header className="border-b border-line bg-panel">
      <div className="container-site flex h-[var(--header-h)] items-center justify-between gap-4">
        <Link href={localizedPath(locale, "/")} className="font-display text-xl font-semibold tracking-tight">
          {settings.salonName}
        </Link>
        <div className="flex items-center gap-5 text-sm text-fg-muted">
          {settings.phone && (
            <a href={`tel:${settings.phone}`} className="hidden hover:text-fg sm:inline" aria-label={`${dict.site.call}: ${formatPhoneDisplay(settings.phone)}`}>
              {formatPhoneDisplay(settings.phone)}
            </a>
          )}
          <nav className="flex gap-3" aria-label="Language">
            {LOCALES.map((l) => (
              <Link
                key={l}
                href={localizedPath(l, "/")}
                hrefLang={l}
                aria-current={l === locale ? "true" : undefined}
                className={cn("hover:text-fg", l === locale && "font-semibold text-fg")}
              >
                {LANGUAGE[l]}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </header>
  );
}
