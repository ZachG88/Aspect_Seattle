import { expect, test } from "@playwright/test";
import type { Neighborhood, NeighborhoodBusinesses, NeighborhoodParks } from "../app/api";
import { directionTo, type Here, nextDoor, standsOut, surprise } from "../app/character";

// These need no browser. Each expected answer was worked out by hand.

/** A square one hundredth of a degree wide, at a place on a grid. */
const square = (name: string, column: number, row: number): Neighborhood => {
  const [west, south] = [-122.4 + column / 100, 47.6 + row / 100];
  const [east, north] = [west + 0.01, south + 0.01];
  return {
    name,
    district: name,
    other_names: [],
    square_miles: 1,
    label: { latitude: south + 0.005, longitude: west + 0.005 },
    outline: {
      type: "MultiPolygon",
      coordinates: [
        [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
      ],
    },
  };
};
const NAMES = ["A", "B", "C", "D", "E", "F", "G"];
const HOODS = NAMES.map((name, i) => square(name, i, 0));
const NONE: Here = { transit: null, parks: null, attractions: null, businesses: null };

/** Park shares and play areas for A to G. */
const parks = (shares: number[], play: number[] = shares.map(() => 0)) =>
  ({
    neighborhoods: Object.fromEntries(
      shares.map((share, i) => [NAMES[i], { share, play_areas: play[i] }]),
    ),
  }) as unknown as NeighborhoodParks;

const businesses = (...kinds: Record<string, number>[]) =>
  ({
    neighborhoods: Object.fromEntries(kinds.map((one, i) => [NAMES[i], { kinds: one }])),
  }) as unknown as NeighborhoodBusinesses;

test("stands out from two thirds of the others up", () => {
  // Six others, so four must have less. E is above A to D, and D above A to C only.
  const here = { ...NONE, parks: parks([0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07]) };
  expect(standsOut(HOODS, "E", here)).toEqual([
    { key: "park_share", icon: "parks", text: "5% of it is park", above: 4, others: 6, only: false },
  ]);
  expect(standsOut(HOODS, "D", here)).toEqual([]);
});

test("is never above a place that shows the same figure", () => {
  // 5.04% and 5.01% are both shown as 5%, so G is above only A to D.
  const here = { ...NONE, parks: parks([0.01, 0.01, 0.01, 0.01, 0.0501, 0.0502, 0.0504]) };
  expect(standsOut(HOODS, "G", here)[0].above).toBe(4);
});

test("lists the most unusual first, and at most two kinds of business", () => {
  const few = { restaurants: 1, coffee_and_bakeries: 0, bars: 0, groceries: 0 };
  const many = { restaurants: 9, coffee_and_bakeries: 1, bars: 3, groceries: 2 };
  const here = {
    ...NONE,
    // G is above four of the six in park area, and above all six in the rest.
    parks: parks([0, 0, 0, 0, 0.2, 0.2, 0.1], [0, 0, 0, 0, 0, 0, 2]),
    businesses: businesses(few, few, few, few, few, few, many),
  };
  expect(standsOut(HOODS, "G", here).map(({ text, above, only }) => [text, above, only])).toEqual([
    ["2 parks with a play area", 6, false],
    ["9 restaurants", 6, false],
    ["1 coffee shop or bakery", 6, true],
    ["10% of it is park", 4, false],
  ]);
});

test("does not say that having none stands out, or guess at missing figures", () => {
  expect(standsOut(HOODS, "A", { ...NONE, parks: parks([0, 0, 0, 0, 0, 0, 0]) })).toEqual([]);
  expect(standsOut(HOODS, "A", NONE)).toEqual([]);
  // Only two neighborhoods have a figure, so A is compared with one.
  expect(standsOut(HOODS, "A", { ...NONE, parks: parks([0.2, 0.1]) })[0]).toMatchObject({
    above: 1,
    others: 1,
  });
});

test("finds what is next door, clockwise from the north", () => {
  const middle = square("Middle", 1, 1);
  const all = [
    middle,
    square("West", 0, 1),
    square("North", 1, 2),
    square("Corner", 2, 0),
    square("East", 2, 1),
    square("Far", 3, 1),
  ];
  expect(nextDoor(all, middle).map(({ to, direction }) => [to.name, direction])).toEqual([
    ["North", "north"],
    ["East", "east"],
    // Lines that meet only at a corner touch too. A degree east is shorter
    // than a degree north here, but this is still nearer southeast than south.
    ["Corner", "southeast"],
    ["West", "west"],
  ]);
});

test("names all eight directions", () => {
  const from = square("From", 0, 0);
  const at = (column: number, row: number) => directionTo(from, square("To", column, row));
  expect([at(0, 1), at(1, 1), at(1, 0), at(1, -1), at(0, -1), at(-1, -1), at(-1, 0), at(-1, 1)]).toEqual([
    "north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest",
  ]);
});

test("a surprise is never one of the last half seen", () => {
  for (let i = 0; i < 50; i++) {
    const next = surprise(HOODS, ["G", "A", "B", "C"]);
    expect(["D", "E", "F", "G"]).toContain(next!.name);
  }
  expect(surprise([], [])).toBeNull();
});
