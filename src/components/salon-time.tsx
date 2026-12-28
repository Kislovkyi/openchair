"use client";

import { createContext, useContext } from "react";

const Zone = createContext<string | null>(null);

/** Times are shown as the clock in the salon shows them, wherever the device is. */
export function SalonTime({ timeZone, children }: { timeZone: string; children: React.ReactNode }) {
  return <Zone value={timeZone}>{children}</Zone>;
}

export function useSalonTimeZone(): string {
  const zone = useContext(Zone);
  if (!zone) throw new Error("useSalonTimeZone() needs a <SalonTime> around it");
  return zone;
}
