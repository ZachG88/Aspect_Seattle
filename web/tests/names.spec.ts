import { expect, test } from "@playwright/test";
import type { AreaAttraction, Neighborhood } from "../app/api";
import {
  findNeighborhoods,
  similarNeighborhoods,
  suggestNeighborhoods,
} from "../app/city-figures";
import { findSights, matchPart, type Sight, similarSights, suggest } from "../app/sights";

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

const SIGHTS = [
  ["Ballard Locks", "Ballard"],
  ["Capitol Hill Library", "Broadway"],
  ["Fremont Library", "Fremont"],
  ["Fremont Troll", "Fremont"],
  ["Gas Works Park", "Wallingford"],
  ["Kerry Park", "West Queen Anne"],
  ["MOHAI (Museum of History & Industry)", "South Lake Union"],
  ["Museum of Pop Culture (MOPOP)", "Lower Queen Anne"],
  ["Seattle Art Museum", "Downtown"],
  ["Seattle Children's Museum", "Lower Queen Anne"],
  ["Space Needle", "Lower Queen Anne"],
].map(([name, neighborhood]) => ({
  place: { name } as AreaAttraction,
  neighborhood,
})) as Sight[];

const sightNames = (found: Sight[]) => found.map(({ place }) => place.name);

for (const [typed, expected] of [
  ["Space Needle", ["Space Needle"]],
  ["the space needle, Seattle", ["Space Needle"]],
  ["Space Needle Seattle WA", ["Space Needle"]],
  // By either half of a name with brackets, or by all of it.
  ["mohai", ["MOHAI (Museum of History & Industry)"]],
  ["Museum of History and Industry", ["MOHAI (Museum of History & Industry)"]],
  ["Museum of Pop Culture (MOPOP)", ["Museum of Pop Culture (MOPOP)"]],
  ["seattle childrens museum", ["Seattle Children's Museum"]],
  ["Chittenden Locks", ["Ballard Locks"]],
  ["SAM", ["Seattle Art Museum"]],
  ["Space", []],
  ["Seattle", []],
  ["", []],
] as [string, string[]][])
  test(`finds the sight called “${typed}”`, () => {
    expect(sightNames(findSights(SIGHTS, typed))).toEqual(expected);
  });

test("a part of a name means a sight only when no neighborhood is meant", () => {
  const part = (typed: string) => {
    const { areas, sights } = matchPart(ALL, SIGHTS, typed);
    return [names(areas), sightNames(sights)];
  };
  expect(part("space")).toEqual([[], ["Space Needle"]]);
  expect(part("needle")).toEqual([[], ["Space Needle"]]);
  // Half typed, so not "north".
  expect(part("space n")).toEqual([[], ["Space Needle"]]);
  // Named after the neighborhood that is meant.
  expect(part("fremon")).toEqual([["Fremont"], []]);
  // Or after the larger area it is in.
  expect(part("capitol")).toEqual([["Broadway", "Montlake"], []]);
  expect(part("fremont tr")).toEqual([[], ["Fremont Troll"]]);
  // A neighborhood and a sight that both start that way.
  expect(part("m")[1]).toEqual([]);
  expect(part("mo")).toEqual([
    ["Montlake", "Mount Baker"],
    ["MOHAI (Museum of History & Industry)", "Museum of Pop Culture (MOPOP)"],
  ]);
});

test("suggests names that start that way first, at most six", () => {
  const all = (typed: string) =>
    suggest(ALL, SIGHTS, typed).map((one) => ("place" in one ? one.place.name : one.name));
  expect(all("ball")).toEqual(["Ballard", "Loyal Heights", "Ballard Locks"]);
  expect(all("capitol")).toEqual(["Broadway", "Montlake", "Capitol Hill Library"]);
  expect(all("park")).toEqual(["Gas Works Park", "Kerry Park"]);
  // One letter means too much to list sights for it.
  expect(all("k")).toEqual([]);
  // The half in brackets counts as a start.
  expect(all("mu")).toEqual([
    "MOHAI (Museum of History & Industry)",
    "Museum of Pop Culture (MOPOP)",
    "Seattle Art Museum",
    "Seattle Children's Museum",
  ]);
});

for (const [typed, expected] of [
  ["Space Needel", ["Space Needle"]],
  ["Kery Park", ["Kerry Park"]],
  ["mopp", []],
  ["Climate Pledge Arena", []],
] as [string, string[]][])
  test(`a misspelled sight: “${typed}”`, () => {
    expect(sightNames(similarSights(SIGHTS, typed))).toEqual(expected);
  });
