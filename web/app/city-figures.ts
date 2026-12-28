import type { AreaFigures, BusinessCounts, LayerKey, Neighborhood, Sales } from "./api";
import { number, percent } from "./what-changed";

export type Measure =
  | LayerKey
  | "transit"
  | "parks"
  | "attractions"
  | "businesses"
  | "homes";

/** Counted by date, so compared with past years here. */
export const isDated = (measure: Measure): measure is LayerKey =>
  !["transit", "parks", "attractions", "businesses", "homes"].includes(measure);

/** Change against past years, from fewer to more. Drawn with a dark edge. */
export const CHANGE_COLORS = [
  { below: -0.3, color: "#1f6580", label: "30%+ fewer" },
  { below: -0.1, color: "#92bdcd", label: "10 to 30% fewer" },
  { below: 0.1, color: "#e6e4dc", label: "Within 10%" },
  { below: 0.3, color: "#f0b58c", label: "10 to 30% more" },
  { below: Infinity, color: "#b5451f", label: "30%+ more" },
];

const GREENS = ["#dbe9df", "#a7cbb3", "#64a283", "#2b7459", "#0f4635"];

export const TRIP_COLORS = [
  { atLeast: 0, color: GREENS[0], label: "Under 250" },
  { atLeast: 250, color: GREENS[1], label: "250 to 499" },
  { atLeast: 500, color: GREENS[2], label: "500 to 799" },
  { atLeast: 800, color: GREENS[3], label: "800 to 1,499" },
  { atLeast: 1500, color: GREENS[4], label: "1,500+" },
];

export const PARK_COLORS = [
  { atLeast: 0, color: GREENS[0], label: "Under 2%" },
  { atLeast: 0.02, color: GREENS[1], label: "2 to 5%" },
  { atLeast: 0.05, color: GREENS[2], label: "5 to 10%" },
  { atLeast: 0.1, color: GREENS[3], label: "10 to 20%" },
  { atLeast: 0.2, color: GREENS[4], label: "20%+" },
];

export const PLACE_COLORS = [
  { atLeast: 0, color: GREENS[0], label: "None listed" },
  { atLeast: 1, color: GREENS[1], label: "1" },
  { atLeast: 2, color: GREENS[2], label: "2" },
  { atLeast: 3, color: GREENS[3], label: "3 to 4" },
  { atLeast: 5, color: GREENS[4], label: "5+" },
];

/** For each square mile, because neighborhoods differ so much in size. */
export const BUSINESS_COLORS = [
  { atLeast: 0, color: GREENS[0], label: "Under 10" },
  { atLeast: 10, color: GREENS[1], label: "10 to 24" },
  { atLeast: 25, color: GREENS[2], label: "25 to 49" },
  { atLeast: 50, color: GREENS[3], label: "50 to 149" },
  { atLeast: 150, color: GREENS[4], label: "150+" },
];

/** One scale for every kind of home, so the map can compare them. */
export const PRICE_COLORS = [
  { atLeast: 0, color: GREENS[0], label: "Under $600K" },
  { atLeast: 600_000, color: GREENS[1], label: "$600K to $799K" },
  { atLeast: 800_000, color: GREENS[2], label: "$800K to $999K" },
  { atLeast: 1_000_000, color: GREENS[3], label: "$1M to $1.249M" },
  { atLeast: 1_250_000, color: GREENS[4], label: "$1.25M or more" },
];

/** To the nearest thousand: the last digits of a median mean nothing. */
export const dollars = (price: number) => `$${number(Math.round(price / 1000) * 1000)}`;

/** Short enough to write on a map: "$883K" or "$1.09M". */
export const shortDollars = (price: number) =>
  price >= 999_500
    ? `$${(Math.round(price / 10_000) / 100).toFixed(2).replace(/\.?0+$/, "")}M`
    : `$${Math.round(price / 1000)}K`;

/** No color where a figure is too small to judge, hidden, or not loaded. */
export type Shade = { color: string | null; text: string };

export const changeColor = (change: number) =>
  CHANGE_COLORS.find(({ below }) => change < below)!.color;

export function changeShade(figures: AreaFigures | undefined): Shade {
  if (!figures) return { color: null, text: "Not loaded" };
  const { count, change, past, past_average } = figures;
  // The API also hides larger totals that would give a small one away, so do
  // not say that a hidden one is small.
  if (count === null) return { color: null, text: "Hidden" };
  if (change !== null)
    return {
      color: changeColor(change),
      text:
        Math.round(change * 100) === 0
          ? "About the same as average"
          : `${percent(change)} than average`,
    };
  if (past.length === 0) return { color: null, text: "No past years to compare" };
  return {
    color: null,
    text: past_average === null ? "Past years hidden" : "Too few to judge",
  };
}

export function tripShade(trips: number | undefined): Shade {
  if (trips === undefined) return { color: null, text: "No data" };
  return {
    color: TRIP_COLORS.findLast(({ atLeast }) => trips >= atLeast)!.color,
    text: `${number(trips)} trips a weekday`,
  };
}

/** To a tenth, because many neighborhoods have little. */
export const parkShare = (share: number) => `${number(Math.round(share * 1000) / 10)}%`;

export function parkShade(share: number | undefined): Shade {
  if (share === undefined) return { color: null, text: "No data" };
  return {
    color: PARK_COLORS.findLast(({ atLeast }) => share >= atLeast)!.color,
    text: `${parkShare(share)} of its area is park`,
  };
}

export function placeShade(places: number | undefined): Shade {
  if (places === undefined) return { color: null, text: "No data" };
  return {
    color: PLACE_COLORS.findLast(({ atLeast }) => places >= atLeast)!.color,
    text: places === 0 ? "None listed" : `${places} ${places === 1 ? "place" : "places"} to visit`,
  };
}

export function businessShade(here: BusinessCounts | undefined): Shade {
  if (!here) return { color: null, text: "No data" };
  // By the rate as shown, so its color always matches the key.
  const shown = Math.round(here.per_square_mile);
  return {
    color: BUSINESS_COLORS.findLast(({ atLeast }) => shown >= atLeast)!.color,
    text: `${number(shown)} per square mile`,
  };
}

export function priceShade(sales: Sales | undefined): Shade {
  if (!sales) return { color: null, text: "No data" };
  if (sales.median_price === null)
    return { color: null, text: "Too few sales" };
  // By the price as shown, so its color always matches the key.
  const shown = Math.round(sales.median_price / 1000) * 1000;
  return {
    color: PRICE_COLORS.findLast(({ atLeast }) => shown >= atLeast)!.color,
    text: `${dollars(shown)} median`,
  };
}

/** For the address bar, so a neighborhood can be linked to. */
export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** "the Ballard area", but "the Central Area", which already says so. */
export const areaName = ({ district }: Neighborhood) =>
  /\barea$/i.test(district) ? `the ${district}` : `the ${district} area`;

/** Each larger area with its neighborhoods, in the order given. */
export function byDistrict(all: Neighborhood[]) {
  const districts = new Map<string, Neighborhood[]>();
  for (const one of all)
    districts.set(one.district, [...(districts.get(one.district) ?? []), one]);
  return [...districts];
}

/** Averages below this swing too easily to be called the biggest increase. */
export const LEAD_FROM = 20;

/** The biggest increases, which are named first. */
export function leaders(
  all: Neighborhood[],
  figures: (name: string) => AreaFigures | undefined,
) {
  const rising = all.flatMap(({ name }) => {
    const { change, past_average } = figures(name) ?? {};
    return change && change >= 0.005 && past_average ? [{ name, value: change, past_average }] : [];
  });
  const steady = rising.filter(({ past_average }) => past_average >= LEAD_FROM);
  steady.sort((a, b) => b.value - a.value);
  return { top: steady.slice(0, 3), skipped: rising.length > steady.length };
}

/** The same for figures with no past. */
export const highest = (
  all: Neighborhood[],
  figure: (name: string) => number | null | undefined,
) =>
  all
    .flatMap(({ name }) => {
      const value = figure(name);
      return value ? [{ name, value }] : [];
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);

export type Order = "area" | "most" | "least";

/**
 * The list of neighborhoods under headings. By figure, those with none come
 * last, so a hidden or small total is never placed among the others.
 */
export function arrange(
  all: Neighborhood[],
  order: Order,
  figure: (name: string) => number | null | undefined,
): [string, Neighborhood[]][] {
  if (order === "area")
    return byDistrict(all).sort(([a], [b]) => a.localeCompare(b));
  const known = all.flatMap((one) => {
    const value = figure(one.name);
    return typeof value === "number" ? [{ one, value }] : [];
  });
  known.sort((a, b) => (order === "most" ? b.value - a.value : a.value - b.value));
  const listed = new Set(known.map(({ one }) => one));
  const rest = all.filter((one) => !listed.has(one));
  const groups: [string, Neighborhood[]][] = [
    [order === "most" ? "From the most" : "From the least", known.map(({ one }) => one)],
    ["No figure to sort by", rest],
  ];
  return groups.filter(([, members]) => members.length > 0);
}

/** What people type for part of a name. */
const SHORT_WORDS: Record<string, string> = {
  cap: "capitol",
  u: "university",
  mt: "mount",
  n: "north",
  s: "south",
  e: "east",
  w: "west",
  hts: "heights",
};
const NICKNAMES: Record<string, string> = {
  slu: "south-lake-union",
  uw: "university-of-washington",
  cid: "international-district",
  cd: "central-district",
};

/** What was typed, as a neighborhood would be spelled in the address bar. */
export function wantedName(text: string) {
  // "Downtown Seattle", but not "West Seattle", which is a name of its own.
  const city = text.trim().replace(/(\bseattle)[\s,]+(wa|washington)\W*$/i, "$1");
  const place = city.replace(/[\s,]+seattle$/i, "");
  const typed = slug(/^(north|south|east|west|central|[nsew])$/i.test(place) ? city : place);
  const words = typed.split("-");
  return (
    NICKNAMES[typed] ??
    (words.length > 1 ? words.map((word) => SHORT_WORDS[word] ?? word).join("-") : typed)
  );
}

/** By name, by another name for it, or by the larger area it is part of. */
export function findNeighborhoods(all: Neighborhood[], text: string) {
  const wanted = wantedName(text);
  if (!wanted) return [];
  const named = all.filter((n) => slug(n.name) === wanted);
  if (named.length) return named;
  return all.filter((n) =>
    [n.district, ...n.name.split("/"), ...n.other_names].some(
      (name) => slug(name) === wanted,
    ),
  );
}

/** While someone types: names that start that way, then names that hold it. */
export function suggestNeighborhoods(all: Neighborhood[], text: string, most = 6) {
  const wanted = wantedName(text);
  if (wanted.length < 2) return [];
  const best = ({ name, other_names, district }: Neighborhood) => {
    const names = [name, ...other_names, district].map(slug);
    if (names[0].startsWith(wanted)) return 0;
    if (names.some((one) => one.startsWith(wanted))) return 1;
    return names.some((one) => one.includes(`-${wanted}`)) ? 2 : 3;
  };
  return all
    .map((one) => ({ one, rank: best(one) }))
    .filter(({ rank }) => rank < 3)
    .sort((a, b) => a.rank - b.rank || a.one.name.localeCompare(b.one.name))
    .slice(0, most)
    .map(({ one }) => one);
}

/** How many letters must change, go or be added to turn one word into another. */
export function lettersApart(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** In a short word, two letters make a different name. */
export const lettersAllowed = (wanted: string) =>
  wanted.length < 5 ? 0 : wanted.length < 8 ? 1 : 2;

/** Names one or two letters away, such as Fremont for "Freemont". Only offered. */
export function similarNeighborhoods(all: Neighborhood[], text: string) {
  const wanted = wantedName(text);
  const most = lettersAllowed(wanted);
  const close = (name: string) => lettersApart(slug(name), wanted) <= most;
  const named = all.filter(({ name, other_names }) =>
    [...name.split("/"), ...other_names].some(close),
  );
  return (named.length ? named : all.filter(({ district }) => close(district)));
}

/** The neighborhood whose lines hold this point, if any does. */
export function neighborhoodAt(
  all: Neighborhood[],
  { latitude, longitude }: { latitude: number; longitude: number },
) {
  // A point is inside when a line drawn east from it crosses the edges an odd
  // number of times. Holes have edges too, so they need nothing more.
  const holds = ({ outline }: Neighborhood) => {
    let inside = false;
    for (const ring of outline.coordinates.flat())
      for (let i = 1; i < ring.length; i++) {
        const [[x1, y1], [x2, y2]] = [ring[i - 1], ring[i]];
        if (y1 > latitude === y2 > latitude) continue;
        if (longitude < x1 + ((latitude - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside;
      }
    return inside;
  };
  return all.find(holds) ?? null;
}
