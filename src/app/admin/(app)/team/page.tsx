import { and, asc, count, eq, gt, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { TeamManager, type TeamMember } from "@/components/admin/team-manager";
import { PageHeader } from "@/components/admin/ui";
import type { Translated } from "@/lib/i18n/locales";
import { localDateOf } from "@/lib/time/local";
import { getSettings } from "@/server/admin/data";
import { can, requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Team" };
const SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default async function TeamPage() {
  const user = await requireUser();
  if (!can(user, "schedules.manage") && !can(user, "absences.manage")) redirect("/admin?denied=1");
  const { timezone } = await getSettings();
  const today = localDateOf(new Date(), timezone);
  const now = new Date();
  const [staff, schedules, absences, upcoming] = await Promise.all([
    db.select().from(s.staff).where(isNull(s.staff.archivedAt)).orderBy(asc(s.staff.sortOrder)),
    db.select().from(s.staffSchedules).where(and(lte(s.staffSchedules.validFrom, today), or(isNull(s.staffSchedules.validTo), gte(s.staffSchedules.validTo, today)))),
    db.select().from(s.staffAbsences).where(and(eq(s.staffAbsences.status, "approved"), gt(s.staffAbsences.endsAt, now))).orderBy(asc(s.staffAbsences.startsAt)),
    db
      .select({ staffId: s.appointments.staffId, n: count() })
      .from(s.appointments)
      .where(and(gt(s.appointments.startsAt, now), inArray(s.appointments.status, ["requested", "confirmed"])))
      .groupBy(s.appointments.staffId),
  ]);

  const fmt = (d: Date) => new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(d);
  const members: TeamMember[] = staff.map((m) => {
    const rows = schedules.filter((r) => r.staffId === m.id);
    const days = [1, 2, 3, 4, 5, 6, 7].map((weekday) => {
      const r = rows.filter((x) => x.weekday === weekday).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      return {
        weekday,
        enabled: r.length > 0,
        start: (r[0]?.startsAt ?? "10:00:00").slice(0, 5),
        end: (r.at(-1)?.endsAt ?? "20:00:00").slice(0, 5),
        breakStart: r.length > 1 ? r[0].endsAt.slice(0, 5) : "",
        breakEnd: r.length > 1 ? r[1].startsAt.slice(0, 5) : "",
      };
    });
    // group consecutive days with identical hours: "Mo–Sa 10:00–20:00"
    const key = (d: (typeof days)[number]) => `${d.start}–${d.end}${d.breakStart ? ` (Pause ${d.breakStart}–${d.breakEnd})` : ""}`;
    const groups: { from: number; to: number; label: string }[] = [];
    for (const d of days.filter((x) => x.enabled)) {
      const last = groups.at(-1);
      if (last && last.to === d.weekday - 1 && last.label === key(d)) last.to = d.weekday;
      else groups.push({ from: d.weekday, to: d.weekday, label: key(d) });
    }
    const summary = groups.length
      ? groups.map((g) => `${SHORT[g.from - 1]}${g.to !== g.from ? `–${SHORT[g.to - 1]}` : ""} ${g.label}`).join(", ")
      : "No working hours";
    return {
      id: m.id,
      name: m.displayName,
      titleDe: (m.title as Translated | null)?.de ?? "",
      titleEn: (m.title as Translated | null)?.en ?? "",
      color: m.color,
      photoUrl: m.photoUrl,
      isBookableOnline: m.isBookableOnline,
      bookableFrom: m.bookableFrom ?? "",
      hasLogin: Boolean(m.userId),
      schedule: days,
      scheduleSummary: summary,
      absences: absences.filter((a) => a.staffId === m.id).map((a) => ({ id: a.id, kind: a.kind, label: `${fmt(a.startsAt)} – ${fmt(a.endsAt)}` })),
      upcoming: upcoming.find((u) => u.staffId === m.id)?.n ?? 0,
    };
  });

  return (
    <>
      <PageHeader title="Team" subtitle="Working hours, absences and who can be booked online." />
      <TeamManager members={members} today={today} canEditStaff={can(user, "staff.manage")} />
    </>
  );
}
