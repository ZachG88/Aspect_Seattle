/**
 * Shapes returned by the API. See api/address.py, api/building_permits.py,
 * api/street_conditions.py, api/fire_calls.py, api/fire_stations.py,
 * api/transit.py, api/changes.py, api/parks.py, api/attractions.py, api/businesses.py,
 * api/neighborhoods.py, api/home_sales.py, api/rents.py and
 * api/homes_for_sale.py.
 */

export type Address = { address: string; latitude: number; longitude: number };

export type Kind = "new_building" | "alteration" | "demolition" | "other";

export type Permit = {
  number: string;
  issued_on: string;
  kind: Kind;
  status: string | null;
  address: string | null;
  url: string | null;
  latitude: number;
  longitude: number;
};

export type Counts = {
  issued: number;
  past: (Period & { issued: number })[];
  past_average: number | null;
};

export type Source = {
  name: string;
  publisher: string;
  url: string;
  last_updated: string;
  source_updated_at: string | null;
  last_attempt_failed: boolean;
};

/** Both days are included. */
export type Period = { first_day: string; last_day: string };

export type Month = { first_day: string; nearby: number; citywide: number };

export type BuildingPermits = {
  source: Source;
  period: Period;
  nearby: Counts & { by_kind: Record<Kind, number> };
  citywide: Counts;
  citywide_without_location: number;
  /** The last 60 full months, oldest first, whatever the period is. */
  months: Month[];
  permits: Permit[];
};

export type Stop = {
  name: string;
  latitude: number;
  longitude: number;
  modes: string[];
  routes: string[];
};

export type TransitMeasures = {
  weekday: number;
  weekday_evening: number;
  /** Trips per weekend day: the average of the Saturday and the Sunday. */
  weekend: number;
  frequent_routes: number;
};

/** Trips by the clock hour in which each first leaves a nearby stop. */
export type TransitHour = { hour: number; weekday: number; weekend: number };

export type Transit = {
  source: Source & { attribution: string | null };
  schedule: Period;
  schedule_ended: boolean;
  typical_days: { weekday: string; saturday: string; sunday: string };
  radius_miles: number;
  nearby: TransitMeasures;
  citywide: TransitMeasures & { addresses: number };
  /** All 24, from 4 AM to 3 AM. They add up to the nearby figures. */
  hours: TransitHour[];
  routes: {
    name: string;
    agency: string;
    mode: string;
    frequent: boolean;
    weekday: number;
    weekend: number;
    saturday: number;
    sunday: number;
  }[];
  stops: Stop[];
};

/** Where a route runs, including outside the city. */
export type RouteLine = {
  name: string;
  agency: string;
  mode: string;
  /** Whether it is frequent at any stop near a Seattle address. */
  frequent: boolean;
  line: { type: "MultiLineString"; coordinates: number[][][] };
};

export type RouteLines = { routes: RouteLine[] };

export type FireStation = {
  number: number;
  address: string | null;
  latitude: number;
  longitude: number;
};

export type FireStations = { source: Source; stations: FireStation[] };

export type ParkMeasures = {
  /** Of at least a quarter acre. */
  parks: number;
  small_parks: number;
  /** Parks of any size with at least one. */
  play_areas: number;
  restrooms: number;
};

export type AreaPark = {
  name: string;
  /** Under a quarter acre. */
  small: boolean;
  /** Null when the city does not say what is there. */
  features: string[] | null;
  outline: { type: "MultiPolygon"; coordinates: number[][][][] };
};

export type Park = AreaPark & {
  /** In a straight line to its edge. 0 inside it. */
  miles: number;
};

export type Parks = {
  source: Source;
  radius_miles: number;
  nearby: ParkMeasures & { nearest: string | null; nearest_miles: number | null };
  citywide:
    | (ParkMeasures & { nearest_miles: number | null; addresses: number })
    | null;
  /** Every one within the distance, the closest first. */
  parks: Park[];
};

export type AreaParks = ParkMeasures & {
  /** The part of the neighborhood's area that is park, from 0 to 1. */
  share: number;
};

export type NeighborhoodParks = {
  source: Source;
  city_share: number;
  /** The middle value of each measure among the neighborhoods. */
  middle: AreaParks;
  neighborhoods: Record<string, AreaParks>;
};

/** What a park can have, in the order shown. */
export const PARK_FEATURES: Record<string, string> = {
  play_area: "play area",
  restrooms: "restrooms",
  drinking_fountain: "drinking fountain",
  trails: "trails",
  view: "view",
  dog_area: "off-leash dog area",
  garden: "garden",
  grills: "grills",
  swimming_beach: "swimming beach",
  swimming_pool: "swimming pool",
  wading_pool: "wading pool",
  spray_park: "spray park",
  soccer: "soccer",
  baseball: "baseball or softball",
  football: "football",
  track: "running track",
  basketball: "basketball",
  tennis: "tennis",
  skate_park: "skate park",
  golf: "golf",
  fitness_equipment: "fitness equipment",
  fishing_pier: "fishing pier",
  small_boat_launch: "hand-carry boat launch",
  motor_boat_launch: "motorboat launch",
  community_center: "community center",
};

/** What is in a park, in words. */
export function describePark({ features }: Pick<AreaPark, "features">) {
  if (features === null) return "The city does not list what is here.";
  const names = Object.keys(PARK_FEATURES)
    .filter((key) => features.includes(key))
    .map((key) => PARK_FEATURES[key]);
  if (!names.length) return "None of the features we show are listed.";
  const text = names.join(", ");
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

export type Topic =
  | "dumping"
  | "graffiti"
  | "abandoned_vehicles"
  | "potholes"
  | "sidewalks"
  | "storm_drains"
  | "signs_and_signals"
  | "streetlights"
  | "overgrown_plants";

export type RequestCounts = {
  requests: number;
  past: (Period & { requests: number })[];
  past_average: number | null;
};

/** Totals for one block-sized square, in degrees. */
export type Square = {
  south: number;
  west: number;
  north: number;
  east: number;
  requests: number;
  by_topic: Partial<Record<Topic, number>>;
};

export type StreetConditions = {
  source: Source;
  period: Period;
  nearby: RequestCounts & {
    by_topic: Record<Topic, { requests: number; past_average: number | null }>;
  };
  citywide: RequestCounts;
  citywide_without_location: number;
  /** Up to 60 full months, oldest first, whatever the period is. */
  months: Month[];
  squares: Square[];
};

export type CallGroup = "medical" | "fire" | "other";

export type CallCounts = {
  calls: number;
  past: (Period & { calls: number })[];
  past_average: number | null;
};

/** A fixed square. Null calls mean it is blank on purpose, never that it is zero. */
export type CallSquare = {
  south: number;
  west: number;
  north: number;
  east: number;
  calls: { at_least: number; at_most: number | null } | null;
};

export type FireCalls = {
  source: Source;
  period: Period;
  nearby: CallCounts & {
    by_group: Record<CallGroup, { calls: number; past_average: number | null }>;
  };
  citywide: CallCounts;
  citywide_without_location: number;
  /** The last 60 full months, oldest first, whatever the period is. */
  months: Month[];
  /** The last 12 full months, whatever the period is. Null if fewer are loaded. */
  map: { period: Period; squares: CallSquare[] } | null;
};

export type AttractionKind =
  | "museums_and_sights"
  | "viewpoints"
  | "libraries"
  | "farmers_markets";

/** A place to visit, without how far it is. */
export type AreaAttraction = {
  kind: AttractionKind;
  name: string;
  address: string | null;
  website: string | null;
  /** Days or months, when it is open only on some. */
  open: string | null;
  latitude: number;
  longitude: number;
};

export type Attraction = AreaAttraction & { miles: number };

export type Attractions = {
  radius_miles: number;
  nearby: number;
  /** The middle sampled address. Null until the city's addresses are loaded. */
  citywide: { nearby: number; addresses: number } | null;
  kinds: {
    key: AttractionKind;
    source: Source;
    nearby: number;
    /** The closest one, however far away. */
    nearest: { name: string; open: string | null; miles: number };
    citywide_nearest_miles: number | null;
  }[];
  not_loaded: AttractionKind[];
  /** Closest first. */
  places: Attraction[];
};

export type NeighborhoodAttractions = {
  kinds: { key: AttractionKind; source: Source }[];
  not_loaded: AttractionKind[];
  /** How many places the middle neighborhood has. */
  middle: number;
  /** By kind, then name. */
  neighborhoods: Record<string, AreaAttraction[]>;
};

export const ATTRACTIONS: Record<AttractionKind, { one: string; many: string }> = {
  museums_and_sights: { one: "Museum or sight", many: "Museums and sights" },
  viewpoints: { one: "Viewpoint", many: "Viewpoints" },
  libraries: { one: "Library", many: "Libraries" },
  farmers_markets: { one: "Farmers market", many: "Farmers markets" },
};

export type BusinessKind =
  | "restaurants"
  | "coffee_and_bakeries"
  | "bars"
  | "groceries"
  | "shops";

export type Businesses = {
  source: Source;
  radius_miles: number;
  /** All the kinds together. */
  nearby: number;
  kinds: Record<BusinessKind, number>;
  /** The middle sampled address. Null until the city's addresses are loaded. */
  citywide: {
    addresses: number;
    nearby: number;
    kinds: Record<BusinessKind, number>;
  } | null;
};

export type BusinessCounts = {
  total: number;
  kinds: Record<BusinessKind, number>;
  per_square_mile: number;
};

export type NeighborhoodBusinesses = {
  source: Source;
  /** The middle value of each measure among the neighborhoods. */
  middle: BusinessCounts;
  neighborhoods: Record<string, BusinessCounts>;
};

/** In the order the site shows them. */
export const BUSINESSES: Record<BusinessKind, string> = {
  restaurants: "Restaurants",
  coffee_and_bakeries: "Coffee, snacks and bakeries",
  bars: "Bars",
  groceries: "Grocery and convenience stores",
  shops: "Other shops",
};

export type Home = "house" | "townhouse" | "condo";

export const HOMES: Record<Home, string> = {
  house: "Houses",
  townhouse: "Townhouses",
  condo: "Condos",
};

export type RentFigures = {
  rent: number;
  rent_per_square_foot: number;
  /** From 0 to 1. */
  vacancy: number;
};

/** Both lists hold the same years, newest first. */
export type ApartmentRents = {
  source: Source;
  /** The census tract of the address. */
  tract: {
    name: string;
    years: {
      year: number;
      figures: (RentFigures & { apartments: number; buildings: number }) | null;
    }[];
  } | null;
  /** The middle tract that has figures. */
  citywide: { year: number; figures: RentFigures & { tracts: number } }[];
};

export type MonthCount = { year: number; month: number; homes: number | null };

/** The latest month, then the same month in past years, in both lists. */
export type HomesForSale = {
  source: Source;
  zip: { zip: string; months: MonthCount[] } | null;
  citywide: MonthCount[];
};

/** A null median means too few homes sold to give one. */
export type Sales = { sales: number; median_price: number | null };

/** Past years are newest first. */
export type Prices = Sales & { past: (Period & Sales)[] };

export type HomePrices = Prices & { by_home: Record<Home, Prices> };

/** Always the last full year, whatever period the page shows. */
export type HomeSales = {
  source: Source;
  period: Period;
  radius_miles: number;
  nearby: HomePrices;
  citywide: HomePrices;
};

export type NeighborhoodHomeSales = {
  source: Source;
  period: Period;
  citywide: HomePrices;
  /** One without a figure can be missing. */
  neighborhoods: Record<string, HomePrices | undefined>;
};

export type LayerKey = "building_permits" | "service_requests" | "fire_calls";

/** One layer over one period. Changes are shares: -0.5 means half as many. */
export type Change = {
  days: number;
  period: Period;
  count: number;
  past: number[];
  past_average: number | null;
  change: number | null;
  citywide: { low: number; middle: number; high: number; addresses: number } | null;
  verdict: "unusual_rise" | "unusual_drop" | "typical" | "too_few" | null;
  biggest_difference: {
    name: Kind | Topic | CallGroup;
    count: number;
    past_average: number;
    /** Whether another kind moved exactly as far, the same way. */
    tied: boolean;
  } | null;
};

export type Changes = {
  layers: { key: LayerKey; source: Source; periods: Change[] }[];
  not_loaded: LayerKey[];
};

export const GROUPS: Record<CallGroup, string> = {
  medical: "Medical",
  fire: "Fires and fire alarms",
  other: "Everything else",
};

export const TOPICS: Record<Topic, string> = {
  dumping: "Dumping",
  graffiti: "Graffiti",
  abandoned_vehicles: "Abandoned vehicles",
  potholes: "Potholes",
  sidewalks: "Damaged sidewalks",
  storm_drains: "Clogged storm drains",
  signs_and_signals: "Signs and signals",
  streetlights: "Streetlights",
  overgrown_plants: "Overgrown plants",
};

export const KINDS: Record<Kind, { label: string; color: string }> = {
  new_building: { label: "New building", color: "#0072b2" },
  alteration: { label: "Addition or alteration", color: "#e69f00" },
  demolition: { label: "Demolition", color: "#b5179e" },
  other: { label: "Other", color: "#5f6b76" },
};

export type Neighborhood = {
  /** Unique, and what the other neighborhood figures are listed under. */
  name: string;
  district: string;
  other_names: string[];
  square_miles: number;
  label: { latitude: number; longitude: number };
  outline: { type: "MultiPolygon"; coordinates: number[][][][] };
};

/** What can be put side by side. */
export type Place = Address | Neighborhood;

export const nameOf = (place: Place) =>
  "address" in place ? place.address : place.name;

export type Neighborhoods = { source: Source; neighborhoods: Neighborhood[] };

/** A null count means hidden, because the total is small. A real zero is 0. */
export type AreaFigures = {
  count: number | null;
  past: (number | null)[];
  past_average: number | null;
  change: number | null;
};

export type AreaTotal = AreaFigures & { by_kind: Record<string, AreaFigures> };

export type LayerCounts = {
  key: LayerKey;
  source: Source;
  period: Period;
  /** Newest first, in the same order as `past`. */
  past_periods: Period[];
  citywide: AreaTotal;
  neighborhoods: Record<string, AreaTotal & { per_square_mile: number | null }>;
};

export type NeighborhoodCounts = { layers: LayerCounts[]; not_loaded: LayerKey[] };

export type NeighborhoodTransit = Pick<
  Transit,
  "source" | "schedule" | "schedule_ended" | "typical_days" | "citywide"
> & { neighborhoods: Record<string, TransitMeasures & { addresses: number }> };

export type View = { south: number; west: number; north: number; east: number };

export type StreetSquares = { source: Source; period: Period; squares: Square[] };

/** Sent as a POST body, so the address stays out of URLs and server logs. */
export function findAddress(address: string, signal: AbortSignal) {
  return fetchJson<{ matches: Address[] }>("/v1/address", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
    signal,
  });
}

export type Loaded<T> = { data: T } | { error: string };

export type Reports = {
  permits: Loaded<BuildingPermits>;
  streets: Loaded<StreetConditions>;
  fire: Loaded<FireCalls>;
  transit: Loaded<Transit>;
  parks: Loaded<Parks>;
  attractions: Loaded<Attractions>;
  businesses: Loaded<Businesses>;
  homes: Loaded<HomeSales>;
  rents: Loaded<ApartmentRents>;
  forSale: Loaded<HomesForSale>;
};

/** Every layer near a place. One that fails does not stop the others. */
export async function getReports(
  place: Address,
  radiusMiles: number,
  days: number,
  signal: AbortSignal,
): Promise<Reports> {
  const query = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    radius_miles: String(radiusMiles),
    days: String(days),
  });
  const load = <T>(path: string): Promise<Loaded<T>> =>
    fetchJson<T>(`${path}?${query}`, { signal }).then(
      (data) => ({ data }),
      (reason: Error) => ({ error: reason.message }),
    );
  const [permits, streets, fire, transit, parks, attractions, businesses, homes, rents, forSale] = await Promise.all([
    load<BuildingPermits>("/v1/building-permits"),
    load<StreetConditions>("/v1/street-conditions"),
    load<FireCalls>("/v1/fire-calls"),
    // It ignores the period and radius: schedules have dates of their own.
    load<Transit>("/v1/transit"),
    // So do these: the lists of parks and places have no past.
    load<Parks>("/v1/parks"),
    load<Attractions>("/v1/attractions"),
    load<Businesses>("/v1/businesses"),
    // And this: a median needs a full year of sales.
    load<HomeSales>("/v1/home-sales"),
    // And this: the city gives rents by year.
    load<ApartmentRents>("/v1/rents"),
    // And this: the counts are by month.
    load<HomesForSale>("/v1/homes-for-sale"),
  ]);
  return { permits, streets, fire, transit, parks, attractions, businesses, homes, rents, forSale };
}

/** What changed near a place, over every period at once. */
export function getChanges(place: Address, signal: AbortSignal) {
  const query = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
  });
  return fetchJson<Changes>(`/v1/changes?${query}`, { signal }).then(
    (data): Loaded<Changes> => ({ data }),
    (reason: Error): Loaded<Changes> => ({ error: reason.message }),
  );
}

/** What a comparison shows for one place, over every period at once. */
export type Figures = {
  changes: Loaded<Changes>;
  transit: Loaded<Transit>;
  parks: Loaded<Parks>;
  attractions: Loaded<Attractions>;
  businesses: Loaded<Businesses>;
  homes: Loaded<HomeSales>;
};

export async function getFigures(
  place: Address,
  signal: AbortSignal,
): Promise<Figures> {
  const query = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
  });
  const [changes, transit, parks, attractions, businesses, homes] = await Promise.all([
    getChanges(place, signal),
    load<Transit>(`/v1/transit?${query}`, signal),
    load<Parks>(`/v1/parks?${query}`, signal),
    load<Attractions>(`/v1/attractions?${query}`, signal),
    load<Businesses>(`/v1/businesses?${query}`, signal),
    load<HomeSales>(`/v1/home-sales?${query}`, signal),
  ]);
  return { changes, transit, parks, attractions, businesses, homes };
}

const load = <T>(url: string, signal: AbortSignal) =>
  fetchJson<T>(url, { signal }).then(
    (data): Loaded<T> => ({ data }),
    (reason: Error): Loaded<T> => ({ error: reason.message }),
  );

export const getNeighborhoods = (signal: AbortSignal) =>
  load<Neighborhoods>("/v1/neighborhoods", signal);

export const getNeighborhoodCounts = (days: number, signal: AbortSignal) =>
  load<NeighborhoodCounts>(`/v1/neighborhoods/counts?days=${days}`, signal);

export const getNeighborhoodTransit = (signal: AbortSignal) =>
  load<NeighborhoodTransit>("/v1/neighborhoods/transit", signal);

export const getRouteLines = (signal: AbortSignal) =>
  load<RouteLines>("/v1/route-lines", signal);

export const getFireStations = (signal: AbortSignal) =>
  load<FireStations>("/v1/fire-stations", signal);

export const getNeighborhoodParks = (signal: AbortSignal) =>
  load<NeighborhoodParks>("/v1/neighborhoods/parks", signal);

/** The parks that count in one neighborhood, to draw. */
export const getAreaParks = (name: string, signal: AbortSignal) =>
  load<{ parks: AreaPark[] }>(
    `/v1/neighborhoods/parks/outlines?${new URLSearchParams({ name })}`,
    signal,
  );

/** The permits that count in one neighborhood, to draw. */
export const getAreaPermits = (name: string, days: number, signal: AbortSignal) =>
  load<{ period: Period; permits: Permit[] }>(
    `/v1/neighborhoods/permits?${new URLSearchParams({ name, days: String(days) })}`,
    signal,
  );

export const getNeighborhoodAttractions = (signal: AbortSignal) =>
  load<NeighborhoodAttractions>("/v1/neighborhoods/attractions", signal);

export const getNeighborhoodBusinesses = (signal: AbortSignal) =>
  load<NeighborhoodBusinesses>("/v1/neighborhoods/businesses", signal);

export const getNeighborhoodHomes = (signal: AbortSignal) =>
  load<NeighborhoodHomeSales>("/v1/neighborhoods/home-sales", signal);

/** Street requests per block. The API limits how large a view it answers. */
export function getStreetSquares(view: View, days: number, signal: AbortSignal) {
  const query = new URLSearchParams({ days: String(days) });
  for (const [side, degrees] of Object.entries(view))
    query.set(side, degrees.toFixed(5));
  return load<StreetSquares>(`/v1/street-squares?${query}`, signal);
}

/** Fetch JSON, or throw an error whose message can be shown to the reader. */
async function fetchJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init).catch(() => {
    throw new Error("Could not connect. Check your connection and try again.");
  });
  if (response.ok) return response.json();
  const detail = await response.json().then(
    (body) => body.detail,
    () => null,
  );
  throw new Error(
    typeof detail === "string"
      ? detail
      : "Something went wrong. Please try again later.",
  );
}

const dayFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Format a moment in Seattle's time zone. */
export const formatTime = (moment: string) =>
  new Date(moment).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Los_Angeles",
  });

/** The day in Seattle when something happened. */
export const formatDate = (moment: string) =>
  new Date(moment).toLocaleDateString("en-US", {
    dateStyle: "medium",
    timeZone: "America/Los_Angeles",
  });

/** Format a plain date such as 2026-12-20 without shifting its time zone. */
export const formatDay = (day: string) =>
  dayFormat.format(new Date(`${day}T00:00:00Z`));

/** Format the month of a plain date, such as December 2026. */
export const formatMonth = (day: string) =>
  monthFormat.format(new Date(`${day}T00:00:00Z`));
