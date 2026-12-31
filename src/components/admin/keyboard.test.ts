import { expect, it } from "vitest";
import { choiceFor, daysFor, rowFor, slotFor, type Slot } from "./keyboard";

const press = (key: string, modifier = {}) => ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifier });
const slot = (id: string, from: number, to: number): Slot => ({ id, start: from * 60, end: to * 60 });

const mia = [slot("m9", 9, 10), slot("m11", 11, 12), slot("m15", 15, 16)];
const jonas: Slot[] = [];
const ida = [slot("i10", 10, 14), slot("i14", 14, 15)];
const tom = [slot("t8", 8, 9), slot("t11", 11, 11.5), slot("t13", 13, 14)];
const team = [mia, jonas, ida, tom];

it("goes up and down in the day of one person and stops at the ends", () => {
  expect(slotFor(press("ArrowDown"), team, "m9", 540)).toBe("m11");
  expect(slotFor(press("ArrowUp"), team, "m11", 660)).toBe("m9");
  expect(slotFor(press("ArrowUp"), team, "m9", 540)).toBe("m9");
  expect(slotFor(press("ArrowDown"), team, "m15", 900)).toBe("m15");
  expect(slotFor(press("End"), team, "m9", 540)).toBe("m15");
  expect(slotFor(press("Home"), team, "m15", 900)).toBe("m9");
});

it("goes to the next person who has something, at the same time of day", () => {
  expect(slotFor(press("ArrowRight"), team, "m11", 660)).toBe("i10"); // over Jonas, who is free
  expect(slotFor(press("ArrowRight"), team, "m9", 540)).toBe("i10");
  expect(slotFor(press("ArrowRight"), team, "m15", 900)).toBe("i14");
  expect(slotFor(press("ArrowLeft"), team, "m11", 660)).toBe("m11");
  expect(slotFor(press("ArrowRight"), team, "t11", 660)).toBe("t11");
});

it("comes back to where it started", () => {
  // Ida's appointment starts an hour before Mia's. With its own time the way back would end at m9
  expect(slotFor(press("ArrowLeft"), team, "i10", 660)).toBe("m11");
  expect(slotFor(press("ArrowRight"), team, "i10", 660)).toBe("t11");
});

it("knows no way from something that is gone", () => {
  expect(slotFor(press("ArrowDown"), team, "cancelled", 540)).toBeNull();
  expect(rowFor(press("ArrowDown"), -1, 5)).toBeNull();
});

it("walks through the days without an end", () => {
  const [monday, wednesday, sunday] = [0, 2, 6];
  expect(daysFor(press("ArrowRight"), sunday)).toBe(1);
  expect(daysFor(press("ArrowLeft"), monday)).toBe(-1);
  expect(daysFor(press("PageDown"), wednesday)).toBe(7);
  expect(daysFor(press("PageUp"), wednesday)).toBe(-7);
  expect(daysFor(press("Home"), wednesday)).toBe(-2);
  expect(daysFor(press("End"), wednesday)).toBe(4);
  expect(daysFor(press("Home"), monday)).toBe(0);
  expect(daysFor(press("End"), sunday)).toBe(0);
});

it("goes around in a choice, but not in a list", () => {
  expect(choiceFor(press("ArrowRight"), 4, 5)).toBe(0);
  expect(choiceFor(press("ArrowUp"), 0, 5)).toBe(4);
  expect(rowFor(press("ArrowDown"), 4, 5)).toBe(4);
  expect(rowFor(press("ArrowUp"), 0, 5)).toBe(0);
  expect(rowFor(press("ArrowDown"), 3, 5)).toBe(4);
});

it("leaves every other key to the browser", () => {
  for (const e of [press("Tab"), press("Enter"), press("a"), press("ArrowLeft", { altKey: true }), press("ArrowRight", { metaKey: true }), press("End", { ctrlKey: true })]) {
    expect(slotFor(e, team, "m11", 660)).toBeNull();
    expect(daysFor(e, 2)).toBeNull();
    expect(choiceFor(e, 1, 5)).toBeNull();
    expect(rowFor(e, 1, 5)).toBeNull();
  }
});
