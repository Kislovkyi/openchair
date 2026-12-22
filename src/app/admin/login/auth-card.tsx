import { Wordmark } from "@/components/site/brand";

/** Frame shared by login, "forgot password" and "new password". */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <div className="flex justify-center text-jar">
          <Wordmark />
        </div>
        <div className="card mt-10 p-7">
          <h1 className="font-display text-3xl">{title}</h1>
          <p className="mt-2 text-sm text-fg-muted">{subtitle}</p>
          {children}
        </div>
      </div>
    </main>
  );
}
