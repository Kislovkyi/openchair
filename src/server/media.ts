import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

/**
 * Uploaded images (staff portraits). Stored on disk under UPLOAD_DIR – on the
 * server a mounted volume that is part of the backup – and served by
 * /api/media/… with content-hashed, immutable file names.
 */
export const UPLOAD_DIR = process.env.UPLOAD_DIR ?? path.join(process.cwd(), "storage", "uploads");
const PUBLIC_PREFIX = "/api/media/";

const SAFE = /^[a-z0-9][a-z0-9/_-]*\.(webp|jpg)$/;

export function resolveMedia(relative: string): string | null {
  if (!SAFE.test(relative) || relative.includes("..")) return null;
  return path.join(/* turbopackIgnore: true */ UPLOAD_DIR, relative);
}

export async function readMedia(relative: string) {
  const file = resolveMedia(relative);
  if (!file) return null;
  try {
    return await readFile(/* turbopackIgnore: true */ file);
  } catch {
    return null;
  }
}

/** Square portrait, cropped around the face/subject, 640 px WebP (≈40 KB). */
export async function saveStaffPortrait(slug: string, input: ArrayBuffer): Promise<string> {
  const image = sharp(Buffer.from(input), { failOn: "error" }).rotate();
  const meta = await image.metadata();
  if (!meta.width || !meta.height || meta.width < 200 || meta.height < 200) throw new Error("too_small");
  const out = await image
    .resize(640, 640, { fit: "cover", position: sharp.strategy.attention })
    .webp({ quality: 82 })
    .toBuffer();
  const hash = createHash("sha256").update(out).digest("hex").slice(0, 10);
  const relative = `staff/${slug.replace(/[^a-z0-9-]/g, "")}-${hash}.webp`;
  await mkdir(path.join(UPLOAD_DIR, "staff"), { recursive: true });
  await writeFile(path.join(UPLOAD_DIR, relative), out);
  return PUBLIC_PREFIX + relative;
}

export async function deleteMedia(url: string | null | undefined) {
  if (!url?.startsWith(PUBLIC_PREFIX)) return; // bundled images (public/) are never deleted
  const file = resolveMedia(url.slice(PUBLIC_PREFIX.length));
  if (file) await unlink(file).catch(() => {});
}
