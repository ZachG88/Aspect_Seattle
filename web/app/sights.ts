import type { AreaAttraction, Neighborhood, NeighborhoodAttractions } from "./api";
import { lettersApart, lettersAllowed, slug, suggestNeighborhoods, wantedName } from "./city-figures";

/** Finds the places to visit by name, from the list the map already has. */

export type Sight = { place: AreaAttraction; neighborhood: string };

export const sightsOf = ({ neighborhoods }: NeighborhoodAttractions): Sight[] =>
  Object.entries(neighborhoods).flatMap(([neighborhood, places]) =>
    places.map((place) => ({ place, neighborhood })),
  );

const SHORT_WORDS: Record<string, string> = { mt: "mount", intl: "international" };
/** Other names people use, by how `sightKey` spells them. */
const NICKNAMES: Record<string, string> = {
  "chittenden-locks": "ballard-locks",
  "hiram-m-chittenden-locks": "ballard-locks",
  "ferris-wheel": "seattle-great-wheel",
  sam: "seattle-art-museum",
};

/** The same key for "Children's Museum" and "the childrens museum". */
function sightKey(name: string) {
  const words = slug(name.replace(/['’]/g, ""))
    .split("-")
    .map((word) => SHORT_WORDS[word] ?? word)
    .filter((word) => word !== "the" && word !== "and");
  return words.join("-");
}

function wantedSight(text: string) {
  const typed = sightKey(text.replace(/[\s,]+seattle([\s,]+(wa|washington))?\W*$/i, ""));
  return NICKNAMES[typed] ?? typed;
}

/** "MOHAI (Museum of History & Industry)" is known by all of it and by each part. */
const keysOf = ({ place: { name } }: Sight) =>
  [name, ...name.split(/[()]/)].map(sightKey).filter(Boolean);

export function findSights(all: Sight[], text: string) {
  const wanted = wantedSight(text);
  return all.filter((sight) => keysOf(sight).includes(wanted));
}

/** Names that start with what was typed, and names with a later word that does. */
function sightsLike(all: Sight[], text: string) {
  const wanted = wantedSight(text);
  if (wanted.length < 2) return { first: [], later: [] };
  const sorted = [...all].sort((a, b) => a.place.name.localeCompare(b.place.name));
  const starts = (sight: Sight) => keysOf(sight).some((key) => key.startsWith(wanted));
  return {
    first: sorted.filter(starts),
    later: sorted.filter(
      (sight) => !starts(sight) && keysOf(sight).some((key) => key.includes(`-${wanted}`)),
    ),
  };
}

/** By any of these a neighborhood is found, and sights are named after them. */
const namesFor = ({ name, district, other_names }: Neighborhood) => [
  name,
  district,
  ...other_names,
];

/** While someone types: what starts that way, then what holds it. */
export function suggest(neighborhoods: Neighborhood[], sights: Sight[], text: string) {
  const areas = suggestNeighborhoods(neighborhoods, text);
  const { first, later } = sightsLike(sights, text);
  const starts = (area: Neighborhood) =>
    namesFor(area).some((name) => slug(name).startsWith(wantedName(text)));
  return [
    ...areas.filter(starts),
    ...first,
    ...areas.filter((area) => !starts(area)),
    ...later,
  ].slice(0, 6);
}

/**
 * Everything that part of a name could mean. Beside a neighborhood, a sight
 * must start that way, as "Park" is a word in the names of dozens, and must not
 * be named after it: "Fremon" means Fremont, not Fremont Library.
 */
export function matchPart(neighborhoods: Neighborhood[], sights: Sight[], text: string) {
  const areas = suggestNeighborhoods(neighborhoods, text, Infinity);
  const { first, later } = sightsLike(sights, text);
  if (!areas.length) return { areas, sights: [...first, ...later] };
  const named = areas.flatMap(namesFor).map(sightKey);
  return {
    areas,
    sights: first.filter((sight) =>
      keysOf(sight).every((key) => !named.some((area) => key.startsWith(area))),
    ),
  };
}

/** Names one or two letters away. Only offered. */
export function similarSights(all: Sight[], text: string) {
  const wanted = wantedSight(text);
  const most = lettersAllowed(wanted);
  return all.filter((sight) => keysOf(sight).some((key) => lettersApart(key, wanted) <= most));
}
