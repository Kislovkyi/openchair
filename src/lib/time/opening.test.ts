import { describe, expect, it } from "vitest";
import { formatDuration, formatPhoneDisplay, formatPrice } from "@/lib/format";
import { getDictionary } from "@/lib/i18n";
import { zonedInstant } from "./local";
import { openingStatus } from "./opening";

const TZ = "Europe/Berlin";
const calendar = {
  openingHours: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: "10:00:00", closesAt: "20:00:00" })),
  exceptions: [{ date: "2026-12-25", kind: "closed" as const, opensAt: null, closesAt: null }],
};

describe("openingStatus", () => {
  it("is open during opening hours", () => {
    expect(openingStatus(calendar, TZ, zonedInstant("2026-12-07", "12:00", TZ))).toEqual({ open: true, closesAt: "20:00" });
  });

  it("points to today's opening in the morning", () => {
    expect(openingStatus(calendar, TZ, zonedInstant("2026-12-07", "08:30", TZ))).toEqual({
      open: false,
      next: { date: "2026-12-07", time: "10:00", daysAhead: 0 },
    });
  });

  it("skips Sunday and holidays", () => {
    // Saturday evening → Monday
    expect(openingStatus(calendar, TZ, zonedInstant("2026-12-05", "21:00", TZ))).toMatchObject({
      open: false,
      next: { date: "2026-12-07", daysAhead: 2 },
    });
    // Christmas Eve evening → 25th closed, 26th is Saturday
    expect(openingStatus(calendar, TZ, zonedInstant("2026-12-24", "20:30", TZ))).toMatchObject({
      next: { date: "2026-12-26", daysAhead: 2 },
    });
  });
});

describe("format", () => {
  const de = getDictionary("de");
  const en = getDictionary("en");

  it("formats prices the German way (non-breaking space before €)", () => {
    expect(formatPrice({ priceType: "fixed", priceCents: 2000, priceMaxCents: null }, "de", de)).toBe("20\u00a0€");
    expect(formatPrice({ priceType: "from", priceCents: 7000, priceMaxCents: null }, "de", de)).toBe("ab 70\u00a0€");
    expect(formatPrice({ priceType: "range", priceCents: 10000, priceMaxCents: 12000 }, "de", de)).toBe("100\u00a0€ – 120\u00a0€");
    expect(formatPrice({ priceType: "on_request", priceCents: null, priceMaxCents: null }, "en", en)).toBe("on request");
    expect(formatPrice({ priceType: "fixed", priceCents: 1350, priceMaxCents: null }, "en", en)).toBe("€13.50");
  });

  it("formats durations", () => {
    expect(formatDuration(30, de)).toBe("30 Min.");
    expect(formatDuration(90, de)).toBe("1 Std. 30 Min.");
    expect(formatDuration(120, en)).toBe("2 h");
  });

  it("formats German phone numbers for display", () => {
    expect(formatPhoneDisplay("+493023125000")).toBe("030 23125000");
  });
});
