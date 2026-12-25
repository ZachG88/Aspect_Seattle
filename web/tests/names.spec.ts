import { expect, test } from "@playwright/test";
import type { Neighborhood } from "../app/api";
import {
  findNeighborhoods,
  similarNeighborhoods,
  suggestNeighborhoods,
} from "../app/city-figures";

// These need no browser. Each expected answer was worked out by hand.

const ALL = [
  ["Alki", "West Seattle"],
  ["Ballard", "Ballard"],
  ["Belltown", "Downtown"],
  ["Broadway", "Capitol Hill", "Pike/Pine"],
  ["Fremont", "North Central"],
  ["Green Lake", "North Central"],
  ["Greenwood", "Northwest"],
  ["Loyal Heights", "Ballard"],
  ["Montlake", "Capitol Hill"],
  ["Mount Baker", "Rainier Valley"],
  ["South Lake Union", "Cascade"],
  ["University District", "University District"],
  ["University of Washington", "University District"],
].map(([name, district, ...other_names]) => ({ name, district, other_names })) as Neighborhood[];

const names = (found: Neighborhood[]) => found.map(({ name }) => name);

for (const [typed, expected] of [
  ["Ballard", ["Ballard"]],
  ["ballard, Seattle, WA", ["Ballard"]],
  ["cap hill", ["Broadway", "Montlake"]],
  ["U District", ["University District"]],
  ["SLU", ["South Lake Union"]],
  ["Mt. Baker", ["Mount Baker"]],
  ["Downtown Seattle", ["Belltown"]],
  // Seattle is part of these names.
  ["West Seattle", ["Alki"]],
  ["West Seattle, WA", ["Alki"]],
  ["W Seattle", ["Alki"]],
  ["University of Washington", ["University of Washington"]],
  ["Green", []],
] as [string, string[]][])
  test(`finds ${expected.join(" and ") || "nothing exact"} for "${typed}"`, () => {
    expect(names(findNeighborhoods(ALL, typed))).toEqual(expected);
  });

test("suggests every name that starts with what was typed", () => {
  expect(names(suggestNeighborhoods(ALL, "Green"))).toEqual(["Green Lake", "Greenwood"]);
});

test("offers names a letter or two away, and larger areas only without one", () => {
  // One letter too many, and one too few. Loyal Heights is in the Ballard area.
  expect(names(similarNeighborhoods(ALL, "Freemont"))).toEqual(["Fremont"]);
  expect(names(similarNeighborhoods(ALL, "Balard"))).toEqual(["Ballard"]);
  // Two letters in a long word are allowed: "Capital Hil" is an area.
  expect(names(similarNeighborhoods(ALL, "Capital Hil"))).toEqual(["Broadway", "Montlake"]);
  // Two in a word of six letters are too many, and so is one in a word of four.
  expect(names(similarNeighborhoods(ALL, "Balart"))).toEqual([]);
  expect(names(similarNeighborhoods(ALL, "Alky"))).toEqual([]);
});

test("suggests six names while someone types, and every one when asked", () => {
  const parks = Array.from({ length: 8 }, (_, i) => ({
    name: `Park ${i}`,
    district: "Parks",
    other_names: [],
  })) as unknown as Neighborhood[];
  expect(suggestNeighborhoods(parks, "Park")).toHaveLength(6);
  expect(suggestNeighborhoods(parks, "Park", Infinity)).toHaveLength(8);
});
