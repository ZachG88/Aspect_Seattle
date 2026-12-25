import type { AttractionKind, BusinessKind, Neighborhood } from "./api";
import { type Here, nextDoor } from "./character";
import { parkShare } from "./city-figures";
import { number } from "./what-changed";

/**
 * Neighborhoods like the one that is open, by fixed rules from figures the page
 * already has. docs/data-sources.md gives the rules.
 */

export const LIKENESSES = {
  food: { label: "Food and drink", middle: "places to eat and drink" },
  park: { label: "Park", middle: "park" },
  transit: { label: "Weekday trips", middle: "transit" },
  sights: { label: "Sights", middle: "sights" },
} as const;
export type Likeness = keyof typeof LIKENESSES;
const KEYS = Object.keys(LIKENESSES) as Likeness[];

export type Figures = Record<Likeness, number>;

export type Alike = {
  one: Neighborhood;
  /** What the two share, in words. */
  shared: string;
  figures: Figures;
};

/** Alike: no further apart than this share of the city on any of the figures. */
const CLOSE = 1 / 4;
/** Lots or few: more or less than at least this share of the others. */
const MOST = 2 / 3;
const MOST_ALIKE = 3;

const FOOD: BusinessKind[] = ["restaurants", "coffee_and_bakeries", "bars"];
/** Not libraries: they are useful, but not what gives a place its feel. */
const SIGHTS: AttractionKind[] = ["museums_and_sights", "viewpoints", "farmers_markets"];

const HIGH: Record<Likeness, string> = {
  food: "plenty to eat and drink",
  park: "lots of park",
  transit: "lots of transit",
  sights: "plenty to see",
};
const LOW: Record<Likeness, string> = {
  food: "few places to eat and drink",
  park: "little park",
  transit: "less transit than most",
  sights: "few sights",
};

/** As shown, so places that show the same figure are equal. */
export const showFigure = (key: Likeness, value: number) =>
  key === "park" ? parkShare(value) : number(value);

/** Null without all four layers: with fewer, the matches would mean less. */
function allFigures(
  all: Neighborhood[],
  { transit, parks, attractions, businesses }: Here,
): Map<string, Figures> | null {
  if (!transit || !parks || !attractions || !businesses) return null;
  if (SIGHTS.some((kind) => attractions.not_loaded.includes(kind))) return null;
  const found = new Map<string, Figures>();
  for (const { name, square_miles } of all) {
    const trips = transit.neighborhoods[name];
    const green = parks.neighborhoods[name];
    const places = attractions.neighborhoods[name];
    const shops = businesses.neighborhoods[name];
    if (!trips || !green || !places || !shops || !square_miles) continue;
    const food = FOOD.reduce((sum, kind) => sum + shops.kinds[kind], 0);
    found.set(name, {
      food: Math.round(food / square_miles),
      park: Math.round(green.share * 1000) / 1000,
      transit: trips.weekday,
      sights: places.filter(({ kind }) => SIGHTS.includes(kind)).length,
    });
  }
  return found;
}

const listed = (words: string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")}${words.length > 2 ? "," : ""} and ${words.at(-1)}`;

export type Likes = {
  /** The open neighborhood's own figures. */
  mine: Figures;
  /** In alphabetical order, because the list is not a ranking. */
  alike: Alike[];
};

/**
 * Up to three neighborhoods close to this one on every figure. Those next door
 * are left out, because the page lists them already. Null when it cannot say.
 */
export function placesLike(all: Neighborhood[], from: Neighborhood, here: Here): Likes | null {
  const figures = allFigures(all, here);
  const mine = figures?.get(from.name);
  if (!figures || !mine) return null;
  const everyone = [...figures.values()];
  const others = everyone.length - 1;
  const below = (key: Likeness, value: number) =>
    everyone.filter((one) => one[key] < value).length;
  const above = (key: Likeness, value: number) =>
    everyone.filter((one) => one[key] > value).length;
  /** Twice its place in line, so places that tie share the middle of theirs. */
  const place = (key: Likeness, value: number) => below(key, value) - above(key, value);

  function share(theirs: Figures) {
    const both = (test: (key: Likeness, value: number) => boolean) =>
      KEYS.filter((key) => test(key, mine![key]) && test(key, theirs[key]));
    const high = both((key, value) => below(key, value) >= others * MOST);
    const low = both((key, value) => above(key, value) >= others * MOST);
    const words = [...high.map((key) => HIGH[key]), ...low.map((key) => LOW[key])];
    const middle = both(
      (key, value) =>
        below(key, value) < others * MOST && above(key, value) < others * MOST,
    ).map((key) => LIKENESSES[key].middle);
    const sentences = [
      ...(words.length ? [`Both have ${listed(words)}.`] : []),
      // What both lack, or one thing alone, says little about a place.
      ...((!high.length || words.length < 2) && middle.length
        ? [`${words.length ? "They" : "Both"} are near the middle of the city for ${listed(middle)}.`]
        : []),
    ];
    return sentences.join(" ") || "Close on everything we compare.";
  }

  const near = new Set(nextDoor(all, from).map(({ to }) => to.name));
  const alike = all
    .filter(({ name }) => name !== from.name && !near.has(name) && figures.has(name))
    .map((one) => {
      const theirs = figures.get(one.name)!;
      const gaps = KEYS.map((key) => Math.abs(place(key, mine[key]) - place(key, theirs[key])));
      return {
        one,
        theirs,
        furthest: Math.max(...gaps),
        total: gaps.reduce((sum, gap) => sum + gap, 0),
      };
    })
    .filter(({ furthest }) => furthest <= 2 * others * CLOSE)
    .sort(
      (a, b) =>
        a.furthest - b.furthest || a.total - b.total || a.one.name.localeCompare(b.one.name),
    )
    .slice(0, MOST_ALIKE)
    .sort((a, b) => a.one.name.localeCompare(b.one.name))
    .map(({ one, theirs }) => ({ one, figures: theirs, shared: share(theirs) }));
  return { mine, alike };
}
