import { readMedia } from "@/server/media";

const TYPES: Record<string, string> = { webp: "image/webp", jpg: "image/jpeg" };

/** Uploaded images. File names carry a content hash, so they can be cached forever. */
export async function GET(_request: Request, ctx: RouteContext<"/api/media/[...path]">) {
  const { path } = await ctx.params;
  const relative = path.join("/");
  const data = await readMedia(relative);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": TYPES[relative.split(".").pop() ?? ""] ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
