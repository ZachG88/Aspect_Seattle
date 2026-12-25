import { expect, test } from "@playwright/test";
import { placesLike } from "../app/alike";
import type {
  Neighborhood,
  NeighborhoodAttractions,
  NeighborhoodBusinesses,
  NeighborhoodParks,
  NeighborhoodTransit,
} from "../app/api";
import type { Here } from "../app/character";

// These need no browser. Each expected answer was worked out by hand.

/** A square one hundredth of a degree wide, at a place on a grid. */
const square = (name: string, column: number, square_miles = 1): Neighborhood => {
  const [west, south] = [-122.4 + column / 100, 47.6];
  const [east, north] = [west + 0.01, south + 0.01];
  return {
    name,
    district: name,
    other_names: [],
    square_miles,
    label: { latitude: south + 0.005, longitude: west + 0.005 },
    outline: {
      type: "MultiPolygon",
      coordinates: [
        [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
      ],
    },
  };
};

type Figures = { food: number; share: number; trips: number; views: number };
const all = (n: number): Figures => ({ food: n, share: n / 100, trips: n, views: n });

/** One neighborhood for each set of figures, from A, with a gap between them. */
const HOODS = [..."ABCDEFGHI"].map((name, i) => square(name, i * 2));
const NAMES = HOODS.map(({ name }) => name);

function here(figures: Figures[]): Here {
  const by = <T,>(of: (one: Figures) => T) =>
    Object.fromEntries(figures.map((one, i) => [NAMES[i], of(one)]));
  return {
    transit: { neighborhoods: by(({ trips }) => ({ weekday: trips })) } as unknown as NeighborhoodTransit,
    parks: { neighborhoods: by(({ share }) => ({ share })) } as unknown as NeighborhoodParks,
    attractions: {
      not_loaded: [],
      neighborhoods: by(({ views }) => Array(views).fill({ kind: "viewpoints" })),
    } as unknown as NeighborhoodAttractions,
    businesses: {
      neighborhoods: by(({ food }) => ({
        kinds: { restaurants: food, coffee_and_bakeries: 0, bars: 0, groceries: 0, shops: 0 },
      })),
    } as unknown as NeighborhoodBusinesses,
  };
}
/** A has 1 of everything, B has 2, and so on up to I with 9. */
const STEPS = NAMES.map((_, i) => all(i + 1));
const like = (name: string, layers: Here, hoods = HOODS) =>
  placesLike(hoods, hoods.find((one) => one.name === name)!, layers);
const names = (name: string, layers: Here, hoods = HOODS) =>
  like(name, layers, hoods)!.alike.map(({ one }) => one.name);

test("lists places within a quarter of the city, and no further", () => {
  // Eight others, so two places in line is a quarter. D is three from A.
  expect(names("A", here(STEPS))).toEqual(["B", "C"]);
});

test("keeps the closest three, in alphabetical order", () => {
  // D and F are one place from E. C and G are both two, so the name decides.
  expect(names("E", here(STEPS))).toEqual(["C", "D", "F"]);
});

test("is not alike when one figure is far apart", () => {
  // B matches A on everything but trips, where it now has the most of all.
  const figures = STEPS.map((one, i) => (i === 1 ? { ...one, trips: 99 } : one));
  expect(names("A", here(figures))).toEqual(["C"]);
});

test("says when nowhere is alike", () => {
  // A has the most trips and the fewest of the rest, so nothing is close.
  const figures = STEPS.map((one, i) => (i === 0 ? { ...one, trips: 99 } : one));
  expect(like("A", here(figures))!.alike).toEqual([]);
});

test("leaves out places next door", () => {
  const hoods = HOODS.map((one, i) => (i === 1 ? square("B", 1) : one));
  expect(names("A", here(STEPS), hoods)).toEqual(["C"]);
});

test("says what two places share", () => {
  const shared = (name: string) =>
    Object.fromEntries(like(name, here(STEPS))!.alike.map((a) => [a.one.name, a.shared]));
  // Lots means six of the eight others have less, so G, H and I. Few is A, B and C.
  expect(shared("I").H).toBe(
    "Both have plenty to eat and drink, lots of park, lots of transit, and plenty to see.",
  );
  expect(shared("A").B).toBe(
    "Both have few places to eat and drink, little park, less transit than most, and few sights.",
  );
  expect(shared("E").D).toBe(
    "Both are near the middle of the city for places to eat and drink, park, transit, and sights.",
  );
  // C has few of everything and E is in the middle, so they share neither.
  expect(shared("E").C).toBe("Close on everything we compare.");
});

test("adds what is near the middle when they share only one thing", () => {
  // D and E are in the middle, but now have the most park.
  const figures = STEPS.map((one, i) =>
    i === 3 || i === 4 ? { ...one, share: 0.5 } : one,
  );
  const found = like("D", here(figures))!.alike.find(({ one }) => one.name === "E")!;
  expect(found.shared).toBe(
    "Both have lots of park. They are near the middle of the city for places to eat and drink, transit, and sights.",
  );
});

test("adds what is near the middle when they share only what they lack", () => {
  // D and E are in the middle, but now have the least park and the fewest trips.
  const figures = STEPS.map((one, i) =>
    i === 3 || i === 4 ? { ...one, share: 0.001, trips: 0 } : one,
  );
  const found = like("D", here(figures))!.alike.find(({ one }) => one.name === "E")!;
  expect(found.shared).toBe(
    "Both have little park and less transit than most. They are near the middle of the city for places to eat and drink and sights.",
  );
});

test("treats figures that look the same as equal", () => {
  // Every share shows as 5%, so nobody has more or less park than anybody.
  const figures = STEPS.map((one, i) => ({ ...one, share: 0.05 + i / 100_000 }));
  const { mine, alike } = like("I", here(figures))!;
  expect(mine.park).toBe(0.05);
  expect(alike.find(({ one }) => one.name === "H")!.shared).toBe(
    "Both have plenty to eat and drink, lots of transit, and plenty to see.",
  );
});

test("counts food and drink for the area, and sights without libraries", () => {
  const layers = here(STEPS);
  layers.businesses!.neighborhoods.A.kinds = {
    restaurants: 10,
    coffee_and_bakeries: 4,
    bars: 3,
    groceries: 50,
    shops: 500,
  };
  layers.attractions!.neighborhoods.A = [
    "libraries",
    "libraries",
    "viewpoints",
    "museums_and_sights",
    "farmers_markets",
  ].map((kind) => ({ kind })) as NeighborhoodAttractions["neighborhoods"][string];
  const hoods = HOODS.map((one, i) => (i === 0 ? square("A", 0, 2) : one));
  // 17 places over 2 square miles is 8.5, shown as 9.
  expect(like("A", layers, hoods)!.mine).toEqual({ food: 9, park: 0.01, transit: 1, sights: 3 });
});

test("says nothing without every layer, or without a figure", () => {
  const layers = here(STEPS);
  for (const key of ["transit", "parks", "attractions", "businesses"] as const)
    expect(like("A", { ...layers, [key]: null })).toBeNull();
  const attractions = { ...layers.attractions!, not_loaded: ["viewpoints" as const] };
  expect(like("A", { ...layers, attractions })).toBeNull();
  // Libraries are not compared, so their list can be missing.
  const libraries = { ...layers.attractions!, not_loaded: ["libraries" as const] };
  expect(like("A", { ...layers, attractions: libraries })).not.toBeNull();
  // B has no transit figure, so it is neither compared nor suggested.
  delete (layers.transit!.neighborhoods as Record<string, unknown>).B;
  expect(like("B", layers)).toBeNull();
  // Seven others now: a quarter is 1.75 places, so only C, one from A, is close.
  expect(names("A", layers)).toEqual(["C"]);
});
