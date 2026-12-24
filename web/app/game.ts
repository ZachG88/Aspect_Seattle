import type {
  Neighborhood,
  NeighborhoodAttractions,
  NeighborhoodBusinesses,
  NeighborhoodParks,
  NeighborhoodTransit,
} from "./api";
import { areaName } from "./city-figures";
import { nextDoor } from "./character";
import { number } from "./what-changed";

/**
 * Questions for the guessing game, made from figures the site already shows.
 * docs/data-sources.md gives the rules.
 */

export const ROUNDS = 6;
const CHOICES = 4;
/** Closer than this is a coin toss, not a question about the city. */
const CLEARLY_MORE = 1.5;
const AT_LEAST = 3;

export type Question = {
  kind: "where" | "place" | "more";
  ask: string;
  /** What to draw on the outline of the city. Only for "where". */
  shown: string | null;
  /** The same in words, for someone who cannot see the map. */
  clue: string | null;
  choices: string[];
  answer: string;
  /** Said once answered, with the figures or facts behind it. */
  because: string;
};

type Here = {
  neighborhoods: Neighborhood[];
  transit: NeighborhoodTransit | null;
  parks: NeighborhoodParks | null;
  attractions: NeighborhoodAttractions | null;
  businesses: NeighborhoodBusinesses | null;
};

const beside = (names: string[]) =>
  names.length
    ? `It is next to ${new Intl.ListFormat("en-US").format(names)}.`
    : "It touches no other neighborhood.";

type Random = () => number;

const pick = <T>(from: T[], random: Random): T => from[Math.floor(random() * from.length)];

function shuffle<T>(from: T[], random: Random): T[] {
  const left = [...from];
  const mixed: T[] = [];
  while (left.length) mixed.push(...left.splice(Math.floor(random() * left.length), 1));
  return mixed;
}

type Topic = { what: string; value: (name: string) => number | undefined; unit: string };

function topics({ transit, parks, businesses }: Here): Topic[] {
  const shops = (kind: "restaurants" | "coffee_and_bakeries" | "bars", unit: string) => ({
    what: `more ${unit}`,
    value: (name: string) => businesses?.neighborhoods[name]?.kinds[kind],
    unit,
  });
  return [
    ...(businesses
      ? [
          shops("restaurants", "restaurants"),
          shops("coffee_and_bakeries", "coffee shops and bakeries"),
          shops("bars", "bars"),
        ]
      : []),
    ...(parks
      ? [
          {
            what: "more parks of a quarter acre or more",
            value: (name: string) => parks.neighborhoods[name]?.parks,
            unit: "parks of a quarter acre or more",
          },
        ]
      : []),
    ...(transit
      ? [
          {
            what: "more weekday transit trips near a typical address",
            value: (name: string) => transit.neighborhoods[name]?.weekday,
            unit: "weekday trips near a typical address",
          },
        ]
      : []),
  ];
}

function where({ neighborhoods }: Here, used: Set<string>, random: Random): Question | null {
  const fresh = neighborhoods.filter(({ name }) => !used.has(name));
  if (!fresh.length || neighborhoods.length < 2) return null;
  const it = pick(fresh, random);
  const { name } = it;
  const others = shuffle(
    neighborhoods.filter((one) => one.name !== name),
    random,
  ).slice(0, CHOICES - 1);
  return {
    kind: "where",
    ask: "Which neighborhood is lit up?",
    shown: name,
    clue: beside(nextDoor(neighborhoods, it).map(({ to }) => to.name)),
    choices: shuffle([name, ...others.map((one) => one.name)], random),
    answer: name,
    because: `${name} is part of ${areaName(it)}.`,
  };
}

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 2 && !["the", "and", "for"].includes(word));

function place(here: Here, used: Set<string>, random: Random): Question | null {
  const { attractions, neighborhoods } = here;
  if (!attractions || neighborhoods.length < 2) return null;
  const known = neighborhoods.flatMap(({ name, other_names, district }) =>
    (attractions.neighborhoods[name] ?? [])
      .filter(({ kind }) => kind === "museums_and_sights")
      .map((one) => ({ sight: one.name, name, gives: words([name, district, ...other_names].join(" ")) }))
      // "Ballard Locks" would answer itself.
      .filter(({ sight, gives }) => !words(sight).some((word) => gives.includes(word))),
  );
  const fresh = known.filter(({ sight, name }) => !used.has(sight) && !used.has(name));
  if (!fresh.length) return null;
  const { sight, name } = pick(fresh, random);
  used.add(sight);
  const others = shuffle(
    neighborhoods.filter((one) => one.name !== name),
    random,
  ).slice(0, CHOICES - 1);
  return {
    kind: "place",
    ask: `Where would you find ${sight}?`,
    shown: null,
    clue: null,
    choices: shuffle([name, ...others.map((one) => one.name)], random),
    answer: name,
    because: `${sight} is in ${name}, by the city’s neighborhood lines.`,
  };
}

function more(here: Here, used: Set<string>, random: Random): Question | null {
  const all = topics(here).filter(({ what }) => !used.has(what));
  if (!all.length) return null;
  const { what, value, unit } = pick(all, random);
  const known = here.neighborhoods.flatMap(({ name }) => {
    const mine = value(name);
    return mine === undefined || used.has(name) ? [] : [{ name, mine }];
  });
  for (const first of shuffle(known, random)) {
    const rivals = known.filter(({ mine }) => {
      const [low, high] = [Math.min(mine, first.mine), Math.max(mine, first.mine)];
      return low > 0 && high - low >= AT_LEAST && high >= low * CLEARLY_MORE;
    });
    if (!rivals.length) continue;
    const second = pick(rivals, random);
    const [winner, loser] = first.mine > second.mine ? [first, second] : [second, first];
    used.add(what);
    return {
      kind: "more",
      ask: `Which has ${what}?`,
      shown: null,
      clue: null,
      choices: shuffle([winner.name, loser.name], random),
      answer: winner.name,
      because: `${winner.name} has ${number(winner.mine)} ${unit}, and ${loser.name} has ${number(loser.mine)}.`,
    };
  }
  return null;
}

/** A new set each time. Fewer when there is not enough loaded to ask about. */
export function makeGame(here: Here, random: Random = Math.random): Question[] {
  const used = new Set<string>();
  const makers = [where, more, place];
  const questions: Question[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    // Another kind stands in when one has run out.
    for (let j = 0; j < makers.length; j++) {
      const question = makers[(i + j) % makers.length](here, used, random);
      if (!question) continue;
      for (const name of question.kind === "more" ? question.choices : [question.answer])
        used.add(name);
      questions.push(question);
      break;
    }
  }
  return questions;
}
