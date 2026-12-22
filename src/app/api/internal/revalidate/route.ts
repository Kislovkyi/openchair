import { revalidateTag } from "next/cache";
import { SALON_TAG } from "@/server/salon/data";

/** Called by the worker after it changed public data (e.g. applied new prices). */
export async function POST(request: Request) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  revalidateTag(SALON_TAG, "max");
  return Response.json({ revalidated: true });
}
