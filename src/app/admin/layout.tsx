import type { Metadata, Viewport } from "next";
import { fontVariables } from "@/lib/fonts";
import "../globals.css";

export const metadata: Metadata = {
  title: { default: "openchair", template: "%s | openchair" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b3a47", colorScheme: "light", viewportFit: "cover" };

/** Staff area: separate root layout, English only, without the public header and footer. */
export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body className="min-h-dvh bg-page">{children}</body>
    </html>
  );
}
