import { expect, test } from "@playwright/test";
import type { Changes, LayerCounts } from "../app/api";
import { summarizeAddress, summarizeNeighborhood } from "../app/summary";

// These need no browser. Each expected sentence was worked out by hand from the
// figures beside it.

const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 60, label: "60 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];
const SOURCE = {
  name: "Test",
  publisher: "Test",
  url: "https://example.com",
  last_updated: "2026-12-22T00:00:00Z",
  source_updated_at: null,
  last_attempt_failed: false,
};
const PERIOD = { first_day: "2026-09-23", last_day: "2026-12-21" };

type Layer = Changes["layers"][number];
type Change = Layer["periods"][number];

const TYPICAL: Omit<Change, "days"> = {
  period: PERIOD,
  count: 21,
  past: [20, 20],
  past_average: 20,
  change: 0.05,
  citywide: { low: -0.4, middle: 0, high: 0.4, addresses: 2000 },
  verdict: "typical",
  biggest_difference: null,
};
const RISE: Partial<Change> = {
  count: 29,
  change: 0.45,
  verdict: "unusual_rise",
};
const DROP: Partial<Change> = { count: 9, change: -0.55, verdict: "unusual_drop" };
const FEW: Partial<Change> = {
  count: 9,
  past: [4, 5],
  past_average: 4.5,
  change: null,
  verdict: "too_few",
};

/** Typical in every period, except where `more` says otherwise. */
const layer = (key: Layer["key"], more: Record<number, Partial<Change>> = {}): Layer => ({
  key,
  source: SOURCE,
  periods: PERIODS.map(({ days }) => ({ ...TYPICAL, days, ...more[days] })),
});
const near = (days: number, ...layers: Layer[]) =>
  summarizeAddress({ layers, not_loaded: [] }, days, PERIODS);

test("says in one sentence that nothing near an address is unusual", () => {
  expect(
    near(90, layer("service_requests"), layer("fire_calls"), layer("building_permits")),
  ).toEqual([
    "Street requests, building permits, and fire and medical calls are not unusual over 90 days.",
  ]);
});

test("leads with what is unusual, what moved most, and the other periods it holds for", () => {
  const requests = layer("service_requests", {
    30: RISE,
    // 29 against 20 is 45% more, and dumping's 18 against 10 is part of that rise.
    90: { ...RISE, biggest_difference: { name: "dumping", count: 18, past_average: 10, tied: false } },
    365: RISE,
  });
  expect(near(90, requests, layer("building_permits"))).toEqual([
    "Street requests are unusually high for Seattle, 45% above their 2024–2025 average, with requests about dumping up the most. They are also unusually high over 30 days and 1 year. More requests can also mean more people reporting.",
    "Building permits are not unusual over 90 days.",
  ]);
});

test("does not name a kind that moved the other way, or that is a mix", () => {
  const permits = (name: "demolition" | "other", count: number, tied = false) =>
    near(90, layer("building_permits", {
      90: { ...DROP, biggest_difference: { name, count, past_average: 6, tied } },
    }));
  const plain = "Building permits are unusually low for Seattle, 55% below their 2024–2025 average";
  expect(permits("demolition", 1)).toEqual([`${plain}, with permits for demolition down the most.`]);
  expect(permits("demolition", 11)).toEqual([`${plain}.`]);
  expect(permits("other", 1)).toEqual([`${plain}.`]);
  // Another kind fell just as far, so neither fell the most.
  expect(permits("demolition", 1, true)).toEqual([`${plain}.`]);
});

test("says when a drop in calls may be a change in recording, in any period", () => {
  expect(near(90, layer("fire_calls", { 90: DROP }))).toEqual([
    "Fire and medical calls are unusually low for Seattle, 55% below their 2024–2025 average. Part of the drop may be a change in how medical calls are recorded.",
  ]);
  expect(near(30, layer("fire_calls", { 365: DROP }))).toEqual([
    "Fire and medical calls are not unusual over 30 days.",
    "Over 1 year, fire and medical calls are unusually low. Part of the drop may be a change in how medical calls are recorded.",
  ]);
  expect(near(30, layer("fire_calls", { 30: RISE, 365: DROP }))).toEqual([
    "Fire and medical calls are unusually high for Seattle, 45% above their 2024–2025 average. Over 1 year, they are unusually low. More calls can also mean more people in the area. Part of the drop may be a change in how medical calls are recorded.",
  ]);
});

test("never calls a count typical that cannot be judged", () => {
  expect(
    near(
      30,
      layer("service_requests", { 30: { citywide: null, verdict: null } }),
      layer("fire_calls", { 30: { ...FEW, past: [], past_average: null } }),
      layer("building_permits", { 30: FEW }),
    ),
  ).toEqual([
    "Building permits are too few to judge over 30 days. Street requests cannot be compared with the rest of Seattle over 30 days. Fire and medical calls have no past years to compare with.",
  ]);
});

const area = (
  count: number | null,
  past: (number | null)[],
  past_average: number | null,
  change: number | null,
) => ({ count, past, past_average, change });
const HIDDEN = area(null, [null, null], null, null);
type Area = ReturnType<typeof area>;

const counts = (
  key: LayerCounts["key"],
  city: number | null,
  here: Area,
  by_kind: Record<string, Area> = {},
  years = 2,
): LayerCounts => ({
  key,
  source: SOURCE,
  period: PERIOD,
  past_periods: Array.from({ length: years }, (_, i) => ({
    first_day: `${2025 - i}-09-23`,
    last_day: `${2025 - i}-12-21`,
  })),
  citywide: { ...area(1000, [1000, 1000], 1000, city), by_kind: {} },
  neighborhoods: { Ballard: { ...here, by_kind, per_square_mile: 1 } },
});
const about = (...layers: LayerCounts[]) => summarizeNeighborhood(layers, "Ballard");

test("sets a neighborhood's change beside the city's, and never calls it unusual", () => {
  const text = about(
    counts("building_permits", 0.02, area(30, [40, 40], 40, -0.25), {
      new_building: area(5, [14, 14], 14, -0.6429),
      alteration: area(25, [26, 26], 26, -0.0385),
    }),
    // Dumping is up 40 and graffiti down 20, so dumping leads.
    counts("service_requests", 0.2, area(100, [80, 80], 80, 0.25), {
      graffiti: area(30, [50, 50], 50, -0.4),
      dumping: area(70, [30, 30], 30, 1.3333),
    }),
  );
  expect(text).toEqual([
    "Street requests are 25% above their 2024–2025 average. Across Seattle, they are 20% above it. Requests about dumping rose the most. More requests can also mean more people reporting.",
    "Building permits are 25% below their 2024–2025 average. Across Seattle, they are 2% above it. Permits for new buildings fell the most.",
  ]);
  expect(text.join(" ")).not.toContain("unusual");
});

test("calls a change within 10% close to average, like the map's colors", () => {
  const permits = (count: number, change: number) =>
    about(counts("building_permits", 0, area(count, [100, 100], 100, change)));
  const close = ["Building permits are within 10% of their 2024–2025 average."];
  expect(permits(109, 0.09)).toEqual(close);
  expect(permits(90, -0.1)).toEqual(close);
  expect(permits(110, 0.1)).toEqual([
    "Building permits are 10% above their 2024–2025 average. Across Seattle, they are about the same as it.",
  ]);
  expect(permits(89, -0.11)).toEqual([
    "Building permits are 11% below their 2024–2025 average. Across Seattle, they are about the same as it.",
  ]);
});

test("names the years of each average when layers cover different ones", () => {
  const steady = area(100, [100, 100], 100, 0);
  expect(
    about(
      counts("service_requests", 0, steady),
      counts("fire_calls", 0, area(100, [100, 100, 100], 100, 0), {}, 3),
      counts("building_permits", 0, area(100, [100, 100, 100], 100, 0), {}, 3),
    ),
  ).toEqual([
    "Street requests are within 10% of their 2024–2025 average. Building permits and fire and medical calls are within 10% of their 2023–2025 average.",
  ]);
});

test("gives nothing away about hidden fire and medical totals", () => {
  const left = ["Fire and medical calls are left out, because some of their totals are hidden."];
  expect(about(counts("fire_calls", 0.1, HIDDEN))).toEqual(left);
  // This year's total is shown, but a past one is not.
  expect(about(counts("fire_calls", 0.1, area(44, [null, 24], null, null)))).toEqual(left);
  // One group is hidden, so the page does not say which rose the most.
  expect(
    about(
      counts("fire_calls", 0.1, area(150, [100, 100], 100, 0.5), {
        medical: area(120, [70, 70], 70, 0.7143),
        fire: HIDDEN,
        other: HIDDEN,
      }),
    ),
  ).toEqual([
    "Fire and medical calls are 50% above their 2024–2025 average. Across Seattle, they are 10% above it. More calls can also mean more people in the area.",
  ]);
  // The same when only one past year of a group is hidden.
  expect(
    about(
      counts("fire_calls", 0.1, area(150, [100, 100], 100, 0.5), {
        medical: area(120, [70, 70], 70, 0.7143),
        fire: area(30, [null, 30], null, null),
      }),
    )[0],
  ).not.toContain("the most");
});

test("says when a neighborhood has too few to judge, no past, or no leading kind", () => {
  expect(
    about(
      counts("service_requests", 0, area(5, [], null, null), {}, 0),
      counts("building_permits", 0, area(5, [4, 4], 4, null)),
    ),
  ).toEqual([
    "Building permits are too few to judge. Street requests have no past years to compare with.",
  ]);
  // Two kinds rose by 10 each, so neither rose the most.
  expect(
    about(
      counts("building_permits", null, area(60, [40, 40], 40, 0.5), {
        new_building: area(30, [20, 20], 20, 0.5),
        demolition: area(30, [20, 20], 20, 0.5),
      }),
    ),
  ).toEqual(["Building permits are 50% above their 2024–2025 average."]);
  // Up 9.6 each: 30 against 102 / 5, and 10 against 2 / 5.
  expect(
    about(
      counts("building_permits", null, area(40, [21, 21, 21, 21, 20], 20.8, 0.9231), {
        new_building: area(30, [21, 21, 20, 20, 20], 20.4, 0.4706),
        demolition: area(10, [0, 0, 1, 1, 0], 0.4, null),
      }, 5),
    ),
  ).toEqual(["Building permits are 92% above their 2021–2025 average."]);
  expect(about()).toEqual([]);
});
