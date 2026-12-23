import type { AreaFigures, LayerKey, Neighborhood } from "./api";
import { number, percent } from "./what-changed";

export type Measure = LayerKey | "transit";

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

/** The lowest count of each block shade. Longer periods hold more requests. */
const BLOCK_STEPS: Record<number, number[]> = {
  30: [1, 2, 4, 7],
  60: [1, 3, 6, 11],
  90: [1, 3, 7, 15],
  365: [1, 8, 20, 50],
};

export function blockColors(days: number) {
  const steps = BLOCK_STEPS[days];
  return steps.map((atLeast, i) => {
    const next = steps[i + 1];
    const label =
      next === undefined
        ? `${atLeast}+`
        : next - 1 === atLeast
          ? `${atLeast}`
          : `${atLeast} to ${next - 1}`;
    return { atLeast, color: GREENS[i + 1], label };
  });
}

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
          ? "About the same as usual"
          : `${percent(change)} than usual`,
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

/** For the address bar, so a neighborhood can be linked to. */
export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Each larger area with its neighborhoods, in the order given. */
export function byDistrict(all: Neighborhood[]) {
  const districts = new Map<string, Neighborhood[]>();
  for (const one of all)
    districts.set(one.district, [...(districts.get(one.district) ?? []), one]);
  return [...districts];
}

/** By name, by another name for it, or by the larger area it is part of. */
export function findNeighborhoods(all: Neighborhood[], text: string) {
  const wanted = slug(text);
  if (!wanted) return [];
  const named = all.filter((n) => slug(n.name) === wanted);
  if (named.length) return named;
  return all.filter((n) =>
    [n.district, ...n.name.split("/"), ...n.other_names].some(
      (name) => slug(name) === wanted,
    ),
  );
}
