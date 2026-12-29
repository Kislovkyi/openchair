import { expect, it } from "vitest";
import { counted } from "./format";

it("counts one thing as one", () => {
  expect([0, 1, 2].map((n) => counted(n, "visit"))).toEqual(["0 visits", "1 visit", "2 visits"]);
  expect([1, 4].map((n) => counted(n, "person", "people"))).toEqual(["1 person", "4 people"]);
});
