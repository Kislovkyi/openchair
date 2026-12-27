import { cookies } from "next/headers";
import { DayCalendar, type CalendarPref } from "@/components/admin/calendar";
import { Notice } from "@/components/admin/ui";
import { localDateOf } from "@/lib/time/local";
import { getCatalog, getDayBoard, getSettings, getWeekOverview } from "@/server/admin/data";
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
  const [board, week, catalog, jar] = await Promise.all([getDayBoard(date), getWeekOverview(date), getCatalog(), cookies()]);
  const pref = readPref(jar.get("hc_cal")?.value);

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
