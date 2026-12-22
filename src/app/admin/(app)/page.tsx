import { cookies } from "next/headers";
import { DayCalendar, type CalendarPref } from "@/components/admin/calendar";
import type { Catalog } from "@/components/admin/new-appointment";
import { Notice } from "@/components/admin/ui";
import type { Translated } from "@/lib/i18n/locales";
import { localDateOf } from "@/lib/time/local";
import { getDayBoard, getSettings, getWeekOverview, listServicesWithStaff } from "@/server/admin/data";
import { can, requireUser } from "@/server/auth/session";

/** Per-user, per-request page: navigations show the (app)/loading skeleton instead of a prerendered shell. */
export const instant = false;

export const metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: PageProps<"/admin">) {
  const user = await requireUser();
  const sp = await searchParams;
  const settings = await getSettings();
  const requested = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : null;
  const date = requested ?? localDateOf(new Date(), settings.timezone);
  const [board, week, list, jar] = await Promise.all([getDayBoard(date), getWeekOverview(date), listServicesWithStaff(), cookies()]);
  const pref = readPref(jar.get("hc_cal")?.value);

  const catalog: Catalog = {
    categories: list.categories.map((c) => ({
      id: c.id,
      name: (c.name as Translated).en,
      services: list.services.filter((s) => s.categoryId === c.id).map((s) => ({ id: s.id, name: (s.name as Translated).en, durationMinutes: s.durationMinutes })),
    })),
    staff: list.staff.map((m) => ({ id: m.id, name: m.displayName, color: m.color, serviceIds: list.offers.filter((o) => o.staffId === m.id).map((o) => o.serviceId) })),
  };

  return (
    <>
      {sp.denied && (
        <div className="px-4 pt-4 sm:px-6">
          <Notice kind="error">You do not have access to this area.</Notice>
        </div>
      )}
      <DayCalendar board={board} week={week} catalog={catalog} myStaffId={user.staffId} canManageAll={can(user, "appointments.manage_all")} pref={pref} />
    </>
  );
}

/** The calendar remembers per device how it was last used (view, whose day). */
function readPref(raw: string | undefined): CalendarPref {
  try {
    const v = JSON.parse(raw ? decodeURIComponent(raw) : "{}") as Partial<CalendarPref>;
    return { view: v.view === "list" || v.view === "grid" ? v.view : null, staff: typeof v.staff === "string" ? v.staff : null };
  } catch {
    return { view: null, staff: null };
  }
}
