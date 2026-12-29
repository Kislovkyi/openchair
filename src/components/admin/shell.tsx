"use client";

import {
  BookOpenText,
  CalendarDays,
  ClipboardList,
  KeyRound,
  LogOut,
  Mail,
  MoreHorizontal,
  Scissors,
  Settings,
  ShieldCheck,
  Users,
  UserSquare2,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { signOut } from "@/app/admin/actions/auth";
import { Wordmark } from "@/components/site/brand";
import { cn } from "@/components/ui/cn";

export type NavKey = "calendar" | "appointments" | "clients" | "services" | "team" | "settings" | "outbox" | "users" | "audit";

const NAV: { key: NavKey; href: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "calendar", href: "/admin", label: "Calendar", icon: CalendarDays },
  { key: "appointments", href: "/admin/appointments", label: "Appointments", icon: ClipboardList },
  { key: "clients", href: "/admin/clients", label: "Clients", icon: UserSquare2 },
  { key: "services", href: "/admin/services", label: "Services", icon: Scissors },
  { key: "team", href: "/admin/team", label: "Team", icon: Users },
  { key: "settings", href: "/admin/settings", label: "Settings", icon: Settings },
  { key: "outbox", href: "/admin/outbox", label: "Emails", icon: Mail },
  { key: "users", href: "/admin/accounts", label: "Accounts", icon: ShieldCheck },
  { key: "audit", href: "/admin/activity", label: "Activity", icon: BookOpenText },
];

const ROLE_LABEL: Record<string, string> = { owner: "Owner", manager: "Front desk", staff: "Team" };

function isActive(pathname: string, href: string) {
  return href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
}

export function AdminShell({ allowed, user, children }: { allowed: NavKey[]; user: { name: string; role: string }; children: React.ReactNode }) {
  const pathname = usePathname();
  const [more, setMore] = useState(false);
  const items = NAV.filter((n) => allowed.includes(n.key));
  const primary = items.slice(0, 3);
  const secondary = items.slice(3);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr] print:block print:min-h-0">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col bg-jar lg:flex print:hidden">
        <Link href="/admin" className="px-6 py-6 text-white">
          <Wordmark />
        </Link>
        <nav className="flex flex-1 flex-col gap-1 px-3" aria-label="Salon">
          {items.map((n) => (
            <Link
              key={n.key}
              href={n.href}
              aria-current={isActive(pathname, n.href) ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                isActive(pathname, n.href) ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/8 hover:text-white",
              )}
            >
              <n.icon className="size-4.5" />
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/15 p-4">
          <Link
            href="/admin/me"
            aria-current={isActive(pathname, "/admin/me") ? "page" : undefined}
            className="-m-2 flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-white/8 aria-[current=page]:bg-white/15"
          >
            <KeyRound className="size-4 shrink-0 text-white/60" aria-hidden />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
              <span className="block text-xs text-white/60">{ROLE_LABEL[user.role] ?? user.role}, my account</span>
            </span>
          </Link>
          <div className="mt-3 flex gap-2">
            <Link href="/" className="text-xs text-white/70 hover:text-white">Booking page</Link>
            <form action={signOut} className="ml-auto">
              <button type="submit" className="inline-flex items-center gap-1 text-xs text-white/70 hover:text-white">
                <LogOut className="size-3.5" /> Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="min-w-0 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0 print:pb-0">{children}</div>

      {/* Mobile tab bar */}
      <nav
        aria-label="Salon"
        className="fixed inset-x-0 bottom-0 z-40 grid border-t border-fg/10 bg-page/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden print:hidden"
        style={{ gridTemplateColumns: `repeat(${primary.length + 1}, minmax(0, 1fr))` }}
      >
        {primary.map((n) => (
          <Link
            key={n.key}
            href={n.href}
            aria-current={isActive(pathname, n.href) ? "page" : undefined}
            className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[0.7rem] font-semibold", isActive(pathname, n.href) ? "text-accent-strong" : "text-fg-muted")}
          >
            <n.icon className="size-5" />
            {n.label}
          </Link>
        ))}
        <button type="button" onClick={() => setMore(true)} className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[0.7rem] font-semibold", [...secondary.map((n) => n.href), "/admin/me"].some((h) => isActive(pathname, h)) ? "text-accent-strong" : "text-fg-muted")}>
          <MoreHorizontal className="size-5" />
          More
        </button>
      </nav>

      {more && (
        <div className="fixed inset-0 z-50 bg-scrim/45 backdrop-blur-sm lg:hidden" onClick={() => setMore(false)}>
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-fg/10 bg-panel p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="text-sm text-fg-muted">
                {user.name} · {ROLE_LABEL[user.role] ?? user.role}
              </p>
              <button type="button" onClick={() => setMore(false)} className="btn btn-ghost size-10 px-0" aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3">
              {secondary.map((n) => (
                <Link key={n.key} href={n.href} onClick={() => setMore(false)} className="card flex flex-col items-center gap-2 py-4 text-xs font-semibold">
                  <n.icon className="size-5 text-accent" />
                  {n.label}
                </Link>
              ))}
              <Link href="/admin/me" onClick={() => setMore(false)} className="card flex flex-col items-center gap-2 py-4 text-xs font-semibold">
                <KeyRound className="size-5 text-accent" />
                My account
              </Link>
            </div>
            <div className="mt-4 flex items-center justify-between">
              <Link href="/" className="text-sm text-fg-muted">Booking page</Link>
              <form action={signOut}>
                <button type="submit" className="btn btn-ghost h-11 text-sm">
                  <LogOut className="size-4" /> Sign out
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
