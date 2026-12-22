import Image from "next/image";
import { cn } from "./cn";

/**
 * A team member's face – or, until a photo exists, their initial on their
 * calendar colour, so clients and colleagues still recognise who is who.
 */
export function StaffAvatar({
  name,
  photoUrl,
  color,
  size = 40,
  className,
  priority = false,
}: {
  name: string;
  photoUrl?: string | null;
  color: string;
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  const initials = name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-display leading-none font-semibold", className)}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        color: `color-mix(in oklab, ${color} 65%, black)`,
        background: `color-mix(in oklab, ${color} 24%, white)`,
      }}
      aria-hidden
    >
      {photoUrl ? (
        <Image src={photoUrl} alt="" fill sizes={`${size * 2}px`} quality={80} preload={priority} unoptimized={photoUrl.startsWith("/api/media/")} className="object-cover" />
      ) : (
        initials
      )}
    </span>
  );
}
