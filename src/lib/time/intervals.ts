/** Half-open time intervals [start, end) on absolute instants. */
export type Interval = { start: Date; end: Date };

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Intersection of two interval lists (each may be unsorted / overlapping). */
export function intersect(a: Interval[], b: Interval[]): Interval[] {
  const result: Interval[] = [];
  for (const x of a) {
    for (const y of b) {
      const start = x.start > y.start ? x.start : y.start;
      const end = x.end < y.end ? x.end : y.end;
      if (start < end) result.push({ start, end });
    }
  }
  return normalize(result);
}

/** Removes every interval in `remove` from `from`. */
export function subtract(from: Interval[], remove: Interval[]): Interval[] {
  let current = normalize(from);
  for (const r of remove) {
    const next: Interval[] = [];
    for (const x of current) {
      if (!overlaps(x, r)) {
        next.push(x);
        continue;
      }
      if (x.start < r.start) next.push({ start: x.start, end: r.start });
      if (r.end < x.end) next.push({ start: r.end, end: x.end });
    }
    current = next;
  }
  return current;
}

/** Sorts and merges overlapping or touching intervals. */
export function normalize(list: Interval[]): Interval[] {
  const sorted = list
    .filter((i) => i.start < i.end)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: Interval[] = [];
  for (const i of sorted) {
    const last = merged.at(-1);
    if (last && i.start <= last.end) {
      if (i.end > last.end) last.end = i.end;
    } else {
      merged.push({ start: i.start, end: i.end });
    }
  }
  return merged;
}
