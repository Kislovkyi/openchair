import { cn } from "@/components/ui/cn";

/** Three slots of a day, the middle one still open. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden className={cn("size-7", className)}>
      <rect x="2" y="2" width="24" height="6.5" rx="2.2" fill="currentColor" />
      <rect x="3" y="11.75" width="22" height="4.5" rx="1.6" stroke="currentColor" strokeWidth="2" strokeDasharray="3.2 2.4" />
      <rect x="2" y="19.5" width="24" height="6.5" rx="2.2" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-display text-xl font-semibold tracking-tight", className)}>
      <Mark />
      openchair
    </span>
  );
}
