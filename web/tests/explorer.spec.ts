import { expect, type Locator, type Page, type Route, test } from "@playwright/test";

/** Made-up API replies. Every number on the page must come from these. */
const PINE = {
  address: "1 PINE ST",
  latitude: 47.6,
  longitude: -122.33,
};
const N_PINE = { ...PINE, address: "1 N PINE ST" };

const permit = (number: string, kind: string) => ({
  number,
  issued_on: "2026-12-01",
  kind,
  type: null,
  status: "Issued",
  address: `${number} TEST ST`,
  url: `https://example.org/${number}`,
  latitude: 47.601,
  longitude: -122.331,
});

const REPORT = {
  source: {
    name: "Building Permits",
    publisher: "Test publisher",
    url: "https://example.org/data",
    last_updated: "2026-12-23T00:18:00Z",
    source_updated_at: "2026-12-22T02:00:00Z",
    last_attempt_failed: false,
  },
  period: { first_day: "2026-09-22", last_day: "2026-12-20" },
  radius_miles: 0.5,
  nearby: {
    issued: 12,
    past: [
      { first_day: "2025-09-22", last_day: "2025-12-20", issued: 7 },
      { first_day: "2024-09-22", last_day: "2024-12-20", issued: 8 },
    ],
    past_average: 7.5,
    by_kind: { new_building: 1, alteration: 8, demolition: 2, other: 1 },
  },
  citywide: { issued: 1234, past: [], past_average: 1300.4 },
  citywide_without_location: 3,
  months: [
    { first_day: "2025-11-01", nearby: 2, citywide: 400 },
    { first_day: "2025-12-01", nearby: 0, citywide: 380 },
    { first_day: "2026-01-01", nearby: 5, citywide: 1200 },
  ],
  permits: Array.from({ length: 12 }, (_, i) => permit(`P${i}`, "alteration")),
};

const route = (name: string, weekday: number, frequent = false) => ({
  name,
  agency: "Test Transit",
  mode: "bus",
  frequent,
  weekday,
  weekend: 4.5,
  saturday: 5,
  sunday: 4,
});

const TRANSIT = {
  source: {
    name: "Transit agency schedules",
    publisher: "Agency A, Agency B",
    url: "https://example.org/schedules",
    attribution: "Transit data provided by Agency B.",
    last_updated: "2026-12-23T00:18:00Z",
    source_updated_at: null,
    last_attempt_failed: false,
  },
  schedule: { first_day: "2026-12-22", last_day: "2027-02-14" },
  schedule_ended: false,
  typical_days: {
    weekday: "2026-12-28",
    saturday: "2027-01-02",
    sunday: "2026-12-27",
  },
  radius_miles: 0.5,
  nearby: {
    weekday: 1630,
    weekday_evening: 161,
    weekend: 443.5,
    frequent_routes: 3,
  },
  citywide: {
    addresses: 2000,
    weekday: 535,
    weekday_evening: 129,
    weekend: 420.5,
    frequent_routes: 2,
  },
  // From 4 AM. Weekdays: 8 AM 1,000, 5 PM 600 and 1 AM 30. Weekends: 5 PM 443.5.
  hours: Array.from({ length: 24 }, (_, i) => {
    const hour = (i + 4) % 24;
    return {
      hour,
      weekday: { 8: 1000, 17: 600, 1: 30 }[hour] ?? 0,
      weekend: hour === 17 ? 443.5 : 0,
    };
  }),
  routes: [
    route("D Line", 230, true),
    ...Array.from({ length: 11 }, (_, i) => route(`R${i}`, 20 - i)),
  ],
  stops: [
    {
      name: "Test Ave & Pine St",
      // 0.3 miles south of the address.
      latitude: 47.6 - (0.3 * 1609.344) / 111_195,
      longitude: -122.33,
      modes: ["bus"],
      routes: ["D Line", "R1"],
    },
  ],
};

/** Degrees of latitude in this many miles. */
const milesNorth = (miles: number) => (miles * 1609.344) / 111_195;

/** A line from west to east, this far north of the address. */
const line = (name: string, miles: number, more: object = {}) => ({
  name,
  agency: "Test Transit",
  mode: "bus",
  frequent: false,
  line: {
    type: "MultiLineString",
    coordinates: [
      [
        [PINE.longitude - 0.05, PINE.latitude + milesNorth(miles)],
        [PINE.longitude + 0.05, PINE.latitude + milesNorth(miles)],
      ],
    ],
  },
  ...more,
});

const LINES = {
  routes: [
    line("D Line", 0.4),
    line("R10", 0.4, { frequent: true }),
    line("R2", 0.4),
    // Not near this address, so it is not on its map.
    line("Elsewhere", 0.4),
  ],
};

const STATIONS = {
  source: {
    name: "Fire Stations",
    publisher: "City of Seattle",
    url: "https://example.org/stations",
    last_updated: "2026-12-22T12:00:00Z",
    source_updated_at: "2023-11-30T00:00:49Z",
    last_attempt_failed: false,
  },
  stations: [
    {
      number: 18,
      address: "1521 NW MARKET ST",
      latitude: PINE.latitude + milesNorth(0.2),
      longitude: PINE.longitude,
    },
  ],
};

const topic = (requests: number, past_average: number | null) => ({
  requests,
  past_average,
});

const STREETS = {
  source: { ...REPORT.source, name: "Customer Service Requests" },
  period: { first_day: "2026-09-23", last_day: "2026-12-21" },
  radius_miles: 0.5,
  nearby: {
    requests: 2080,
    past: [
      { first_day: "2025-09-23", last_day: "2025-12-21", requests: 1500 },
      { first_day: "2024-09-23", last_day: "2024-12-21", requests: 1601 },
    ],
    past_average: 1550.5,
    by_topic: {
      dumping: topic(500, 410.5),
      graffiti: topic(1200, 900),
      abandoned_vehicles: topic(200, 150),
      potholes: topic(80, 40),
      sidewalks: topic(10, 5),
      storm_drains: topic(40, 20),
      signs_and_signals: topic(30, 15),
      streetlights: topic(20, 10),
      overgrown_plants: topic(0, 0),
    },
  },
  citywide: { requests: 33998, past: [], past_average: 31886.3 },
  citywide_without_location: 4,
  months: [
    { first_day: "2026-10-01", nearby: 700, citywide: 12000 },
    { first_day: "2026-11-01", nearby: 650, citywide: 11000 },
  ],
  squares: [] as object[],
};

const FIRE = {
  source: { ...REPORT.source, name: "Seattle Real Time Fire 911 Calls" },
  period: { first_day: "2026-09-23", last_day: "2026-12-21" },
  radius_miles: 0.5,
  nearby: {
    calls: 3214,
    past: [
      { first_day: "2025-09-23", last_day: "2025-12-21", calls: 3252 },
      { first_day: "2024-09-23", last_day: "2024-12-21", calls: 3568 },
    ],
    past_average: 3410,
    by_group: {
      medical: { calls: 2439, past_average: 2690.5 },
      fire: { calls: 472, past_average: 521.6 },
      other: { calls: 303, past_average: 197.9 },
    },
  },
  citywide: { calls: 28800, past: [], past_average: 29484.8 },
  citywide_without_location: 39,
  months: [
    { first_day: "2026-10-01", nearby: 1070, citywide: 9600 },
    { first_day: "2026-11-01", nearby: 1040, citywide: 9400 },
  ],
  map: null as object | null,
};

/** Two made-up squares: one north of the address with a range, one south blank. */
const CALL_MAP = {
  period: { first_day: "2025-12-01", last_day: "2026-11-30" },
  squares: [
    {
      south: 47.6,
      north: 47.608,
      west: -122.334,
      east: -122.326,
      calls: { at_least: 50, at_most: 99 },
    },
    { south: 47.592, north: 47.6, west: -122.334, east: -122.326, calls: null },
  ],
};

const change = (days: number, more: object = {}) => ({
  days,
  period: { first_day: "2026-09-23", last_day: "2026-12-21" },
  count: 24,
  past: [11, 13],
  past_average: 12,
  change: 1,
  citywide: { low: -0.4, middle: 0.05, high: 0.5, addresses: 2000 },
  verdict: "typical",
  biggest_difference: null,
  ...more,
});

const layer = (key: string, name: string, more: object = {}) => ({
  key,
  source: { ...REPORT.source, name },
  periods: [30, 60, 90, 365].map((days) => change(days, more)),
});

const CHANGES = {
  radius_miles: 0.5,
  layers: [
    layer("service_requests", "Customer Service Requests", {
      count: 1240,
      past_average: 1200.5,
      change: 0.0329,
      biggest_difference: { name: "storm_drains", count: 72, past_average: 9.5 },
    }),
    layer("fire_calls", "Fire Calls", {
      count: 700,
      past_average: 698,
      change: 0.0029,
      biggest_difference: { name: "other", count: 30, past_average: 28 },
    }),
    {
      ...layer("building_permits", "Building Permits"),
      periods: [
        change(30, { count: 1, past: [4, 5], past_average: 4.5, change: null, verdict: "too_few" }),
        change(60, { citywide: null, verdict: null }),
        change(90, {
          count: 9,
          past: [20, 18],
          past_average: 19,
          change: -0.5263,
          verdict: "unusual_drop",
          biggest_difference: { name: "other", count: 1, past_average: 5.4 },
        }),
        change(365, { verdict: "unusual_rise" }),
      ],
    },
  ],
  not_loaded: [] as string[],
};

const box = (west: number, south: number, east: number, north: number) => ({
  type: "MultiPolygon",
  coordinates: [
    [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
  ],
});

/** Made-up areas in a row from west to east, each 0.05 degrees wide. */
const HOODS = {
  source: { ...REPORT.source, name: "Neighborhood lines" },
  neighborhoods: [
    { name: "Ballard", district: "Ballard", other_names: ["Adams"], west: -122.4 },
    { name: "Broadway", district: "Capitol Hill", other_names: [], west: -122.35 },
    { name: "Madison Park", district: "Capitol Hill", other_names: [], west: -122.3 },
  ].map(({ west, ...area }) => ({
    ...area,
    square_miles: 1.25,
    label: { latitude: 47.6, longitude: west + 0.025 },
    outline: box(west, 47.55, west + 0.05, 47.65),
  })),
};

const area = (count: number | null, past: (number | null)[], past_average: number | null, change: number | null) =>
  ({ count, past, past_average, change });
const HIDDEN = area(null, [null, null], null, null);

const hoodLayer = (key: string, name: string, citywide: object, neighborhoods: object) => ({
  key,
  source: { ...REPORT.source, name },
  period: { first_day: "2026-09-23", last_day: "2026-12-21" },
  past_periods: [
    { first_day: "2025-09-23", last_day: "2025-12-21" },
    { first_day: "2024-09-23", last_day: "2024-12-21" },
  ],
  citywide,
  neighborhoods,
});

const HOOD_COUNTS = {
  layers: [
    hoodLayer(
      "service_requests",
      "Customer Service Requests",
      { ...area(180, [160, 140], 150, 0.2), by_kind: { graffiti: area(60, [80, 80], 80, -0.25) } },
      {
        Ballard: {
          ...area(100, [80, 80], 80, 0.25),
          per_square_mile: 80,
          by_kind: { graffiti: area(30, [50, 50], 50, -0.4), dumping: area(70, [30, 30], 30, 1.3333) },
        },
        Broadway: {
          ...area(75, [76, 56], 66, -0.3485),
          per_square_mile: 60,
          by_kind: { graffiti: area(30, [28, 28], 28, 0.0714), dumping: area(45, [48, 28], 38, 0.1842) },
        },
        "Madison Park": {
          ...area(5, [4, 4], 4, null),
          per_square_mile: 4,
          by_kind: { graffiti: area(0, [2, 2], 2, null), dumping: area(5, [2, 2], 2, null) },
        },
      },
    ),
    hoodLayer(
      "fire_calls",
      "Fire Calls",
      { ...area(300, [300, 300], 300, 0), by_kind: { medical: area(200, [200, 200], 200, 0) } },
      {
        Ballard: { ...area(150, [150, 150], 150, 0), per_square_mile: 119.6, by_kind: { medical: area(100, [100, 100], 100, 0), fire: HIDDEN } },
        Broadway: { ...area(140, [140, 140], 140, 0), per_square_mile: 112, by_kind: { medical: area(100, [100, 100], 100, 0), fire: HIDDEN } },
        "Madison Park": { ...area(null, [null, 24], null, null), per_square_mile: null, by_kind: { medical: HIDDEN, fire: HIDDEN } },
      },
    ),
  ],
  not_loaded: ["building_permits"],
};

const HOOD_TRANSIT = {
  source: TRANSIT.source,
  schedule: TRANSIT.schedule,
  schedule_ended: false,
  typical_days: TRANSIT.typical_days,
  citywide: { weekday: 537, weekday_evening: 129, weekend: 420.5, frequent_routes: 2, addresses: 2000 },
  neighborhoods: {
    Ballard: { weekday: 630, weekday_evening: 160, weekend: 444, frequent_routes: 3, addresses: 15 },
    Broadway: { weekday: 1638, weekday_evening: 387, weekend: 1342.5, frequent_routes: 7, addresses: 15 },
    "Madison Park": { weekday: 90, weekday_evening: 10, weekend: 50, frequent_routes: 0, addresses: 15 },
  },
};

const listSource = (name: string) => ({
  name,
  publisher: "City of Test",
  url: `https://example.org/${name.toLowerCase()}`,
  last_updated: "2026-12-23T00:18:00Z",
  source_updated_at: "2026-12-22T08:00:00Z",
  last_attempt_failed: false,
});

const place = (kind: string, name: string, more: object = {}) => ({
  kind,
  name,
  address: "2 TEST ST",
  website: null,
  open: null,
  miles: 0.4,
  // East of the search point, clear of everything else on the test map.
  latitude: 47.6,
  longitude: -122.3236,
  ...more,
});

const ATTRACTIONS = {
  radius_miles: 0.5,
  nearby: 3,
  citywide: { nearby: 1, addresses: 2000 },
  kinds: [
    {
      key: "museums_and_sights",
      source: listSource("Checked"),
      nearby: 2,
      nearest: { name: "Test Museum", open: null, miles: 0.3 },
      citywide_nearest_miles: 1.23,
    },
    {
      key: "viewpoints",
      source: listSource("Viewpoints"),
      nearby: 1,
      nearest: { name: "Test Viewpoint", open: null, miles: 0.04 },
      citywide_nearest_miles: 0.63,
    },
    {
      key: "libraries",
      source: listSource("Libraries"),
      nearby: 0,
      nearest: { name: "Test Library", open: "Mondays", miles: 1.38 },
      citywide_nearest_miles: 0.68,
    },
  ],
  not_loaded: [] as string[],
  places: [
    place("viewpoints", "Test Viewpoint", { miles: 0.04, latitude: 47.6005 }),
    place("museums_and_sights", "Test Museum", {
      miles: 0.3,
      website: "https://example.org/museum",
      open: "Sundays",
    }),
    place("museums_and_sights", "Upstairs Museum", { miles: 0.3 }),
  ],
};

/** A tenth of a mile south of the address, away from what other tests click. */
const parkAt = (name: string, miles: number, features: string[] | null, small = false) => ({
  name,
  miles,
  small,
  features,
  outline: box(-122.331, 47.5975, -122.329, 47.5985),
});

const PARKS = {
  source: { ...REPORT.source, name: "Park Boundaries" },
  radius_miles: 0.5,
  nearby: {
    parks: 8,
    small_parks: 1,
    play_areas: 3,
    restrooms: 5,
    nearest: "Test Park",
    nearest_miles: 0.11,
  },
  citywide: {
    parks: 4,
    small_parks: 2,
    play_areas: 6,
    restrooms: 7,
    nearest_miles: 0.13,
    addresses: 2000,
  },
  parks: [
    parkAt("Test Park", 0.11, ["restrooms", "view", "play_area"]),
    parkAt("Tiny Triangle", 0.12, [], true),
    parkAt("Harbor Park", 0.2, null),
    ...Array.from({ length: 6 }, (_, i) => parkAt(`Park ${i}`, 0.3, [])),
  ],
};

const HOOD_PARKS = {
  source: PARKS.source,
  city_share: 0.097475,
  middle: { parks: 4, small_parks: 0, play_areas: 2, restrooms: 1, share: 0.0484 },
  neighborhoods: {
    Ballard: { parks: 14, small_parks: 5, play_areas: 3, restrooms: 6, share: 0.0294 },
    Broadway: { parks: 10, small_parks: 7, play_areas: 2, restrooms: 9, share: 0.1049 },
    "Madison Park": { parks: 1, small_parks: 2, play_areas: 0, restrooms: 0, share: 0.0021 },
  },
};

const hoodPlace = (kind: string, name: string, more: object = {}) => ({
  kind,
  name,
  address: "2 TEST ST",
  website: null,
  open: null,
  // In the middle of Broadway, wherever it is listed.
  latitude: 47.6,
  longitude: -122.325,
  ...more,
});

const BUSINESSES = {
  source: listSource("Seattle Business License"),
  radius_miles: 0.5,
  nearby: 1166,
  kinds: {
    restaurants: 90,
    coffee_and_bakeries: 12,
    bars: 7,
    groceries: 1,
    shops: 1056,
  },
  citywide: {
    addresses: 2000,
    nearby: 30,
    kinds: { restaurants: 13, coffee_and_bakeries: 2, bars: 1, groceries: 3, shops: 10 },
  } as object | null,
};

const shops = (total: number, per_square_mile: number, restaurants: number) => ({
  total,
  per_square_mile,
  kinds: {
    restaurants,
    coffee_and_bakeries: 0,
    bars: 0,
    groceries: 0,
    shops: total - restaurants,
  },
});

const HOOD_BUSINESSES = {
  source: BUSINESSES.source,
  middle: shops(29, 36.3, 11),
  neighborhoods: {
    Ballard: shops(1211, 149.6, 86),
    Broadway: shops(20, 24.4, 8),
    "Madison Park": shops(0, 0, 0),
  },
};

const HOOD_ATTRACTIONS = {
  kinds: ATTRACTIONS.kinds.map(({ key, source }) => ({ key, source })),
  not_loaded: [] as string[],
  middle: 1,
  neighborhoods: {
    Ballard: [
      hoodPlace("museums_and_sights", "Ship Museum", {
        website: "https://example.org/ship",
        open: "Sundays",
      }),
      hoodPlace("viewpoints", "First View"),
      hoodPlace("viewpoints", "Second View"),
    ],
    Broadway: [hoodPlace("libraries", "Hill Library")],
    "Madison Park": [],
  },
};

/** `past` is a year earlier. Two years earlier too few homes sold. */
const prices = (sales: number, median_price: number | null, past: number | null) => ({
  sales,
  median_price,
  past: [
    { first_day: "2024-11-20", last_day: "2025-11-19", sales: 30, median_price: past },
    { first_day: "2023-11-21", last_day: "2024-11-19", sales: 4, median_price: null },
  ],
});

const CITY_HOMES = {
  ...prices(7000, 640_400, 655_000),
  by_home: {
    house: prices(3800, 910_000, 920_000),
    townhouse: prices(1100, 610_000, 620_000),
    condo: prices(2100, 330_000, 340_000),
  },
};

const HOMES = {
  source: {
    ...REPORT.source,
    name: "Real Property Sales",
    url: "https://example.org/sales",
  },
  period: { first_day: "2025-11-20", last_day: "2026-11-19" },
  radius_miles: 0.5,
  nearby: {
    ...prices(75, 700_499, 720_000),
    by_home: {
      house: prices(6, null, 1_000_000),
      townhouse: prices(39, 800_000, 1_000_000),
      condo: prices(30, 450_000, 475_000),
    },
  },
  citywide: CITY_HOMES,
};

const HOOD_HOMES = {
  source: HOMES.source,
  period: HOMES.period,
  citywide: CITY_HOMES,
  neighborhoods: {
    Ballard: { ...HOMES.nearby, ...prices(163, 540_000, 545_000) },
    Broadway: {
      ...prices(90, 1_300_000, 1_200_000),
      by_home: {
        house: prices(60, 1_500_000, 1_400_000),
        townhouse: prices(0, null, null),
        condo: prices(30, 400_000, 410_000),
      },
    },
    "Madison Park": {
      ...prices(9, null, null),
      by_home: {
        house: prices(9, null, null),
        townhouse: prices(0, null, null),
        condo: prices(0, null, null),
      },
    },
  },
};

const FOR_SALE = {
  source: { ...REPORT.source, name: "For-Sale Inventory", source_updated_at: null },
  zip: {
    zip: "98101",
    months: [
      { year: 2026, month: 11, homes: 60 },
      { year: 2025, month: 11, homes: 80 },
      { year: 2024, month: 11, homes: null },
    ],
  },
  citywide: [
    { year: 2026, month: 11, homes: 1500 },
    { year: 2025, month: 11, homes: 1000 },
    { year: 2024, month: 11, homes: 900 },
  ],
};

const RENTS = {
  source: { ...REPORT.source, name: "Apartment Rents" },
  tract: {
    name: "Census Tract 1.01",
    years: [
      {
        year: 2025,
        figures: {
          rent: 1500,
          rent_per_square_foot: 2.5,
          vacancy: 0.074,
          apartments: 1200,
          buildings: 14,
        },
      },
      { year: 2024, figures: null },
    ],
  },
  citywide: [
    {
      year: 2025,
      figures: { rent: 2000, rent_per_square_foot: 3, vacancy: 0.06, tracts: 160 },
    },
    {
      year: 2024,
      figures: { rent: 1900, rent_per_square_foot: 2.9, vacancy: 0, tracts: 159 },
    },
  ],
};

type Options = {
  hoodAttractions?: (route: Route) => Promise<void>;
  parks?: (route: Route) => Promise<void>;
  hoodBusinesses?: (route: Route) => Promise<void>;
  hoodParks?: (route: Route) => Promise<void>;
  hoodTransit?: (route: Route) => Promise<void>;
  attractions?: (route: Route) => Promise<void>;
  businesses?: (route: Route) => Promise<void>;
  homes?: (route: Route) => Promise<void>;
  rents?: (route: Route) => Promise<void>;
  forSale?: (route: Route) => Promise<void>;
  hoodHomes?: (route: Route) => Promise<void>;
  outlines?: (route: Route) => Promise<void>;
  hoodCounts?: (route: Route) => Promise<void>;
  blocks?: (route: Route) => Promise<void>;
  path?: string;
  waitUntil?: "commit";
  changes?: (route: Route) => Promise<void>;
  transit?: (route: Route) => Promise<void>;
  address?: (route: Route) => Promise<void>;
  report?: object;
  permits?: (route: Route) => Promise<void> | undefined;
  streets?: object;
  streetsRoute?: (route: Route) => Promise<void>;
  fire?: object;
  fireRoute?: (route: Route) => Promise<void>;
  map?: (route: Route) => Promise<void>;
  lines?: (route: Route) => Promise<void>;
  stations?: (route: Route) => Promise<void>;
  areaParks?: (route: Route) => Promise<void>;
  areaPermits?: (route: Route) => Promise<void>;
};

/** Answer every request the page makes, so no test reaches a live site. */
async function open(page: Page, options: Options = {}) {
  const asked: Record<string, string>[] = [];
  await page.route(
    (url) => url.hostname !== "localhost",
    options.map ??
      ((route) =>
        route.fulfill({ json: { version: 8, sources: {}, layers: [] } })),
  );
  await page.route(
    "**/v1/address",
    options.address ?? ((route) => route.fulfill({ json: { matches: [PINE] } })),
  );
  await page.route(
    "**/v1/changes?*",
    options.changes ?? ((route) => route.fulfill({ json: CHANGES })),
  );
  await page.route(
    "**/v1/transit?*",
    options.transit ?? ((route) => route.fulfill({ json: TRANSIT })),
  );
  await page.route(
    "**/v1/parks?*",
    options.parks ?? ((route) => route.fulfill({ json: PARKS })),
  );
  await page.route(
    "**/v1/neighborhoods/parks",
    options.hoodParks ?? ((route) => route.fulfill({ json: HOOD_PARKS })),
  );
  await page.route(
    "**/v1/neighborhoods/attractions",
    options.hoodAttractions ?? ((route) => route.fulfill({ json: HOOD_ATTRACTIONS })),
  );
  await page.route(
    "**/v1/attractions?*",
    options.attractions ?? ((route) => route.fulfill({ json: ATTRACTIONS })),
  );
  await page.route(
    "**/v1/neighborhoods/businesses",
    options.hoodBusinesses ?? ((route) => route.fulfill({ json: HOOD_BUSINESSES })),
  );
  await page.route(
    "**/v1/businesses?*",
    options.businesses ?? ((route) => route.fulfill({ json: BUSINESSES })),
  );
  await page.route(
    "**/v1/neighborhoods",
    options.outlines ?? ((route) => route.fulfill({ json: HOODS })),
  );
  await page.route(
    "**/v1/neighborhoods/counts?*",
    options.hoodCounts ?? ((route) => route.fulfill({ json: HOOD_COUNTS })),
  );
  await page.route(
    "**/v1/home-sales?*",
    options.homes ?? ((route) => route.fulfill({ json: HOMES })),
  );
  await page.route(
    "**/v1/homes-for-sale?*",
    options.forSale ?? ((route) => route.fulfill({ json: FOR_SALE })),
  );
  await page.route(
    "**/v1/rents?*",
    options.rents ?? ((route) => route.fulfill({ json: RENTS })),
  );
  await page.route(
    "**/v1/neighborhoods/home-sales",
    options.hoodHomes ?? ((route) => route.fulfill({ json: HOOD_HOMES })),
  );
  await page.route(
    "**/v1/neighborhoods/parks/outlines?*",
    options.areaParks ?? ((route) => route.fulfill({ json: { parks: [] } })),
  );
  await page.route(
    "**/v1/neighborhoods/permits?*",
    options.areaPermits ??
      ((route) => route.fulfill({ json: { period: REPORT.period, permits: [] } })),
  );
  await page.route(
    "**/v1/neighborhoods/transit",
    options.hoodTransit ?? ((route) => route.fulfill({ json: HOOD_TRANSIT })),
  );
  await page.route(
    "**/v1/route-lines",
    options.lines ?? ((route) => route.fulfill({ json: LINES })),
  );
  await page.route(
    "**/v1/fire-stations",
    options.stations ?? ((route) => route.fulfill({ json: STATIONS })),
  );
  await page.route(
    "**/v1/street-squares?*",
    options.blocks ??
      ((route) =>
        route.fulfill({
          json: { source: STREETS.source, period: STREETS.period, squares: [] },
        })),
  );
  await page.route("**/v1/building-permits?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(Object.fromEntries(query));
    return (
      options.permits?.(route) ??
      route.fulfill({ json: { ...REPORT, ...options.report } })
    );
  });
  await page.route(
    "**/v1/street-conditions?*",
    options.streetsRoute ??
      ((route) => route.fulfill({ json: { ...STREETS, ...options.streets } })),
  );
  await page.route(
    "**/v1/fire-calls?*",
    options.fireRoute ??
      ((route) => route.fulfill({ json: { ...FIRE, ...options.fire } })),
  );
  await page.goto(options.path ?? "/#map", { waitUntil: options.waitUntil });
  return asked;
}

/** What the search box says. The map's panel may be loading at the same time. */
const message = (page: Page) => page.locator(".found").getByRole("status");

async function search(page: Page, text = "1 Pine St") {
  await page.getByLabel("Seattle address").fill(text);
  await page.keyboard.press("Enter");
}

/** Shows the tables, charts and notes on an address's cards, closed at first. */
const openTopics = (page: Page) =>
  page.getByRole("button", { name: "Open every topic" }).click();

const mapOf = (page: Page) =>
  page.getByRole("region", { name: /Map of permits/ });

/** Shows one topic on the address's map, in place of the one before it. */
const onMap = (page: Page, name: string) =>
  page.getByRole("group", { name: "On the map" }).getByRole("radio", { name, exact: true });

/** A permit 0.3 miles north of the address. One degree is 111,195 metres. */
const NORTH = {
  ...permit("NORTH", "alteration"),
  latitude: PINE.latitude + (0.3 * 1609.344) / 111_195,
  longitude: PINE.longitude,
};

/**
 * Click this many miles north of the address until a popup opens. The circle,
 * half a mile in radius, fills the height of the map except for a margin of 16
 * pixels.
 */
async function clickAt(page: Page, milesNorth: number) {
  await mapOf(page).scrollIntoViewIfNeeded();
  await expect(async () => {
    const box = (await mapOf(page).boundingBox())!;
    const pixelsPerMile = (box.height / 2 - 16) / 0.5;
    await page.mouse.click(
      box.x + box.width / 2,
      box.y + box.height / 2 - milesNorth * pixelsPerMile,
    );
    await expect(page.locator(".maplibregl-popup")).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

const clickNorth = (page: Page) => clickAt(page, 0.3);

const card = (page: Page) => page.getByRole("region", { name: "Building permits", exact: true });
const whatChanged = (page: Page) =>
  page.getByRole("region", { name: "What changed near 1 PINE ST" });
const streetCard = (page: Page) =>
  page.getByRole("region", { name: "Street requests", exact: true });
const fireCard = (page: Page) =>
  page.getByRole("region", { name: "Fire and medical activity" });

test("shows each number with its comparison, dates and source", async ({
  page,
}) => {
  const asked = await open(page);
  await search(page);
  await openTopics(page);
  await expect(message(page).first()).toContainText(PINE.address);
  expect(asked).toEqual([
    { latitude: "47.6", longitude: "-122.33", radius_miles: "0.5", days: "90" },
  ]);
  await expect(card(page)).toContainText("12 building permits issued within 0.5 miles");
  await expect(card(page)).toContainText("Sep 22, 2026 to Dec 20, 2026");
  await expect(card(page).getByRole("row", { name: /Nearby/ })).toHaveText("Nearby127.5");
  await expect(card(page).getByRole("row", { name: /Citywide/ })).toHaveText(
    "Citywide1,2341,300",
  );
  await expect(card(page)).toContainText("Same dates, 2024–2025 average");
  for (const text of [
    "New building: 1",
    "Addition or alteration: 8",
    "Demolition: 2",
    "Other: 1",
    "no location: 3 citywide",
    "Updated by the city Dec 21, 2026, 6:00 PM. Downloaded Dec 22, 2026, 4:18 PM.",
    "The last few days may be missing permits the city recorded late.",
  ])
    await expect(card(page)).toContainText(text);
  await expect(card(page).getByRole("link", { name: "Building Permits" })).toHaveAttribute(
    "href",
    REPORT.source.url,
  );
  await expect(card(page)).not.toContainText("latest update failed");
});

test("lists ten permits and the rest on request", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  await expect(card(page).getByRole("listitem").filter({ hasText: "P9 TEST ST" })).toContainText(
    "Addition or alteration, issued Dec 1, 2026. Status: Issued",
  );
  await expect(card(page).getByText("P9 TEST ST")).toBeVisible();
  await expect(card(page).getByText("P10 TEST ST")).toBeHidden();
  await card(page).getByText("Show 2 more").click();
  await expect(card(page).getByText("P11 TEST ST")).toBeVisible();
  await expect(
    card(page).getByRole("link", { name: "City record for permit P11" }),
  ).toHaveAttribute("href", "https://example.org/P11");
});

test("sends the address in the request body and never in a URL", async ({ page }) => {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  let body: unknown;
  await open(page, {
    address: (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ json: { matches: [PINE] } });
    },
  });
  await search(page, "1 Pine St");
  await expect(card(page)).toBeVisible();
  expect(body).toEqual({ address: "1 Pine St" });
  expect(urls.filter((url) => /pine/i.test(url))).toEqual([]);
});

test("asks which address when several match", async ({ page }) => {
  const asked = await open(page, {
    address: (route) =>
      route.fulfill({ json: { matches: [PINE, { ...N_PINE, latitude: 47.65 }] } }),
  });
  await search(page);
  await expect(message(page)).toContainText("More than one address");
  expect(asked).toEqual([]);
  const choice = page.getByRole("button", { name: N_PINE.address });
  await choice.focus();
  await page.keyboard.press("Enter");
  await expect(card(page)).toBeVisible();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ days: "90", latitude: "47.65" });
  // Choosing it again keeps its figures.
  await choice.click();
  await expect(message(page)).toHaveText(`Showing results near ${N_PINE.address}.`);
  await expect(card(page)).toBeVisible();
});

test("changing the period asks for new figures", async ({ page }) => {
  const asked = await open(page);
  await search(page);
  await expect(card(page)).toBeVisible();
  await page.getByLabel("1 year").check();
  await expect.poll(() => asked.map((a) => a.days)).toEqual(["90", "365"]);
  await page.getByLabel("60 days").check();
  await expect.poll(() => asked.map((a) => a.days)).toEqual(["90", "365", "60"]);
});

test("clears old figures while new ones load, and says when they fail", async ({
  page,
}) => {
  let answer: (() => void) | undefined;
  await open(page, {
    permits: (route) => {
      if (!route.request().url().includes("days=365")) return;
      return new Promise((resolve) => {
        answer = () =>
          resolve(route.fulfill({ status: 503, json: { detail: "Database unavailable" } }));
      });
    },
  });
  await search(page);
  await expect(card(page)).toBeVisible();
  await page.getByLabel("1 year").check();
  await expect(card(page)).toHaveCount(0);
  await expect(message(page)).toHaveText("Loading…");
  await expect.poll(() => answer).toBeDefined();
  answer!();
  await expect(message(page)).toHaveText(
    "Showing results near 1 PINE ST. Building permits: Database unavailable",
  );
  await expect(card(page)).toHaveCount(0);
});

test("clears old figures when a new search starts", async ({ page }) => {
  let searches = 0;
  await open(page, {
    address: (route) =>
      searches++ ? new Promise(() => {}) : route.fulfill({ json: { matches: [PINE] } }),
  });
  await search(page);
  await expect(card(page)).toBeVisible();
  await search(page, "2 Pine St");
  await expect(card(page)).toHaveCount(0);
  await expect(message(page)).toHaveText("Loading…");
});

test("never shows old figures beside a new address, even for a moment", async ({
  page,
}) => {
  const second = { address: "2 PINE ST", latitude: 47.65, longitude: -122.33 };
  await open(page, {
    address: (route) => {
      const { address } = route.request().postDataJSON();
      return route.fulfill({ json: { matches: [address === "2 Pine St" ? second : PINE] } });
    },
    permits: (route) => {
      if (!route.request().url().includes("latitude=47.65")) return;
      return route.fulfill({
        json: { ...REPORT, nearby: { ...REPORT.nearby, issued: 34 } },
      });
    },
  });
  await search(page);
  await expect(card(page)).toContainText("12 building permits");
  // Look after every change to the page, because a mismatch can last one frame.
  const seen = await page.evaluateHandle(() => {
    const pages: string[] = [];
    new MutationObserver(() => pages.push(document.body.innerText)).observe(
      document.body,
      { childList: true, characterData: true, subtree: true },
    );
    return pages;
  });
  await search(page, "2 Pine St");
  await expect(card(page)).toContainText("34 building permits");
  const pages = await seen.jsonValue();
  expect(pages.some((text) => text.includes("near 2 PINE ST"))).toBe(true);
  expect(
    pages.filter((text) => text.includes("near 2 PINE ST") && text.includes("12 building")),
  ).toEqual([]);
});

test("gives a plain message when the visitor is offline", async ({ page }) => {
  await open(page, { address: (route) => route.abort() });
  await search(page);
  await expect(message(page)).toContainText("Could not connect");
});

test("shows the API's message and no figures when an address is refused", async ({
  page,
}) => {
  await open(page, {
    address: (route) =>
      route.fulfill({ status: 404, json: { detail: "Outside the city" } }),
  });
  await search(page);
  await expect(message(page)).toHaveText("Outside the city");
  await expect(card(page)).toHaveCount(0);
});

test("says so when the latest update failed or there is no past data", async ({
  page,
}) => {
  await open(page, {
    report: {
      source: { ...REPORT.source, last_attempt_failed: true },
      nearby: { ...REPORT.nearby, past: [], past_average: null },
    },
  });
  await search(page);
  await openTopics(page);
  await expect(card(page)).toContainText("latest update failed");
  await expect(card(page).getByRole("row", { name: /Nearby/ })).toHaveText(
    "Nearby12No data",
  );
});

test("keeps the card when the map cannot load, on a phone-sized screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page, { map: (route) => route.abort() });
  await search(page);
  await expect(page.getByText("The map could not be loaded")).toBeVisible();
  await expect(card(page)).toContainText("12 building permits");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBe(0);
});

test("says so when the map service does not answer", async ({ page }) => {
  await page.clock.install();
  await open(page, { map: () => new Promise(() => {}) });
  await search(page);
  await expect(mapOf(page)).toBeVisible();
  await expect(page.getByText("The map could not be loaded")).toHaveCount(0);
  await page.clock.fastForward(10_000);
  await expect(page.getByText("The map could not be loaded")).toBeVisible();
});

test("draws permits to scale inside the search area", async ({ page }) => {
  await open(page, { report: { permits: [NORTH] } });
  await search(page);
  await expect(mapOf(page).locator("canvas")).toBeVisible();
  await onMap(page, "Permits").check();
  await clickNorth(page);
  await expect(page.locator(".maplibregl-popup")).toContainText(
    "Addition or alteration, issued Dec 1, 2026.",
  );
});

test("keeps the map when a background tile fails after it has loaded", async ({
  page,
}) => {
  let broken = false;
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  await open(page, {
    report: { permits: [NORTH] },
    map: (route) => {
      if (!route.request().url().endsWith(".png"))
        return route.fulfill({
          json: {
            version: 8,
            sources: {
              tiles: {
                type: "raster",
                tiles: ["https://tiles.example.org/{z}/{x}/{y}.png"],
                tileSize: 256,
              },
            },
            layers: [{ id: "tiles", type: "raster", source: "tiles" }],
          },
        });
      return broken
        ? route.abort()
        : route.fulfill({ contentType: "image/png", body: pixel });
    },
  });
  await search(page);
  await onMap(page, "Permits").check();
  await clickNorth(page);
  const failure = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith(".png"),
  );
  broken = true;
  await page.getByRole("button", { name: "Zoom in" }).click();
  await failure;
  await page.waitForTimeout(500);
  await expect(page.getByText("The map could not be loaded")).toHaveCount(0);
});

test("shows street requests with their comparisons, limits and source", async ({
  page,
}) => {
  await open(page);
  const request = page.waitForRequest("**/v1/street-conditions?*");
  await search(page);
  await openTopics(page);
  expect(Object.fromEntries(new URL((await request).url()).searchParams)).toEqual({
    latitude: "47.6",
    longitude: "-122.33",
    radius_miles: "0.5",
    days: "90",
  });
  const street = streetCard(page);
  await expect(street).toContainText(
    "2,080 requests to the city about streets within 0.5 miles",
  );
  await expect(street).toContainText("Sep 23, 2026 to Dec 21, 2026");
  await expect(street.getByRole("row")).toHaveText([
    "AreaThis periodSame dates, 2024–2025 average",
    "Nearby2,0801,550",
    "Citywide33,99831,900",
    "TopicThis periodSame dates, 2024–2025 average",
    "Graffiti1,200900",
    "Dumping500411",
    "Abandoned vehicles200150",
    "Potholes8040",
    "Clogged storm drains4020",
    "Signs and signals3015",
    "Streetlights2010",
    "Damaged sidewalks105",
    "Overgrown plants00",
  ]);
  for (const text of [
    "More requests don’t always mean worse streets. They can also mean more people reporting.",
    "one problem can be reported many times",
    "leaves out requests entered by city staff, and reports about encampments",
    "Past years go back only to November 2021",
    "Overgrown plants may look lower since August 2026",
    "no location: 4 citywide",
    "Updated by the city Dec 21, 2026, 6:00 PM.",
  ])
    await expect(street).toContainText(text);
  await expect(
    street.getByRole("link", { name: "Customer Service Requests" }),
  ).toHaveAttribute("href", STREETS.source.url);
});

test("keeps the permits when street requests fail", async ({ page }) => {
  await open(page, {
    streetsRoute: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Street requests have not been loaded yet" },
      }),
  });
  await search(page);
  await expect(message(page).first()).toHaveText(
    "Showing results near 1 PINE ST. Street requests: Street requests have not been loaded yet",
  );
  await expect(card(page)).toContainText("12 building permits");
  await expect(streetCard(page)).toHaveCount(0);
  await expect(onMap(page, "Permits")).toBeVisible();
  await expect(onMap(page, "Street requests")).toHaveCount(0);
  // The next topic takes its place.
  await expect(onMap(page, "Parks")).toBeChecked();
});

test("shows fire and medical totals with their comparison and limits", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/v1/fire-calls")) asked.push(request.url());
  });
  await open(page);
  await search(page);
  await openTopics(page);
  const fire = fireCard(page);
  await expect(fire).toContainText("3,214 fire and medical calls within 0.5 miles");
  await expect(fire).toContainText("Sep 23, 2026 to Dec 21, 2026");
  await expect(fire.getByRole("row")).toHaveText([
    "AreaThis periodSame dates, 2024–2025 average",
    "Nearby3,2143,410",
    "Citywide28,80029,500",
    "GroupThis periodSame dates, 2024–2025 average",
    "Medical2,4392,690",
    "Fires and fire alarms472522",
    "Everything else303198",
  ]);
  for (const text of [
    "not confirmed fires or injuries, and they include false alarms",
    "stop appearing after May 31, 2025",
    "Single calls are never listed or put on the map.",
    "no location: 39 citywide",
    "Updated by the city Dec 21, 2026, 6:00 PM.",
  ])
    await expect(fire).toContainText(text);
  await expect(
    fire.getByRole("link", { name: "Seattle Real Time Fire 911 Calls" }),
  ).toHaveAttribute("href", FIRE.source.url);
  await expect(fire.getByRole("group", { name: "Nearby calls, by year" })).toContainText(
    "20263,214",
  );
  await expect(fire.getByRole("group", { name: "Nearby calls, by month" })).toBeVisible();
  expect(asked).toHaveLength(1);
  expect(new URL(asked[0]).search).toBe(
    "?latitude=47.6&longitude=-122.33&radius_miles=0.5&days=90",
  );
});

test("shows the fire card alone, without a map, when the others fail", async ({
  page,
}) => {
  const down = (route: Route) =>
    route.fulfill({ status: 503, json: { detail: "Database unavailable" } });
  await open(page, {
    permits: down,
    streetsRoute: down,
    transit: down,
    parks: down,
    attractions: down,
    businesses: down,
    homes: down,
    rents: down,
    forSale: down,
    fire: {
      nearby: { ...FIRE.nearby, calls: 1 },
      citywide_without_location: 0,
      source: { ...FIRE.source, last_attempt_failed: true },
    },
  });
  await search(page);
  await expect(message(page).first()).toContainText(
    "Showing results near 1 PINE ST.",
  );
  await expect(fireCard(page)).toContainText("1 fire and medical call within");
  await expect(fireCard(page)).toContainText("latest update failed");
  await expect(fireCard(page)).not.toContainText("no location");
  await expect(mapOf(page)).toHaveCount(0);
});

test("keeps the other cards when fire and medical calls fail", async ({ page }) => {
  await open(page, {
    fireRoute: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Fire and medical calls have not been loaded yet" },
      }),
  });
  await search(page);
  await expect(message(page).first()).toHaveText(
    "Showing results near 1 PINE ST. Fire and medical activity: Fire and medical calls have not been loaded yet",
  );
  await expect(card(page)).toContainText("12 building permits");
  await expect(streetCard(page)).toBeVisible();
  await expect(fireCard(page)).toHaveCount(0);
  await expect(mapOf(page)).toBeVisible();
});

test("puts home prices first, and permits last", async ({ page }) => {
  await open(page, { fire: { map: CALL_MAP } });
  await search(page);
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    PINE.address,
    /^What changed near/,
    "Home prices",
    "Homes for sale",
    "Apartment rents",
    "Shops and restaurants",
    "Parks",
    "Transit",
    "Places to visit",
    "Fire and medical activity",
    "Street requests",
    "Building permits",
  ]);
  await expect(page.locator(".pills label")).toHaveText([
    "Shops",
    "Parks",
    "Transit",
    "Places",
    "Fire and medical",
    "Street requests",
    "Permits",
  ]);
});

test("loads its font from our own site", async ({ page }) => {
  const fonts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "font") fonts.push(new URL(request.url()).hostname);
  });
  await open(page);
  await expect
    .poll(() => page.evaluate(() => [...document.fonts].some((f) => f.status === "loaded")))
    .toBe(true);
  expect(new Set(fonts)).toEqual(new Set(["localhost"]));
});

test("shows no figures or map when every layer fails", async ({ page }) => {
  const down = (route: Route) =>
    route.fulfill({ status: 503, json: { detail: "Database unavailable" } });
  await open(page, {
    permits: down,
    streetsRoute: down,
    fireRoute: down,
    transit: down,
    parks: down,
    attractions: down,
    businesses: down,
    homes: down,
    rents: down,
    forSale: down,
  });
  await search(page);
  await expect(message(page)).toHaveText(
    "Street requests: Database unavailable Fire and medical activity: Database unavailable Transit: Database unavailable Parks: Database unavailable Places to visit: Database unavailable Shops and restaurants: Database unavailable Home prices: Database unavailable Homes for sale: Database unavailable Apartment rents: Database unavailable Building permits: Database unavailable",
  );
  await expect(card(page)).toHaveCount(0);
  await expect(mapOf(page)).toHaveCount(0);
});

test("opens a dot's totals, and a permit at the same spot when permits are chosen", async ({
  page,
}) => {
  const square = {
    south: NORTH.latitude - 0.0005,
    north: NORTH.latitude + 0.0005,
    west: NORTH.longitude - 0.00075,
    east: NORTH.longitude + 0.00075,
    requests: 7,
    by_topic: { potholes: 2, graffiti: 5 },
  };
  await open(page, {
    report: { permits: [NORTH] },
    streets: { squares: [square] },
  });
  await search(page);
  await expect(page.getByText("Dots mark the blocks with the most street requests, ten at most.")).toBeVisible();
  await expect(mapOf(page).locator("canvas")).toBeVisible();
  const popup = page.locator(".maplibregl-popup");

  await onMap(page, "Permits").check();
  await clickNorth(page);
  await expect(popup).toContainText("Addition or alteration");
  await expect(popup).not.toContainText("street requests");

  // The dot is at the same spot.
  await onMap(page, "Street requests").check();
  await expect(async () => {
    await clickNorth(page);
    await expect(popup).toContainText("7 street requests around this block", {
      timeout: 500,
    });
  }).toPass({ timeout: 15_000 });
  await expect(popup.getByRole("listitem")).toHaveText([
    "Graffiti: 5",
    "Potholes: 2",
  ]);
});

test("hides and shows a layer without losing the map", async ({ page }) => {
  await open(page, { report: { permits: [NORTH] } });
  await search(page);
  await expect(mapOf(page).locator("canvas")).toBeVisible();
  await onMap(page, "Permits").check();
  const popup = page.locator(".maplibregl-popup");
  await clickNorth(page);
  await popup.getByRole("button", { name: "Close popup" }).click();

  const box = (await mapOf(page).boundingBox())!;
  const clickAgain = () =>
    page.mouse.click(
      box.x + box.width / 2,
      box.y + box.height / 2 - (0.3 * (box.height / 2 - 16)) / 0.5,
    );
  await onMap(page, "Parks").check();
  await page.waitForTimeout(500);
  await clickAgain();
  await page.waitForTimeout(500);
  await expect(popup).toHaveCount(0);

  await onMap(page, "Permits").check();
  await clickNorth(page);
  await expect(popup).toContainText("Addition or alteration");
});

const transitCard = (page: Page) => page.getByRole("region", { name: "Transit", exact: true });

test("shows each transit measure beside the middle address, with its dates and source", async ({
  page,
}) => {
  const asked: string[] = [];
  await open(page, {
    transit: (route) => {
      asked.push(new URL(route.request().url()).search);
      return route.fulfill({ json: TRANSIT });
    },
  });
  await search(page);
  await openTopics(page);
  await expect(transitCard(page)).toContainText(
    "1,630 scheduled trips you can board within 0.5 miles on a typical weekday",
  );
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("latitude=47.6&longitude=-122.33");
  for (const text of [
    "Weekday trips1,630535",
    "Weekday trips after 7 PM161129",
    "Trips per weekend day443.5420.5",
    "Frequent routes32",
  ])
    await expect(transitCard(page).getByRole("row").filter({ hasText: text })).toHaveCount(1);
  for (const text of [
    "Counted on Dec 28, 2026 (weekday), Jan 2, 2027 (Saturday) and Dec 27, 2026 (Sunday)",
    "a sample of 2,000: at least half have this many or fewer",
    "A weekend day is the average of the Saturday and the Sunday.",
    "do not show late, canceled or crowded trips",
    "cannot be compared with past years",
    "Amtrak is not included",
    "Schedules cover Dec 22, 2026 to Feb 14, 2027.",
    "Source: Transit agency schedules, Agency A, Agency B. Downloaded Dec 22, 2026, 4:18 PM.",
    "Transit data provided by Agency B.",
  ])
    await expect(transitCard(page)).toContainText(text);
  await expect(
    transitCard(page).getByRole("link", { name: "Transit agency schedules" }),
  ).toHaveAttribute("href", TRANSIT.source.url);
  await expect(transitCard(page)).not.toContainText("schedules have ended");
  await expect(transitCard(page)).not.toContainText("latest update failed");
});

test("lists ten routes, and the other routes and the stops on request", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  await expect(
    transitCard(page).getByRole("listitem").filter({ hasText: "D Line" }).first(),
  ).toContainText(
    "Test Transit, bus. Weekday trips: 230. Per weekend day: 4.5. Frequent.",
  );
  await expect(transitCard(page).getByText("R8", { exact: true })).toBeVisible();
  await expect(transitCard(page).getByText("R9", { exact: true })).toBeHidden();
  await transitCard(page).getByText("Show 2 more routes").click();
  await expect(transitCard(page).getByText("R9", { exact: true })).toBeVisible();
  await expect(transitCard(page).getByText("Test Ave & Pine St")).toBeHidden();
  await transitCard(page).getByText("Show 1 stop, closest first").click();
  await expect(transitCard(page).getByText("Test Ave & Pine St")).toBeVisible();
});

test("gives both days for a route whose Saturday and Sunday differ a lot", async ({
  page,
}) => {
  const uneven = { ...route("G Line", 200), weekend: 127, saturday: 166, sunday: 88 };
  await open(page, {
    transit: (r) => r.fulfill({ json: { ...TRANSIT, routes: [uneven] } }),
  });
  await search(page);
  await openTopics(page);
  await expect(
    transitCard(page).getByRole("listitem").filter({ hasText: "G Line" }),
  ).toContainText(
    "Per weekend day: 127 (Saturday 166, Sunday 88).",
  );
});

test("explains why ferry routes can add up to more than the total", async ({ page }) => {
  const note = "A ferry sailing to two destinations is listed under both";
  let routes: object[] = [route("Bus", 5)];
  await open(page, {
    transit: (r) => r.fulfill({ json: { ...TRANSIT, routes } }),
  });
  await search(page);
  await expect(transitCard(page)).toContainText("Routes nearby");
  await expect(transitCard(page)).not.toContainText(note);
  routes = [{ ...route("Fauntleroy - Southworth", 22), mode: "ferry" }];
  await search(page);
  await expect(transitCard(page)).toContainText(note);
});

test("shows transit stops on the map, and hides them on request", async ({ page }) => {
  await open(page);
  await search(page);
  const popup = page.locator(".maplibregl-popup");
  await onMap(page, "Transit").check();
  await clickAt(page, -0.3);
  await expect(popup).toContainText("Test Ave & Pine St");
  await expect(popup).toContainText("Transit stop. Routes: D Line, R1.");
  await popup.getByRole("button", { name: "Close popup" }).click();
  await onMap(page, "Street requests").check();
  await page.waitForTimeout(500);
  const box = (await mapOf(page).boundingBox())!;
  await page.mouse.click(
    box.x + box.width / 2,
    box.y + box.height / 2 + (0.3 * (box.height / 2 - 16)) / 0.5,
  );
  await page.waitForTimeout(500);
  await expect(popup).toHaveCount(0);
});

test("a permit and a stop at one spot each answer for their own topic", async ({ page }) => {
  await open(page, {
    report: { permits: [{ ...NORTH, latitude: TRANSIT.stops[0].latitude }] },
  });
  await search(page);
  const popup = page.locator(".maplibregl-popup");
  for (const [name, text] of [
    ["Permits", "NORTH TEST ST"],
    ["Transit", "Test Ave & Pine St"],
  ]) {
    await onMap(page, name).check();
    await clickAt(page, -0.3);
    await expect(popup).toHaveCount(1);
    await expect(popup).toContainText(text);
  }
});

test("a stop and a dot at one spot each answer for their own topic", async ({ page }) => {
  const [stop] = TRANSIT.stops;
  const square = {
    south: stop.latitude - 0.0005,
    north: stop.latitude + 0.0005,
    west: stop.longitude - 0.00075,
    east: stop.longitude + 0.00075,
    requests: 7,
    by_topic: { potholes: 7 },
  };
  await open(page, { streets: { squares: [square] } });
  await search(page);
  const popup = page.locator(".maplibregl-popup");
  for (const [name, text] of [
    ["Transit", "Test Ave & Pine St"],
    ["Street requests", "7 street requests around this block"],
  ]) {
    await onMap(page, name).check();
    await clickAt(page, -0.3);
    await expect(popup).toHaveCount(1);
    await expect(popup).toContainText(text);
  }
});

const placesCard = (page: Page) =>
  page.getByRole("region", { name: "Places to visit", exact: true });

test("shows places to visit beside the middle address, with their sources", async ({
  page,
}) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const card = placesCard(page);
  await expect(card).toContainText("3 places to visit within 0.5 miles");
  await expect(card).toContainText("The middle Seattle address has 1.");
  await expect(card).toContainText("a sample of 2,000");
  const row = (name: string) => card.getByRole("row").filter({ hasText: name });
  await expect(row("Museums and sights").getByRole("cell")).toHaveText([
    "2",
    "0.3 milesTest Museum",
    "1.2 miles",
  ]);
  await expect(row("Viewpoints").getByRole("cell")).toHaveText([
    "1",
    "under 0.1 milesTest Viewpoint",
    "0.6 miles",
  ]);
  await expect(row("Libraries").getByRole("cell")).toHaveText([
    "0",
    "1.4 milesTest LibraryOpen: Mondays",
    "0.7 miles",
  ]);
  const museum = card.getByRole("listitem").filter({ hasText: "Test Museum" });
  await expect(museum).toContainText("Museum or sight, 0.3 miles, 2 TEST ST");
  await expect(museum).toContainText("Open: Sundays");
  await expect(museum.getByRole("link", { name: "Test Museum" })).toHaveAttribute(
    "href",
    "https://example.org/museum",
  );
  await expect(card).toContainText("include places closed for the season");
  await expect(card).toContainText("one point, even a large park");
  await expect(card).toContainText("Checked, City of Test. Checked by hand Dec 22, 2026.");
  await expect(card).toContainText("Updated by the city Dec 22, 2026, 12:00 AM.");
  await expect(card).not.toContainText("update failed");
  await expect(card).not.toContainText("Not loaded yet");
});

test("keeps a long list of places short until asked", async ({ page }) => {
  const places = Array.from({ length: 9 }, (_, i) => place("libraries", `Library ${i}`));
  await open(page, {
    attractions: (route) =>
      route.fulfill({ json: { ...ATTRACTIONS, nearby: 9, places } }),
  });
  await search(page);
  await openTopics(page);
  const card = placesCard(page);
  await expect(card.getByText("Library 7")).toBeVisible();
  await expect(card.getByText("Library 8")).toBeHidden();
  await card.getByText("Show 1 more").click();
  await expect(card.getByText("Library 8")).toBeVisible();
});

test("says which places are missing, old or cannot be compared", async ({ page }) => {
  const [museums, ...rest] = ATTRACTIONS.kinds.map((kind) => ({
    ...kind,
    citywide_nearest_miles: null,
  }));
  museums.source = { ...museums.source, last_attempt_failed: true };
  await open(page, {
    attractions: (route) =>
      route.fulfill({
        json: {
          ...ATTRACTIONS,
          citywide: null,
          kinds: [museums, ...rest],
          not_loaded: ["farmers_markets"],
        },
      }),
  });
  await search(page);
  const card = placesCard(page);
  await expect(card).toContainText("Not loaded yet, so not counted: farmers markets.");
  await expect(card).toContainText("The latest update failed for museums and sights");
  await expect(card).not.toContainText("middle Seattle address");
  await expect(card).not.toContainText("Middle address");
});

test("shows places on the map, all of those in one building, and hides them", async ({
  page,
}) => {
  await open(page);
  await search(page);
  await onMap(page, "Places").check();
  const popup = page.locator(".maplibregl-popup");
  const click = async () => {
    const box = (await mapOf(page).boundingBox())!;
    // 0.0064 degrees of longitude here is 480 m, or 0.298 miles.
    const right = (0.298 * (box.height / 2 - 16)) / 0.5;
    await page.mouse.click(box.x + box.width / 2 + right, box.y + box.height / 2);
  };
  await mapOf(page).scrollIntoViewIfNeeded();
  await expect(async () => {
    await click();
    await expect(popup).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(popup).toContainText("Test Museum");
  await expect(popup).toContainText("Museum or sight. Open: Sundays.");
  await expect(popup).toContainText("Upstairs Museum");
  await popup.getByRole("button", { name: "Close popup" }).click();
  await onMap(page, "Permits").check();
  await page.waitForTimeout(500);
  await click();
  await page.waitForTimeout(500);
  await expect(popup).toHaveCount(0);
});

test("shows the other layers and says why when places to visit fail", async ({ page }) => {
  await open(page, {
    attractions: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Places to visit have not been loaded yet" },
      }),
  });
  await search(page);
  await expect(message(page)).toContainText(
    "Places to visit: Places to visit have not been loaded yet",
  );
  await expect(transitCard(page)).toBeVisible();
  await expect(placesCard(page)).toHaveCount(0);
});

const businessesCard = (page: Page) =>
  page.getByRole("region", { name: "Shops and restaurants", exact: true });

test("counts shops and restaurants beside the middle address", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const card = businessesCard(page);
  await expect(card.locator(".headline")).toHaveText(
    "1,166 shops, restaurants and bars within 0.5 miles",
  );
  await expect(card).toContainText("The middle Seattle address has 30.");
  await expect(card).toContainText("a sample of 2,000");
  await expect(card.getByRole("row")).toHaveText([
    "KindNear hereMiddle Seattle address",
    "Restaurants9013",
    "Coffee, snacks and bakeries122",
    "Bars71",
    "Grocery and convenience stores13",
    "Other shops1,05610",
  ]);
  await expect(card).toContainText("not how busy they are");
  await expect(card.getByRole("link", { name: "Seattle Business License" })).toHaveAttribute(
    "href",
    "https://example.org/seattle business license",
  );
  await expect(card).toContainText("Updated by the city Dec 22, 2026");
});

test("shows shops and restaurants before there is anything to compare with", async ({
  page,
}) => {
  await open(page, {
    businesses: (route) =>
      route.fulfill({
        json: {
          ...BUSINESSES,
          nearby: 1,
          kinds: { restaurants: 0, coffee_and_bakeries: 0, bars: 0, groceries: 0, shops: 1 },
          citywide: null,
        },
      }),
  });
  await search(page);
  await openTopics(page);
  const card = businessesCard(page);
  await expect(card.locator(".headline")).toHaveText(
    "1 shop, restaurant or bar within 0.5 miles",
  );
  await expect(card.getByRole("row", { name: "Bars" }).getByRole("cell")).toHaveText([
    "0",
    "No data",
  ]);
  await expect(card).not.toContainText("middle Seattle address has");
});

test("shows the other layers and says why when shops and restaurants fail", async ({
  page,
}) => {
  await open(page, {
    businesses: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Shops and restaurants have not been loaded yet" },
      }),
  });
  await search(page);
  await expect(message(page)).toContainText(
    "Shops and restaurants: Shops and restaurants have not been loaded yet",
  );
  await expect(placesCard(page)).toBeVisible();
  await expect(businessesCard(page)).toHaveCount(0);
});

test("names the routes on a line, by how often they run near the address", async ({ page }) => {
  await open(page);
  await search(page);
  const popup = page.locator(".maplibregl-popup");
  await onMap(page, "Transit").check();
  await clickAt(page, 0.4);
  // The card decides what is frequent here, not the route as a whole.
  await expect(popup).toContainText("Frequent near this address: D Line.");
  await expect(popup).toContainText("Less often: R2, R10.");
  await expect(popup).not.toContainText("Elsewhere");
  await expect(page.getByText("Lines are the routes you can board")).toBeVisible();

  await popup.getByRole("button", { name: "Close popup" }).click();
  await onMap(page, "Street requests").check();
  await expect(page.getByText("Lines are the routes you can board")).toHaveCount(0);
  const box = (await mapOf(page).boundingBox())!;
  await page.waitForTimeout(500);
  await page.mouse.click(
    box.x + box.width / 2,
    box.y + box.height / 2 - (0.4 * (box.height / 2 - 16)) / 0.5,
  );
  await page.waitForTimeout(500);
  await expect(popup).toHaveCount(0);
});

test("a line at the spot of a dot answers the click when transit is chosen", async ({ page }) => {
  const latitude = PINE.latitude + milesNorth(0.4);
  const square = {
    south: latitude - 0.0005,
    north: latitude + 0.0005,
    west: PINE.longitude - 0.00075,
    east: PINE.longitude + 0.00075,
    requests: 7,
    by_topic: { potholes: 7 },
  };
  await open(page, { streets: { squares: [square] } });
  await search(page);
  await onMap(page, "Transit").check();
  await expect(async () => {
    await clickAt(page, 0.4);
    await expect(page.locator(".maplibregl-popup")).toHaveText(/Transit routes here/, {
      timeout: 500,
    });
  }).toPass({ timeout: 15_000 });
  await expect(page.locator(".maplibregl-popup")).toHaveCount(1);
});

/** The color of the map this many miles from the address, as "red,green,blue". */
async function colorAt(page: Page, milesNorth: number, milesEast: number) {
  const box = (await mapOf(page).boundingBox())!;
  const pixelsPerMile = (box.height / 2 - 16) / 0.5;
  const shot = await page.screenshot({
    clip: {
      x: Math.round(box.x + box.width / 2 + milesEast * pixelsPerMile),
      // A line is only a few pixels wide, so look for the darkest one across it.
      y: Math.round(box.y + box.height / 2 - milesNorth * pixelsPerMile) - 4,
      width: 1,
      height: 9,
    },
  });
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const draw = canvas.getContext("2d")!;
    draw.drawImage(image, 0, 0);
    const { data } = draw.getImageData(0, 0, image.width, image.height);
    const pixels = Array.from({ length: data.length / 4 }, (_, i) => [
      ...data.slice(i * 4, i * 4 + 3),
    ]);
    const light = (pixel: number[]) => pixel.reduce((sum, value) => sum + value, 0);
    return pixels.sort((a, b) => light(a) - light(b))[0].join(",");
  }, shot.toString("base64"));
}

const DARKENED = "18,48,58";

test("darkens the routes of a selected line or stop until its popup closes", async ({ page }) => {
  await open(page, {
    streets: { squares: [] },
    parks: (route) => route.fulfill({ json: { ...PARKS, parks: [] } }),
    lines: (route) =>
      route.fulfill({ json: { routes: [line("D Line", 0.4), line("R5", 0.1)] } }),
  });
  await search(page);
  await onMap(page, "Transit").check();
  const popup = page.locator(".maplibregl-popup");
  const close = popup.getByRole("button", { name: "Close popup" });
  // Beside the popup, on each line.
  const dLine = () => colorAt(page, 0.4, 0.25);
  const other = () => colorAt(page, 0.1, 0.25);

  await clickAt(page, 0.4);
  await expect(popup).toContainText("D Line");
  await expect.poll(dLine).toBe(DARKENED);
  expect(await other()).not.toBe(DARKENED);
  await close.click();
  await expect.poll(dLine).not.toBe(DARKENED);

  // The stop is on the D Line and the R1, and far from both lines drawn here.
  await clickAt(page, -0.3);
  await expect(popup).toContainText("Test Ave & Pine St");
  await expect.poll(dLine).toBe(DARKENED);
  expect(await other()).not.toBe(DARKENED);
  await close.click();
  await expect.poll(dLine).not.toBe(DARKENED);
});

test("only the chosen topic answers a click, and a stop comes before its line", async ({ page }) => {
  const latitude = PINE.latitude + milesNorth(0.2);
  const permits = [{ ...NORTH, latitude }];
  const stops = [{ ...TRANSIT.stops[0], latitude }];
  const { longitude } = PINE;
  const places = [place("libraries", "Test Library", { latitude, longitude })];
  await open(page, {
    report: { permits },
    streets: { squares: [] },
    transit: (route) => route.fulfill({ json: { ...TRANSIT, stops } }),
    lines: (route) => route.fulfill({ json: { routes: [line("D Line", 0.2)] } }),
    attractions: (route) => route.fulfill({ json: { ...ATTRACTIONS, places } }),
  });
  await search(page);
  const popup = page.locator(".maplibregl-popup");
  for (const [text, layer] of [
    ["Test Library", "Places"],
    ["Addition or alteration", "Permits"],
    ["Test Ave & Pine St", "Transit"],
    ["Fire Station 18", "Fire and medical"],
  ]) {
    await onMap(page, layer).check();
    await expect(async () => {
      await clickAt(page, 0.2);
      await expect(popup).toContainText(text, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await expect(popup).toHaveCount(1);
    await popup.getByRole("button", { name: "Close popup" }).click();
  }
});

test("a place at the spot of a fire station or a line answers when places are chosen", async ({ page }) => {
  const at = (name: string, north: number) =>
    place("libraries", name, {
      latitude: PINE.latitude + milesNorth(north),
      longitude: PINE.longitude,
    });
  // The first is on the test fire station, and the second on the test lines.
  const places = [at("Station Library", 0.2), at("Line Library", 0.4)];
  await open(page, {
    streets: { squares: [] },
    attractions: (route) => route.fulfill({ json: { ...ATTRACTIONS, places } }),
  });
  await search(page);
  await onMap(page, "Places").check();
  const popup = page.locator(".maplibregl-popup");
  for (const [north, name] of [
    [0.2, "Station Library"],
    [0.4, "Line Library"],
  ] as const) {
    await expect(async () => {
      await clickAt(page, north);
      await expect(popup).toContainText(name, { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(popup).toHaveCount(1);
    await popup.getByRole("button", { name: "Close popup" }).click();
  }
});

test("adds less frequent buses to the city map on zooming in", async ({ page }) => {
  const { latitude, longitude } = HOODS.neighborhoods.find(({ name }) => name === "Broadway")!.label;
  const across = (offset: number) => ({
    type: "MultiLineString",
    coordinates: [
      [
        [longitude - 0.2, latitude + offset],
        [longitude + 0.2, latitude + offset],
      ],
    ],
  });
  await open(page, {
    lines: (route) =>
      route.fulfill({
        json: {
          routes: [
            line("Often", 0, { frequent: true, line: across(0) }),
            line("Seldom", 0, { line: across(0) }),
          ],
        },
      }),
  });
  await tab(page, "Transit").click();
  const tip = page.locator(".maplibregl-popup.tip");
  /** The lines start 20 pixels below the middle of the map, twice as far once zoomed in. */
  const point = async (below: number) => {
    const box = (await cityMap(page).boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + below);
  };
  await expect(async () => {
    await point(20);
    await expect(tip).toContainText(/Routes here: Often$/, { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await cityMap(page).getByRole("button", { name: "Zoom in" }).click();
  await expect(async () => {
    await point(40);
    await expect(tip).toContainText("Routes here: Often, Seldom", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
});

test("a line or a fire station at the spot of a park answers for its own topic", async ({ page }) => {
  const park = { ...parkAt("Big Park", 0, []), outline: box(-122.35, 47.58, -122.31, 47.62) };
  await open(page, {
    streets: { squares: [] },
    parks: (route) => route.fulfill({ json: { ...PARKS, parks: [park] } }),
  });
  await search(page);
  const popup = page.locator(".maplibregl-popup");
  await onMap(page, "Transit").check();
  await clickAt(page, 0.4);
  await expect(popup).toHaveCount(1);
  await expect(popup).toContainText("Transit routes here");
  await popup.getByRole("button", { name: "Close popup" }).click();
  await onMap(page, "Fire and medical").check();
  await clickAt(page, 0.2);
  await expect(popup).toHaveCount(1);
  await expect(popup).toContainText("Fire Station 18");
});

test("a fire station on top of a square of calls answers the click", async ({ page }) => {
  await open(page, { fire: { map: CALL_MAP } });
  await search(page);
  await onMap(page, "Fire and medical").check();
  const popup = page.locator(".maplibregl-popup");
  // The stations can be drawn a moment after the squares.
  await expect(async () => {
    await clickAt(page, 0.2);
    await expect(popup).toContainText("Fire Station 18", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(popup).toHaveCount(1);
});

test("shows a fire station with its address and the age of the list", async ({ page }) => {
  await open(page);
  await search(page);
  await onMap(page, "Fire and medical").check();
  await clickAt(page, 0.2);
  await expect(page.locator(".maplibregl-popup")).toContainText("Fire Station 18");
  await expect(page.locator(".maplibregl-popup")).toContainText("1521 NW MARKET ST");
  await expect(page.locator(".maplibregl-popup")).toContainText("City list last updated Nov 29, 2023");
  await expect(page.locator(".address-page > footer")).toContainText("Updated by the city Nov 29, 2023");
});

test("leaves out lines and stations that fail, and keeps the rest", async ({ page }) => {
  const fail = (route: Route) =>
    route.fulfill({ status: 503, json: { detail: "Not loaded yet" } });
  await open(page, { lines: fail, stations: fail });
  await tab(page, "Transit").click();
  await expect(page.locator(".legend-box")).toContainText("Route lines: Not loaded yet");
  await tab(page, "Fire and medical").click();
  await expect(page.locator(".legend-box")).toContainText("Fire stations: Not loaded yet");
  await search(page);
  await onMap(page, "Transit").check();
  await expect(page.getByText("Lines are the routes you can board")).toHaveCount(0);
  await clickAt(page, -0.3);
  await expect(page.locator(".maplibregl-popup")).toContainText("Test Ave & Pine St");
  // There is no map of calls here either, so nothing to choose.
  await expect(onMap(page, "Fire and medical")).toHaveCount(0);
});

test("adds routes and stations to the city map only beside their own figures", async ({
  page,
}) => {
  // Broadway is in the middle of the neighborhoods, so everything here runs through it.
  const { latitude, longitude } = HOODS.neighborhoods.find(({ name }) => name === "Broadway")!.label;
  const across = {
    type: "MultiLineString",
    coordinates: [
      [
        [longitude - 0.01, latitude],
        [longitude + 0.01, latitude],
      ],
    ],
  };
  await open(page, {
    lines: (route) =>
      route.fulfill({ json: { routes: [line("44", 0, { frequent: true, line: across })] } }),
    stations: (route) =>
      route.fulfill({
        json: { ...STATIONS, stations: [{ ...STATIONS.stations[0], latitude, longitude }] },
      }),
  });
  const legend = page.locator(".legend-box");
  const tip = page.locator(".maplibregl-popup.tip");
  const point = async () => {
    const box = (await cityMap(page).boundingBox())!;
    // Moving is what makes the map look again.
    await page.mouse.move(box.x + 5, box.y + box.height / 2);
    // The middle of what the controls over the map leave free.
    const left = box.width > 800 ? 200 : 32;
    await page.mouse.move(
      box.x + (left + box.width - 32) / 2,
      box.y + (72 + box.height - 32) / 2,
    );
  };
  await expect(async () => {
    await point();
    await expect(tip).toContainText("Broadway", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(tip).not.toContainText(/Routes here|Fire Station/);

  await tab(page, "Transit").click();
  await expect(legend).toContainText("Frequent bus");
  await expect(async () => {
    await point();
    await expect(tip).toContainText("Routes here: 44", { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await tab(page, "Fire and medical").click();
  await expect(legend).toContainText("Small houses mark fire stations");
  await expect(async () => {
    await point();
    await expect(tip).toContainText("Fire Station 18", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(tip).not.toContainText("Routes here");
});

const NOT_LOADED = "Transit schedules have not been loaded yet";

test("shows permits and says why when transit fails", async ({ page }) => {
  await open(page, {
    transit: (route) => route.fulfill({ status: 503, json: { detail: NOT_LOADED } }),
  });
  await search(page);
  await expect(message(page)).toHaveText(
    `Showing results near 1 PINE ST. Transit: ${NOT_LOADED}`,
  );
  await expect(transitCard(page)).toHaveCount(0);
  // Its stops and routes both need the schedules, so there is nothing to choose.
  await expect(onMap(page, "Permits")).toBeVisible();
  await expect(onMap(page, "Transit")).toHaveCount(0);
  await expect(card(page)).toContainText("12 building permits");
});

test("shows transit and its stops when permits fail", async ({ page }) => {
  await open(page, {
    permits: (route) => route.fulfill({ status: 503, json: { detail: "Unavailable" } }),
  });
  await search(page);
  await expect(message(page)).toHaveText(
    "Showing results near 1 PINE ST. Building permits: Unavailable",
  );
  await expect(card(page)).toHaveCount(0);
  await expect(transitCard(page)).toContainText("1,630 scheduled trips");
  await expect(onMap(page, "Permits")).toHaveCount(0);
  await onMap(page, "Transit").check();
  await clickAt(page, -0.3);
  await expect(page.locator(".maplibregl-popup")).toContainText("Test Ave & Pine St");
});

test("warns when transit schedules have ended or the latest update failed", async ({
  page,
}) => {
  await open(page, {
    transit: (route) =>
      route.fulfill({
        json: {
          ...TRANSIT,
          schedule_ended: true,
          source: { ...TRANSIT.source, last_attempt_failed: true },
        },
      }),
  });
  await search(page);
  await expect(transitCard(page)).toContainText("These schedules have ended");
  await expect(transitCard(page)).toContainText("latest update failed");
});

test("never shows one address's transit beside another", async ({ page }) => {
  await open(page, {
    address: (route) =>
      route.fulfill({ json: { matches: [PINE, { ...N_PINE, latitude: 47.65 }] } }),
    transit: (route) =>
      route.request().url().includes("latitude=47.65")
        ? new Promise(() => {})
        : route.fulfill({ json: TRANSIT }),
  });
  await search(page);
  await page.getByRole("button", { name: PINE.address }).click();
  await expect(transitCard(page)).toBeVisible();
  await page.getByRole("button", { name: N_PINE.address }).click();
  await expect(transitCard(page)).toHaveCount(0);
  await expect(message(page)).toHaveText("Loading…");
});

test("keeps the chosen topic when the period changes, and closes the popup of another", async ({
  page,
}) => {
  await open(page, { report: { permits: [NORTH] } });
  await search(page);
  await expect(mapOf(page).locator("canvas")).toBeVisible();
  await onMap(page, "Permits").check();
  await clickNorth(page);
  await onMap(page, "Parks").check();
  await expect(page.locator(".maplibregl-popup")).toHaveCount(0);
  await page.getByLabel("1 year").check();
  await expect(card(page)).toBeVisible();
  await expect(onMap(page, "Permits")).not.toBeChecked();
  await expect(onMap(page, "Parks")).toBeChecked();
});

test("draws each year's count to scale, with the past average", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const years = card(page).getByRole("group", { name: "Nearby permits, by year" });
  await expect(card(page)).toContainText("90 days ending Dec 20 of each year");
  await expect(years.getByRole("listitem")).toHaveText(["202612", "20257", "20248"]);
  await expect(years).toContainText("2024–2025 average: 7.5");
  // Each bar's length, as a share of the longest: 12, 7 and 8 out of 12.
  const widths = await years
    .locator(".bar")
    .evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().width));
  expect(widths[1] / widths[0]).toBeCloseTo(7 / 12, 2);
  expect(widths[2] / widths[0]).toBeCloseTo(8 / 12, 2);
});

test("shows every bar in high contrast mode", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page);
  await search(page);
  await openTopics(page);
  const years = card(page).getByRole("group", { name: "Nearby permits, by year" });
  await expect(years.getByRole("listitem")).toHaveCount(3);
  // The browser swaps other colors for the page's own, which hides the bar.
  const colors = await years.locator(".bar").evaluateAll((bars) => {
    const text = document.createElement("span");
    text.style.color = "CanvasText";
    document.body.append(text);
    return [text, ...bars].map((element, i) =>
      i === 0
        ? getComputedStyle(element).color
        : getComputedStyle(element).backgroundColor,
    );
  });
  expect(new Set(colors).size).toBe(1);
});

test("reads out any month by keyboard or pointer", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  await expect(card(page)).toContainText("January 2026: 5 nearby, 1,200 citywide");
  const slider = card(page).getByLabel("Pick a month");
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(card(page)).toContainText("December 2025: 0 nearby, 380 citywide");
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    "December 2025: 0 nearby, 380 citywide",
  );
  await card(page).locator(".plot").first().hover({ position: { x: 1, y: 40 } });
  await expect(card(page)).toContainText("November 2025: 2 nearby, 400 citywide");
  await expect(card(page).getByText("as a table")).toHaveCount(0);
});

test("reads out every month and hour with only the keyboard", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  await expect(card(page)).toContainText("January 2026: 5 nearby, 1,200 citywide");
  const months = card(page).getByRole("slider", { name: "Pick a month of permits" });
  // The slider is hidden, so the charts show the focus.
  const size = await months.boundingBox();
  expect(size!.width).toBeLessThanOrEqual(1);
  const charts = card(page).locator(".picker");
  await expect(charts).toHaveCSS("outline-style", "none");
  for (let i = 0; i < 80; i++) {
    if (await months.evaluate((slider) => slider === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(months).toBeFocused();
  await expect(charts).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Home");
  for (const readout of [
    "November 2025: 2 nearby, 400 citywide",
    "December 2025: 0 nearby, 380 citywide",
    "January 2026: 5 nearby, 1,200 citywide",
  ]) {
    await expect(card(page).locator(".readout")).toHaveText(readout);
    await expect(months).toHaveAttribute("aria-valuetext", readout);
    await page.keyboard.press("ArrowRight");
  }

  const transit = transitCard(page);
  const hours = transit.getByRole("slider", { name: "Pick an hour of transit trips" });
  await hours.focus();
  await page.keyboard.press("Home");
  for (const { weekday, weekend } of TRANSIT.hours) {
    const figures = `: ${weekday.toLocaleString("en-US")} on a weekday, ${weekend.toLocaleString("en-US")} on a weekend day`;
    await expect(transit.locator(".readout")).toContainText(figures);
    await expect(hours).toHaveAttribute("aria-valuetext", new RegExp(`${figures}$`));
    await page.keyboard.press("ArrowRight");
  }
});

test("draws the monthly line to scale", async ({ page }) => {
  await open(page);
  await search(page);
  // Nearby runs from 0 to 5 and citywide from 0 to 2,000. 100 is the bottom.
  const lines = card(page).locator("polyline");
  await expect(lines.nth(0)).toHaveAttribute("points", "0,60 50,100 100,0");
  await expect(lines.nth(1)).toHaveAttribute("points", "0,80 50,81 100,40");
});

test("leaves out charts that have no history to draw", async ({ page }) => {
  await open(page, {
    report: {
      nearby: { ...REPORT.nearby, past: [], past_average: null },
      months: [],
    },
  });
  await search(page);
  await expect(card(page)).toContainText("12 building permits");
  await expect(card(page).getByText("past years")).toHaveCount(0);
  await expect(card(page).getByText("Month by month")).toHaveCount(0);
});

test("offers 60 days", async ({ page }) => {
  const asked = await open(page);
  await tab(page, "Street requests").click();
  await page.getByLabel("60 days").check();
  await search(page);
  await expect.poll(() => asked.map((a) => a.days)).toEqual(["60"]);
});

test("charts street requests by year and by month", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const years = streetCard(page).getByRole("group", {
    name: "Nearby street requests, by year",
  });
  await expect(years.getByRole("listitem")).toHaveText([
    "20262,080",
    "20251,500",
    "20241,601",
  ]);
  await expect(years).toContainText("2024–2025 average: 1,550");
  await expect(streetCard(page)).toContainText(
    "November 2026: 650 nearby, 11,000 citywide",
  );
  await expect(streetCard(page)).toContainText(
    "Full months from October 2026 to November 2026",
  );
});

test("explains the dots only while they are on the map", async ({ page }) => {
  const streets = {
    squares: [
      { south: 47.6, north: 47.601, west: -122.331, east: -122.3295, requests: 7, by_topic: { potholes: 7 } },
    ],
  };
  await open(page, { streets });
  await search(page);
  const note = page.getByText("Dots mark the blocks with the most street requests");
  await expect(note).toContainText("Only requests inside the circle count.");
  await expect(note).toBeVisible();
  await onMap(page, "Parks").check();
  await expect(note).toHaveCount(0);
});

test("does not explain the dots when the map fails", async ({ page }) => {
  const streets = {
    squares: [
      { south: 47.6, north: 47.601, west: -122.331, east: -122.3295, requests: 7, by_topic: { potholes: 7 } },
    ],
  };
  await open(page, { streets, map: (route) => route.abort() });
  await search(page);
  await expect(page.getByText("The map could not be loaded")).toBeVisible();
  await expect(page.getByText("Dots mark the blocks with the most street requests")).toHaveCount(0);
});

test("draws transit trips beside the middle address, all on one scale", async ({
  page,
}) => {
  await open(page);
  await search(page);
  await openTopics(page);
  await expect(transitCard(page)).toContainText("Trips compared with the city");
  const bars = async (name: string) => {
    const group = transitCard(page).getByRole("group", { name });
    const widths = await group
      .locator(".bar")
      .evaluateAll((all) => all.map((bar) => bar.getBoundingClientRect().width));
    return { text: await group.getByRole("listitem").allTextContents(), widths };
  };
  const weekday = await bars("Weekday trips, here");
  const evening = await bars("Weekday after 7 PM trips");
  const weekend = await bars("Weekend day trips, here");
  expect(weekday.text).toEqual(["Here1,630", "City535"]);
  expect(evening.text).toEqual(["Here161", "City129"]);
  expect(weekend.text).toEqual(["Here443.5", "City420.5"]);
  // The longest bar stands for 1,630 trips.
  const longest = weekday.widths[0];
  expect(weekday.widths[1] / longest).toBeCloseTo(535 / 1630, 2);
  expect(evening.widths[0] / longest).toBeCloseTo(161 / 1630, 2);
  expect(weekend.widths[1] / longest).toBeCloseTo(420.5 / 1630, 2);
});

test("draws transit trips by hour, and reads out any hour", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const transit = transitCard(page);
  await expect(transit).toContainText(
    "5 PM to 6 PM: 600 on a weekday, 443.5 on a weekend day",
  );
  // Both charts run from 0 to 1,000. 8 AM is the 5th column and 5 PM the 14th.
  const heights = (name: string) =>
    transit
      .getByRole("group", { name })
      .locator(".columns span")
      .evaluateAll((all) => all.map((column) => (column as HTMLElement).style.height));
  const weekday = await heights("Weekday trips by hour");
  expect(weekday).toHaveLength(24);
  expect([weekday[4], weekday[13], weekday[21]]).toEqual(["100%", "60%", "3%"]);
  expect((await heights("Weekend day trips by hour"))[13]).toBe("44.35%");

  await transit.getByLabel("Pick an hour").focus();
  await page.keyboard.press("End");
  await expect(transit).toContainText("3 AM to 4 AM: 0 on a weekday");
  await transit.locator(".columns").first().hover({ position: { x: 1, y: 40 } });
  await expect(transit).toContainText("4 AM to 5 AM: 0 on a weekday");
  await transit.getByLabel("Pick an hour").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect(transit).toContainText("8 AM to 9 AM: 1,000 on a weekday, 0 on a weekend day");
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowRight");
  await expect(transit).toContainText("11 PM to midnight:");
  await expect(transit.getByText("as a table")).toHaveCount(0);
});

for (const { busiest, top, height } of [
  { busiest: 240, top: "250", height: "96%" },
  // Never 2.5, so the scale stays in whole trips.
  { busiest: 2, top: "2", height: "100%" },
  { busiest: 2.5, top: "5", height: "50%" },
]) {
  test(`tops the chart at ${top} when the busiest weekend hour has ${busiest}`, async ({ page }) => {
    const hours = TRANSIT.hours.map(({ hour }) => ({
      hour,
      weekday: 0,
      weekend: hour === 8 ? busiest : 0,
    }));
    await open(page, {
      transit: (route) => route.fulfill({ json: { ...TRANSIT, hours } }),
    });
    await search(page);
    await openTopics(page);
    const chart = transitCard(page).getByRole("group", { name: "Weekend day trips by hour" });
    await expect(chart.locator(".tick").first()).toHaveText(top);
    expect(
      await chart
        .locator(".columns span")
        .nth(4)
        .evaluate((column) => (column as HTMLElement).style.height),
    ).toBe(height);
  });
}

test("leaves out the transit charts where there is no service", async ({ page }) => {
  const none = { weekday: 0, weekday_evening: 0, weekend: 0, frequent_routes: 0 };
  await open(page, {
    transit: (r) => r.fulfill({ json: { ...TRANSIT, nearby: none, routes: [], stops: [] } }),
  });
  await search(page);
  await expect(transitCard(page)).toContainText("0 scheduled trips");
  await expect(transitCard(page).getByText("Trips by hour")).toHaveCount(0);
});

test("shows the chosen topic of the map in high contrast mode", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page);
  await search(page);
  await onMap(page, "Parks").check();
  const colors = await page
    .locator(".pills label")
    .evaluateAll((pills) =>
      pills.map((pill) => [pill.textContent, getComputedStyle(pill).backgroundColor]),
    );
  const chosen = colors.find(([name]) => name === "Parks")![1];
  expect(colors.filter(([, color]) => color === chosen)).toHaveLength(1);
});

test("shows every hour in high contrast mode", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page);
  await search(page);
  const colors = await transitCard(page)
    .locator(".columns")
    .first()
    .evaluate((plot) =>
      [plot.closest(".card")!, ...plot.children].map(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    );
  const [background, ...columns] = colors;
  expect(columns).not.toContain(background);
  // The picked hour stands out from the others.
  expect(new Set(columns).size).toBe(2);
});

test("maps fire and medical calls as ranges, in place of the dots", async ({
  page,
}) => {
  const streets = {
    squares: [
      { south: 47.6, north: 47.601, west: -122.331, east: -122.3295, requests: 7, by_topic: { potholes: 7 } },
    ],
  };
  await open(page, { streets, fire: { map: CALL_MAP }, report: { permits: [] } });
  await search(page);
  const box = (name: string) => onMap(page, name);
  const key = page.getByRole("list", {
    name: "Fire and medical calls in each square",
  });
  await expect(mapOf(page).locator("canvas")).toBeVisible();
  await expect(box("Street requests")).toBeChecked();
  await expect(box("Fire and medical")).not.toBeChecked();
  await expect(key).toHaveCount(0);

  await box("Fire and medical").check();
  await expect(box("Street requests")).not.toBeChecked();
  await expect(key.getByRole("listitem")).toHaveText([
    "20 to 49",
    "50 to 99",
    "100 to 199",
    "200 to 499",
    "500 or more",
    "Not shown",
  ]);
  const note = page.getByText("Each square is about a quarter mile wide");
  await expect(note).toContainText("from December 2025 to November 2026");
  await expect(note).toContainText("not more danger");

  const popup = page.locator(".maplibregl-popup");
  await clickNorth(page);
  await expect(popup).toHaveText(/50 to 99 fire and medical calls in this square/);
  await popup.getByRole("button", { name: "Close popup" }).click();
  await clickAt(page, -0.2);
  await expect(popup).toHaveText(/Calls not shown for this square/);

  await box("Street requests").check();
  await expect(box("Fire and medical")).not.toBeChecked();
  await expect(key).toHaveCount(0);
  await expect(popup).toHaveCount(0);
});

test("keeps the visitor's own view of the map when the page changes size", async ({
  page,
}) => {
  await open(page);
  await search(page);
  // How far the address's pin is from the middle of the map.
  const offset = async () => {
    const map = (await mapOf(page).boundingBox())!;
    const pin = (await mapOf(page).locator(".maplibregl-marker").boundingBox())!;
    return Math.round(pin.x + pin.width / 2) - Math.round(map.x + map.width / 2);
  };
  await mapOf(page).scrollIntoViewIfNeeded();
  await expect.poll(async () => Math.abs(await offset())).toBeLessThanOrEqual(1);

  // Zooming in to the right of the pin pushes it to the left.
  const box = (await mapOf(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await expect.poll(offset).toBeLessThan(-20);
  let moved = 0;
  await expect(async () => {
    const before = await offset();
    await page.waitForTimeout(300);
    moved = await offset();
    expect(moved).toBe(before);
  }).toPass();

  await page.setViewportSize({ width: 1000, height: 720 });
  await expect.poll(async () => (await mapOf(page).boundingBox())!.width).not.toBe(box.width);
  // Long enough for the map to redraw at its new size.
  await page.waitForTimeout(500);
  expect(Math.abs((await offset()) - moved)).toBeLessThanOrEqual(1);
});

test("offers the fire and medical map when the other layers fail", async ({ page }) => {
  const down = (route: Route) =>
    route.fulfill({ status: 503, json: { detail: "Database unavailable" } });
  await open(page, {
    permits: down,
    streetsRoute: down,
    transit: down,
    parks: down,
    attractions: down,
    businesses: down,
    homes: down,
    rents: down,
    forSale: down,
    fire: { map: CALL_MAP },
  });
  await search(page);
  await expect(onMap(page, "Fire and medical")).toBeChecked();
  await clickNorth(page);
  await expect(page.locator(".maplibregl-popup")).toContainText("50 to 99");
});

test("leaves the fire and medical map out when it has no 12 full months", async ({
  page,
}) => {
  await open(page);
  await search(page);
  await expect(mapOf(page)).toBeVisible();
  // Fire stations are still there.
  await onMap(page, "Fire and medical").check();
  await expect(page.getByText("Small houses mark fire stations.")).toBeVisible();
  await expect(page.getByText("Each square is about a quarter mile wide")).toHaveCount(0);
});

test("says what changed in each layer, and whether it is unusual", async ({ page }) => {
  const asked: string[] = [];
  await open(page, {
    changes: (route) => {
      asked.push(new URL(route.request().url()).search);
      return route.fulfill({ json: CHANGES });
    },
  });
  await search(page);
  const layers = whatChanged(page).getByRole("list").first().getByRole("listitem");
  await expect(layers).toHaveCount(3);
  for (const text of [
    "Unusual drop",
    "9 permits, 53% fewer than the 2024–2025 average of about 19",
    "A bigger drop than at 9 in 10 Seattle addresses, and the lowest in 3 years.",
    "Biggest difference: other, 1 against an average of about 5.4.",
    "Sep 23, 2026 to Dec 21, 2026",
  ])
    await expect(layers.nth(2)).toContainText(text);
  for (const text of [
    "Typical",
    "1,240 requests, 3% more than the 2024–2025 average of about 1,200",
    "Within the range for 8 in 10 Seattle addresses.",
    "Biggest difference: clogged storm drains, 72 against an average of about 9.5.",
  ])
    await expect(layers.nth(0)).toContainText(text);
  await expect(layers.nth(1)).toContainText("about the same as the 2024–2025 average");
  await expect(layers.nth(1)).toContainText("Biggest difference: everything else, 30");
  await whatChanged(page).getByText("See all four periods at once").click();
  await expect(whatChanged(page).getByRole("row")).toHaveText([
    "PeriodStreet requestsFire and medical callsBuilding permits",
    "30 days3% more Typicalabout the same Typical Too few to judge",
    "60 days3% more Typicalabout the same Typical100% more No citywide comparison",
    "90 days3% more Typicalabout the same Typical53% fewer Unusual drop",
    "1 year3% more Typicalabout the same Typical100% more Unusual rise",
  ]);
  for (const text of [
    "Transit is not here, because schedules have no past to compare with.",
    "Unusual does not mean good or bad.",
    "stop appearing after May 31, 2025",
    "Updated by the city Dec 21, 2026, 6:00 PM. Downloaded Dec 22, 2026, 4:18 PM.",
  ])
    await expect(whatChanged(page)).toContainText(text);
  await whatChanged(page).getByText("Where these figures come from").click();
  await expect(whatChanged(page).getByRole("link")).toHaveText([
    "Customer Service Requests",
    "Fire Calls",
    "Building Permits",
  ]);
  expect(asked).toEqual(["?latitude=47.6&longitude=-122.33"]);

  // The answer covers every period, so choosing one asks for nothing new.
  await page.getByLabel("30 days").check();
  await expect(layers.nth(2)).toContainText("1 permits, against a 2024–2025 average of about 4.5");
  await expect(layers.nth(2)).toContainText("The 2024–2025 average is under 10 permits");
  await expect(layers.nth(2)).not.toContainText("%");
  await page.getByLabel("60 days").check();
  await expect(layers.nth(2)).toContainText("We have no citywide range for this period");
  await page.getByLabel("1 year").check();
  await expect(layers.nth(2)).toContainText("and the highest in 3 years.");
  expect(asked).toHaveLength(1);
});

test("explains a typical count that is outside the city's range", async ({ page }) => {
  const texts: [number, string][] = [
    [0.6, "A bigger rise than at 9 in 10 Seattle addresses, but at least one past year was as high or higher."],
    [-0.5, "A bigger drop than at 9 in 10 Seattle addresses, but at least one past year was as low or lower."],
  ];
  let share = 0;
  await open(page, {
    changes: (route) =>
      route.fulfill({
        json: { ...CHANGES, layers: [layer("fire_calls", "Fire Calls", { change: share })] },
      }),
  });
  for (const [value, text] of texts) {
    share = value;
    await search(page);
    await expect(whatChanged(page)).toContainText(text);
  }
});

test("keeps the cards when what changed fails, and names layers not loaded", async ({
  page,
}) => {
  let broken = true;
  await open(page, {
    changes: (route) =>
      broken
        ? route.fulfill({ status: 503, json: { detail: "Database unavailable" } })
        : route.fulfill({
            json: {
              ...CHANGES,
              layers: CHANGES.layers.slice(-1),
              not_loaded: ["service_requests", "fire_calls"],
            },
          }),
  });
  await search(page);
  await expect(message(page).first()).toHaveText(
    "Showing results near 1 PINE ST. What changed: Database unavailable",
  );
  await expect(card(page)).toBeVisible();
  await expect(whatChanged(page)).toHaveCount(0);
  broken = false;
  await search(page);
  await expect(whatChanged(page)).toContainText(
    "Not loaded yet: street requests, fire and medical calls.",
  );
  await expect(whatChanged(page)).not.toContainText("medical call stop");
});

test("draws the change and the city's range to scale, also in high contrast mode", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page);
  await search(page);
  // From none at the start, through the usual count halfway, to double at the end.
  const line = whatChanged(page).locator(".strip .line").last();
  const place = async (selector: string) => {
    const whole = (await line.boundingBox())!;
    const part = (await line.locator(selector).boundingBox())!;
    return [part.x - whole.x, part.x + part.width - whole.x].map(
      (x) => (100 * x) / whole.width,
    );
  };
  const [bandStart, bandEnd] = await place(".band");
  expect(bandStart).toBeCloseTo(30, 0); // 40% fewer
  expect(bandEnd).toBeCloseTo(75, 0); // 50% more
  const [start, end] = await place(".here");
  expect((start + end) / 2).toBeCloseTo(50 - 52.63 / 2, 0);
  await expect(line.locator(".here")).toHaveCSS("forced-color-adjust", "none");
  await expect(line.locator(".band")).toHaveCSS("border-top-width", "1px");

  await page.getByLabel("1 year").check(); // 100% more
  const [from, to] = await place(".here");
  expect((from + to) / 2).toBeCloseTo(100, 0);
});

/** Five made-up addresses, told apart by their latitude. */
const PLACES = [
  { address: "1 PINE ST", latitude: 47.6, longitude: -122.33 },
  { address: "2 OAK ST", latitude: 47.65, longitude: -122.33 },
  { address: "3 ELM ST", latitude: 47.7, longitude: -122.33 },
  { address: "4 FIR ST", latitude: 47.61, longitude: -122.33 },
  { address: "5 ASH ST", latitude: 47.62, longitude: -122.33 },
];
const placeOf = (route: Route) =>
  PLACES.findIndex(
    ({ latitude }) =>
      String(latitude) === new URL(route.request().url()).searchParams.get("latitude"),
  );
const findPlace = (route: Route) => {
  const { address } = route.request().postDataJSON();
  const matches = PLACES.filter((p) => p.address === address.toUpperCase());
  return matches.length
    ? route.fulfill({ json: { matches } })
    : route.fulfill({ status: 404, json: { detail: "Address not found" } });
};
const comparison = (page: Page) =>
  page.getByRole("region", { name: "Compare places" });
const row = (page: Page, name: string) =>
  comparison(page).getByRole("region", { name, exact: true });

/** Compare the first few places, adding all but the first while comparing. */
async function compare(page: Page, count: number) {
  await search(page, PLACES[0].address);
  await page.getByRole("button", { name: "Add to comparison" }).click();
  await page.getByRole("link", { name: "Add another place" }).click();
  await expect(comparison(page)).toBeVisible();
  for (const { address } of PLACES.slice(1, count)) {
    await search(page, address);
    await expect(message(page)).toHaveText(`${address} is in the comparison.`);
  }
}

test("compares addresses side by side, using only the API's figures", async ({ page }) => {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  await open(page, {
    address: findPlace,
    changes: (route) =>
      route.fulfill({
        json: placeOf(route) === 0
          ? CHANGES
          : {
              ...CHANGES,
              layers: [
                layer("building_permits", "Building Permits", { count: 6, past: [3, 4], past_average: 3.5, change: null, verdict: "too_few" }),
                layer("service_requests", "Customer Service Requests", { count: 90, past_average: 60, change: 0.5, verdict: "unusual_rise" }),
                layer("fire_calls", "Fire Calls", { citywide: null, verdict: null }),
              ],
            },
      }),
    transit: (route) =>
      route.fulfill({
        json: placeOf(route) === 0
          ? TRANSIT
          : { ...TRANSIT, nearby: { weekday: 80, weekday_evening: 5, weekend: 40.5, frequent_routes: 0 } },
      }),
  });
  await compare(page, 2);

  const streets = row(page, "Street requests");
  await expect(streets.getByRole("listitem")).toHaveCount(2);
  await expect(streets.getByRole("listitem").nth(0)).toContainText(
    "A1 PINE ST3% more 1,240 requests, against a 2024–2025 average of about 1,200Typical",
  );
  await expect(streets.getByRole("listitem").nth(1)).toContainText(
    "B2 OAK ST50% more 90 requests, against a 2024–2025 average of about 60Unusual rise",
  );
  await expect(streets).toContainText("Sep 23, 2026 to Dec 21, 2026");
  await expect(streets).toContainText("don’t always mean worse streets");
  await expect(row(page, "Fire and medical activity")).toContainText("No citywide comparison");
  await expect(row(page, "Fire and medical activity")).toContainText("stop appearing after May 31, 2025");
  const permits = row(page, "Building permits").getByRole("listitem");
  await expect(permits.nth(0)).toContainText("53% fewer 9 permits, against a 2024–2025 average of about 19Unusual drop");
  await expect(permits.nth(1)).toContainText(
    "Too few to judge 6 permits, against a 2024–2025 average of about 3.5The 2024–2025 average is under 10 permits",
  );
  await expect(permits.nth(1).locator(".strip")).toHaveCount(0);
  const transit = row(page, "Transit");
  await expect(transit.getByRole("listitem").nth(0)).toContainText(
    "1,630 weekday trips, 443.5 per weekend day. Frequent routes: 3.",
  );
  await expect(transit.getByRole("listitem").nth(1)).toContainText(
    "80 weekday trips, 40.5 per weekend day. Frequent routes: 0.",
  );
  await expect(transit).toContainText(
    "The middle Seattle address has 535 weekday trips, 420.5 per weekend day and 2 frequent routes.",
  );
  await expect(transit).toContainText("Counted on Dec 28, 2026 (weekday)");
  await expect(comparison(page)).toContainText("no place gets an overall score");
  // One note for each source, though both places use them all.
  await expect(comparison(page).locator("footer").getByRole("link")).toHaveText([
    "Customer Service Requests",
    "Fire Calls",
    "Building Permits",
    "Transit agency schedules",
    "Park Boundaries",
    "Seattle Business License",
    "Checked",
    "Viewpoints",
    "Libraries",
    "Real Property Sales",
  ]);
  await expect(comparison(page)).toContainText("Transit data provided by Agency B.");

  // Every period is already here, so choosing one asks for nothing new.
  const asked = () => urls.filter((url) => url.includes("/v1/changes")).length;
  const before = asked();
  await page.getByLabel("1 year").check();
  await expect(permits.nth(0)).toContainText("Unusual rise");
  await expect(comparison(page).getByRole("heading", { name: "2 places, past year" })).toBeVisible();
  expect(asked()).toBe(before);

  // Typed addresses stay out of every URL, including the page's own.
  expect([...urls, page.url()].filter((url) => /pine|oak/i.test(url))).toEqual([]);
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/");
});

test("compares at most four addresses, once each, and drops one on request", async ({
  page,
}) => {
  await open(page, { address: findPlace });
  await compare(page, 4);
  const list = comparison(page).getByRole("list", { name: "Places to compare" });
  await expect(list.getByRole("listitem")).toHaveCount(4);

  await search(page, PLACES[4].address);
  await expect(message(page)).toHaveText(
    "You can compare up to 4 places. Remove one first.",
  );
  await expect(list.getByRole("listitem")).toHaveCount(4);

  await page.getByRole("button", { name: "Remove 2 OAK ST" }).click();
  await expect(message(page)).toHaveText("");
  await expect(comparison(page).getByRole("heading", { name: "3 places, last 90 days" })).toBeFocused();
  await expect(row(page, "Transit").getByRole("listitem")).toHaveText([/^A1 PINE/, /^B3 ELM/, /^C4 FIR/]);

  await search(page, PLACES[2].address);
  await expect(message(page)).toHaveText("3 ELM ST is in the comparison.");
  await expect(list.getByRole("listitem")).toHaveCount(3);

  // The single-address view is still there, and offers no fifth way in.
  await page.getByRole("button", { name: "Back to 1 PINE ST" }).click();
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to comparison" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: "Compare 3 places" })).toBeVisible();
});

test("adds an address and compares with only the keyboard", async ({ page }) => {
  await open(page, { address: findPlace });
  await search(page, PLACES[0].address);
  await page.getByRole("button", { name: "Add to comparison" }).focus();
  await page.keyboard.press("Enter");
  const heading = page.getByRole("heading", { name: "Compare places" });
  await expect(page.getByRole("link", { name: "Add another place" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeFocused();
  await expect(comparison(page)).toContainText("Add one more place");
  await page.getByLabel("Add a Seattle address").focus();
  await page.keyboard.type("2 Oak St");
  await page.keyboard.press("Enter");
  await expect(row(page, "Transit").getByRole("listitem")).toHaveCount(2);
  // Ready for the next address.
  await expect(page.getByLabel("Add a Seattle address")).toBeFocused();
  await expect(page.getByLabel("Add a Seattle address")).toHaveValue("");
});

test("asks which address to add when several match, or says it was not found", async ({
  page,
}) => {
  await open(page, {
    address: (route) =>
      route.request().postDataJSON().address === "2 Oak"
        ? route.fulfill({ json: { matches: PLACES.slice(1, 3) } })
        : findPlace(route),
  });
  await compare(page, 1);
  await search(page, "1 Nowhere St");
  await expect(message(page)).toHaveText("Address not found");
  await search(page, "2 Oak");
  await expect(message(page)).toContainText("More than one address matches");
  await page.getByRole("button", { name: "3 ELM ST" }).click();
  await expect(row(page, "Transit").getByRole("listitem")).toHaveText([/^A1 PINE/, /^B3 ELM/]);
  await expect(page.getByRole("list", { name: "Matching addresses" })).toHaveCount(0);
});

test("says which figures are missing or dated differently, and keeps the rest", async ({
  page,
}) => {
  const down = { status: 503, json: { detail: "Database unavailable" } };
  await open(page, {
    address: findPlace,
    changes: (route) =>
      [
        () => route.fulfill({ json: CHANGES }),
        () => route.fulfill(down),
        () =>
          route.fulfill({
            json: {
              ...CHANGES,
              layers: [
                layer("building_permits", "Building Permits", {
                  period: { first_day: "2026-09-24", last_day: "2026-12-22" },
                }),
              ],
              not_loaded: ["service_requests", "fire_calls"],
            },
          }),
      ][placeOf(route)](),
    transit: (route) =>
      placeOf(route) === 0 ? route.fulfill(down) : route.fulfill({ json: TRANSIT }),
  });
  await compare(page, 3);
  const permits = row(page, "Building permits").getByRole("listitem");
  await expect(permits.nth(0)).toContainText("Sep 23, 2026 to Dec 21, 2026");
  await expect(permits.nth(1)).toHaveText("B2 OAK STDatabase unavailable");
  await expect(permits.nth(2)).toContainText("Sep 24, 2026 to Dec 22, 2026");
  await expect(row(page, "Street requests").getByRole("listitem").nth(2)).toHaveText(
    "C3 ELM STNot loaded yet.",
  );
  await expect(row(page, "Transit").getByRole("listitem").nth(0)).toHaveText(
    "A1 PINE STDatabase unavailable",
  );
  await expect(row(page, "Transit").getByRole("listitem").nth(1)).toContainText("1,630");
});

test("puts four places in columns when there is room, and stacks them on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await open(page, { address: findPlace });
  await compare(page, 4);
  const cells = row(page, "Street requests").getByRole("listitem");
  await expect(cells.nth(3)).toContainText("1,240");
  const spots = () =>
    cells.evaluateAll((all) =>
      all.map((cell) => {
        const { x, y } = cell.getBoundingClientRect();
        return { x, y };
      }),
    );
  const wide = await spots();
  expect(new Set(wide.map(({ y }) => y)).size).toBe(1);
  expect(new Set(wide.map(({ x }) => x)).size).toBe(4);
  // Each address at the top sits over its own column.
  const tops = await comparison(page)
    .getByRole("list", { name: "Places to compare" })
    .getByRole("listitem")
    .evaluateAll((all) => all.map((item) => item.getBoundingClientRect().x));
  expect(tops).toEqual(wide.map(({ x }) => x));

  await page.setViewportSize({ width: 360, height: 800 });
  const narrow = await spots();
  expect(new Set(narrow.map(({ x }) => x)).size).toBe(1);
  expect(new Set(narrow.map(({ y }) => y)).size).toBe(4);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBe(0);
});

test("explains a typical count outside the city's range in a comparison", async ({ page }) => {
  await open(page, {
    address: findPlace,
    changes: (route) =>
      route.fulfill({
        json: {
          ...CHANGES,
          layers: [layer("fire_calls", "Fire Calls", { change: placeOf(route) ? 0.1 : 0.6 })],
        },
      }),
  });
  await compare(page, 2);
  const cells = row(page, "Fire and medical activity").getByRole("listitem");
  await expect(cells.nth(0)).toContainText("Typical");
  await expect(cells.nth(0)).toContainText(
    "A bigger rise than at 9 in 10 Seattle addresses, but at least one past year was as high or higher.",
  );
  await expect(cells.nth(1)).toContainText("Within the range for 8 in 10 Seattle addresses.");
});

test("loads an address's figures again when it is added again", async ({ page }) => {
  let broken = true;
  await open(page, {
    address: findPlace,
    transit: (route) =>
      broken && placeOf(route) === 1
        ? route.fulfill({ status: 503, json: { detail: "Database unavailable" } })
        : route.fulfill({ json: TRANSIT }),
  });
  await compare(page, 2);
  const cells = row(page, "Transit").getByRole("listitem");
  await expect(cells.nth(1)).toContainText("Database unavailable");
  broken = false;
  await search(page, PLACES[1].address);
  await expect(cells.nth(1)).toContainText("1,630");
  await expect(cells).toHaveCount(2);
});

test("moves the keyboard to the search box when the last address goes", async ({ page }) => {
  await open(page, { address: findPlace });
  await search(page, PLACES[0].address);
  await page.getByRole("button", { name: "Add to comparison" }).click();
  await page.getByRole("link", { name: "Add another place" }).click();
  await expect(comparison(page)).toBeVisible();
  await search(page, "1 Nowhere St");
  await expect(message(page)).toHaveText("Address not found");
  await page.getByRole("button", { name: "Remove 1 PINE ST" }).click();
  await expect(comparison(page).getByRole("listitem")).toHaveCount(0);
  await expect(page.getByLabel("Add a Seattle address")).toBeFocused();
});

const welcomeTitle = (page: Page) =>
  page.getByRole("heading", { name: "Get to know Seattle, one neighborhood at a time" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Figures" });
const cityMap = (page: Page) =>
  page.getByRole("region", { name: /^Map of Seattle neighborhoods/ });
const tab = (page: Page, name: string) =>
  page.getByRole("group", { name: "Show on the map" }).getByRole("button", { name });
const topicCard = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });

test("starts from the whole city, with no address needed", async ({ page }) => {
  const asked = await open(page);
  await tab(page, "Street requests").click();
  await expect(cityMap(page)).toBeVisible();
  await expect(panel(page)).toContainText(
    "180 street requests citywide, 20% more than the 2024–2025 average of about 150.",
  );
  await expect(panel(page)).toContainText("Sep 23, 2026 to Dec 21, 2026");
  // Ballard is up 25%, Broadway down 35%, and Madison Park has only 4 in an average year.
  await expect(panel(page)).toContainText(
    "Of 3 neighborhoods, 1 is at least 10% above average and 1 is more than 10% below. 1 has too few to judge.",
  );
  await expect(panel(page).locator(".areas").getByRole("button")).toHaveText([
    "Ballard 25% more than average",
    "Broadway 35% fewer than average",
    "Madison Park Too few to judge",
  ]);
  await expect(panel(page).locator(".dots circle")).toHaveCount(2);

  await panel(page).getByLabel("Topic").selectOption("Graffiti");
  await expect(panel(page)).toContainText("60 street requests citywide");
  await expect(panel(page).locator(".areas").getByRole("button")).toHaveText([
    "Ballard 40% fewer than average",
    "Broadway 7% more than average",
    "Madison Park Too few to judge",
  ]);

  await tab(page, "Transit").click();
  await expect(panel(page).locator(".areas").getByRole("button").nth(1)).toHaveText(
    "Broadway 1,638 trips a weekday",
  );
  await expect(panel(page)).toContainText(
    "Counted on Dec 28, 2026, a typical weekday in schedules for",
  );
  await tab(page, "Permits").click();
  await expect(panel(page)).toContainText("Building permits: not loaded yet");
  expect(asked).toEqual([]);
});

test("opens a neighborhood from the list by keyboard, and closes it", async ({ page }) => {
  await open(page);
  await panel(page).locator(".areas").getByRole("button", { name: /^Ballard/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#ballard$/);
  await expect(panel(page).getByRole("heading", { name: "Ballard" })).toBeFocused();
  await expect(panel(page)).toContainText("Part of the Ballard area. 1.3 square miles.");
  await expect(panel(page).locator("h3.part")).toHaveText([
    "What stands out",
    "Wander next door",
    "Places like this one",
    "What is changing",
  ]);
  await expect(panel(page).locator(".area-card h3")).toHaveText([
    "Home prices $540,000 Median of 163 homes sold in a year",
    "Shops and restaurants 1,211 150 per square mile",
    "Parks 14 2.9% of its area is park",
    "Transit 630 Trips a weekday near a typical address here",
    "Places to visit 3 Museums and sights: 1. Viewpoints: 2",
    "Fire and medical activity 150 About the same as average",
    "Street requests 100 25% more than average",
    "Building permits Not loaded",
  ]);
  const streets = topicCard(page, "Street requests");
  await streets.getByRole("heading", { level: 3 }).getByRole("button").click();
  await expect(streets).toContainText("The 2024–2025 average is about 80. This period has 80 per square mile.");
  await expect(streets.getByRole("group").getByRole("listitem")).toHaveText([
    "2026100",
    "202580",
    "202480",
  ]);
  await streets.getByRole("button", { name: /^Graffiti/ }).click();
  await expect(streets.getByRole("button", { name: /^Graffiti/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".legend-box")).toContainText("Graffiti");

  await topicCard(page, "Transit").getByRole("button").click();
  await expect(topicCard(page, "Transit").getByRole("row").nth(1)).toHaveText(
    "Weekday trips630537",
  );
  await panel(page).getByRole("button", { name: "All of Seattle" }).click();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(
    "Transit across Seattle",
  );
  await page.goBack();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Ballard");
});

test("leaves room around a highlighted row, and rounds the count per square mile", async ({
  page,
}) => {
  await open(page, { path: "/#ballard" });
  await tab(page, "Fire and medical").click();
  const fire = topicCard(page, "Fire and medical activity");
  await expect(fire).toContainText("This period has 120 per square mile.");
  for (const row of [
    fire.getByRole("heading", { level: 3 }).getByRole("button"),
    fire.getByRole("button", { name: /^Medical/ }),
  ]) {
    await row.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(row).toBeFocused();
    // The highlight and the focus ring share the row's rounded edge.
    await expect(row).toHaveCSS("border-top-left-radius", "10px");
    await expect(row).toHaveCSS("outline-style", "solid");
    await expect(row).toHaveCSS("outline-width", "3px");
    const [outer, text] = [await row.boundingBox(), await row.locator("span").first().boundingBox()];
    expect(text!.x - outer!.x).toBeGreaterThan(8);
  }
  // Picked, the row is dark, so its ring has to be light.
  const picked = fire.getByRole("button", { name: /^Medical/ });
  await page.keyboard.press("Enter");
  await expect(picked).toHaveAttribute("aria-pressed", "true");
  await expect(picked).toBeFocused();
  await expect(picked).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  await expect(picked).toHaveCSS("background-color", "rgb(12, 74, 91)");
  await page.emulateMedia({ forcedColors: "active" });
  const [ring, text, fill] = await picked.evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.outlineColor, style.color, style.backgroundColor];
  });
  expect(ring).toBe(text);
  expect(ring).not.toBe(fill);
  await page.emulateMedia({ forcedColors: "none" });
  // Reaching past the text does not make the panel scroll sideways.
  expect(await panel(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test("says a small fire and medical total is hidden, and never calls it zero", async ({
  page,
}) => {
  await open(page, { path: "/#madison-park" });
  await tab(page, "Fire and medical").click();
  const fire = topicCard(page, "Fire and medical activity");
  // It may be hidden only to protect another total, so the page cannot say why.
  await expect(fire.getByRole("heading", { level: 3 })).toHaveText(
    "Fire and medical activity Hidden",
  );
  await expect(fire).not.toContainText("Too few");
  await expect(fire.getByRole("group").getByRole("listitem")).toHaveText([
    "2026Hidden",
    "2025Hidden",
    "202424",
  ]);
  await expect(fire.getByRole("button", { name: /^Medical/ })).toContainText("Hidden");
  await expect(fire).not.toContainText("per square mile");
  await expect(fire).not.toContainText("average is about");
  await panel(page).getByRole("button", { name: "All of Seattle" }).click();
  await expect(panel(page)).toContainText("1 has too few to judge, or is hidden.");
});

test("asks for the chosen period, and keeps the old dates until it arrives", async ({
  page,
}) => {
  const asked: string[] = [];
  let answer = () => {};
  await open(page, {
    hoodCounts: async (route) => {
      const days = new URL(route.request().url()).searchParams.get("days")!;
      asked.push(days);
      if (days === "30") await new Promise<void>((resolve) => (answer = resolve));
      const layers = HOOD_COUNTS.layers.map((l) => ({
        ...l,
        period: days === "30" ? { first_day: "2026-11-22", last_day: "2026-12-21" } : l.period,
      }));
      await route.fulfill({ json: { ...HOOD_COUNTS, layers } });
    },
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("Sep 23, 2026 to Dec 21, 2026");
  await page.getByLabel("30 days").check();
  await expect.poll(() => asked).toEqual(["90", "30"]);
  await expect(panel(page)).toContainText("Sep 23, 2026 to Dec 21, 2026");
  answer();
  await expect(panel(page)).toContainText("Nov 22, 2026 to Dec 21, 2026");
});

test("keeps a search made before the browser reports the last move", async ({ page }) => {
  // Opening a neighborhood changes the address bar, and the event for that can
  // come after the next search. Make it always come late.
  await page.addInitScript(() => {
    const add = window.addEventListener.bind(window) as (...args: unknown[]) => void;
    window.addEventListener = ((type: string, listener: (event: Event) => void, more: unknown) =>
      add(
        type,
        type === "hashchange" ? (event: Event) => setTimeout(() => listener(event), 300) : listener,
        more,
      )) as typeof window.addEventListener;
  });
  await open(page);
  await expect(panel(page)).toContainText("All neighborhoods");
  await search(page, "adams");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Ballard");
  await search(page, "Capitol Hill");
  // Past the late event.
  await page.waitForTimeout(600);
  await expect(
    page.getByRole("list", { name: "Matching neighborhoods" }).getByRole("button"),
  ).toHaveText(["Broadway", "Madison Park"]);
});

test("finds a neighborhood by any of its names without an address lookup", async ({
  page,
}) => {
  const lookups: string[] = [];
  await open(page, {
    address: (route) => {
      lookups.push(route.request().postData()!);
      return route.fulfill({ json: { matches: [PINE] } });
    },
  });
  await expect(panel(page)).toContainText("All neighborhoods");
  await search(page, "adams");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Ballard");
  await search(page, "Capitol Hill");
  const choices = page.getByRole("list", { name: "Matching neighborhoods" });
  await expect(choices.getByRole("button")).toHaveText(["Broadway", "Madison Park"]);
  await choices.getByRole("button", { name: "Broadway" }).click();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Broadway");
  await expect(choices).toHaveCount(0);
  // Choosing the one already open changes nothing else, but still moves there.
  await search(page, "Capitol Hill");
  await choices.getByRole("button", { name: "Broadway" }).click();
  await expect(panel(page).getByRole("heading", { level: 2 })).toBeFocused();
  expect(lookups).toEqual([]);
});

test("moves between the map and an address, which never enters the URL", async ({
  page,
}) => {
  await open(page, { path: "/#broadway" });
  await expect(panel(page).getByRole("heading", { name: "Broadway" })).toBeVisible();
  await search(page);
  await expect(streetCard(page)).toBeVisible();
  await expect(cityMap(page)).toHaveCount(0);
  // The address bar says that an address is open, but not which.
  await expect(page).toHaveURL(/\/#address$/);
  await expect(page.getByRole("heading", { name: PINE.address, exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Add to comparison" }).click();
  await page.getByRole("button", { name: "Back to Broadway" }).click();
  await expect(cityMap(page)).toBeVisible();
  await expect(panel(page).getByRole("heading", { name: "Broadway" })).toBeFocused();
  await page.getByRole("link", { name: "Compare 1 place" }).click();
  await expect(comparison(page).getByRole("list", { name: "Places to compare" })).toHaveText(
    /1 PINE ST/,
  );
  await page.getByRole("button", { name: "Back to Broadway" }).click();
  await expect(cityMap(page)).toBeVisible();

  // The browser's own buttons work too, although the URL never held the address.
  await page.goBack();
  await page.goBack();
  await page.goBack();
  await expect(streetCard(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: PINE.address, exact: true })).toBeFocused();
});

test("opens a neighborhood from the map, then shows its busiest blocks", async ({ page }) => {
  const asked: URLSearchParams[] = [];
  // As tall as the tallest real one, about, because the API limits the view.
  const neighborhoods = HOODS.neighborhoods.map((one, i) => ({
    ...one,
    outline: box(-122.4 + i * 0.05, 47.573, -122.35 + i * 0.05, 47.627),
  }));
  await open(page, {
    outlines: (route) => route.fulfill({ json: { ...HOODS, neighborhoods } }),
    blocks: (route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(query);
      const [south, west, north, east] = ["south", "west", "north", "east"].map((side) =>
        Number(query.get(side)),
      );
      // One square over the middle of the view, and one next door in Ballard.
      const [lat, lon] = [(south + north) / 2, (west + east) / 2];
      const square = { south: lat - 0.002, north: lat + 0.002, west: lon - 0.003, east: lon + 0.003 };
      const beside = { ...square, west: west - 0.007, east: west - 0.001 };
      return route.fulfill({
        json: {
          source: STREETS.source,
          period: STREETS.period,
          squares: [
            { ...beside, requests: 40, by_topic: { graffiti: 40 } },
            { ...square, requests: 9, by_topic: { graffiti: 7, dumping: 2 } },
          ],
        },
      });
    },
  });
  await tab(page, "Street requests").click();
  const legend = page.locator(".legend-box");
  await expect(legend).toContainText("against the 2024–2025 average");
  const heading = panel(page).getByRole("heading", { level: 2 });
  const middle = async () => {
    const box = (await cityMap(page).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  // The whole city keeps its colors, however far in the map is.
  await cityMap(page).getByRole("button", { name: "Zoom in" }).click();
  await page.waitForTimeout(700);
  expect(asked).toEqual([]);
  // Broadway is the middle one of three, all in a row.
  await expect(async () => {
    const { x, y } = await middle();
    await page.mouse.click(x, y);
    await expect(heading).toHaveText("Broadway", { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await expect(legend).toContainText("Street requests: busiest blocks");
  expect(asked).toHaveLength(1);
  // All of Broadway, whatever part of it is in view.
  expect(Object.fromEntries(asked[0])).toEqual({
    days: "90",
    south: "47.57300",
    west: "-122.35000",
    north: "47.62700",
    east: "-122.30000",
  });
  const [query] = asked;
  expect(Number(query.get("north")) - Number(query.get("south"))).toBeLessThanOrEqual(0.06);
  expect(Number(query.get("east")) - Number(query.get("west"))).toBeLessThanOrEqual(0.1);
  const popup = page.locator(".maplibregl-popup:not(.tip)");
  await expect(async () => {
    const { x, y } = await middle();
    // The map leaves more room for its controls on the left and at the top.
    const { width } = (await cityMap(page).boundingBox())!;
    await page.mouse.click(x + (width > 800 ? 84 : 0), y + 20);
    await expect(popup).toContainText("9 street requests around this block", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(heading).toHaveText("Broadway");

  // Other layers put their figure in the key.
  await tab(page, "Fire and medical").click();
  await expect(legend).toContainText("About the same as average");
  await expect(legend).not.toContainText("busiest blocks");
  expect(asked).toHaveLength(1);
  await expect(popup).toHaveCount(0);
  await panel(page).getByRole("button", { name: "All of Seattle" }).click();
  await expect(legend).toContainText("against the 2024–2025 average");

  // One topic can have no block that stands out.
  await tab(page, "Street requests").click();
  await panel(page).getByLabel("Topic").selectOption("Potholes");
  await panel(page).getByRole("button", { name: /^Broadway/ }).first().click();
  await expect(legend).toContainText("Potholes: busiest blocks");
  await expect(legend).toContainText("No block stands out in this period.");
});

test("says so when a neighborhood's blocks cannot be loaded", async ({ page }) => {
  await open(page, {
    path: "/#broadway",
    blocks: (route) => route.fulfill({ status: 503, json: { detail: "Database unavailable" } }),
  });
  await tab(page, "Street requests").click();
  await expect(page.locator(".legend-box")).toContainText(
    "Busiest blocks: Database unavailable",
  );
});

test("still finds addresses when the neighborhoods are not loaded", async ({ page }) => {
  await open(page, {
    outlines: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Neighborhoods have not been loaded yet" },
      }),
  });
  await expect(panel(page)).toContainText(
    "Neighborhoods have not been loaded yet. You can still search for an address.",
  );
  await search(page);
  await expect(streetCard(page)).toBeVisible();
});

test("keeps a neighborhood's other layers when one is not loaded", async ({ page }) => {
  await open(page, { path: "/#ballard" });
  await tab(page, "Permits").click();
  await expect(panel(page)).toContainText("Building permits: not loaded yet.");
  await expect(topicCard(page, "Street requests")).toContainText("100");
  await expect(topicCard(page, "Building permits")).toContainText("Not loaded");
});

test("shows which tab and topic are picked in high contrast mode", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page, { path: "/#ballard" });
  await tab(page, "Street requests").click();
  const graffiti = panel(page).getByRole("button", { name: /^Graffiti/ });
  await graffiti.click();
  const color = (button: Locator) =>
    button.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(await color(tab(page, "Street requests"))).not.toBe(await color(tab(page, "Transit")));
  await page.mouse.move(0, 0);
  expect(await color(graffiti)).not.toBe(
    await color(panel(page).getByRole("button", { name: /^Dumping/ })),
  );
});

test("lists the neighborhoods when the map cannot be drawn", async ({ page }) => {
  await open(page, { map: (route) => route.abort() });
  await expect(page.getByText("The map could not be loaded.")).toBeVisible();
  await panel(page).locator(".areas").getByRole("button", { name: /^Broadway/ }).click();
  await expect(topicCard(page, "Street requests")).toContainText("75");
});

test("fits a phone, where the panel can cover the map", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await open(page, { path: "/#ballard" });
  await expect(topicCard(page, "Street requests")).toContainText("100");
  const size = await page.evaluate(() => {
    const { scrollWidth, scrollHeight } = document.documentElement;
    return [scrollWidth, scrollHeight];
  });
  expect(size).toEqual([360, 700]);
  // The layers are wider than the screen, so the last one scrolls into view.
  await tab(page, "Permits").click();
  await expect(tab(page, "Permits")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(cityMap(page)).toBeHidden();
  await page.getByRole("button", { name: "Show the map" }).click();
  await expect(cityMap(page)).toBeVisible();
});

/** Open a neighborhood, then add the others while comparing. */
async function compareAreas(page: Page, ...names: string[]) {
  await panel(page).locator(".areas").getByRole("button", { name: names[0] }).click();
  await page.getByRole("button", { name: "Add to comparison" }).click();
  await page.getByRole("link", { name: "Add another place" }).click();
  await expect(comparison(page)).toBeVisible();
  for (const name of names.slice(1)) {
    await search(page, name);
    await expect(message(page)).toHaveText(`${name} is in the comparison.`);
  }
}

test("compares neighborhoods, using only the figures the map has", async ({ page }) => {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  await open(page);
  await compareAreas(page, "Ballard", "Madison Park");

  await expect(comparison(page).getByRole("heading", { level: 3 })).toHaveText([
    "Home prices",
    "Shops and restaurants",
    "Parks",
    "Transit",
    "Places to visit",
    "Fire and medical activity",
    "Street requests",
    "Building permits",
  ]);
  const streets = row(page, "Street requests");
  await expect(streets.getByRole("listitem").nth(0)).toContainText(
    "ABallard25% more 100 requests, against a 2024–2025 average of about 8080 per square mile",
  );
  await expect(streets.getByRole("listitem").nth(0).locator(".strip")).toHaveCount(1);
  await expect(streets.getByRole("listitem").nth(1)).toHaveText(
    "BMadison ParkToo few to judge 5 requests, against a 2024–2025 average of about 44 per square mile",
  );
  await expect(streets).toContainText("Sep 23, 2026 to Dec 21, 2026");
  const fire = row(page, "Fire and medical activity");
  await expect(fire.getByRole("listitem").nth(0)).toContainText("150 calls");
  await expect(fire.getByRole("listitem").nth(0)).toContainText("120 per square mile");
  await expect(fire.getByRole("listitem").nth(1)).toHaveText("BMadison ParkHidden");
  await expect(fire).toContainText("Small neighborhood totals are hidden");
  await expect(row(page, "Building permits").getByRole("listitem").nth(0)).toHaveText(
    "ABallardNot loaded yet.",
  );
  const transit = row(page, "Transit");
  await expect(transit.getByRole("listitem").nth(0)).toContainText(
    "630 weekday trips, 444 per weekend day. Frequent routes: 3.",
  );
  await expect(transit).toContainText("The middle Seattle address has 537 weekday trips");
  await expect(transit).toContainText("for a typical address there");

  // Nothing here was checked against the city's range, so nothing says it was.
  await expect(comparison(page)).toContainText("The counts per square mile allow for");
  await expect(comparison(page)).not.toContainText(/unusual|0\.5 miles|8 in 10/i);
  await expect(comparison(page).locator("footer").getByRole("link")).toHaveText([
    "Neighborhood lines",
    "Customer Service Requests",
    "Fire Calls",
    "Transit agency schedules",
    "Park Boundaries",
    "Seattle Business License",
    "Checked",
    "Viewpoints",
    "Libraries",
    "Real Property Sales",
  ]);
  expect(urls.filter((url) => /v1\/(changes|address|transit|parks|attractions|businesses)/.test(url))).toEqual([]);

  await page.getByRole("button", { name: "Back to Ballard" }).click();
  await expect(panel(page).getByRole("heading", { level: 2, name: "Ballard" })).toBeVisible();
  await expect(panel(page).getByRole("link", { name: "Compare 2 places" })).toBeVisible();
});

test("compares an address with a neighborhood, and says how they differ", async ({
  page,
}) => {
  await open(page, { address: findPlace });
  await compare(page, 1);
  await search(page, "Ballard");
  const streets = row(page, "Street requests").getByRole("listitem");
  await expect(streets.nth(0)).toContainText("A1 PINE ST3% more 1,240 requests");
  await expect(streets.nth(0)).toContainText("Typical");
  await expect(streets.nth(1)).toContainText("BBallard25% more 100 requests");
  // The legend's marks for the rest of the city are only on the address, and
  // nothing on the neighborhood's scale looks like them.
  const line = (index: number) => streets.nth(index).locator(".strip .line");
  await expect(line(0).locator(".band, .middle")).toHaveCount(2);
  await expect(line(1).locator("span")).toHaveCount(1);
  await expect(line(1).locator("[data-colored]")).toHaveCount(0);
  for (const text of [
    "Places differ in size, so compare the changes, not the counts.",
    "An address can share records with a neighborhood it is in or near.",
    "Only addresses are checked for unusual changes.",
    "This place",
  ])
    await expect(comparison(page)).toContainText(text);

  await search(page, "Broadway");
  await search(page, "Madison Park");
  await expect(comparison(page).getByRole("heading", { name: "4 places, last 90 days" })).toBeVisible();
  await search(page, "Ballard");
  await expect(message(page)).toHaveText(
    "You can compare up to 4 places. Remove one first.",
  );
});

test("asks which neighborhood to compare when an area has several", async ({ page }) => {
  await open(page);
  await compareAreas(page, "Ballard");
  await search(page, "Capitol Hill");
  await expect(message(page)).toContainText("More than one neighborhood matches");
  await page
    .getByRole("list", { name: "Matching neighborhoods" })
    .getByRole("button", { name: "Broadway" })
    .click();
  await expect(page.getByRole("list", { name: "Matching neighborhoods" })).toHaveCount(0);
  await expect(page.getByLabel("Add a Seattle address")).toBeFocused();
  await expect(row(page, "Transit").getByRole("listitem")).toHaveText([/^ABallard/, /^BBroadway/]);
});

test("keeps a hidden total apart from its usual count", async ({ page }) => {
  const [streets, fire] = HOOD_COUNTS.layers;
  const hidden = { ...HIDDEN, past: [27, 27], past_average: 27, per_square_mile: null, by_kind: {} };
  const neighborhoods = { ...fire.neighborhoods, Broadway: hidden };
  await open(page, {
    hoodCounts: (route) =>
      route.fulfill({
        json: { ...HOOD_COUNTS, layers: [streets, { ...fire, neighborhoods }] },
      }),
  });
  await compareAreas(page, "Ballard", "Broadway");
  await expect(
    row(page, "Fire and medical activity").getByRole("listitem").nth(1),
  ).toHaveText("BBroadwayHidden The 2024–2025 average is about 27");
});

test("never shows the old period for a neighborhood, and says when figures fail", async ({
  page,
}) => {
  let answer = () => {};
  await open(page, {
    hoodCounts: async (route) => {
      if (route.request().url().includes("days=90"))
        return route.fulfill({ json: HOOD_COUNTS });
      await new Promise<void>((done) => (answer = done));
      await route.fulfill({ status: 503, json: { detail: "Database unavailable" } });
    },
  });
  await compareAreas(page, "Ballard", "Broadway");
  const streets = row(page, "Street requests").getByRole("listitem");
  await expect(streets.nth(0)).toContainText("100 requests");
  await page.getByLabel("30 days").check();
  await expect(streets.nth(0)).toHaveText("ABallardLoading…");
  await expect(row(page, "Transit")).toContainText("630 weekday trips");
  answer();
  await expect(streets.nth(0)).toHaveText("ABallardDatabase unavailable");
});

test("says how to begin in a line that can be closed", async ({ page }) => {
  await open(page, { address: findPlace });
  const intro = page.getByRole("region", { name: "About this site" });
  await expect(intro).toContainText("Choose a neighborhood");
  // The header has the only search box and the only way to compare.
  await expect(intro.getByRole("button")).toHaveCount(1);
  await expect(intro.getByRole("link")).toHaveCount(0);
  await intro.getByRole("button", { name: "Hide this introduction" }).click();
  await expect(intro).toHaveCount(0);
  await expect(panel(page).getByRole("heading", { level: 2 })).toBeFocused();
  // It stays closed after starting over.
  await search(page, "1 PINE ST");
  await page.getByRole("link", { name: "Aspect Seattle" }).click();
  await page.getByRole("link", { name: "Map", exact: true }).click();
  await expect(panel(page)).toContainText("Home prices across Seattle");
  await expect(intro).toHaveCount(0);
});

test("makes room for the figures once someone has looked around", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("region", { name: "About this site" })).toBeVisible();
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(comparison(page)).toContainText("Add two places with the search box.");
  await page.goBack();
  await expect(panel(page)).toContainText("Home prices across Seattle");
  await expect(page.getByRole("region", { name: "About this site" })).toHaveCount(0);
});

test("leads with the biggest increases, and never with a hidden or small one", async ({
  page,
}) => {
  await open(page);
  await tab(page, "Street requests").click();
  const lead = panel(page).locator(".lead");
  await expect(lead).toHaveText("Biggest increases: Ballard (up 25%).");
  // Graffiti fell in Ballard. Madison Park has too few to judge.
  await panel(page).getByLabel("Topic").selectOption("Graffiti");
  await expect(lead).toHaveText("Biggest increases: Broadway (up 7%).");
  await tab(page, "Fire and medical").click();
  await expect(panel(page)).toContainText("Fire and medical activity across Seattle");
  await expect(lead).not.toContainText("Madison Park");
  await tab(page, "Transit").click();
  await expect(lead).toHaveText(
    "Most trips: Broadway (1,638 a weekday), Ballard (630 a weekday), Madison Park (90 a weekday).",
  );
  await tab(page, "Home prices").click();
  await expect(lead).toHaveText("Highest price: Broadway ($1,300,000 median), Ballard ($540,000 median).");
  await lead.getByRole("button", { name: "Ballard" }).click();
  await expect(page).toHaveURL(/#ballard$/);
  await expect(lead).toHaveCount(0);
});

test("leaves small averages out of the biggest increases, and says so", async ({ page }) => {
  const [streets, ...others] = HOOD_COUNTS.layers;
  const rest = { per_square_mile: 1, by_kind: {} };
  const only = (neighborhoods: object) => (route: Route) =>
    route.fulfill({ json: { layers: [{ ...streets, neighborhoods }, ...others] } });
  await open(page, {
    hoodCounts: only({
      Ballard: { ...area(60, [19, 20], 19.5, 2.0769), ...rest },
      Broadway: { ...area(22, [20, 20], 20, 0.1), ...rest },
      "Madison Park": { ...area(50, [60, 60], 60, -0.1667), ...rest },
    }),
  });
  await tab(page, "Street requests").click();
  await expect(panel(page).locator(".lead")).toHaveText(
    "Biggest increases: Broadway (up 10%).Leaves out neighborhoods that average under 20.",
  );
});

test("says so when no neighborhood is up", async ({ page }) => {
  const [streets, ...others] = HOOD_COUNTS.layers;
  const down = { ...area(50, [60, 60], 60, -0.1667), per_square_mile: 1, by_kind: {} };
  await open(page, {
    hoodCounts: (route) =>
      route.fulfill({
        json: {
          layers: [
            { ...streets, neighborhoods: { Ballard: down, Broadway: down, "Madison Park": { ...HIDDEN, per_square_mile: null, by_kind: {} } } },
            ...others,
          ],
        },
      }),
  });
  await tab(page, "Street requests").click();
  await expect(panel(page).locator(".lead")).toHaveText(
    "No neighborhood with enough to judge is above its average.",
  );
});

test("says so when only neighborhoods with a small average are up", async ({ page }) => {
  const [streets, ...others] = HOOD_COUNTS.layers;
  const rest = { per_square_mile: 1, by_kind: {} };
  const neighborhoods = {
    Ballard: { ...area(21, [12, 12], 12, 0.75), ...rest },
    Broadway: { ...area(50, [60, 60], 60, -0.1667), ...rest },
    "Madison Park": { ...area(50, [60, 60], 60, -0.1667), ...rest },
  };
  await open(page, {
    hoodCounts: (route) =>
      route.fulfill({ json: { layers: [{ ...streets, neighborhoods }, ...others] } }),
  });
  await tab(page, "Street requests").click();
  await expect(panel(page).locator(".lead")).toHaveText(
    "The only increases are in neighborhoods that average under 20.",
  );
});

test("names years by the year they end in when a period crosses New Year", async ({ page }) => {
  const year = (last: number) => ({ first_day: `${last - 1}-12-22`, last_day: `${last}-12-21` });
  await open(page, {
    hoodCounts: (route) =>
      route.fulfill({
        json: {
          layers: HOOD_COUNTS.layers.map((layer) => ({
            ...layer,
            period: year(2026),
            past_periods: [year(2025), year(2024)],
          })),
        },
      }),
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("the 2024–2025 average of about 150");
  await expect(panel(page)).toContainText("named by the year they end in");
});

test("says how years are named near an address and in the comparison", async ({ page }) => {
  await open(page, {
    address: findPlace,
    changes: (route) =>
      route.fulfill({
        json: {
          ...CHANGES,
          layers: CHANGES.layers.map((layer) => ({
            ...layer,
            periods: layer.periods.map((one) =>
              one.days === 365
                ? { ...one, period: { first_day: "2025-12-22", last_day: "2026-12-21" } }
                : one,
            ),
          })),
        },
      }),
  });
  await compare(page, 2);
  const rule = "Years are named by the year they end in.";
  await expect(comparison(page)).not.toContainText(rule);
  await page.getByLabel("1 year").check();
  await expect(comparison(page)).toContainText(rule);
  await page.goBack();
  await expect(whatChanged(page)).toContainText(rule);
  await page.getByLabel("90 days").check();
  await expect(whatChanged(page)).not.toContainText(rule);
});

test("names the neighborhood under the pointer, and its part of the city", async ({ page }) => {
  await open(page);
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("All neighborhoods");
  const box = (await cityMap(page).boundingBox())!;
  const tip = page.locator(".tip");
  await expect(async () => {
    await page.mouse.move(box.x + box.width / 2 + Math.random(), box.y + box.height / 2);
    await expect(tip).toHaveText("Broadway in Capitol Hill35% fewer than average", {
      timeout: 500,
    });
  }).toPass();
});

test("starts over from the site's name", async ({ page }) => {
  await open(page, { address: findPlace });
  await tab(page, "Street requests").click();
  await page.getByLabel("30 days").check();
  await tab(page, "Transit").click();
  await compare(page, 2);
  await expect(page.getByRole("link", { name: "Compare 2 places" })).toBeVisible();
  await page.getByRole("link", { name: "Aspect Seattle" }).click();
  await expect(welcomeTitle(page)).toBeFocused();
  await expect(page.getByRole("link", { name: "Compare", exact: true })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  // The map has started over too.
  await page.getByRole("link", { name: "Map", exact: true }).click();
  await expect(page.getByRole("region", { name: "About this site" })).toBeVisible();
  await expect(panel(page)).toContainText("Home prices across Seattle");
  await tab(page, "Street requests").click();
  await expect(page.getByLabel("90 days")).toBeChecked();
});

test("starting over forgets what was open and picked", async ({ page }) => {
  await open(page, { path: "/" });
  const mood = page.getByRole("link", { name: "Somewhere with a view" });
  const ballard = page
    .getByRole("region", { name: "Neighborhoods to wander" })
    .getByRole("link", { name: "Ballard" });
  const restart = page.getByRole("link", { name: "Aspect Seattle" });
  const back = panel(page).getByRole("button", { name: "All of Seattle" });

  await mood.click();
  await expect(matches(page).getByRole("listitem")).toHaveCount(1);
  await restart.click();
  await ballard.click();
  await expect(back).toBeVisible();

  // The comparison does not lead back to it either.
  await restart.click();
  await expect(welcomeTitle(page)).toBeFocused();
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByText("Back to the map of Seattle")).toBeVisible();

  // The browser's own way back to the first page does the same.
  await restart.click();
  await mood.click();
  await expect(matches(page).getByRole("listitem")).toHaveCount(1);
  await page.goBack();
  await ballard.click();
  await expect(back).toBeVisible();
});

test("forgets the address when the page reloads, and shows the map", async ({ page }) => {
  await open(page, { path: "/#address" });
  await expect(cityMap(page)).toBeVisible();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(
    "Home prices across Seattle",
  );
});

test("suggests neighborhoods while typing, and sends nothing", async ({ page }) => {
  const lookups: string[] = [];
  await open(page, {
    address: (route) => {
      lookups.push(route.request().postData()!);
      return route.fulfill({ json: { matches: [PINE] } });
    },
  });
  await expect(panel(page)).toContainText("All neighborhoods");
  const box = page.getByRole("combobox", { name: "Seattle address or neighborhood" });
  const options = page.getByRole("listbox", { name: "Neighborhoods" }).getByRole("option");
  await box.pressSequentially("cap");
  await expect(options).toHaveText(["BroadwayCapitol Hill", "Madison ParkCapitol Hill"]);
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(box).toHaveAttribute("aria-activedescendant", "suggestion-1");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#madison-park$/);
  await expect(panel(page).getByRole("heading", { level: 2 })).toBeFocused();

  // By its other name, with the mouse.
  await box.pressSequentially("ada");
  await options.filter({ hasText: "Ballard" }).click();
  await expect(page).toHaveURL(/#ballard$/);
  await expect(options).toHaveCount(0);
  expect(lookups).toEqual([]);
});

test("sorts the neighborhoods, with those that have no figure last", async ({ page }) => {
  await open(page);
  await tab(page, "Street requests").click();
  const names = panel(page).locator(".areas").getByRole("button");
  await panel(page).getByLabel("Sort by").selectOption("Most below average");
  await expect(names).toHaveText([/^Broadway 35% fewer/, /^Ballard 25% more/, /^Madison Park/]);
  await expect(panel(page).locator(".areas h4")).toHaveText([
    "From the least",
    "No figure to sort by",
  ]);
  await tab(page, "Fire and medical").click();
  await expect(names.last()).toHaveText("Madison Park Hidden");
  await tab(page, "Transit").click();
  await panel(page).getByLabel("Sort by").selectOption("Most trips");
  await expect(names).toHaveText([/^Broadway 1,638/, /^Ballard 630/, /^Madison Park 90/]);
});

test("fits its header on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, { address: findPlace });
  await compare(page, 2);
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBe(0);
  await page.getByRole("button", { name: "Back to 1 PINE ST" }).click();
  await expect(streetCard(page)).toBeVisible();
  expect(await overflow()).toBe(0);
  const inside = await page
    .getByRole("banner")
    .getByRole("link")
    .evaluateAll((links) => links.every((a) => a.getBoundingClientRect().right <= 360));
  expect(inside).toBe(true);
});

test("leaves nothing over the map after coming back from an address", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, { address: findPlace });
  await search(page, PLACES[0].address);
  await expect(streetCard(page)).toBeVisible();
  await page.goBack();
  await expect(message(page)).toHaveText("");
  // A click fails when something else is in the way.
  await tab(page, "Transit").click();
  await expect(tab(page, "Transit")).toHaveAttribute("aria-pressed", "true");
  await page.goForward();
  await page.getByRole("button", { name: "Back to the map of Seattle" }).click();
  await tab(page, "Permits").click();
  await expect(tab(page, "Permits")).toHaveAttribute("aria-pressed", "true");
  // Nor does a message that stays until the next search.
  await search(page, "1 Nowhere St");
  await expect(message(page)).toHaveText("Address not found");
  await tab(page, "Street requests").click();
  await expect(tab(page, "Street requests")).toHaveAttribute("aria-pressed", "true");
});

test("keeps the address when the next search finds nothing", async ({ page }) => {
  await open(page, { address: findPlace });
  const title = (name: string) => page.getByRole("heading", { name, exact: true });
  await search(page, PLACES[0].address);
  await expect(title(PLACES[0].address)).toBeFocused();
  await search(page, "1 Nowhere St");
  await expect(message(page)).toHaveText("Address not found");
  await expect(title(PLACES[0].address)).toBeVisible();
  await expect(streetCard(page)).toBeVisible();
  // Choosing another period drops the message, not the address.
  await page.getByLabel("60 days").check();
  await expect(message(page)).toHaveText(`Showing results near ${PLACES[0].address}.`);
  await expect(streetCard(page)).toBeVisible();
  await search(page, PLACES[1].address);
  await expect(title(PLACES[1].address)).toBeFocused();
});

test("drops a search for the comparison when going back to an address", async ({ page }) => {
  let answer = () => {};
  await open(page, {
    address: async (route) => {
      if (route.request().postDataJSON().address === PLACES[1].address)
        await new Promise<void>((done) => (answer = done));
      await findPlace(route).catch(() => {});
    },
  });
  await compare(page, 1);
  const asked = page.waitForRequest("**/v1/address");
  await search(page, PLACES[1].address);
  await asked;
  await page.goBack();
  await expect(streetCard(page)).toBeVisible();
  answer();
  await expect(page.getByLabel("Seattle address")).toHaveValue("");
  await expect(
    page.getByRole("heading", { name: PLACES[0].address, exact: true }),
  ).toBeFocused();
  await page.goForward();
  await expect(comparison(page)).toContainText("Add one more place");
});

test("says which neighborhood an address is in, and compares the two", async ({ page }) => {
  await open(page, {
    address: (route) =>
      // Broadway runs from -122.35 to -122.3 here. The second is east of them all.
      route.fulfill({
        json: {
          matches: [
            route.request().postDataJSON().address === "9 Far St"
              ? { address: "9 FAR ST", latitude: 47.6, longitude: -122.2 }
              : PINE,
          ],
        },
      }),
  });
  await search(page, "9 Far St");
  await expect(page.getByText("The figures cover half a mile around it.")).toBeVisible();
  const outline = page.locator(".page-head .hero .shape");
  await expect(outline).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Compare with/ })).toHaveCount(0);

  await search(page);
  await expect(page.getByText("In Broadway. The figures cover")).toBeVisible();
  await expect(outline).toBeVisible();
  // The keyboard's ring shows on the dark panel.
  await page.getByRole("button", { name: "Back to the map of Seattle" }).focus();
  await page.keyboard.press("Tab");
  const link = page.locator(".page-head").getByRole("link", { name: "Broadway" });
  await expect(link).toBeFocused();
  await expect(link).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  // A card's icon adds nothing to its name.
  const parks = page.getByRole("heading", { name: "Parks", exact: true });
  await expect(parks.locator("svg[aria-hidden=true]")).toBeVisible();
  await page.getByRole("button", { name: "Compare with Broadway" }).click();
  await expect(row(page, "Street requests").getByRole("listitem")).toHaveText([
    /^A1 PINE ST3% more 1,240/,
    /^BBroadway35% fewer 75/,
  ]);
  await page.goBack();
  await page.getByRole("link", { name: "Broadway" }).click();
  await expect(panel(page).getByRole("heading", { name: "Broadway" })).toBeFocused();
});

test("keeps the map beside an address's figures, and jumps between them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await search(page);
  const jump = page.getByRole("navigation", { name: "On this page" });
  await expect(jump.getByRole("button")).toHaveText([
    "What changed",
    "Home prices",
    "Homes for sale",
    "Apartment rents",
    "Shops and restaurants",
    "Parks",
    "Transit",
    "Places to visit",
    "Fire and medical",
    "Street requests",
    "Permits",
  ]);
  await jump.getByRole("button", { name: "Permits" }).click();
  const heading = card(page).getByRole("heading", { name: "Building permits" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  // Not under the bar at the top.
  const bar = (await page.getByRole("banner").boundingBox())!;
  expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(bar.height);
  await expect(mapOf(page)).toBeInViewport({ ratio: 0.9 });
  await expect(page).toHaveURL(/#address$/);
});

for (const width of [360, 1280])
  test(`keeps what it jumps to clear of the bar, ${width} pixels wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const many = Array.from({ length: 6 }, (_, i) => ({ ...PINE, address: `${i + 1} PINE ST` }));
    await open(page, {
      address: (route) =>
        route.request().postDataJSON().address === "1 Nowhere St"
          ? route.fulfill({ status: 404, json: { detail: "Address not found" } })
          : route.fulfill({ json: { matches: many } }),
    });
    const permits = card(page).getByRole("heading", { name: "Building permits" });
    const jump = async () => {
      await page
        .getByRole("navigation", { name: "On this page" })
        .getByRole("button", { name: "Permits" })
        .click();
      await expect(permits).toBeFocused();
      await expect(permits).toBeInViewport({ ratio: 1 });
      const bar = (await page.getByRole("banner").boundingBox())!;
      expect((await permits.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    };
    await search(page);
    await page.getByRole("button", { name: "2 PINE ST" }).click();
    await jump();
    // A click fails when something else is in the way.
    if (width > 1000) await onMap(page, "Transit").click();
    // With a message in the bar, which then stays in sight.
    await search(page, "1 Nowhere St");
    await expect(message(page)).toHaveText("Address not found");
    await expect(page.getByRole("banner")).toBeInViewport();
    await jump();
  });

test("uses the whole page when an address has no figures", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fail = (route: Route) =>
    route.fulfill({ status: 503, json: { detail: "Database unavailable" } });
  await open(page, {
    permits: fail,
    streetsRoute: fail,
    fireRoute: fail,
    transit: fail,
    parks: fail,
    attractions: fail,
    businesses: fail,
    homes: fail,
    rents: fail,
    forSale: fail,
    changes: fail,
  });
  await search(page);
  await expect(message(page)).toContainText("Database unavailable");
  const title = page.getByRole("heading", { name: PINE.address, exact: true });
  expect((await title.boundingBox())!.x).toBeLessThan(400);
});

test("offers places to compare, starting with where the address is", async ({ page }) => {
  await open(page, { path: "/#compare" });
  const offered = comparison(page).getByRole("button", { name: /^(Ballard|Broadway)$/ });
  await expect(offered).toHaveText(["Ballard", "Broadway"]);
  await search(page);
  await expect(message(page)).toHaveText("1 PINE ST is in the comparison.");
  // The address is in Broadway, so that comes first.
  await expect(offered).toHaveText(["Broadway", "Ballard"]);
  await offered.first().click();
  await expect(comparison(page).getByRole("heading", { name: "2 places, last 90 days" })).toBeVisible();
  await expect(offered).toHaveCount(0);
});

test("adds an offered place without losing an address that is still loading", async ({
  page,
}) => {
  let answer = () => {};
  await open(page, {
    path: "/#compare",
    address: async (route) => {
      await new Promise<void>((done) => (answer = done));
      await route.fulfill({ json: { matches: [PINE] } });
    },
  });
  await expect(comparison(page).getByRole("button", { name: "Ballard" })).toBeVisible();
  await search(page);
  await comparison(page).getByRole("button", { name: "Ballard" }).click();
  answer();
  await expect(
    comparison(page).getByRole("list", { name: "Places to compare" }).getByRole("listitem"),
  ).toHaveText([/Ballard/, /1 PINE ST/]);
});

test("keeps the names of the places in sight while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  await open(page, { address: findPlace });
  await compare(page, 3);
  await expect(row(page, "Building permits").getByRole("listitem").nth(2)).toContainText("9 permits");
  await row(page, "Building permits").scrollIntoViewIfNeeded();
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 600);
  const names = comparison(page).getByRole("list", { name: "Places to compare" });
  await expect(names).toBeInViewport({ ratio: 1 });
  const bar = (await page.getByRole("banner").boundingBox())!;
  await expect
    .poll(async () => Math.round((await names.boundingBox())!.y))
    .toBeGreaterThanOrEqual(Math.round(bar.height));
});

test("brings back a comparison that starting over cleared", async ({ page }) => {
  await open(page, { address: findPlace });
  const undo = page.getByRole("button", { name: "Undo" });
  const restart = page.getByRole("link", { name: "Aspect Seattle" });
  await restart.click();
  await expect(undo).toHaveCount(0);
  await compare(page, 2);
  await restart.click();
  await expect(message(page)).toHaveText("Your comparison of 2 places was cleared.");
  await undo.click();
  await expect(comparison(page).getByRole("heading", { name: "2 places, last 90 days" })).toBeFocused();
  // It is gone once something else has been opened.
  await restart.click();
  await page.getByRole("link", { name: "Map", exact: true }).click();
  await panel(page).locator(".areas").getByRole("button", { name: "Ballard" }).click();
  await expect(undo).toHaveCount(0);
  // The comparison still offers it, which is where the back button leads.
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await undo.click();
  await expect(comparison(page).getByRole("heading", { name: "2 places, last 90 days" })).toBeFocused();
  // Emptying it by hand is not something to undo.
  await comparison(page).getByRole("button", { name: /^Remove/ }).first().click();
  await comparison(page).getByRole("button", { name: /^Remove/ }).first().click();
  await expect(comparison(page)).toContainText("Add two places");
  await expect(undo).toHaveCount(0);
});

test("drops an old error when an offered place is added", async ({ page }) => {
  await open(page, { path: "/#compare", address: findPlace });
  await search(page, "1 Nowhere St");
  await expect(message(page)).toHaveText("Address not found");
  await comparison(page).getByRole("button", { name: "Ballard" }).click();
  await expect(message(page)).toHaveText("Ballard is in the comparison.");
});

const parksCard = (page: Page) => page.getByRole("region", { name: "Parks", exact: true });

test("shows parks beside the middle address, with what each has", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const parks = parksCard(page);
  await expect(parks.locator(".headline")).toHaveText(
    "8 parks and green spaces of a quarter acre or more within 0.5 miles",
  );
  await expect(parks).toContainText("The nearest is Test Park, 0.11 miles away.");
  await expect(parks.getByRole("row")).toHaveText([
    "MeasureNear hereMiddle Seattle address",
    "Parks of a quarter acre or more84",
    "Smaller green spaces12",
    "With a play area, any size36",
    "With restrooms, any size57",
    "Distance to the nearest0.11 miles0.13 miles",
  ]);
  const listed = parks.getByRole("listitem");
  await expect(listed.filter({ hasText: "Test Park" })).toHaveText(
    "Test Park0.11 miles. Play area, restrooms, view.",
  );
  await expect(listed.filter({ hasText: "Harbor Park" })).toContainText(
    "The city does not list what is here.",
  );
  await expect(listed.filter({ hasText: "Park 0" })).toContainText(
    "None of the features we show are listed.",
  );
  await expect(listed.filter({ hasText: "Park 5" })).toBeHidden();
  await parks.getByText("Show 2 more").click();
  await expect(listed.filter({ hasText: "Park 5" })).toBeVisible();
  await expect(listed.filter({ hasText: "Tiny Triangle" })).toBeHidden();
  await parks.getByText("Show 1 smaller green space").click();
  await expect(listed.filter({ hasText: "Tiny Triangle" })).toBeVisible();
  await expect(parks.getByRole("link", { name: "Park Boundaries" })).toBeVisible();
  await expect(parks).toContainText("There is no past to compare with.");
});

test("says when no park is near, and when the city cannot be compared", async ({ page }) => {
  await open(page, {
    parks: (route) =>
      route.fulfill({
        json: {
          ...PARKS,
          nearby: { ...PARKS.nearby, parks: 0, nearest: "Far Park", nearest_miles: 0.62 },
          citywide: null,
          parks: [],
        },
      }),
  });
  await search(page);
  await openTopics(page);
  const parks = parksCard(page);
  await expect(parks.locator(".headline")).toContainText("0 parks and green spaces");
  await expect(parks).toContainText("The nearest is Far Park, 0.62 miles away.");
  await expect(parks.getByRole("row").nth(1)).toHaveText(
    "Parks of a quarter acre or more0No data",
  );
  await expect(parks.getByRole("listitem")).toHaveCount(0);
});

test("opens a park on the map, and hides parks on request", async ({ page }) => {
  await open(page, { streets: { squares: [] }, transit: (route) => route.fulfill({ json: { ...TRANSIT, stops: [] } }) });
  await search(page);
  await onMap(page, "Parks").check();
  // The parks drawn here run from 0.10 to 0.17 miles south.
  await clickAt(page, -0.14);
  await expect(page.locator(".maplibregl-popup")).toContainText(/Park|Triangle/);
  const popup = page.locator(".maplibregl-popup");
  await onMap(page, "Street requests").check();
  await expect(popup).toHaveCount(0);
  await expect(page.getByText("Parks and green spaces with any part inside")).toHaveCount(0);
  // Any switch closes the popup, so click the same spot to see that the park is gone.
  await page.waitForTimeout(500);
  const box = (await mapOf(page).boundingBox())!;
  await page.mouse.click(
    box.x + box.width / 2,
    box.y + box.height / 2 + (0.14 * (box.height / 2 - 16)) / 0.5,
  );
  await page.waitForTimeout(500);
  await expect(popup).toHaveCount(0);

  await onMap(page, "Parks").check();
  await clickAt(page, -0.14);
  await expect(popup).toContainText(/Park|Triangle/);
});

test("a park does not answer for what else is at its spot", async ({ page }) => {
  // The park covers the whole map. The square is 0.1 miles south of the address.
  const park = { ...parkAt("Big Park", 0, []), outline: box(-122.35, 47.58, -122.31, 47.62) };
  const middle = PINE.latitude - (0.1 * 1609.344) / 111_195;
  const square = {
    south: middle - 0.0005,
    north: middle + 0.0005,
    west: PINE.longitude - 0.00075,
    east: PINE.longitude + 0.00075,
    requests: 7,
    by_topic: { potholes: 7 },
  };
  const north = PINE.latitude + (0.22 * 1609.344) / 111_195;
  const museum = place("museums_and_sights", "Park Museum", {
    latitude: north,
    longitude: PINE.longitude,
  });
  await open(page, {
    attractions: (route) => route.fulfill({ json: { ...ATTRACTIONS, places: [museum] } }),
    report: { permits: [NORTH] },
    streets: { squares: [square] },
    fire: { map: CALL_MAP },
    parks: (route) => route.fulfill({ json: { ...PARKS, parks: [park] } }),
  });
  await search(page);
  const popup = page.locator(".maplibregl-popup");
  const opens = async (milesNorth: number, text: string) => {
    await clickAt(page, milesNorth);
    await expect(popup).toHaveCount(1);
    await expect(popup).toContainText(text);
    // It would cover the next spot.
    await popup.getByRole("button", { name: "Close popup" }).click();
  };
  await onMap(page, "Permits").check();
  await opens(0.3, "Addition or alteration");
  await onMap(page, "Transit").check();
  await opens(-0.3, "Test Ave & Pine St");
  await onMap(page, "Street requests").check();
  await opens(-0.1, "7 street requests around this block");
  await onMap(page, "Places").check();
  await opens(0.22, "Park Museum");
  await onMap(page, "Parks").check();
  await opens(0.15, "Big Park");
  await onMap(page, "Fire and medical").check();
  await opens(-0.2, "Calls not shown for this square");
});

test("says an address is inside or beside a park, not 0 miles away", async ({ page }) => {
  await open(page, {
    parks: (route) =>
      route.fulfill({
        json: { ...PARKS, nearby: { ...PARKS.nearby, nearest_miles: 0 } },
      }),
  });
  await search(page);
  await openTopics(page);
  await expect(parksCard(page)).toContainText("This address is inside or beside Test Park.");
  await expect(parksCard(page).getByRole("row", { name: /Distance to the nearest/ })).toHaveText(
    "Distance to the nearestInside or beside0.13 miles",
  );
  await page.getByRole("button", { name: "Compare with Broadway" }).click();
  await expect(row(page, "Parks").getByRole("listitem").nth(0)).toContainText(
    "8 parks. It is inside or beside one.",
  );
});

test("keeps the other cards when parks fail", async ({ page }) => {
  await open(page, {
    parks: (route) => route.fulfill({ status: 503, json: { detail: "Parks have not been loaded yet" } }),
  });
  await search(page);
  await expect(message(page)).toContainText("Parks: Parks have not been loaded yet");
  await expect(card(page)).toBeVisible();
  await expect(parksCard(page)).toHaveCount(0);
  await expect(onMap(page, "Parks")).toHaveCount(0);
});

test("colors the map by park area, and compares a neighborhood with the middle one", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("group", { name: "Show on the map" }).getByRole("button", { name: "Parks" }).click();
  await expect(panel(page)).toContainText("9.7% of the area of these neighborhoods is park.");
  await expect(page.locator(".legend-box")).toContainText("Share of the area that is park");
  await expect(page.locator(".legend-box")).not.toContainText("Striped");
  await panel(page).getByLabel("Sort by").selectOption({ label: "Most park area" });
  await expect(panel(page).locator(".areas button")).toHaveText([
    /^Broadway 10.5% of its area is park/,
    /^Ballard 2.9% of its area is park/,
    /^Madison Park 0.2% of its area is park/,
  ]);
  await panel(page).locator(".areas").getByRole("button", { name: /^Broadway/ }).click();
  await expect(topicCard(page, "Parks").getByRole("row")).toHaveText([
    "MeasureHereMiddle neighborhood",
    "Parks of a quarter acre or more104",
    "Smaller green spaces70",
    "With a play area, any size22",
    "With restrooms, any size91",
    "Share of the area that is park10.5%4.8%",
  ]);
});

test("keeps the map's other layers when parks are not loaded", async ({ page }) => {
  await open(page, {
    hoodParks: (route) => route.fulfill({ status: 503, json: { detail: "Parks have not been loaded yet" } }),
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("street requests citywide");
  await page.getByRole("group", { name: "Show on the map" }).getByRole("button", { name: "Parks" }).click();
  await expect(panel(page)).toContainText("Parks have not been loaded yet. You can still search");
});

test("compares parks for an address and a neighborhood", async ({ page }) => {
  await open(page);
  await compareAreas(page, "Ballard");
  await page.getByLabel("Add a Seattle address or neighborhood").fill("1 Pine St");
  await page.keyboard.press("Enter");
  const parks = row(page, "Parks");
  await expect(parks.getByRole("listitem").nth(0)).toHaveText(
    "ABallard14 parks. 2.9% of its area is park. With a play area: 3. With restrooms: 6.",
  );
  await expect(parks.getByRole("listitem").nth(1)).toHaveText(
    "B1 PINE ST8 parks. The nearest is 0.11 miles away. With a play area: 3. With restrooms: 5.",
  );
  await expect(parks).toContainText("The middle Seattle address has 4 parks within 0.5 miles");
  await expect(parks).toContainText("The middle neighborhood has 4 parks, and 4.8% of its area is park.");
});

test("colors the map by places to visit, and lists a neighborhood's", async ({ page }) => {
  await open(page);
  await tab(page, "Places").click();
  await expect(panel(page)).toContainText(
    "4 places to visit in these neighborhoods. The middle neighborhood has 1.",
  );
  // Madison Park has none, so it is not among the most.
  await expect(panel(page).locator(".lead")).toHaveText("Most places: Ballard (3), Broadway (1).");
  await expect(page.locator(".legend-box li")).toHaveText(["None listed", "1", "2", "3 to 4", "5+"]);
  await expect(panel(page)).toContainText("places closed for the season or for a while");
  await panel(page).getByLabel("Sort by").selectOption({ label: "Most places" });
  await expect(panel(page).locator(".areas button")).toHaveText([
    "Ballard 3 places to visit",
    "Broadway 1 place to visit",
    "Madison Park None listed",
  ]);
  await panel(page).locator(".areas").getByRole("button", { name: /^Ballard/ }).click();
  const places = topicCard(page, "Places to visit");
  await expect(places.getByRole("button")).toHaveText(
    "Places to visit 3 Museums and sights: 1. Viewpoints: 2",
  );
  await expect(places.getByRole("listitem")).toHaveText([
    "Ship MuseumMuseum or sight, 2 TEST STOpen: Sundays",
    "First ViewViewpoint, 2 TEST ST",
    "Second ViewViewpoint, 2 TEST ST",
  ]);
  await expect(places.getByRole("link", { name: "Ship Museum" })).toHaveAttribute(
    "href",
    "https://example.org/ship",
  );
});

test("keeps the main map's other layers when places to visit fail", async ({ page }) => {
  await open(page, {
    hoodAttractions: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Places to visit have not been loaded yet" },
      }),
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("street requests citywide");
  await tab(page, "Places").click();
  await expect(panel(page)).toContainText(
    "Places to visit have not been loaded yet. You can still search",
  );
});

test("shows the map's other layers while places to visit are still loading", async ({ page }) => {
  let answer = () => {};
  const wait = new Promise<void>((done) => (answer = done));
  await open(page, {
    hoodAttractions: async (route) => {
      await wait;
      await route.fulfill({ json: HOOD_ATTRACTIONS });
    },
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("180 street requests citywide");
  await panel(page).locator(".areas").getByRole("button", { name: "Ballard" }).click();
  await expect(topicCard(page, "Places to visit")).toContainText("Loading…");
  await tab(page, "Places").click();
  await expect(panel(page).getByRole("status")).toHaveText("Loading…");
  answer();
  await expect(topicCard(page, "Places to visit")).toContainText("Ship Museum");
});

test("says on the main map which lists of places are missing", async ({ page }) => {
  await open(page, {
    hoodAttractions: (route) =>
      route.fulfill({ json: { ...HOOD_ATTRACTIONS, not_loaded: ["farmers_markets"] } }),
  });
  await tab(page, "Places").click();
  const missing = "Not loaded yet, so not counted: farmers markets.";
  await expect(panel(page)).toContainText(missing);
  await panel(page).locator(".areas").getByRole("button", { name: /^Broadway/ }).click();
  await expect(topicCard(page, "Places to visit")).toContainText(missing);
  await page.getByRole("button", { name: "Add to comparison" }).click();
  await page.getByRole("link", { name: "Add another place" }).click();
  // The search box is replaced as the comparison opens.
  await expect(comparison(page)).toBeVisible();
  await search(page, "Ballard");
  await expect(message(page)).toHaveText("Ballard is in the comparison.");
  await expect(comparison(page)).toContainText(missing);
});

test("compares places to visit for an address and neighborhoods", async ({ page }) => {
  await open(page);
  await compareAreas(page, "Ballard", "Madison Park");
  await search(page, "1 Pine St");
  const places = row(page, "Places to visit");
  await expect(places.getByRole("listitem")).toHaveText([
    "ABallard3 places to visit. Museums and sights: 1. Viewpoints: 2.",
    "BMadison Park0 places to visit.",
    "C1 PINE ST3 places to visit. Museums and sights: 2. Viewpoints: 1.The closest of each kind: museum or sight 0.3 miles, viewpoint under 0.1 miles, library 1.4 miles.",
  ]);
  await expect(places).toContainText("The middle Seattle address has 1 within 0.5 miles.");
  await expect(places).toContainText("The middle neighborhood has 1.");
  await expect(places).toContainText(
    "Counts and distances include places closed for the season or for a while. Each place is one point, even a large park or a trail, so its nearest edge may be closer than shown.",
  );
  // An address and a neighborhood use the same lists, so each is credited once.
  await expect(comparison(page).getByRole("link", { name: "Viewpoints" })).toHaveCount(1);
});

const homeCard = (page: Page) =>
  page.getByRole("region", { name: "Home prices", exact: true });

test("shows the median home price with its comparisons, dates and source", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const homes = homeCard(page);
  // 700,499 to the nearest thousand.
  await expect(homes).toContainText("$700,000 median price of homes sold within 0.5 miles");
  await expect(homes).toContainText("75 homes sold, Nov 20, 2025 to Nov 19, 2026");
  await expect(homes.getByRole("row")).toHaveText([
    "Kind of homeNearbyCitywide",
    "HousesToo few sales 6 sold. $1,000,000 a year earlier$910,000 3,800 sold. $920,000 a year earlier",
    "Townhouses$800,000 39 sold. $1,000,000 a year earlier$610,000 1,100 sold. $620,000 a year earlier",
    "Condos$450,000 30 sold. $475,000 a year earlier$330,000 2,100 sold. $340,000 a year earlier",
    "All homes$700,000 75 sold. $720,000 a year earlier$640,000 7,000 sold. $655,000 a year earlier",
  ]);
  await expect(homes).toContainText("not what any home is worth");
  await expect(homes).toContainText("Homes for sale now are not included");
  await expect(homes).toContainText("Updated by the county Dec 21, 2026, 6:00 PM.");
  await expect(homes.getByRole("link", { name: "Real Property Sales" })).toHaveAttribute(
    "href",
    "https://example.org/sales",
  );
});

test("charts each year's median home price to scale, for the kind picked", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const homes = homeCard(page);
  const nearby = homes.getByRole("group", { name: "Nearby median price, by year" });
  await expect(nearby.getByRole("listitem")).toHaveText([
    "2026$700,000",
    "2025$720,000",
    "2024Too few",
  ]);
  await homes.getByLabel("Kind of home").selectOption("Townhouses");
  await expect(nearby.getByRole("listitem")).toHaveText([
    "2026$800,000",
    "2025$1,000,000",
    "2024Too few",
  ]);
  // The highest of either chart is 1,000,000, so 800,000 fills 80% of its track.
  const width = async (row: Locator, part: string) =>
    (await row.locator(part).boundingBox())!.width;
  const now = nearby.getByRole("listitem").first();
  expect((await width(now, ".bar")) / (await width(now, ".track"))).toBeCloseTo(0.8, 2);
  await expect(nearby.locator(".bar")).toHaveCount(2);
});

test("says so when too few homes sold nearby", async ({ page }) => {
  await open(page, {
    homes: (route) =>
      route.fulfill({
        json: { ...HOMES, nearby: { ...HOMES.nearby, sales: 1, median_price: null } },
      }),
  });
  await search(page);
  await expect(homeCard(page)).toContainText(
    "Too few homes sold within 0.5 miles to give a median price",
  );
  await expect(homeCard(page)).toContainText("1 home sold");
});

test("keeps the other cards when home prices fail", async ({ page }) => {
  await open(page, {
    homes: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Home sales have not been loaded yet" },
      }),
  });
  await search(page);
  await expect(message(page)).toContainText(
    "Home prices: Home sales have not been loaded yet",
  );
  await expect(card(page)).toBeVisible();
  await expect(homeCard(page)).toHaveCount(0);
});

test("maps the median price of each neighborhood, by kind of home", async ({ page }) => {
  await open(page);
  await tab(page, "Home prices").click();
  await expect(panel(page)).toContainText(
    "$640,000 median price of 7,000 homes sold citywide. A year earlier it was $655,000.",
  );
  await expect(panel(page)).toContainText("Nov 20, 2025 to Nov 19, 2026");
  await expect(page.locator(".legend-box")).toContainText("Striped: under 10 sales.");
  const areas = panel(page).locator(".areas").getByRole("button");
  await expect(areas).toHaveText([
    "Ballard $540,000 median",
    "Broadway $1,300,000 median",
    "Madison Park Too few sales",
  ]);
  await panel(page).getByLabel("Sort by").selectOption("Highest price");
  await expect(areas.first()).toHaveText("Broadway $1,300,000 median");

  await panel(page).getByLabel("Kind of home").selectOption("Condos");
  await expect(page.locator(".legend-box")).toContainText(
    "Home prices: condos, median of the last year",
  );
  await expect(areas).toHaveText([
    "Ballard $450,000 median",
    "Broadway $400,000 median",
    "Madison Park Too few sales",
  ]);
  await expect(panel(page)).toContainText("$330,000 median price of 2,100 condos sold");

  await areas.first().click();
  const homes = topicCard(page, "Home prices");
  await expect(homes.getByRole("row", { name: /^Townhouses/ })).toHaveText(
    "Townhouses$800,000 39 sold. $1,000,000 a year earlier$610,000 1,100 sold. $620,000 a year earlier",
  );
  await expect(homes.getByRole("group", { name: "Condos median price" })).toBeVisible();
});

test("keeps the map's other layers when home prices are not loaded", async ({ page }) => {
  await open(page, {
    hoodHomes: (route) =>
      route.fulfill({ status: 503, json: { detail: "Home sales have not been loaded yet" } }),
  });
  // The map opens on the next topic instead.
  await expect(panel(page)).toContainText("Shops and restaurants across Seattle");
  await tab(page, "Home prices").click();
  await expect(panel(page)).toContainText("Home sales have not been loaded yet");
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("180 street requests citywide");
});

test("says so when the home prices leave out a neighborhood", async ({ page }) => {
  const { Ballard: _, ...neighborhoods } = HOOD_HOMES.neighborhoods;
  await open(page, {
    path: "/#ballard",
    hoodHomes: (route) => route.fulfill({ json: { ...HOOD_HOMES, neighborhoods } }),
  });
  await expect(topicCard(page, "Home prices")).toContainText("No data for this neighborhood.");
  await expect(page.locator(".legend-box")).toContainText("No data");
});

test("offers a period only for topics it changes", async ({ page }) => {
  await open(page);
  await expect(panel(page)).toContainText("Home prices across Seattle");
  await expect(page.getByLabel("30 days")).toHaveCount(0);
  await tab(page, "Street requests").click();
  await expect(page.getByLabel("30 days")).toBeVisible();
  await tab(page, "Home prices").click();
  await panel(page).locator(".areas").getByRole("button", { name: /^Ballard/ }).click();
  await expect(page.getByLabel("30 days")).toBeVisible();
});

test("shows the map's other layers while home prices are still loading", async ({ page }) => {
  let answer = () => {};
  const wait = new Promise<void>((done) => (answer = done));
  await open(page, {
    hoodHomes: async (route) => {
      await wait;
      await route.fulfill({ json: HOOD_HOMES });
    },
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("180 street requests citywide");
  await panel(page).locator(".areas").getByRole("button", { name: "Ballard" }).click();
  await expect(topicCard(page, "Home prices")).toContainText("Loading…");
  await tab(page, "Home prices").click();
  await expect(panel(page).getByRole("status")).toHaveText("Loading…");
  answer();
  await expect(topicCard(page, "Home prices")).toContainText("$540,000");
  await expect(topicCard(page, "Home prices")).toContainText("not adjusted for inflation");
  await expect(topicCard(page, "Home prices")).toContainText("Left out: the last few weeks");
});

test("compares home prices for an address and a neighborhood", async ({ page }) => {
  await open(page);
  await compareAreas(page, "Broadway");
  await search(page);
  const homes = row(page, "Home prices");
  await expect(homes.getByRole("listitem").nth(0)).toHaveText(
    "ABroadway$1,300,000 median of 90 homes soldHouses: $1,500,000 (60 sold)Townhouses: too few sales (0 sold)Condos: $400,000 (30 sold)",
  );
  await expect(homes.getByRole("listitem").nth(1)).toContainText(
    "$700,000 median of 75 homes soldHouses: too few sales (6 sold)",
  );
  await expect(homes).toContainText(
    "Citywide, the median is $910,000 for houses, $610,000 for townhouses, $330,000 for condos.",
  );
});

const rentCard = (page: Page) =>
  page.getByRole("region", { name: "Apartment rents", exact: true });

test("shows the tract's apartment rent beside the middle tract, by year", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const rents = rentCard(page);
  await expect(rents.locator(".headline")).toHaveText(
    "$1,500 typical monthly rent for an apartment in Census Tract 1.01, the area around this address, in 2025",
  );
  await expect(rents).toContainText("From 14 buildings with 1,200 apartments");
  await expect(rents.getByRole("row")).toHaveText([
    "MeasureThis tractMiddle Seattle tract",
    "Typical monthly rent$1,500$2,000",
    "Rent per square foot$2.50$3.00",
    "Apartments that are empty7.4%6%",
  ]);
  const here = rents.getByRole("group", { name: "This tract, rent by year" });
  await expect(here.getByRole("listitem")).toHaveText(["2025$1,500", "2024No data"]);
  // The highest of either chart is 2,000, so 1,500 fills 75% of its track.
  const width = async (part: string) =>
    (await here.getByRole("listitem").first().locator(part).boundingBox())!.width;
  expect((await width(".bar")) / (await width(".track"))).toBeCloseTo(0.75, 2);
  await expect(here.locator(".bar")).toHaveCount(1);
  await expect(rents).toContainText("Not adjusted for inflation");
  await expect(rents).toContainText("both a median and an average");
  await expect(rents).toContainText("homes with rents limited by income");
  await expect(rents.getByRole("link", { name: "Apartment Rents" })).toBeVisible();
});

test("says when the city gives no rent around an address", async ({ page }) => {
  const [first] = RENTS.tract.years;
  for (const tract of [null, { ...RENTS.tract, years: [{ ...first, figures: null }] }]) {
    await open(page, {
      rents: (route) =>
        route.fulfill({ json: { ...RENTS, tract, citywide: RENTS.citywide.slice(0, 1) } }),
    });
    await search(page);
    // They stay open for the second address.
    if (tract === null) await openTopics(page);
    await expect(rentCard(page).locator(".headline")).toHaveText(
      "The city gives no apartment rent for the area around this address in 2025",
    );
    await expect(rentCard(page).getByRole("row").nth(1)).toHaveText(
      "Typical monthly rentNo data$2,000",
    );
  }
});

const forSaleCard = (page: Page) =>
  page.getByRole("region", { name: "Homes for sale", exact: true });

test("shows homes for sale in the zip code, against the same month before", async ({ page }) => {
  await open(page);
  await search(page);
  await openTopics(page);
  const forSale = forSaleCard(page);
  await expect(forSale.locator(".headline")).toHaveText(
    "60 homes listed for sale in zip code 98101 in November 2026",
  );
  const here = forSale.getByRole("group", { name: "Zip code 98101, homes for sale by year" });
  await expect(here.getByRole("listitem")).toHaveText(["202660", "202580", "2024No data"]);
  // The most in this chart is 80, so 60 fills 75% of its track.
  const width = async (part: string) =>
    (await here.getByRole("listitem").first().locator(part).boundingBox())!.width;
  expect((await width(".bar")) / (await width(".track"))).toBeCloseTo(0.75, 2);
  await expect(here.locator(".bar")).toHaveCount(2);
  await expect(
    forSale.getByRole("group", { name: "Citywide, homes for sale by year" }).getByRole("listitem"),
  ).toHaveText(["20261,500", "20251,000", "2024900"]);
  await expect(forSale.getByRole("link", { name: "For-Sale Inventory" })).toBeVisible();
  await expect(forSale).toContainText("Data provided by Zillow");
});

test("says when a zip code has no count of homes for sale", async ({ page }) => {
  const months = FOR_SALE.zip.months.map((one) => ({ ...one, homes: null }));
  for (const zip of [null, { zip: "98195", months }]) {
    await open(page, {
      forSale: (route) => route.fulfill({ json: { ...FOR_SALE, zip } }),
    });
    await search(page);
    await expect(forSaleCard(page).locator(".headline")).toHaveText(
      "Zillow gives no count for the zip code of this address in November 2026",
    );
    await expect(forSaleCard(page).getByRole("group")).toHaveCount(1);
  }
});

test("colors the map by shops and restaurants per square mile", async ({ page }) => {
  await open(page);
  await tab(page, "Shops").click();
  await expect(panel(page)).toContainText(
    "1,231 shops, restaurants and bars in these neighborhoods. The middle neighborhood has 36 per square mile.",
  );
  await expect(panel(page).locator(".lead")).toHaveText(
    "Most per square mile: Ballard (150), Broadway (24).",
  );
  await expect(page.locator(".legend-box li")).toHaveText([
    "Under 10",
    "10 to 24",
    "25 to 49",
    "50 to 149",
    "150+",
  ]);
  await panel(page).getByLabel("Sort by").selectOption({ label: "Fewest per square mile" });
  await expect(panel(page).locator(".areas button")).toHaveText([
    "Madison Park 0 per square mile",
    "Broadway 24 per square mile",
    "Ballard 150 per square mile",
  ]);
  // 149.6 is shown as 150, so it takes the color of 150.
  await expect(
    panel(page).locator(".areas").getByRole("button", { name: /^Ballard/ }).locator("span").first(),
  ).toHaveCSS("background-color", "rgb(15, 70, 53)");
  await panel(page).locator(".areas").getByRole("button", { name: /^Ballard/ }).click();
  const card = topicCard(page, "Shops and restaurants");
  await expect(card.getByRole("row")).toHaveText([
    "KindHereMiddle neighborhood",
    "Restaurants8611",
    "Coffee, snacks and bakeries00",
    "Bars00",
    "Grocery and convenience stores00",
    "Other shops1,12518",
    "All kinds per square mile15036",
  ]);
  await expect(card).toContainText("not how busy they are");
});

test("keeps the main map's other layers when shops and restaurants fail", async ({ page }) => {
  await open(page, {
    hoodBusinesses: (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Shops and restaurants have not been loaded yet" },
      }),
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("street requests citywide");
  await tab(page, "Shops").click();
  await expect(panel(page)).toContainText(
    "Shops and restaurants have not been loaded yet. You can still search",
  );
});

test("shows the map's other layers while shops and restaurants are still loading", async ({
  page,
}) => {
  let answer = () => {};
  const wait = new Promise<void>((done) => (answer = done));
  await open(page, {
    hoodBusinesses: async (route) => {
      await wait;
      await route.fulfill({ json: HOOD_BUSINESSES });
    },
  });
  await tab(page, "Street requests").click();
  await expect(panel(page)).toContainText("180 street requests citywide");
  await panel(page).locator(".areas").getByRole("button", { name: "Ballard" }).click();
  await expect(topicCard(page, "Shops and restaurants")).toContainText("Loading…");
  answer();
  await expect(topicCard(page, "Shops and restaurants")).toContainText("1,211");
});

test("compares shops and restaurants for an address and neighborhoods", async ({ page }) => {
  await open(page);
  await compareAreas(page, "Ballard", "Madison Park");
  await search(page, "1 Pine St");
  const shopsRow = row(page, "Shops and restaurants");
  await expect(shopsRow.getByRole("listitem")).toHaveText([
    "ABallard1,211 in all, 150 per square mile.Restaurants: 86. Coffee, snacks and bakeries: 0. Bars: 0. Grocery and convenience stores: 0. Other shops: 1,125.",
    "BMadison Park0 in all, 0 per square mile.Restaurants: 0. Coffee, snacks and bakeries: 0. Bars: 0. Grocery and convenience stores: 0. Other shops: 0.",
    "C1 PINE ST1,166 within 0.5 miles.Restaurants: 90. Coffee, snacks and bakeries: 12. Bars: 7. Grocery and convenience stores: 1. Other shops: 1,056.",
  ]);
  await expect(shopsRow).toContainText("The middle Seattle address has 30 within 0.5 miles.");
  await expect(shopsRow).toContainText("The middle neighborhood has 36 per square mile.");
  // An address and a neighborhood use the same list, so it is credited once.
  await expect(
    comparison(page).getByRole("link", { name: "Seattle Business License" }),
  ).toHaveCount(1);
});

const inShort = (within: Locator) => within.getByRole("region", { name: "In short" });

test("sums up an address in plain English for the chosen period", async ({ page }) => {
  await open(page);
  await search(page);
  const summary = inShort(whatChanged(page));
  await expect(summary.getByRole("paragraph")).toHaveText([
    "Building permits are unusually low for Seattle, 53% below their 2024–2025 average. Over 1 year, they are unusually high.",
    "Street requests and fire and medical calls are not unusual over 90 days.",
  ]);
  await page.getByLabel("30 days").check();
  await expect(summary.getByRole("paragraph")).toHaveText([
    "Street requests and fire and medical calls are not unusual over 30 days. Building permits are too few to judge over 30 days.",
    "Over 1 year, building permits are unusually high.",
    "Over 90 days, building permits are unusually low.",
  ]);
});

test("sums up a neighborhood in plain English, without its hidden totals", async ({ page }) => {
  await open(page, { path: "/#ballard" });
  const summary = inShort(panel(page));
  const note = "The last 90 days, compared with the same dates in the years named.";
  await expect(summary.getByRole("paragraph")).toHaveText([
    "Street requests are 25% above their 2024–2025 average. Across Seattle, they are 20% above it. Requests about dumping rose the most. More requests can also mean more people reporting.",
    "Fire and medical calls are within 10% of their 2024–2025 average.",
    note,
  ]);
  await page.goto("/#madison-park");
  await expect(summary.getByRole("paragraph")).toHaveText([
    "Street requests are too few to judge. Fire and medical calls are left out, because some of their totals are hidden.",
    note,
  ]);
  await panel(page).getByRole("button", { name: "All of Seattle" }).click();
  await expect(summary).toHaveCount(0);
});

const standsOut = (page: Page) =>
  panel(page).getByRole("region", { name: "What stands out" });
const nextDoor = (page: Page) =>
  panel(page).getByRole("region", { name: "Wander next door" });

test("says what a neighborhood has more of than the others", async ({ page }) => {
  await open(page, { path: "/#ballard" });
  // Ballard has the most of each of these. Its park area and trips are second of three.
  await expect(standsOut(page).getByRole("listitem")).toHaveText([
    "3 parks with a play area The most of all 3 neighborhoods",
    "1 museum or sight The most of all 3 neighborhoods",
    "2 viewpoints The most of all 3 neighborhoods",
    "86 restaurants The most of all 3 neighborhoods",
  ]);
  await page.goto("/#madison-park");
  await expect(standsOut(page)).toContainText(
    "Nothing we count here is well above the rest of the city.",
  );
});

test("says how many neighborhoods have less, and names an area once", async ({ page }) => {
  // Five in all. Second has less than First, and more than the other three.
  const names = ["First", "Second", "Third", "Fourth/Long-Name", "Fifth"];
  // These layers have no figures for the made-up names.
  const down = (route: Route) => route.fulfill({ status: 500, json: {} });
  await open(page, {
    hoodCounts: down,
    hoodHomes: down,
    path: "/#second",
    outlines: (route) =>
      route.fulfill({
        json: {
          ...HOODS,
          neighborhoods: names.map((name) => ({
            ...HOODS.neighborhoods[0],
            name,
            district: "Central Area",
          })),
        },
      }),
    hoodParks: (route) =>
      route.fulfill({
        json: {
          ...HOOD_PARKS,
          neighborhoods: Object.fromEntries(
            names.map((name, i) => [
              name,
              { parks: 0, small_parks: 0, restrooms: 0, share: [0.1, 0.3, 0.2, 0.2, 0.4][i], play_areas: [4, 1, 0, 0, 0][i] },
            ]),
          ),
        },
      }),
  });
  await expect(standsOut(page).getByRole("listitem")).toHaveText([
    "30% of it is park 3 of the other 4 neighborhoods have less",
    "1 park with a play area 3 of the other 4 neighborhoods have none",
  ]);
  await expect(panel(page)).toContainText("Part of the Central Area. 1.3 square miles.");
  await page.goto("/#fourth-long-name");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Fourth/Long-Name");
});

test("leaves layers that fail out of what stands out", async ({ page }) => {
  const down = (route: Route) => route.fulfill({ status: 500, json: {} });
  await open(page, { path: "/#ballard", hoodBusinesses: down, hoodAttractions: down });
  await expect(standsOut(page).getByRole("listitem")).toHaveText([
    "3 parks with a play area The most of all 3 neighborhoods",
  ]);
});

test("wanders to the neighborhood next door, by keyboard", async ({ page }) => {
  await open(page, { path: "/#broadway" });
  await expect(nextDoor(page).getByRole("button")).toHaveText([
    "Madison Park, east",
    "Ballard, west",
  ]);
  await nextDoor(page).getByRole("button", { name: "Madison Park" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#madison-park$/);
  await expect(panel(page).getByRole("heading", { name: "Madison Park" })).toBeFocused();
  await expect(nextDoor(page).getByRole("button")).toHaveText(["Broadway, west"]);
});

const alike = (page: Page) =>
  panel(page).getByRole("region", { name: "Places like this one" });

/** Gives Madison Park the figures Ballard has. Broadway is between them. */
const TWINS: Options = Object.fromEntries(
  Object.entries({
    hoodTransit: HOOD_TRANSIT,
    hoodParks: HOOD_PARKS,
    hoodAttractions: HOOD_ATTRACTIONS,
    hoodBusinesses: HOOD_BUSINESSES,
  }).map(([key, json]) => [
    key,
    (route: Route) =>
      route.fulfill({
        json: {
          ...json,
          neighborhoods: { ...json.neighborhoods, "Madison Park": json.neighborhoods.Ballard },
        },
      }),
  ]),
);

test("suggests places like the open one, and shows their figures", async ({ page }) => {
  await open(page, { ...TWINS, path: "/#ballard" });
  const button = alike(page).getByRole("button");
  await expect(button).toHaveText([
    "Madison Park Both are near the middle of the city for places to eat and drink, park, transit, and sights.",
  ]);
  await expect(alike(page)).toContainText("Housing, land use and character are not compared.");
  await alike(page).getByText("How they compare").click();
  // 86 restaurants in 1.25 square miles is 69 each. Two viewpoints and a museum.
  await expect(alike(page).getByRole("row")).toHaveText([
    "Food and drinkParkWeekday tripsSights",
    "Ballard692.9%6303",
    "Madison Park692.9%6303",
  ]);
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#madison-park$/);
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Madison Park");
  await expect(button).toHaveText([/^Ballard/]);
  // Closed again, because it is about another place now.
  await expect(alike(page).getByRole("table")).toBeHidden();
});

test("says when no place is like the open one", async ({ page }) => {
  await open(page, { path: "/#ballard" });
  await expect(alike(page)).toContainText(
    "Ballard has its own mix. No place farther away than next door is close to it on food and drink, park, transit and sights all at once.",
  );
});

test("suggests no place when a layer it compares fails", async ({ page }) => {
  await open(page, {
    ...TWINS,
    path: "/#ballard",
    hoodParks: (route) => route.fulfill({ status: 500, json: {} }),
  });
  await expect(standsOut(page)).toBeVisible();
  await expect(alike(page)).toHaveCount(0);
});

test("a surprise opens another neighborhood each time", async ({ page }) => {
  await open(page);
  const button = panel(page).getByRole("button", { name: "Surprise me" });
  const heading = panel(page).getByRole("heading", { level: 2 });
  let before = await heading.textContent();
  for (let i = 0; i < 6; i++) {
    await button.click();
    await expect(heading).not.toHaveText(before!);
    before = await heading.textContent();
    expect(["Ballard", "Broadway", "Madison Park"]).toContain(before);
  }
});

const wants = (page: Page) => panel(page).getByRole("list", { name: "What you want" });
const matches = (page: Page) => panel(page).getByRole("list", { name: "Matches" });

test("finds neighborhoods that have everything picked, and goes back to them", async ({ page }) => {
  await open(page);
  await panel(page).getByRole("link", { name: "Find your kind of place" }).click();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Find your kind of place");
  await wants(page).getByRole("button", { name: "A play area" }).click();
  await expect(panel(page)).toContainText("2 neighborhoods have it.");
  await expect(matches(page).getByRole("listitem")).toHaveText([
    "Ballard 3 parks with a play area",
    "Broadway 2 parks with a play area",
  ]);
  // The keyboard stays on what was picked, so more can be added.
  await expect(wants(page).getByRole("button", { name: "A play area" })).toBeFocused();
  await wants(page).getByRole("button", { name: "A view" }).click();
  await expect(panel(page)).toContainText("1 neighborhood has both.");
  await expect(matches(page).getByRole("listitem")).toHaveText([
    "Ballard 2 viewpoints, 3 parks with a play area",
  ]);
  await expect(
    panel(page).getByRole("list", { name: "Just one thing short" }).getByRole("listitem"),
  ).toHaveText(["Broadway Missing a view: 0 viewpoints. 2 parks with a play area"]);
  await expect(page.locator(".legend-box li")).toHaveText([
    "Has it all",
    "One thing short",
    "More missing",
  ]);
  await expect(page).toHaveURL(/#find\/view\+play$/);

  await matches(page).getByRole("button", { name: /^Ballard/ }).click();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Ballard");
  await panel(page).getByRole("button", { name: "Back to what you picked" }).click();
  await expect(wants(page).getByRole("button", { pressed: true })).toHaveText(["A view", "A play area"]);

  // A layer's tab leaves the finder.
  await tab(page, "Parks").click();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Parks across Seattle");
});

test("says what the finder leaves out when a layer fails", async ({ page }) => {
  await open(page, {
    path: "/#find/view+play",
    hoodAttractions: (route) => route.fulfill({ status: 500, json: {} }),
  });
  await expect(panel(page)).toContainText("Not loaded, so left out: a view.");
  await expect(panel(page)).toContainText("2 neighborhoods have it.");
  await expect(wants(page).getByRole("button", { name: "A library" })).toBeDisabled();
});

test("opens on a welcome page, with the map one click away", async ({ page }) => {
  await open(page, { path: "/" });
  await expect(welcomeTitle(page)).toBeVisible();
  await expect(cityMap(page)).toHaveCount(0);
  const moods = page.getByRole("region", { name: "What are you in the mood for?" });
  // Only Ballard has a view. Ballard is the only place with a museum, and its
  // trips (630) beat the middle address (537).
  await expect(moods.getByRole("link", { name: "Somewhere with a view" })).toContainText(
    "1 neighborhood",
  );
  await expect(moods.getByRole("link", { name: "Museums without the car" })).toContainText(
    "1 neighborhood",
  );
  // Ballard has the only increase from an average of 20 or more.
  const news = page.getByRole("region", { name: "What is changing" });
  await expect(news.getByRole("listitem")).toContainText([
    "Street requests are up most in Ballard, 25% above the 2024–2025 average.",
  ]);
  await expect(news).toContainText("Sep 23, 2026 to Dec 21, 2026");
  // Fire and medical calls are not used to draw people in.
  await expect(news).not.toContainText("medical");

  await moods.getByRole("link", { name: "Somewhere with a view" }).click();
  await expect(matches(page).getByRole("listitem")).toHaveText(["Ballard 2 viewpoints"]);
  await page.goBack();
  await expect(welcomeTitle(page)).toBeFocused();
  await page.getByRole("link", { name: "Explore the map" }).click();
  await expect(cityMap(page)).toBeVisible();
});

test("offers neighborhoods to wander from the welcome page", async ({ page }) => {
  await open(page, { path: "/" });
  const wander = page.getByRole("region", { name: "Neighborhoods to wander" });
  await expect(wander.getByRole("listitem")).toHaveCount(3);
  await expect(wander.getByRole("link", { name: "Ballard" })).toContainText(
    "3 parks with a play area",
  );
  await expect(wander.getByRole("link", { name: "Madison Park" })).toContainText(
    "Part of the Capitol Hill area",
  );
  await wander.getByRole("link", { name: "Ballard" }).click();
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Ballard");
});

test("keeps the neighborhoods to wander until asked for others", async ({ page }) => {
  // Eight places, so there are four others to show.
  const [first] = HOODS.neighborhoods;
  const neighborhoods = Array.from({ length: 8 }, (_, i) => ({ ...first, name: `Place ${i}` }));
  await open(page, {
    path: "/",
    outlines: (route) => route.fulfill({ json: { ...HOODS, neighborhoods } }),
  });
  const cards = page
    .getByRole("region", { name: "Neighborhoods to wander" })
    .getByRole("listitem")
    .locator("strong");
  await expect(cards).toHaveCount(4);
  const before = await cards.allTextContents();
  await page.getByRole("link", { name: "Map", exact: true }).click();
  await expect(cityMap(page)).toBeVisible();
  await page.goBack();
  await expect(cards).toHaveText(before);
  await page.getByRole("button", { name: "Show me others" }).click();
  await expect(cards.first()).not.toHaveText(before[0]);
  const after = await cards.allTextContents();
  expect(after.filter((name) => before.includes(name))).toEqual([]);
});

test("searches from the welcome page", async ({ page }) => {
  await open(page, { path: "/" });
  await search(page);
  await expect(card(page)).toBeVisible();
});

test("keeps the welcome page when figures fail, and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const down = (route: Route) => route.fulfill({ status: 500, json: {} });
  await open(page, {
    path: "/",
    outlines: down,
    hoodCounts: down,
    hoodParks: down,
    hoodBusinesses: down,
    hoodAttractions: down,
  });
  await expect(welcomeTitle(page)).toBeVisible();
  await expect(page.getByRole("link", { name: "Kids in tow" })).toContainText("See where");
  await expect(page.getByRole("region", { name: "What is changing" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Surprise me" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("plays a guessing game, and says where to go next", async ({ page }) => {
  await open(page, { path: "/#play" });
  const game = page.locator(".play");
  const choices = game.locator(".choices").getByRole("button");
  await expect(game.getByRole("heading", { level: 3 })).toHaveText("Which neighborhood is lit up?");
  // In words too, for someone who cannot see the map.
  await expect(game).toContainText("It is next to");
  let rounds = 0;
  while (await choices.count()) {
    await choices.first().click();
    await expect(game.getByRole("status")).not.toBeEmpty();
    await expect(choices.first()).toBeDisabled();
    const next = game.getByRole("button", { name: /^(Next|See how you did)$/ });
    await expect(next).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(game.getByRole("heading", { level: 3 })).toBeFocused();
    rounds++;
  }
  await expect(game.getByRole("heading", { level: 3 })).toHaveText(
    new RegExp(`^You got \\d of ${rounds}$`),
  );
  await expect(game.locator(".visited").getByRole("listitem")).toHaveCount(rounds);
  await game.getByRole("button", { name: "Play again" }).click();
  await expect(choices.first()).toBeEnabled();
  await expect(game.getByRole("heading", { level: 3 })).toBeFocused();
});

test("shows each question from the top on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  // Enough places for all six questions.
  const [first] = HOODS.neighborhoods;
  const neighborhoods = Array.from({ length: 8 }, (_, i) => ({ ...first, name: `Place ${i}` }));
  await open(page, {
    path: "/",
    outlines: (route) => route.fulfill({ json: { ...HOODS, neighborhoods } }),
  });
  const play = page.getByRole("link", { name: "Play" });
  await play.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(300);
  await play.click();
  const game = page.locator(".play");
  const bar = (await page.locator(".top").boundingBox())!.height;
  const seen = async (part: string) => {
    const box = (await game.locator(part).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(bar);
    expect(box.y + box.height).toBeLessThanOrEqual(667);
  };
  await expect(game.getByRole("heading", { level: 2 })).toBeFocused();
  await seen("h2");
  for (let round = 1; round <= 4; round++) {
    await seen(".city-shape");
    await seen("h3");
    await seen(".choices li:first-child, .choices button:first-child");
    await game.locator(".choices button").first().click();
    await game.getByRole("button", { name: "Next" }).click();
    await expect(game.getByRole("heading", { level: 3 })).toBeFocused();
  }
  await seen(".city-shape");
});

test("says so when the game has no neighborhoods to ask about", async ({ page }) => {
  await open(page, {
    path: "/#play",
    outlines: (route) => route.fulfill({ status: 500, json: {} }),
  });
  await expect(page.locator(".play")).toContainText("they are not available right now");
});

test("does not call a place without a price a no", async ({ page }) => {
  // The city's median is $640,000. Madison Park had 9 sales, too few for a price.
  await open(page, { path: "/#find/price" });
  await expect(matches(page).getByRole("listitem")).toHaveText([
    "Ballard $540,000 median home price",
  ]);
  const why =
    "1 neighborhood had too few sales to say about lower home prices, so it is left out.";
  await expect(panel(page)).toContainText(why);
  const key = page.locator(".legend-box");
  await expect(key.getByRole("listitem")).toHaveText(["Has it", "Does not"]);
  await expect(key).toContainText("Striped: too few sales to say.");
  await wants(page).getByRole("button", { name: "A library" }).click();
  await expect(panel(page)).toContainText(why);
  await expect(
    panel(page).getByRole("list", { name: "Just one thing short" }),
  ).not.toContainText("Missing lower home prices: too few");
  // Without that pick there is nothing left unsaid.
  await wants(page).getByRole("button", { name: "Lower home prices" }).click();
  await expect(panel(page)).not.toContainText("too few sales");
  await expect(key).not.toContainText("Striped");
});

test("moves the keyboard to the finder's title, and back to the map's", async ({ page }) => {
  await open(page);
  await panel(page).getByRole("link", { name: "Find your kind of place" }).focus();
  await page.keyboard.press("Enter");
  const title = panel(page).getByRole("heading", { level: 2 });
  await expect(title).toHaveText("Find your kind of place");
  await expect(title).toBeFocused();
  await panel(page).getByRole("link", { name: "All of Seattle" }).focus();
  await page.keyboard.press("Enter");
  await expect(title).toHaveText("Home prices across Seattle");
  await expect(title).toBeFocused();
  // A tab that leaves the finder keeps the keyboard.
  await panel(page).getByRole("link", { name: "Find your kind of place" }).click();
  await tab(page, "Parks").click();
  await expect(title).toHaveText("Parks across Seattle");
  await expect(tab(page, "Parks")).toBeFocused();
});

/**
 * One tile of the background, z14 2624/5722, as OpenStreetMap's data comes. In
 * the middle of Broadway: Corner Cafe twice, Nail Place (a beauty salon), Law
 * Office, and a gift shop with no name. North of the address: Pine Grill.
 */
const TILE = [
  "Go4CCgNwb2kSERIGAAABAAIBGAEiBQnONtAaEhESBgAAAQACARgBIgUJzjbQGhIREgYAAgEDAgQYASIFCc42",
  "0BoSERIGAAUBBgIHGAEiBQnONtAaEg8SBAACAQgYASIFCc420BoSERIGAAkBCQIKGAEiBQmGKIIFGgVjbGFz",
  "cxoIc3ViY2xhc3MaBG5hbWUiBgoEY2FmZSINCgtDb3JuZXIgQ2FmZSIGCgRzaG9wIggKBmJlYXV0eSIMCgpO",
  "YWlsIFBsYWNlIggKBm9mZmljZSIICgZsYXd5ZXIiDAoKTGF3IE9mZmljZSIGCgRnaWZ0IgwKCnJlc3RhdXJh",
  "bnQiDAoKUGluZSBHcmlsbCiAIHgC",
].join("");

/** A background with shops in it, and nothing else. */
const withShops = (route: Route) => {
  const url = route.request().url();
  if (url.includes("/tiles/"))
    return url.endsWith("/14/2624/5722")
      ? route.fulfill({ body: Buffer.from(TILE, "base64") })
      : route.fulfill({ status: 204 });
  return route.fulfill({
    json: {
      version: 8,
      sources: {
        openmaptiles: {
          type: "vector",
          tiles: ["https://example.org/tiles/{z}/{x}/{y}"],
          maxzoom: 14,
        },
      },
      layers: [],
    },
  });
};

const popupCard = (page: Page) => page.locator(".maplibregl-popup:not(.tip)");

/** Broadway's middle on the map, which leaves room for its controls. */
async function middleOfBroadway(page: Page) {
  const box = (await cityMap(page).boundingBox())!;
  return {
    x: box.x + box.width / 2 + (box.width > 800 ? 84 : 0),
    // The key at the bottom takes more room on a phone.
    y: box.y + box.height / 2 + (box.width < 600 ? -24 : 20),
  };
}

async function clickMiddle(page: Page, text: string) {
  await expect(async () => {
    const { x, y } = await middleOfBroadway(page);
    await page.mouse.click(x, y);
    await expect(popupCard(page)).toContainText(text, { timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

test("names a shop under the pointer, and links to it when selected", async ({ page }) => {
  await open(page, { path: "/#broadway", map: withShops });
  await tab(page, "Shops").click();
  const legend = page.locator(".legend-box");
  await expect(legend).toContainText("The dots come from OpenStreetMap");
  await expect(legend.getByRole("listitem")).toHaveText([
    "Restaurants",
    "Coffee, snacks and bakeries",
    "Bars",
    "Grocery and convenience stores",
    "Other shops",
  ]);
  const tip = page.locator(".tip");
  await expect(async () => {
    const { x, y } = await middleOfBroadway(page);
    await page.mouse.move(x + Math.random(), y);
    await expect(tip).toHaveText("Corner Cafe", { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await clickMiddle(page, "Corner Cafe");
  await expect(tip).toHaveCount(0);
  // Once, although two tiles can hold it, and without the salon or the office.
  await expect(popupCard(page).locator("strong")).toHaveText(["Corner Cafe"]);
  await expect(popupCard(page)).toContainText(
    "Coffee, snacks and bakeries. Listed in OpenStreetMap.",
  );
  const links = popupCard(page).getByRole("link");
  await expect(links).toHaveText(["Google Maps", "Apple Maps"]);
  const urls = await links.evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
  expect(urls[0]).toMatch(
    /^https:\/\/www\.google\.com\/maps\/search\/Corner%20Cafe\/@47\.600\d+,-122\.325\d+,18z$/,
  );
  expect(urls[1]).toMatch(
    /^https:\/\/maps\.apple\.com\/\?q=Corner%20Cafe&ll=47\.600\d+,-122\.325\d+$/,
  );
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("rel", "noreferrer");
    await expect(link).toHaveAttribute("target", "_blank");
  }
  // The shops go with their tab.
  await tab(page, "Transit").click();
  await expect(popupCard(page)).toHaveCount(0);
  const { x, y } = await middleOfBroadway(page);
  await page.mouse.click(x, y);
  await page.waitForTimeout(300);
  await expect(popupCard(page)).toHaveCount(0);
});

test("marks shops on an address's map, only inside the circle", async ({ page }) => {
  await open(page, { map: withShops });
  await search(page);
  await onMap(page, "Shops").check();
  await expect(page.getByText("The dots come from OpenStreetMap")).toBeVisible();
  // 0.005 degrees north of the address.
  const popup = popupCard(page);
  await expect(async () => {
    await clickAt(page, 0.3455);
    await expect(popup).toContainText("Pine Grill", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(popup.getByRole("link")).toHaveText(["Google Maps", "Apple Maps"]);
  await onMap(page, "Permits").check();
  await expect(popup).toHaveCount(0);
});

test("draws an open neighborhood's parks, and says what one has", async ({ page }) => {
  const asked: string[] = [];
  await open(page, {
    path: "/#broadway",
    areaParks: (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("name")!);
      return route.fulfill({
        json: {
          parks: [
            {
              name: "Hill Park",
              small: false,
              features: ["restrooms"],
              outline: box(-122.328, 47.597, -122.322, 47.603),
            },
          ],
        },
      });
    },
  });
  await expect(tab(page, "Home prices")).toBeVisible();
  expect(asked).toEqual([]);
  await tab(page, "Parks").click();
  const legend = page.locator(".legend-box");
  await expect(legend).toContainText("10.5% of its area is park");
  await expect(legend).toContainText("Select a park to see what it has.");
  expect(asked).toEqual(["Broadway"]);
  await clickMiddle(page, "Hill Park");
  await expect(popupCard(page)).toContainText("Restrooms.");
  await expect(popupCard(page).getByRole("link").first()).toHaveAttribute(
    "href",
    "https://www.google.com/maps/search/Hill%20Park/@47.600000,-122.325000,18z",
  );
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Broadway");
});

test("links a place to visit to its own site, or to a map without one", async ({ page }) => {
  await open(page, {
    path: "/#broadway",
    hoodAttractions: (route) =>
      route.fulfill({
        json: {
          ...HOOD_ATTRACTIONS,
          neighborhoods: {
            ...HOOD_ATTRACTIONS.neighborhoods,
            Broadway: [
              hoodPlace("museums_and_sights", "Hill Museum", {
                website: "https://example.org/hill",
                open: "Sundays",
              }),
              hoodPlace("viewpoints", "Hill View"),
            ],
          },
        },
      }),
  });
  await tab(page, "Places").click();
  await clickMiddle(page, "Hill Museum");
  await expect(popupCard(page)).toContainText("Museum or sight. Open: Sundays.");
  await expect(popupCard(page).getByRole("link")).toHaveText([
    "Visit its site",
    "Google Maps",
    "Apple Maps",
  ]);
  await expect(popupCard(page).getByRole("link").first()).toHaveAttribute(
    "href",
    "https://example.org/hill",
  );
});

const withPermits = (route: Route) =>
  route.fulfill({
    json: {
      layers: [
        ...HOOD_COUNTS.layers,
        hoodLayer(
          "building_permits",
          "Building Permits",
          { ...area(20, [20, 20], 20, 0), by_kind: { demolition: area(9, [9, 9], 9, null) } },
          Object.fromEntries(
            HOODS.neighborhoods.map(({ name }) => [
              name,
              {
                ...area(2, [2, 2], 2, null),
                per_square_mile: 2,
                by_kind: { demolition: area(1, [1, 1], 1, null) },
              },
            ]),
          ),
        ),
      ],
      not_loaded: [],
    },
  });

test("marks each permit in an open neighborhood, for the period and kind chosen", async ({
  page,
}) => {
  const asked: string[] = [];
  const here = { latitude: 47.6, longitude: -122.325 };
  await open(page, {
    path: "/#broadway",
    hoodCounts: withPermits,
    areaPermits: (route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(`${query.get("name")} ${query.get("days")}`);
      return route.fulfill({
        json: {
          period: REPORT.period,
          permits: query.get("days") === "30"
            ? []
            : [
                { ...permit("NEW", "new_building"), ...here },
                { ...permit("GONE", "demolition"), ...here, url: null },
              ],
        },
      });
    },
  });
  await tab(page, "Permits").click();
  const legend = page.locator(".legend-box");
  await expect(legend.getByRole("listitem")).toHaveText([
    "New building",
    "Addition or alteration",
    "Demolition",
    "Other",
  ]);
  await clickMiddle(page, "NEW TEST ST");
  await expect(popupCard(page).locator("strong")).toHaveText(["GONE TEST ST", "NEW TEST ST"]);
  await expect(popupCard(page)).toContainText("Demolition, issued Dec 1, 2026.");
  // Only the one with a record has a link.
  await expect(popupCard(page).getByRole("link")).toHaveText(["City record"]);
  await expect(popupCard(page).getByRole("link")).toHaveAttribute("href", "https://example.org/NEW");
  await page.getByLabel("30 days").check();
  await expect(legend).toContainText("No permits in this period.");
  await expect(popupCard(page)).toHaveCount(0);
  expect(asked).toEqual(["Broadway 90", "Broadway 30"]);
});

test("writes the price on an open neighborhood and the ones in view, with no shading", async ({
  page,
}) => {
  await open(page, { path: "/#broadway" });
  const tags = page.locator(".price-tag");
  await expect(page.locator(".price-tag.here")).toHaveText("$1.3MBroadway");
  await expect(page.locator(".legend-box")).toContainText("Single sales are not shown.");
  await cityMap(page).getByRole("button", { name: "Zoom out" }).click();
  await expect(tags.filter({ hasText: "Ballard" })).toHaveText("$540KBallard");
  await expect(tags.filter({ hasText: "Madison Park" })).toHaveText("Too few salesMadison Park");
  await tab(page, "Transit").click();
  await expect(tags).toHaveCount(0);
  await tab(page, "Home prices").click();
  await expect(page.locator(".price-tag.here")).toBeVisible();
  await panel(page).getByRole("button", { name: "All of Seattle" }).click();
  await expect(tags).toHaveCount(0);
});

test("says so when parks or permits cannot be drawn, and keeps the rest", async ({ page }) => {
  const fail = (route: Route) =>
    route.fulfill({ status: 503, json: { detail: "Database unavailable" } });
  await open(page, {
    path: "/#broadway",
    hoodCounts: withPermits,
    areaParks: fail,
    areaPermits: fail,
  });
  const legend = page.locator(".legend-box");
  await tab(page, "Parks").click();
  await expect(legend).toContainText("Parks on the map: Database unavailable");
  await expect(legend).toContainText("10.5% of its area is park");
  await tab(page, "Permits").click();
  await expect(legend).toContainText("Permits on the map: Database unavailable");
});

test("leaves a card's links and close button clear on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { path: "/#broadway", map: withShops });
  await tab(page, "Shops").click();
  const legend = page.locator(".legend-box");
  await expect(legend).toContainText("The dots come from OpenStreetMap");
  await clickMiddle(page, "Corner Cafe");
  await expect(legend).toBeHidden();
  // Each stops here if anything else would get the tap.
  for (const link of await popupCard(page).getByRole("link").all())
    await link.click({ trial: true, timeout: 2_000 });
  await popupCard(page).getByRole("button", { name: "Close popup" }).click();
  await expect(legend).toBeVisible();
});

test("keeps what the pointer says clear of the tabs", async ({ page }) => {
  await open(page, { path: "/#broadway" });
  await tab(page, "Transit").click();
  const tabs = (await page.locator(".tabs").boundingBox())!;
  const tip = page.locator(".tip");
  const { x } = await middleOfBroadway(page);
  await expect(async () => {
    // Close enough that there is no room for it above the pointer.
    await page.mouse.move(x + Math.random(), tabs.y + tabs.height + 25);
    await expect(tip).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  const box = (await tip.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
});

/** How far along the bottom of the header the ferry is, from 0 to 1. */
const ferryAt = (page: Page) =>
  page.locator(".waterline").evaluate((water) => {
    const [all, ferry] = [water, water.querySelector("svg")!].map((one) =>
      one.getBoundingClientRect(),
    );
    return (ferry.left - all.left) / all.width;
  });

test("sails the header's ferry to each page, then stops", async ({ page }) => {
  await open(page, { path: "/" });
  expect(await ferryAt(page)).toBeCloseTo(0.16, 2);
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.locator(".band .scene")).toBeVisible();
  await expect.poll(() => ferryAt(page), { timeout: 7_000 }).toBeCloseTo(0.5, 2);
  // Moving for five seconds or more would need a way to stop it.
  const seconds = await page
    .locator(".waterline .route")
    .evaluate((route) => parseFloat(getComputedStyle(route).transitionDuration));
  expect(seconds).toBeLessThan(5);
});

test("keeps the ferries still for people who ask for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, { path: "/", transit: () => new Promise(() => {}) });
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.locator(".band")).toBeVisible();
  expect(await ferryAt(page)).toBeCloseTo(0.5, 2);
  await page.goto("/");
  await search(page);
  const crossing = page.locator(".crossing .route").first();
  await expect(crossing).toBeVisible();
  expect(await crossing.evaluate((route) => route.getAnimations().length)).toBe(0);
});

test("shows a ferry crossing while an address loads, then takes it away", async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await open(page, {
    path: "/",
    transit: async (route) => {
      await held;
      await route.fulfill({ json: TRANSIT });
    },
  });
  await search(page);
  const wait = page.locator(".page-head ~ .card .crossing");
  await expect(wait).toBeVisible();
  expect(await wait.locator(".route").evaluate((route) => route.getAnimations().length)).toBe(1);
  // The words are what a screen reader gets.
  await expect(message(page)).toHaveText("Loading…");
  answer();
  await expect(page.locator(".crossing")).toHaveCount(0);
});

test("draws Seattle behind a place's name, and the logo loads", async ({ page }) => {
  await open(page, { path: "/#broadway" });
  await expect(panel(page).locator(".hero .scene")).toBeVisible();
  await expect(page.locator(".band")).toHaveCount(0);
  const logo = page.locator(".mark");
  expect(await logo.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /logo\.svg/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aspect Seattle");
});

test("keeps the header's ferry clear of the search box and links", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, { path: "/" });
  for (const width of [360, 834, 900, 1100, 1290, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const ferry = (await page.locator(".waterline svg").boundingBox())!;
    for (const part of [".top form", ".top nav", ".top h1"]) {
      const box = (await page.locator(part).first().boundingBox())!;
      const beside = box.x >= ferry.x + ferry.width || box.x + box.width <= ferry.x;
      if (!beside) expect(ferry.y, `${part} at ${width}`).toBeGreaterThanOrEqual(box.y + box.height);
    }
  }
});

test("opens an address to each topic's main figure, comparison, dates and source", async ({
  page,
}) => {
  await open(page);
  await search(page);
  for (const text of [
    "12 building permits issued within 0.5 miles",
    "Sep 22, 2026 to Dec 20, 2026",
    "The 2024–2025 average is about 7.5 for the same dates each year.",
    "Source: Building Permits, Test publisher.",
  ])
    await expect(card(page).getByText(text)).toBeVisible();
  for (const [name, text] of [
    ["Home prices", "The citywide median is $640,000."],
    ["Home prices", "Compare one kind of home at a time"],
    ["Fire and medical activity", "stop appearing after May 31, 2025"],
    ["Transit", `The middle Seattle address has ${TRANSIT.citywide.weekday}.`],
    ["Parks", `The middle Seattle address has ${PARKS.citywide.parks}.`],
    ["Apartment rents", "The middle Seattle tract has a typical rent of $2,000."],
  ])
    await expect(page.getByRole("region", { name, exact: true }).getByText(text)).toBeVisible();
  await expect(page.locator(".address-page table").filter({ visible: true })).toHaveCount(0);
  await expect(page.locator(".address-page figure").filter({ visible: true })).toHaveCount(0);
});

test("opens a card by its own line, by its button at the top, or with the rest", async ({
  page,
}) => {
  await open(page);
  await search(page);
  const permits = card(page).getByRole("table", { name: "Is that unusual?" });
  const parks = parksCard(page).getByRole("table");
  await card(page).getByText("More about building permits").click();
  await expect(permits).toBeVisible();
  await expect(parks).toBeHidden();

  // Another period loads the cards again, and the open one stays open.
  await page.getByLabel("1 year").check();
  await expect(permits).toBeVisible();
  await expect(parks).toBeHidden();

  await page
    .getByRole("navigation", { name: "On this page" })
    .getByRole("button", { name: "Parks" })
    .click();
  await expect(parks).toBeVisible();

  // A list inside a card opens and closes without closing the card.
  await card(page).getByText("Show 2 more").click();
  await card(page).getByText("Show 2 more").click();
  await expect(permits).toBeVisible();

  await page.getByRole("button", { name: "Open every topic" }).click();
  await expect(streetCard(page).getByRole("table").first()).toBeVisible();
  await page.getByRole("button", { name: "Close every topic" }).click();
  await expect(page.locator(".address-page table").filter({ visible: true })).toHaveCount(0);
});

test("says what failed to update without opening the sources", async ({ page }) => {
  const [first, ...others] = CHANGES.layers;
  await open(page, {
    changes: (route) =>
      route.fulfill({
        json: {
          ...CHANGES,
          layers: [{ ...first, source: { ...first.source, last_attempt_failed: true } }, ...others],
        },
      }),
  });
  await search(page);
  await expect(whatChanged(page).getByText(/^The latest update failed for/)).toHaveText(
    "The latest update failed for street requests, so these are the last figures we could confirm.",
  );
});

test("shows the change in how calls are recorded when calls dropped", async ({ page }) => {
  await open(page, {
    changes: (route) =>
      route.fulfill({
        json: {
          ...CHANGES,
          layers: CHANGES.layers.map((layer) =>
            layer.key === "fire_calls"
              ? { ...layer, periods: layer.periods.map((one) => ({ ...one, change: one.days === 30 ? 0.2 : -0.2 })) }
              : layer,
          ),
        },
      }),
  });
  await search(page);
  const note = whatChanged(page).getByText("stop appearing after May 31, 2025");
  await expect(note).toBeVisible();
  await expect(whatChanged(page).getByText("Unusual does not mean good or bad.")).toBeVisible();
  await page.getByLabel("30 days").check();
  await expect(note).toBeHidden();
  // The other periods still have fewer, so their table says it too.
  await whatChanged(page).getByText("See all four periods at once").click();
  await expect(note).toBeVisible();
});

test("keeps an open address page within the smallest phone, with one row of topics", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  await search(page);
  await openTopics(page);
  await expect(placesCard(page).getByRole("table")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBe(0);
  const row = page.getByRole("navigation", { name: "On this page" });
  expect((await row.boundingBox())!.height).toBeLessThan(60);
});

test("keeps a search typed while the page is still loading", async ({ page }) => {
  // Runs in the moment between the first render and learning the address bar.
  await page.addInitScript(() => {
    const listen = window.addEventListener;
    window.addEventListener = function (this: Window, ...args: unknown[]) {
      if (args[0] === "hashchange" && !document.querySelector("[data-typed]")) {
        const box = document.querySelector<HTMLInputElement>("#address")!;
        box.dataset.typed = "";
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, "1 Pine St");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return Reflect.apply(listen, this, args);
    } as typeof window.addEventListener;
  });
  await open(page);
  await expect(page.locator("#address[data-typed]")).toHaveValue("1 Pine St");
  await page.waitForTimeout(300);
  await expect(page.locator("#address")).toHaveValue("1 Pine St");
});

test("fits the site's name beside the links on the smallest phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, { path: "/#broadway" });
  await page.getByRole("button", { name: "Add to comparison" }).click();
  await expect(page.locator(".top .count")).toBeVisible();
  const name = page.getByRole("heading", { level: 1 }).getByRole("link");
  const [text, links] = [
    await name.evaluate((link) => {
      const range = document.createRange();
      range.selectNodeContents(link);
      return range.getBoundingClientRect().right;
    }),
    (await page.getByRole("navigation", { name: "Main" }).boundingBox())!,
  ];
  expect(text).toBeLessThanOrEqual(links.x);
  expect(links.x + links.width).toBeLessThanOrEqual(320);
});

test("keeps the chosen topic in sight above an address's map on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await search(page);
  const row = page.getByRole("group", { name: "On the map" });
  const inSight = async (name: string) => {
    const [all, one] = [
      (await row.boundingBox())!,
      (await row.locator("label", { hasText: name }).boundingBox())!,
    ];
    return one.x >= all.x && one.x + one.width <= all.x + all.width;
  };
  await expect(onMap(page, "Street requests")).toBeChecked();
  expect((await row.boundingBox())!.height).toBeLessThan(60);
  await expect.poll(() => inSight("Street requests")).toBe(true);
  // Opening an address moves the keyboard to its title, which can scroll a little.
  await expect(
    page.locator(".address-page").getByRole("heading", { name: "1 PINE ST" }).first(),
  ).toBeFocused();
  // Clicking scrolls to the row first, so that is not counted.
  await onMap(page, "Shops").scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await onMap(page, "Shops").check();
  await expect.poll(() => inSight("Shops")).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

test("says why an address is gone after a reload", async ({ page }) => {
  await open(page);
  await search(page);
  await expect(card(page)).toBeVisible();
  await page.reload();
  await expect(message(page)).toHaveText(
    "This page forgets an address when it reloads or starts over. Search for it again.",
  );
  await expect(page.locator(".found")).toBeInViewport();
  await search(page);
  await expect(message(page)).toContainText("Showing results near 1 PINE ST.");
  await page.getByRole("link", { name: "Map", exact: true }).click();
  await expect(message(page)).toHaveText("");
});

test("offers what a part of a name or a misspelling could mean", async ({ page }) => {
  const sent: string[] = [];
  await open(page, {
    address: (route) => {
      sent.push(route.request().postDataJSON().address);
      return route.fulfill({ json: { matches: [PINE] } });
    },
  });
  await expect(page.locator(".tabs")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /^Ballard/ }).first()).toBeVisible();
  await search(page, "Balard");
  await expect(message(page)).toHaveText(
    "No neighborhood is called “Balard”. Did you mean this one?",
  );
  await expect(page.getByLabel("Seattle address")).toHaveValue("Balard");
  await page
    .getByRole("list", { name: "Matching neighborhoods" })
    .getByRole("button", { name: "Ballard" })
    .click();
  await expect(panel(page).getByRole("heading", { name: "Ballard", level: 2 })).toBeVisible();
  await expect(message(page)).toHaveText("");

  await search(page, "Space Needle");
  await expect(message(page)).toHaveText(
    "No neighborhood is called “Space Needle”. Check the spelling, or search for a street address with its number.",
  );
  // Names stay on the page. Only something with a number is looked up.
  expect(sent).toEqual([]);
  await search(page, "1 Pine St");
  await expect(card(page)).toBeVisible();
  expect(sent).toEqual(["1 Pine St"]);
});

test("puts two places side by side on a phone, under their names", async ({ page }) => {
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    await compareAreas(page, "Ballard", "Broadway");
    const row = page.getByRole("region", { name: "Home prices" }).getByRole("listitem");
    const [one, two] = [(await row.nth(0).boundingBox())!, (await row.nth(1).boundingBox())!];
    expect(two.y).toBe(one.y);
    expect(two.x).toBeGreaterThanOrEqual(one.x + one.width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBe(0);
    // A short name is not broken over two lines.
    const name = page.locator(".places").getByText("Broadway", { exact: true });
    expect((await name.boundingBox())!.height).toBeLessThan(30);
    await page.reload();
  }
});

test("draws the ranges of calls each darker than the last, and none like water", async ({
  page,
}) => {
  await open(page, { fire: { map: CALL_MAP } });
  await search(page);
  await onMap(page, "Fire and medical").check();
  const key = page.getByRole("list", { name: "Fire and medical calls in each square" });
  await expect(key.getByRole("listitem")).toHaveText([
    "20 to 49",
    "50 to 99",
    "100 to 199",
    "200 to 499",
    "500 or more",
    "Not shown",
  ]);
  // From 0 to 255, on a screen's red, green and blue.
  const shades = await key.locator(".swatch:not(.striped)").evaluateAll((all) =>
    all.map((one) => {
      const pen = document.createElement("canvas").getContext("2d")!;
      pen.fillStyle = getComputedStyle(one).backgroundColor;
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }),
  );
  expect(shades).toHaveLength(5);
  // The quiet maps' water, "#dfe7e9".
  const water = [223, 231, 233];
  shades.forEach((shade, i) => {
    expect(Math.hypot(...shade.map((value, j) => value - water[j]))).toBeGreaterThan(12);
    if (i) expect(shades[i - 1][0] - shade[0]).toBeGreaterThanOrEqual(8);
  });
});

test("draws a range of calls in the same shade over water as over land", async ({ page }) => {
  const shadeOver = async (background: string) => {
    await open(page, {
      fire: { map: CALL_MAP },
      map: (route) =>
        route.fulfill({
          json: {
            version: 8,
            sources: {},
            layers: [
              { id: "ground", type: "background", paint: { "background-color": background } },
            ],
          },
        }),
    });
    await search(page);
    await onMap(page, "Fire and medical").check();
    // The square is drawn once it can be selected.
    await clickNorth(page);
    const popup = page.locator(".maplibregl-popup");
    await popup.getByRole("button", { name: "Close popup" }).click();
    await expect(popup).toHaveCount(0);
    return colorAt(page, 0.3, 0.1);
  };
  const overLand = await shadeOver("#f2f3f0");
  // Its plum shows: less green than red, unlike the land.
  const [red, green] = overLand.split(",").map(Number);
  expect(red - green).toBeGreaterThan(5);
  expect(await shadeOver("#dfe7e9")).toBe(overLand);
});

test("leaves the keyboard in a search box in use while the page loads", async ({ page }) => {
  // Runs in the moment between the first render and learning the address bar.
  await page.addInitScript(() => {
    const listen = window.addEventListener;
    window.addEventListener = function (this: Window, ...args: unknown[]) {
      if (args[0] === "hashchange")
        document.querySelector<HTMLInputElement>("#address:not(:focus)")?.focus();
      return Reflect.apply(listen, this, args);
    } as typeof window.addEventListener;
  });
  await open(page, { path: "/#compare" });
  await expect(comparison(page)).toContainText("Add two places");
  await expect(page.locator("#address")).toBeFocused();
  // Later pages still move it to their title.
  await page.evaluate(() => (location.hash = "play"));
  await expect(page.locator(".play").getByRole("heading", { level: 2 })).toBeFocused();
});

test("keeps what the Tab key reaches out from under the header", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await open(page);
  await search(page);
  await expect(card(page)).toBeVisible();
  const bar = (await page.locator(".top").boundingBox())!.height;
  // From the end of the page back up, where each link comes in under the header.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.locator(".address-page").locator("a, button, summary").last().focus();
  let tops = 0;
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Shift+Tab");
    const top = await page.evaluate(() => {
      const one = document.activeElement!;
      // The map stays in place beside the cards.
      return one.closest(".top, .address-map") ? null : one.getBoundingClientRect().top;
    });
    if (top === null) continue;
    tops++;
    expect(top).toBeGreaterThanOrEqual(bar);
  }
  expect(tops).toBeGreaterThan(10);
});

test("opens each page at its top", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await search(page);
  await expect(card(page)).toBeVisible();
  const down = async () => {
    await page.evaluate(() => scrollTo(0, 1500));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
  };
  await down();
  await page.evaluate(() => (location.hash = "play"));
  await expect(page.locator(".play")).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect(card(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("keeps the page still while someone types in the header", async ({ page }) => {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await open(page);
    await search(page);
    await expect(card(page)).toBeVisible();
    await page.evaluate(() => scrollTo(0, 1500));
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(300);
    await page.locator("#address").click();
    await page.keyboard.type("Ball");
    await expect(page.locator("#address")).toHaveValue(/Ball/);
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await page.reload();
  }
});

test("keeps what the Tab key reaches out from under two places' names", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await compareAreas(page, "Ballard", "Broadway");
  const links = page.locator(".compare").locator("a, summary");
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await links.last().focus();
  const names = page.locator(".places");
  let seen = 0;
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Shift+Tab");
    const top = await page.evaluate(() => {
      const one = document.activeElement!;
      return one.matches(".compare :is(a, summary)") ? one.getBoundingClientRect().top : null;
    });
    if (top === null) break;
    seen++;
    const { y, height } = (await names.boundingBox())!;
    expect(top).toBeGreaterThanOrEqual(y + height);
  }
  expect(seen).toBeGreaterThan(5);
});

test("holds a name searched before the neighborhoods have loaded", async ({ page }) => {
  let answer = () => {};
  const ready = new Promise<void>((resolve) => (answer = resolve));
  const sent: string[] = [];
  await open(page, {
    outlines: async (route) => {
      await ready;
      await route.fulfill({ json: HOODS });
    },
    address: (route) => {
      sent.push(route.request().url());
      return route.fulfill({ status: 404, json: { detail: "Address not found" } });
    },
  });
  await search(page, "Ballard");
  await expect(message(page)).toHaveText("Loading…");
  answer();
  await expect(panel(page).getByRole("heading", { name: "Ballard", level: 2 })).toBeVisible();
  await expect(message(page)).toHaveText("");
  expect(sent).toEqual([]);
});

test("keeps an open address when a name is unknown, and names the area of its guesses", async ({
  page,
}) => {
  await open(page);
  await search(page);
  await expect(card(page)).toBeVisible();
  await search(page, "Capital Hill");
  await expect(message(page)).toHaveText(
    "No neighborhood is called “Capital Hill”. Did you mean one of these in Capitol Hill?",
  );
  await expect(card(page)).toBeVisible();
  await search(page, "Space Needle");
  await expect(message(page)).toContainText("No neighborhood is called “Space Needle”.");
  await expect(card(page)).toBeVisible();
});

test("lines up two places' figures on a phone, however long their names", async ({ page }) => {
  await page.setViewportSize({ width: 336, height: 844 });
  const neighborhoods = HOODS.neighborhoods.map((one) =>
    one.name === "Broadway" ? { ...one, name: "Central Business District" } : one,
  );
  await open(page, {
    outlines: (route) => route.fulfill({ json: { ...HOODS, neighborhoods } }),
  });
  await compareAreas(page, "Ballard", "Central Business District");
  const names = page.getByRole("region", { name: "Home prices" }).locator(".who");
  await expect(names).toHaveCount(2);
  const [one, two] = [(await names.nth(0).boundingBox())!, (await names.nth(1).boundingBox())!];
  expect(two.height).toBe(one.height);
  // Still there for a screen reader.
  await expect(names.nth(1)).toContainText("Central Business District");
});

/** Opens a page and holds back its scripts, as a slow connection would. */
async function openSlowly(page: Page, path: string) {
  let ready = () => {};
  const waited = new Promise<void>((resolve) => (ready = resolve));
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await waited;
    await route.continue();
  });
  await open(page, { path, waitUntil: "commit" });
  return ready;
}

test("keeps a search sent before the page was ready", async ({ page }) => {
  const ready = await openSlowly(page, "/#map");
  await search(page);
  // No reload, which would lose it, and nothing of it in the address bar.
  await page.waitForTimeout(300);
  expect(new URL(page.url()).search).toBe("");
  await expect(page.locator("#address")).toHaveValue("1 Pine St");
  ready();
  await expect(card(page)).toBeVisible();
  await expect(message(page)).toContainText("Showing results near 1 PINE ST.");
});

test("keeps what was typed before a page was ready", async ({ page }) => {
  const ready = await openSlowly(page, "/#ballard");
  await page.locator("#address").fill("1 Pine St");
  ready();
  await expect(panel(page).getByRole("heading", { name: "Ballard", level: 2 })).toBeVisible();
  await expect(page.locator("#address")).toHaveValue("1 Pine St");
  await expect(page.locator("#address")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card(page)).toBeVisible();
});

test("keeps the text of a search sent before the comparison was ready", async ({ page }) => {
  const ready = await openSlowly(page, "/#compare");
  await search(page);
  ready();
  // Its search box is another one, so the search waits for a second Enter.
  await expect(comparison(page)).toContainText("Add two places");
  await expect(page.locator("#address")).toHaveValue("1 Pine St");
  await expect(page.locator("#address")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(message(page)).toHaveText("1 PINE ST is in the comparison.");
});

const popupOf = (page: Page) => page.locator(".maplibregl-popup");
const hoodTitle = (page: Page, name: string) =>
  panel(page).getByRole("heading", { name, level: 2 });

test("finds a sight by name and shows it on the map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sent: string[] = [];
  await open(page, {
    path: "/",
    address: (route) => {
      sent.push(route.request().postData()!);
      return route.fulfill({ json: { matches: [PINE] } });
    },
  });
  const box = page.getByRole("combobox", { name: "Seattle address or neighborhood" });
  await box.pressSequentially("ship");
  const options = page.getByRole("listbox", { name: "sights" }).getByRole("option");
  await expect(options).toHaveText(["Ship MuseumMuseum or sight in Ballard"]);
  await options.click();
  await expect(page).toHaveURL(/#ballard$/);
  await expect(popupOf(page)).toContainText("Ship Museum");
  await expect(message(page)).toHaveText("Ship Museum is in Ballard.");
  // The keyboard stays with the page, not in the card.
  await expect(hoodTitle(page, "Ballard")).toBeFocused();
  await expect(tab(page, "Places")).toHaveAttribute("aria-pressed", "true");
  await expect(tab(page, "Places")).toBeInViewport({ ratio: 1 });

  // The same one again, after its card was closed and the topic changed.
  await popupOf(page).getByRole("button", { name: "Close" }).click();
  await tab(page, "Parks").click();
  await expect(popupOf(page)).toHaveCount(0);
  await search(page, "Ship Museum");
  await expect(popupOf(page)).toContainText("Ship Museum");

  // One in another neighborhood, by part of its name.
  await search(page, "hill lib");
  await expect(page).toHaveURL(/#broadway$/);
  await expect(popupOf(page)).toHaveCount(1);
  await expect(popupOf(page)).toContainText("Hill Library");

  // It is forgotten with its neighborhood.
  await page.goto("/#ballard");
  await expect(hoodTitle(page, "Ballard")).toBeVisible();
  await expect(message(page)).toHaveText("");
  await expect(popupOf(page)).toHaveCount(0);
  await page.goto("/#broadway");
  await expect(hoodTitle(page, "Broadway")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(popupOf(page)).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("offers every sight a name could mean", async ({ page }) => {
  await open(page);
  const list = page.getByRole("list", { name: "Matching sights" }).getByRole("button");
  await search(page, "view");
  await expect(message(page)).toHaveText("More than one name matches. Choose yours.");
  await expect(list).toHaveText(["First View in Ballard", "Second View in Ballard"]);
  await search(page, "Ship Musuem");
  await expect(message(page)).toHaveText(
    "No neighborhood or sight is called “Ship Musuem”. Did you mean this one?",
  );
  await expect(list).toHaveText(["Ship Museum in Ballard"]);
  await list.click();
  await expect(popupOf(page)).toContainText("Ship Museum");
  await expect(list).toHaveCount(0);
});

test("offers a sight's neighborhood to a comparison", async ({ page }) => {
  await open(page, { path: "/#compare" });
  const box = page.getByLabel("Add a Seattle address or neighborhood");
  await box.fill("Ship Museum");
  await box.press("Enter");
  await expect(message(page)).toHaveText(
    "Ship Museum is in Ballard. Compare that neighborhood?",
  );
  await page
    .getByRole("list", { name: "Matching neighborhoods" })
    .getByRole("button", { name: "Ballard" })
    .click();
  await expect(message(page)).toHaveText("Ballard is in the comparison.");
  await expect(box).toBeFocused();
  await expect(page).toHaveURL(/#compare$/);
});

test("a sight searched for early waits for the list of sights", async ({ page }) => {
  let answer = () => {};
  const wait = new Promise<void>((done) => (answer = done));
  await open(page, {
    hoodAttractions: async (route) => {
      await wait;
      await route.fulfill({ json: HOOD_ATTRACTIONS });
    },
  });
  await expect(panel(page)).toContainText("All neighborhoods");
  await search(page, "Ship Museum");
  await expect(message(page)).toHaveText("Loading…");
  // A neighborhood does not have to wait.
  await search(page, "Broadway");
  await expect(hoodTitle(page, "Broadway")).toBeVisible();
  await search(page, "Ship Museum");
  await expect(message(page)).toHaveText("Loading…");
  answer();
  await expect(popupOf(page)).toContainText("Ship Museum");
  await expect(page).toHaveURL(/#ballard$/);
});

for (const [from, to] of [
  ["#ballard", "#map"],
  ["#map", "#compare"],
  ["", "#play"],
])
  test(`leaving ${from || "the first page"} for ${to} drops a sight still waited for`, async ({
    page,
  }) => {
    let answer = () => {};
    const wait = new Promise<void>((done) => (answer = done));
    await open(page, {
      path: `/${from}`,
      hoodAttractions: async (route) => {
        await wait;
        await route.fulfill({ json: HOOD_ATTRACTIONS });
      },
    });
    await search(page, "Ship Museum");
    await expect(message(page)).toHaveText("Loading…");
    await page.goto(`/${to}`);
    await expect(message(page)).toHaveText("");
    const answered = page.waitForResponse("**/v1/neighborhoods/attractions");
    answer();
    await answered;
    await page.waitForTimeout(300);
    await expect(message(page)).toHaveText("");
    await expect(page).toHaveURL(new RegExp(`${to}$`));
  });

test("finds neighborhoods without the list of sights", async ({ page }) => {
  await open(page, { hoodAttractions: (route) => route.fulfill({ status: 500 }) });
  await expect(panel(page)).toContainText("All neighborhoods");
  await search(page, "Ship Museum");
  await expect(message(page)).toContainText("No neighborhood is called “Ship Museum”.");
  await search(page, "ballar");
  await expect(hoodTitle(page, "Ballard")).toBeVisible();
});
