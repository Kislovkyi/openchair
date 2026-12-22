/** Shown instantly while an admin page loads its live data; the shell stays interactive. */
export default function AdminLoading() {
  return (
    <div aria-busy="true" aria-live="polite" className="animate-pulse px-4 pt-6 sm:px-8 sm:pt-8">
      <span className="sr-only">Loading …</span>
      <div className="h-9 w-48 rounded-lg bg-fg/[0.06]" />
      <div className="mt-2 h-4 w-72 max-w-full rounded bg-fg/[0.04]" />
      <div className="mt-8 grid gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-16 rounded-2xl bg-fg/[0.04]" />
        ))}
      </div>
    </div>
  );
}
