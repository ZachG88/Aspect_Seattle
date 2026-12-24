import { expect, test } from "@playwright/test";
import type { Neighborhood } from "../app/api";
import { makeGame, ROUNDS } from "../app/game";

// These need no browser.

type Here = Parameters<typeof makeGame>[0];

const NAMES = ["Alder", "Birch", "Cedar", "Dogwood", "Elm", "Fir", "Ginkgo", "Hazel", "Ivy", "Juniper"];
const RESTAURANTS = [0, 1, 2, 3, 6, 10, 14, 20, 40, 90];

const neighborhoods = NAMES.map((name, i) => {
  const [west, east] = [-122.4 + i / 100, -122.39 + i / 100];
  return {
    name,
    district: "Trees",
    other_names: [],
    square_miles: 1,
    label: { latitude: 47.605, longitude: west + 0.005 },
    outline: {
      type: "MultiPolygon",
      coordinates: [
        [[[west, 47.6], [east, 47.6], [east, 47.61], [west, 47.61], [west, 47.6]]],
      ],
    },
  };
}) as Neighborhood[];

const sight = (name: string) => ({ kind: "museums_and_sights", name });
const HERE = {
  neighborhoods,
  transit: null,
  parks: null,
  businesses: {
    neighborhoods: Object.fromEntries(
      NAMES.map((name, i) => [
        name,
        { kinds: { restaurants: RESTAURANTS[i], coffee_and_bakeries: 1, bars: 1 } },
      ]),
    ),
  },
  attractions: {
    neighborhoods: {
      // The first gives its own answer away, so it is never asked about.
      Elm: [sight("Elm Street Museum"), sight("Old Lighthouse")],
      Fir: [{ kind: "viewpoints", name: "High Point" }],
    },
  },
} as unknown as Here;

/** The same numbers in the same order for one seed. */
const random = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const games = Array.from({ length: 200 }, (_, i) => makeGame(HERE, random(i + 1)));

test("every question has its answer among different choices", () => {
  for (const questions of games) {
    expect(questions).toHaveLength(ROUNDS);
    for (const { kind, choices, answer, shown } of questions) {
      expect(choices).toContain(answer);
      expect(new Set(choices).size).toBe(kind === "more" ? 2 : 4);
      expect(shown).toBe(kind === "where" ? answer : null);
    }
    // No neighborhood is the answer twice.
    expect(new Set(questions.map(({ answer }) => answer)).size).toBe(ROUNDS);
  }
});

test("only asks which has more when one clearly does, and gives both figures", () => {
  const asked = games.flat().filter(({ kind }) => kind === "more");
  expect(asked.length).toBeGreaterThan(100);
  for (const { choices, answer, ask, because } of asked) {
    // Every place has one bar and one coffee shop, so only restaurants differ.
    expect(ask).toBe("Which has more restaurants?");
    const loser = choices.find((name) => name !== answer)!;
    const [high, low] = [answer, loser].map((name) => RESTAURANTS[NAMES.indexOf(name)]);
    expect(low).toBeGreaterThan(0);
    expect(high - low).toBeGreaterThanOrEqual(3);
    expect(high / low).toBeGreaterThanOrEqual(1.5);
    expect(because).toBe(`${answer} has ${high} restaurants, and ${loser} has ${low}.`);
  }
});

test("asks where a sight is, unless its name says so", () => {
  const asked = games.flat().filter(({ kind }) => kind === "place");
  expect(new Set(asked.map(({ ask }) => ask))).toEqual(
    new Set(["Where would you find Old Lighthouse?"]),
  );
  expect(new Set(asked.map(({ answer }) => answer))).toEqual(new Set(["Elm"]));
});

test("describes the lit neighborhood by what is next to it", () => {
  const birch = games.flat().find(({ shown }) => shown === "Birch")!;
  // Cedar is to the east, and next door is told clockwise from the north.
  expect(birch.clue).toBe("It is next to Cedar and Alder.");
  expect(birch.because).toBe("Birch is part of the Trees area.");
});

test("says so when nothing is next to the lit neighborhood", () => {
  const alone = { ...HERE, neighborhoods: [neighborhoods[0], neighborhoods[4]] };
  const lit = makeGame(alone, random(3)).find(({ kind }) => kind === "where")!;
  expect(lit.clue).toBe("It touches no other neighborhood.");
});

test("gives figures in the words of the question", () => {
  const only = (layer: object) =>
    makeGame({ ...HERE, businesses: null, attractions: null, ...layer } as Here, random(5)).find(
      ({ kind }) => kind === "more",
    )!;
  const figures = (one: (i: number) => object) => ({
    neighborhoods: Object.fromEntries(NAMES.map((name, i) => [name, one(i)])),
  });
  const parks = only({ parks: figures((i) => ({ parks: RESTAURANTS[i] })) });
  expect(parks.ask).toBe("Which has more parks of a quarter acre or more?");
  expect(parks.because).toContain(" parks of a quarter acre or more, and ");
  const transit = only({ transit: figures((i) => ({ weekday: RESTAURANTS[i] * 10 })) });
  expect(transit.because).toContain(" weekday trips near a typical address, and ");
});

test("asks what it can when layers are missing, and nothing without neighborhoods", () => {
  const bare = { ...HERE, businesses: null, attractions: null };
  expect(makeGame(bare, random(5)).map(({ kind }) => kind)).toEqual(Array(ROUNDS).fill("where"));
  expect(makeGame({ ...bare, neighborhoods: [] }, random(5))).toEqual([]);
});
