/**
 * Where the arrow keys lead in the calendar. Null means that a key is not ours. If there is nothing in
 * its direction, it leads to where it already is, because the browser would scroll away from there.
 */

type Key = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

// Alt and an arrow is "back" in the browser, and so on
const withModifier = (e: Key) => e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;

/** In a row of things from which one is chosen, from the last one back to the first. */
export function choiceFor(e: Key, index: number, count: number): number | null {
  if (withModifier(e) || count === 0) return null;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") return (index + 1) % count;
  if (e.key === "ArrowLeft" || e.key === "ArrowUp") return (index - 1 + count) % count;
  if (e.key === "Home") return 0;
  if (e.key === "End") return count - 1;
  return null;
}

/** In the strip with the days: how many days to go. It has no end, so nothing goes back to the start. */
export function daysFor(e: Key, weekday: number): number | null {
  if (withModifier(e)) return null;
  if (e.key === "ArrowRight") return 1;
  if (e.key === "ArrowLeft") return -1;
  if (e.key === "PageDown") return 7;
  if (e.key === "PageUp") return -7;
  if (e.key === "Home") return 0 - weekday;
  if (e.key === "End") return 6 - weekday;
  return null;
}

/** In a list from top to bottom. */
export function rowFor(e: Key, index: number, count: number): number | null {
  if (withModifier(e) || index < 0) return null;
  if (e.key === "ArrowDown") return Math.min(index + 1, count - 1);
  if (e.key === "ArrowUp") return Math.max(index - 1, 0);
  if (e.key === "Home") return 0;
  if (e.key === "End") return count - 1;
  return null;
}

export type Slot = { id: string; start: number; end: number };

/**
 * In the timeline: up and down in the day of one person, left and right to the next person who has
 * something, at the same time of day. `at` is that time. It has to stay the same on the way through
 * several people, otherwise nobody gets back to where they came from.
 */
export function slotFor(e: Key, columns: Slot[][], id: string, at: number): string | null {
  if (withModifier(e)) return null;
  const column = columns.findIndex((c) => c.some((s) => s.id === id));
  if (column < 0) return null;

  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const others = e.key === "ArrowLeft" ? columns.slice(0, column).reverse() : columns.slice(column + 1);
    const slots = others.find((c) => c.length > 0) ?? [];
    const away = (s: Slot) => (at < s.start ? s.start - at : at >= s.end ? at - s.end + 1 : 0);
    return slots.reduce<Slot | null>((best, s) => (best && away(best) <= away(s) ? best : s), null)?.id ?? id;
  }
  const slots = columns[column];
  const next = rowFor(e, slots.findIndex((s) => s.id === id), slots.length);
  return next === null ? null : slots[next].id;
}
