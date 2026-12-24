import {
  ATTRACTIONS,
  type AttractionKind,
  type BusinessKind,
  type Neighborhood,
  type NeighborhoodAttractions,
  type NeighborhoodBusinesses,
  type NeighborhoodParks,
  type NeighborhoodTransit,
} from "./api";
import { parkShare } from "./city-figures";
import { number } from "./what-changed";

/**
 * What sets a neighborhood apart, and what is next to it, worked out by fixed
 * rules from figures the page already has. docs/data-sources.md gives the rules.
 */

/** Missing layers are left out, and the rest still work. */
export type Here = {
  transit: NeighborhoodTransit | null;
  parks: NeighborhoodParks | null;
  attractions: NeighborhoodAttractions | null;
  businesses: NeighborhoodBusinesses | null;
};

export type TraitIcon = "transit" | "parks" | "attractions" | "businesses";

export type Trait = {
  key: string;
  icon: TraitIcon;
  /** The figure itself, such as "14 restaurants". */
  text: string;
  /** How many of the others have less. */
  above: number;
  others: number;
  /** One of something, so the others with less have none. */
  only: boolean;
};

/** Stands out: more than at least this share of the other neighborhoods. */
const STANDS_OUT = 2 / 3;
const MOST_TRAITS = 4;
/** A shopping street has many of every kind, and would fill the list. */
const MOST_BUSINESSES = 2;

const count = (value: number, one: string, many: string) =>
  `${number(value)} ${value === 1 ? one : many}`;

const BUSINESS_WORDS: Partial<Record<BusinessKind, [string, string]>> = {
  restaurants: ["restaurant", "restaurants"],
  coffee_and_bakeries: ["coffee shop or bakery", "coffee shops and bakeries"],
  bars: ["bar", "bars"],
  groceries: ["grocery", "groceries"],
};

type Candidate = {
  key: string;
  icon: TraitIcon;
  /** As shown, so a place never beats another that shows the same figure. */
  value: (name: string) => number | undefined;
  text: (value: number) => string;
};

function candidates({ transit, parks, attractions, businesses }: Here): Candidate[] {
  const list: Candidate[] = [];
  if (parks)
    list.push(
      {
        key: "park_share",
        icon: "parks",
        value: (name) => {
          const share = parks.neighborhoods[name]?.share;
          return share === undefined ? undefined : Math.round(share * 1000) / 1000;
        },
        text: (value) => `${parkShare(value)} of it is park`,
      },
      {
        key: "play_areas",
        icon: "parks",
        value: (name) => parks.neighborhoods[name]?.play_areas,
        text: (value) => count(value, "park with a play area", "parks with a play area"),
      },
    );
  if (attractions)
    for (const kind of Object.keys(ATTRACTIONS) as AttractionKind[]) {
      if (attractions.not_loaded.includes(kind)) continue;
      const { one, many } = ATTRACTIONS[kind];
      list.push({
        key: kind,
        icon: "attractions",
        value: (name) =>
          attractions.neighborhoods[name]?.filter((place) => place.kind === kind).length,
        text: (value) => count(value, one.toLowerCase(), many.toLowerCase()),
      });
    }
  if (transit)
    list.push({
      key: "weekday_trips",
      icon: "transit",
      value: (name) => transit.neighborhoods[name]?.weekday,
      text: (value) =>
        `${count(value, "transit trip", "transit trips")} a weekday near a typical address`,
    });
  if (businesses)
    for (const [kind, [one, many]] of Object.entries(BUSINESS_WORDS))
      list.push({
        key: kind,
        icon: "businesses",
        value: (name) => businesses.neighborhoods[name]?.kinds[kind as BusinessKind],
        text: (value) => count(value, one, many),
      });
  return list;
}

/** What this neighborhood has more of than most, from the most unusual. */
export function standsOut(all: Neighborhood[], name: string, here: Here): Trait[] {
  const found = candidates(here).flatMap(({ key, icon, value, text }) => {
    const mine = value(name);
    if (!mine) return [];
    const rest = all
      .filter((one) => one.name !== name)
      .map((one) => value(one.name))
      .filter((one) => one !== undefined);
    const above = rest.filter((one) => one < mine).length;
    return rest.length && above >= rest.length * STANDS_OUT
      ? [{ key, icon, text: text(mine), above, others: rest.length, only: mine === 1 }]
      : [];
  });
  found.sort((a, b) => b.above / b.others - a.above / a.others);
  let shops = 0;
  return found
    .filter(({ icon }) => icon !== "businesses" || ++shops <= MOST_BUSINESSES)
    .slice(0, MOST_TRAITS);
}

const METERS = 111_195;
/** Lines the city drew as shared can differ by a rounding error. */
const TOUCHING_METERS = 5;

type Point = [number, number];

/** In meters, near enough across a city. */
const flat = ([longitude, latitude]: number[]): Point => [
  longitude * Math.cos((47.6 * Math.PI) / 180) * METERS,
  latitude * METERS,
];

const ringsOf = ({ outline }: Neighborhood) =>
  outline.coordinates.flat().map((ring) => ring.map(flat));

function away([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const along = length
    ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length))
    : 0;
  return Math.hypot(x - ax - along * dx, y - ay - along * dy);
}

const touches = (points: Point[][], lines: Point[][]) =>
  points.some((ring) =>
    ring.some((point) =>
      lines.some((line) =>
        line.some((end, i) => i > 0 && away(point, line[i - 1], end) <= TOUCHING_METERS),
      ),
    ),
  );

const DIRECTIONS = [
  "north",
  "northeast",
  "east",
  "southeast",
  "south",
  "southwest",
  "west",
  "northwest",
] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Which way the second is from the first, by where their names sit on the map. */
export function directionTo(from: Neighborhood, to: Neighborhood): Direction {
  const [x1, y1] = flat([from.label.longitude, from.label.latitude]);
  const [x2, y2] = flat([to.label.longitude, to.label.latitude]);
  const turn = Math.atan2(x2 - x1, y2 - y1) / (Math.PI / 4);
  return DIRECTIONS[(Math.round(turn) + 8) % 8];
}

/** Neighborhoods whose lines touch this one's, clockwise from the north. */
export function nextDoor(all: Neighborhood[], from: Neighborhood) {
  const mine = ringsOf(from);
  return all
    .filter((one) => one.name !== from.name)
    .filter((one) => {
      const rings = ringsOf(one);
      return touches(mine, rings) || touches(rings, mine);
    })
    .map((to) => ({ to, direction: directionTo(from, to) }))
    .sort(
      (a, b) =>
        DIRECTIONS.indexOf(a.direction) - DIRECTIONS.indexOf(b.direction) ||
        a.to.name.localeCompare(b.to.name),
    );
}

/** One not seen lately, so pressing again always goes somewhere new. */
export function surprise(all: Neighborhood[], seen: string[]) {
  const recent = new Set(seen.slice(-Math.floor(all.length / 2)));
  const fresh = all.filter(({ name }) => !recent.has(name));
  const from = fresh.length ? fresh : all.filter(({ name }) => name !== seen.at(-1));
  return from[Math.floor(Math.random() * from.length)] ?? null;
}
