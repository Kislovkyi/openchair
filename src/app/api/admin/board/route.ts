import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDayBoard, getWeekOverview } from "@/server/admin/data";
import { getSessionUser } from "@/server/auth/session";

/** Day board + week strip for the staff calendar (lets it switch days without a page load). */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const date = z.iso.date().safeParse(request.nextUrl.searchParams.get("d"));
  if (!date.success) return Response.json({ error: "invalid_request" }, { status: 400 });
  const [board, week] = await Promise.all([getDayBoard(date.data), getWeekOverview(date.data)]);
  return Response.json({ board, week }, { headers: { "Cache-Control": "private, no-store" } });
}
