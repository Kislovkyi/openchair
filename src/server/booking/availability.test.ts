import { describe, expect, it } from "vitest";
import { localTimeOf, zonedInstant } from "@/lib/time/local";
import {
  computeAvailability,
  pickStaff,
  type AvailabilityInput,
  type AvailabilityRules,
  type SalonCalendar,
  type ScheduleRule,
  type StaffInput,
} from "./availability";

const TZ = "Europe/Berlin";
const at = (date: string, time: string) => zonedInstant(date, time, TZ);
const span = (date: string, from: string, to: string) => ({ start: at(date, from), end: at(date, to) });

const MON = "2026-12-07"; // Monday
const MON_SAT = [1, 2, 3, 4, 5, 6];

function schedule(from = "10:00", to = "20:00", days = MON_SAT, validFrom = "2026-01-01", validTo: string | null = null) {
  return days.map<ScheduleRule>((weekday) => ({ weekday, startsAt: from, endsAt: to, validFrom, validTo }));
}

const salon: SalonCalendar = {
  openingHours: MON_SAT.map((weekday) => ({ weekday, opensAt: "10:00", closesAt: "20:00" })),
  exceptions: [
    { date: "2026-12-24", kind: "special_hours", opensAt: "10:00", closesAt: "14:00" },
    { date: "2026-12-25", kind: "closed", opensAt: null, closesAt: null },
  ],
};

const rules: AvailabilityRules = { timezone: TZ, slotStepMinutes: 30, minLeadTimeMinutes: 60, bookingHorizonDays: 56 };

function member(overrides: Partial<StaffInput> = {}): StaffInput {
  return {
    staffId: "ada",
    sortOrder: 0,
    bookableFrom: null,
    schedules: schedule(),
    absences: [],
    busy: [],
    durationMinutes: 30,
    bufferAfterMinutes: 0,
    ...overrides,
  };
}

function run(partial: Partial<AvailabilityInput> & { date?: string } = {}) {
  const date = partial.date ?? MON;
  return computeAvailability({
    staff: [member()],
    salon,
    rules,
    fromDate: date,
    toDate: date,
    now: at("2026-12-04", "04:41"),
    ...partial,
  });
}

const times = (result: ReturnType<typeof run>, dayIndex = 0) =>
  result[dayIndex].slots.map((s) => localTimeOf(s.start, TZ));

describe("computeAvailability", () => {
  it("offers the full day on a free Monday (10:00–19:30 for a 30 min cut)", () => {
    const t = times(run());
    expect(t).toHaveLength(20);
    expect(t[0]).toBe("10:00");
    expect(t.at(-1)).toBe("19:30");
  });

  it("skips times taken by an existing appointment", () => {
    const t = times(run({ staff: [member({ busy: [span(MON, "12:00", "12:30")] })] }));
    expect(t).toContain("11:30");
    expect(t).not.toContain("12:00");
    expect(t).toContain("12:30");
  });

  it("keeps the cleanup buffer free before the next appointment", () => {
    const t = times(
      run({ staff: [member({ bufferAfterMinutes: 10, busy: [span(MON, "12:30", "13:00")] })] }),
    );
    expect(t).toContain("11:30"); // ends 12:00, buffer until 12:10
    expect(t).not.toContain("12:00"); // buffer would run into 12:30
  });

  it("lets the buffer run past closing time", () => {
    const t = times(run({ staff: [member({ bufferAfterMinutes: 10 })] }));
    expect(t.at(-1)).toBe("19:30");
  });

  it("respects the minimum lead time", () => {
    const t = times(run({ now: at(MON, "13:10") }));
    expect(t[0]).toBe("14:30"); // 13:10 + 60 min = 14:10 → next grid point
  });

  it("treats a gap in the schedule as a break", () => {
    const split = [...schedule("10:00", "14:00"), ...schedule("14:30", "20:00")];
    const t = times(run({ staff: [member({ schedules: split })] }));
    expect(t).toContain("13:30");
    expect(t).not.toContain("14:00");
    expect(t).toContain("14:30");
  });

  it("removes absent staff and keeps colleagues bookable", () => {
    const result = run({
      staff: [
        member({ staffId: "ada", absences: [span(MON, "00:00", "23:59")] }),
        member({ staffId: "ben", sortOrder: 1 }),
      ],
    });
    expect(result[0].slots).toHaveLength(20);
    expect(result[0].slots.every((s) => s.options.map((o) => o.staffId).join() === "ben")).toBe(true);
  });

  it("cuts the day short when someone goes home sick at 15:00", () => {
    const t = times(run({ staff: [member({ absences: [span(MON, "15:00", "20:00")] })] }));
    expect(t.at(-1)).toBe("14:30");
  });

  it("honours holidays and shortened days", () => {
    expect(run({ date: "2026-12-25" })[0].slots).toHaveLength(0);
    expect(times(run({ date: "2026-12-24" })).at(-1)).toBe("13:30");
  });

  it("is closed on Sundays", () => {
    expect(run({ date: "2026-12-06", now: at("2026-12-01", "08:00") })[0].slots).toHaveLength(0);
  });

  it("fits combined services completely before closing (cut + beard = 50 min, 15 min grid)", () => {
    const t = times(
      run({ rules: { ...rules, slotStepMinutes: 15 }, staff: [member({ durationMinutes: 50 })] }),
    );
    expect(t[0]).toBe("10:00");
    expect(t.at(-1)).toBe("19:00");
    expect(t).toHaveLength(37);
  });

  it("uses each staff member's own duration", () => {
    const result = run({
      staff: [member({ staffId: "fast", durationMinutes: 30 }), member({ staffId: "slow", durationMinutes: 45 })],
    });
    const last = result[0].slots.at(-1)!;
    expect(localTimeOf(last.start, TZ)).toBe("19:30");
    expect(last.options.map((o) => o.staffId)).toEqual(["fast"]);
    const slowOption = result[0].slots[0].options.find((o) => o.staffId === "slow")!;
    expect(slowOption.end.getTime() - slowOption.start.getTime()).toBe(45 * 60_000);
  });

  it("aligns odd shift starts to the grid", () => {
    const t = times(run({ staff: [member({ schedules: schedule("10:10", "20:00") })] }));
    expect(t[0]).toBe("10:30");
  });

  it("switches to a new schedule version on its start date", () => {
    const versions = [
      ...schedule("10:00", "20:00", MON_SAT, "2026-01-01", "2026-12-31"),
      ...schedule("12:00", "20:00", MON_SAT, "2027-01-01", null),
    ];
    const result = run({ staff: [member({ schedules: versions })], fromDate: "2026-12-31", toDate: "2027-01-04" });
    const firstSlot = (date: string) => localTimeOf(result.find((d) => d.date === date)!.slots[0].start, TZ);
    expect(firstSlot("2026-12-31")).toBe("10:00"); // last day of the old template
    expect(firstSlot("2027-01-04")).toBe("12:00"); // new template
  });

  it("does not offer a new colleague before their first day", () => {
    const result = run({
      staff: [member({ bookableFrom: "2026-12-10" })],
      fromDate: "2026-12-08",
      toDate: "2026-12-10",
    });
    expect(result.map((d) => d.slots.length)).toEqual([0, 0, 20]);
  });

  it("clamps the range to today and the booking horizon", () => {
    const result = run({ fromDate: "2026-11-01", toDate: "2027-12-31" });
    expect(result[0].date).toBe("2026-12-04");
    expect(result.at(-1)!.date).toBe("2027-01-29"); // today + 56 days
  });

  it("keeps local times stable across the spring DST switch", () => {
    const result = computeAvailability({
      staff: [member()],
      salon,
      rules,
      fromDate: "2027-03-26",
      toDate: "2027-03-29",
      now: at("2027-03-20", "08:00"),
    });
    const friday = result.find((d) => d.date === "2027-03-26")!;
    const monday = result.find((d) => d.date === "2027-03-29")!;
    expect(friday.slots[0].start.toISOString()).toBe("2027-03-26T09:00:00.000Z");
    expect(monday.slots[0].start.toISOString()).toBe("2027-03-29T08:00:00.000Z");
    expect(monday.slots).toHaveLength(20);
  });
});

describe("pickStaff", () => {
  const slotAt = (start: Date) => ({
    start,
    options: ["ada", "ben"].map((staffId) => ({ staffId, start, end: start, busyUntil: start })),
  });
  const staff = [
    { staffId: "ada", sortOrder: 0, busy: [span(MON, "10:00", "12:00")] },
    { staffId: "ben", sortOrder: 1, busy: [span(MON, "10:00", "10:30")] },
  ];

  it("balanced: gives the slot to whoever has less work that day", () => {
    expect(pickStaff(slotAt(at(MON, "15:00")), "balanced", staff, MON, TZ).staffId).toBe("ben");
  });

  it("first_free: follows the sort order", () => {
    expect(pickStaff(slotAt(at(MON, "15:00")), "first_free", staff, MON, TZ).staffId).toBe("ada");
  });
});
