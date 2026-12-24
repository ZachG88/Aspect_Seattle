import { expect, test } from "@playwright/test";
import type { Neighborhood } from "../app/api";
import { type FindHere, findHash, findPlaces, rules, type Want, wantsIn } from "../app/find";

// These need no browser. Each expected answer was worked out by hand.

const NAMES = ["Cedar", "Alder", "Birch"];
const ALL = NAMES.map((name) => ({ name })) as Neighborhood[];

const by = (values: unknown[]) =>
  Object.fromEntries(NAMES.map((name, i) => [name, values[i]]));
const shops = (coffee_and_bakeries: number) => ({
  kinds: { restaurants: 0, coffee_and_bakeries, bars: 0, groceries: 0, shops: 0 },
});
const viewpoint = { kind: "viewpoints", name: "V" };

const HERE = {
  transit: {
    citywide: { weekday: 500 },
    neighborhoods: by([{ weekday: 500 }, { weekday: 501 }, { weekday: 90 }]),
  },
  parks: {
    middle: { share: 0.0484 },
    // 4.84% and 4.8% are both shown as 4.8%, so Cedar is not above the middle.
    neighborhoods: by([
      { share: 0.0483, play_areas: 0 },
      { share: 0.049, play_areas: 1 },
      { share: 0.2, play_areas: 3 },
    ]),
  },
  attractions: {
    not_loaded: ["libraries"],
    neighborhoods: by([[viewpoint], [viewpoint, viewpoint], []]),
  },
  businesses: { middle: shops(2), neighborhoods: by([shops(3), shops(2), shops(9)]) },
  homes: {
    citywide: { median_price: 800_000 },
    // 799,900 is shown as $800,000, the same as the city's. Birch has too few sales.
    neighborhoods: by([
      { median_price: 799_900 },
      { median_price: 700_000 },
      { median_price: null },
    ]),
  },
} as unknown as FindHere;

const names = (wants: Want[]) => {
  const { full, near } = findPlaces(ALL, wants, rules(HERE));
  return [
    full.map(({ one }) => one.name),
    near.map(({ one, missing, unknown }) => `${one.name} without ${[...missing, ...unknown]}`),
  ];
};

test("has something when there is one, or more than the middle, as shown", () => {
  expect(names(["view"])[0]).toEqual(["Alder", "Cedar"]);
  expect(names(["play"])[0]).toEqual(["Alder", "Birch"]);
  expect(names(["parks"])[0]).toEqual(["Alder", "Birch"]);
  expect(names(["coffee"])[0]).toEqual(["Birch", "Cedar"]);
  expect(names(["transit"])[0]).toEqual(["Alder"]);
  expect(names(["price"])[0]).toEqual(["Alder"]);
});

test("needs everything picked, and lists what is one thing short", () => {
  expect(names(["view", "parks"])).toEqual([
    ["Alder"],
    ["Birch without view", "Cedar without parks"],
  ]);
  expect(names(["view", "parks", "coffee"])).toEqual([
    [],
    ["Alder without coffee", "Birch without view", "Cedar without parks"],
  ]);
  // Too few sales is not a match, and says why.
  expect(names(["price", "coffee"])).toEqual([
    [],
    ["Alder without coffee", "Birch without price", "Cedar without price"],
  ]);
  expect(rules(HERE).price!.figure("Birch")).toBe("too few sales to say");
});

test("keeps no figure apart from no", () => {
  const look = (wants: Want[]) => {
    const { near, unsure, blank } = findPlaces(ALL, wants, rules(HERE));
    return {
      near: near.map(({ one, missing, unknown }) => [one.name, missing, unknown]),
      unsure: unsure.map(({ one }) => one.name),
      blank,
    };
  };
  // Birch has no price. Cedar has one, and it is not lower.
  expect(look(["price"])).toEqual({
    near: [],
    unsure: ["Birch"],
    blank: [{ want: "price", places: 1 }],
  });
  expect(look(["price", "coffee"])).toEqual({
    near: [
      ["Alder", ["coffee"], []],
      ["Birch", [], ["price"]],
      ["Cedar", ["price"], []],
    ],
    unsure: ["Birch"],
    blank: [{ want: "price", places: 1 }],
  });
  // Birch has no view and few trips, so it is two short whatever its prices.
  expect(look(["price", "view", "transit"]).unsure).toEqual([]);
  expect(look(["view", "coffee"]).blank).toEqual([]);
});

test("leaves out what is not loaded, and finds nothing until something is picked", () => {
  expect(rules(HERE).library).toBeUndefined();
  expect(names(["library", "transit"])[0]).toEqual(["Alder"]);
  expect(names(["library"])).toEqual([[], []]);
  expect(names([])).toEqual([[], []]);
});

test("states each rule with the figure it uses", () => {
  const found = rules(HERE);
  expect(found.view!.rule).toBe("At least one viewpoint");
  expect(found.parks!.rule).toBe("More than the middle neighborhood, which is 4.8% park");
  expect(found.coffee!.rule).toBe("More than the middle neighborhood, which has 2 coffee shops and bakeries");
  expect(found.transit!.rule).toBe("More than the middle Seattle address, which has 500 trips a weekday");
  expect(found.price!.rule).toBe("Median home price below $800,000, the city's");
});

test("keeps the picks in the address bar", () => {
  expect(findHash(["view", "coffee"])).toBe("find/view+coffee");
  expect(wantsIn("find/coffee+view")).toEqual(["view", "coffee"]);
  expect(wantsIn("find/view%2Bcoffee")).toEqual(["view", "coffee"]);
  expect(wantsIn("find/coffee+nonsense")).toEqual(["coffee"]);
  expect(wantsIn("find")).toEqual([]);
  expect(wantsIn("ballard")).toBeNull();
});
