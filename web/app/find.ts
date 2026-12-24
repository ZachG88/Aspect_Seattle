import type {
  AttractionKind,
  BusinessKind,
  Neighborhood,
  NeighborhoodHomeSales,
} from "./api";
import type { Here } from "./character";
import { dollars, parkShare } from "./city-figures";
import { number } from "./what-changed";

/**
 * Finding neighborhoods by what someone wants there. Each want is a plain yes or
 * no from a figure the site already shows. docs/data-sources.md gives the rules.
 */

export const WANTS = {
  view: "A view",
  parks: "Lots of park",
  play: "A play area",
  coffee: "Plenty of coffee",
  food: "Plenty to eat",
  bars: "A night out",
  groceries: "Groceries",
  market: "A farmers market",
  museum: "A museum or sight",
  library: "A library",
  transit: "Lots of transit",
  price: "Lower home prices",
} as const;
export type Want = keyof typeof WANTS;

const FIND = "find";

/** The part of the address bar after "#". It can be shared: it holds no address. */
export function findHash(wants: Want[]) {
  const inOrder = (Object.keys(WANTS) as Want[]).filter((want) => wants.includes(want));
  return inOrder.length ? `${FIND}/${inOrder.join("+")}` : FIND;
}

/** Null unless the page is finding places. Unknown words are ignored. */
export function wantsIn(hash: string): Want[] | null {
  const [page, list = ""] = hash.split("/");
  if (page !== FIND) return null;
  // Some apps write "+" as "%2B" when a link is shared.
  const asked = list.split(/\+|%2B/i);
  return (Object.keys(WANTS) as Want[]).filter((want) => asked.includes(want));
}

export type FindHere = Here & { homes: NeighborhoodHomeSales | null };

/** Missing when its layer is not loaded, so nothing can be said either way. */
export type Rule = {
  /** What counts as having it, in words. */
  rule: string;
  /** Null where there is no figure to go by. */
  has: (name: string) => boolean | null;
  /** The figure behind the answer, such as "3 viewpoints", or why there is none. */
  figure: (name: string) => string;
};

const NO_FIGURE = "no figure to say";

const count = (value: number, one: string, many: string) =>
  `${number(value)} ${value === 1 ? one : many}`;

function atLeastOne(
  value: (name: string) => number | undefined,
  one: string,
  many: string,
): Rule {
  return {
    rule: `At least one ${one}`,
    has: (name) => {
      const mine = value(name);
      return mine === undefined ? null : mine > 0;
    },
    figure: (name) => {
      const mine = value(name);
      return mine === undefined ? NO_FIGURE : count(mine, one, many);
    },
  };
}

/** Compares figures as they are shown, so equal ones never beat each other. */
function moreThan(
  middle: number,
  /** Whose figure it is, up to the figure, such as "the middle neighborhood, which has". */
  whose: string,
  value: (name: string) => number | undefined,
  show: (value: number) => string,
): Rule {
  return {
    rule: `More than ${whose} ${show(middle)}`,
    has: (name) => {
      const mine = value(name);
      return mine === undefined ? null : mine > middle;
    },
    figure: (name) => {
      const mine = value(name);
      return mine === undefined ? NO_FIGURE : show(mine);
    },
  };
}

const MIDDLE = "the middle neighborhood";

export function rules({
  transit,
  parks,
  attractions,
  businesses,
  homes,
}: FindHere): Partial<Record<Want, Rule>> {
  const places = (kind: AttractionKind, one: string, many: string) =>
    attractions && !attractions.not_loaded.includes(kind)
      ? atLeastOne(
          (name) =>
            attractions.neighborhoods[name]?.filter((place) => place.kind === kind).length,
          one,
          many,
        )
      : undefined;
  const shops = (kind: BusinessKind, one: string, many: string) =>
    businesses
      ? moreThan(
          businesses.middle.kinds[kind],
          `${MIDDLE}, which has`,
          (name) => businesses.neighborhoods[name]?.kinds[kind],
          (value) => count(value, one, many),
        )
      : undefined;
  const tenth = (share: number) => Math.round(share * 1000) / 1000;
  const thousand = (price: number) => Math.round(price / 1000) * 1000;
  const city = homes?.citywide.median_price;
  return {
    view: places("viewpoints", "viewpoint", "viewpoints"),
    parks: parks
      ? moreThan(
          tenth(parks.middle.share),
          `${MIDDLE}, which is`,
          (name) => {
            const here = parks.neighborhoods[name];
            return here && tenth(here.share);
          },
          (value) => `${parkShare(value)} park`,
        )
      : undefined,
    play: parks
      ? atLeastOne(
          (name) => parks.neighborhoods[name]?.play_areas,
          "park with a play area",
          "parks with a play area",
        )
      : undefined,
    coffee: shops("coffee_and_bakeries", "coffee shop or bakery", "coffee shops and bakeries"),
    food: shops("restaurants", "restaurant", "restaurants"),
    bars: shops("bars", "bar", "bars"),
    groceries: shops("groceries", "grocery", "groceries"),
    market: places("farmers_markets", "farmers market", "farmers markets"),
    museum: places("museums_and_sights", "museum or sight", "museums and sights"),
    library: places("libraries", "library", "libraries"),
    transit: transit
      ? moreThan(
          transit.citywide.weekday,
          "the middle Seattle address, which has",
          (name) => transit.neighborhoods[name]?.weekday,
          (value) => `${count(value, "trip", "trips")} a weekday`,
        )
      : undefined,
    price:
      homes && city
        ? {
            rule: `Median home price below ${dollars(city)}, the city's`,
            has: (name) => {
              const price = homes.neighborhoods[name]?.median_price;
              return price ? thousand(price) < thousand(city) : null;
            },
            figure: (name) => {
              const price = homes.neighborhoods[name]?.median_price;
              return price ? `${dollars(price)} median home price` : "too few sales to say";
            },
          }
        : undefined,
  };
}

export type Match = {
  one: Neighborhood;
  missing: Want[];
  /** Wants with no figure to go by here, which is not the same as a no. */
  unknown: Want[];
};

export type Found = {
  full: Match[];
  near: Match[];
  unsure: Match[];
  /** How many neighborhoods have no figure for each want. */
  blank: { want: Want; places: number }[];
};

const short = ({ missing, unknown }: Match) => missing.length + unknown.length;

/**
 * Neighborhoods with everything asked for, and those that lack one thing, both
 * in alphabetical order, because one match is not better than another. A want
 * with no figure keeps a place out of the matches. Where only that decides how
 * close a place is, it is unsure.
 */
export function findPlaces(
  all: Neighborhood[],
  wants: Want[],
  by: Partial<Record<Want, Rule>>,
): Found {
  const asked = wants.filter((want) => by[want]);
  if (!asked.length) return { full: [], near: [], unsure: [], blank: [] };
  const matches = all
    .map((one) => ({
      one,
      missing: asked.filter((want) => by[want]!.has(one.name) === false),
      unknown: asked.filter((want) => by[want]!.has(one.name) === null),
    }))
    .sort((a, b) => a.one.name.localeCompare(b.one.name));
  return {
    full: matches.filter((match) => short(match) === 0),
    // With one thing asked for, lacking it is not close to a match.
    near: asked.length > 1 ? matches.filter((match) => short(match) === 1) : [],
    unsure: matches.filter(({ missing, unknown }) => unknown.length > 0 && missing.length < 2),
    blank: asked.flatMap((want) => {
      const places = matches.filter(({ unknown }) => unknown.includes(want)).length;
      return places ? [{ want, places }] : [];
    }),
  };
}
