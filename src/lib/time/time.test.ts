import { describe, expect, it } from "vitest";
import { easterSunday, publicHolidays } from "./holidays";
import { intersect, normalize, subtract } from "./intervals";
import { addDays, isoWeekday, localDateOf, localTimeOf, minutesOnDay, zonedInstant } from "./local";

const TZ = "Europe/Berlin";
const d = (iso: string) => new Date(iso);

describe("local time", () => {
  it("converts wall-clock time to the right instant across DST", () => {
    // Winter (CET, UTC+1)
    expect(zonedInstant("2026-12-07", "10:00", TZ).toISOString()).toBe("2026-12-07T09:00:00.000Z");
    // Day before spring forward (still CET)
    expect(zonedInstant("2027-03-27", "10:00", TZ).toISOString()).toBe("2027-03-27T09:00:00.000Z");
    // Spring forward on 2027-03-28 → CEST, UTC+2
    expect(zonedInstant("2027-03-29", "10:00", TZ).toISOString()).toBe("2027-03-29T08:00:00.000Z");
    // Fall back on 2027-10-31 → CET again
    expect(zonedInstant("2027-10-30", "10:00", TZ).toISOString()).toBe("2027-10-30T08:00:00.000Z");
    expect(zonedInstant("2027-11-01", "10:00", TZ).toISOString()).toBe("2027-11-01T09:00:00.000Z");
  });

  it("reads local date and time of an instant", () => {
    const late = d("2026-12-07T23:30:00.000Z"); // already 00:30 on the 8th in Berlin
    expect(localDateOf(late, TZ)).toBe("2026-12-08");
    expect(localTimeOf(late, TZ)).toBe("00:30");
  });

  it("counts the minutes of a day up to midnight and not back to zero", () => {
    const minutes = (date: string, time: string) => minutesOnDay(zonedInstant(date, time, TZ), "2026-12-31", TZ);
    expect(minutes("2026-12-31", "00:00")).toBe(0);
    expect(minutes("2026-12-31", "23:30")).toBe(1410);
    expect(minutes("2027-01-01", "00:00")).toBe(1440);
    expect(minutes("2027-01-01", "00:30")).toBe(1440); // only the part on this day
    expect(minutes("2026-12-30", "22:00")).toBe(0);
  });

  it("computes ISO weekdays and adds days across month/year ends", () => {
    expect(isoWeekday("2026-12-07")).toBe(1); // Monday
    expect(isoWeekday("2026-12-06")).toBe(7); // Sunday
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29"); // leap year
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
});

describe("intervals", () => {
  const i = (a: string, b: string) => ({ start: d(`2026-12-07T${a}:00Z`), end: d(`2026-12-07T${b}:00Z`) });
  const fmt = (list: { start: Date; end: Date }[]) =>
    list.map((x) => `${x.start.toISOString().slice(11, 16)}-${x.end.toISOString().slice(11, 16)}`);

  it("merges overlapping and touching intervals", () => {
    expect(fmt(normalize([i("12:00", "13:00"), i("09:00", "10:00"), i("10:00", "11:00"), i("12:30", "14:00")]))).toEqual([
      "09:00-11:00",
      "12:00-14:00",
    ]);
  });

  it("intersects and subtracts", () => {
    expect(fmt(intersect([i("09:00", "19:00")], [i("10:00", "12:00"), i("18:00", "20:00")]))).toEqual([
      "10:00-12:00",
      "18:00-19:00",
    ]);
    expect(fmt(subtract([i("09:00", "19:00")], [i("12:00", "13:00"), i("18:00", "20:00")]))).toEqual([
      "09:00-12:00",
      "13:00-18:00",
    ]);
  });
});

describe("public holidays", () => {
  it("computes Easter", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
  });

  it("lists the nine nationwide holidays of 2026", () => {
    expect(publicHolidays(2026).map((h) => h.date)).toEqual([
      "2026-01-01",
      "2026-04-03",
      "2026-04-06",
      "2026-05-01",
      "2026-05-14",
      "2026-05-25",
      "2026-10-03",
      "2026-12-25",
      "2026-12-26",
    ]);
  });
});
