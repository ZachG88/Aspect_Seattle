"use client";

import dynamic from "next/dynamic";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type AreaAttraction,
  type AreaPark,
  getAreaParks,
  getAreaPermits,
  KINDS,
  type Permit,
  type BusinessCounts,
  type BusinessKind,
  BUSINESSES,
  getNeighborhoodBusinesses,
  type NeighborhoodBusinesses,
  type AreaFigures,
  type AttractionKind,
  ATTRACTIONS,
  type FireStations,
  formatDay,
  getFireStations,
  getNeighborhoodAttractions,
  getNeighborhoodCounts,
  getNeighborhoodParks,
  getNeighborhoodHomes,
  getNeighborhoods,
  getNeighborhoodTransit,
  getRouteLines,
  getStreetSquares,
  type LayerCounts,
  HOMES,
  type Loaded,
  type Neighborhood,
  type NeighborhoodAttractions,
  type NeighborhoodCounts,
  type NeighborhoodParks,
  type NeighborhoodHomeSales,
  type Neighborhoods,
  type NeighborhoodTransit,
  type RouteLines,
  type Sales,
  type Source,
  type StreetSquares,
  type Topic,
} from "./api";
import { BUSINESSES_CAVEAT } from "./businesses-card";
import { NotLoaded, PlaceList, PLACES_CAVEAT, PlaceSources } from "./attractions-card";
import { about, against, baseline, breakable, formatPeriod, sameDates, SourceNote, yearRule } from "./card-parts";
import {
  arrange,
  CHANGE_COLORS,
  changeColor,
  BUSINESS_COLORS,
  businessShade,
  changeShade,
  dollars,
  highest,
  isDated,
  LEAD_FROM,
  leaders,
  type Measure,
  type Order,
  PARK_COLORS,
  parkShade,
  parkShare,
  PLACE_COLORS,
  placeShade,
  PRICE_COLORS,
  priceShade,
  type Shade,
  shortDollars,
  areaName,
  slug,
  TRIP_COLORS,
  tripShade,
} from "./city-figures";
import { type Likeness, type Likes, LIKENESSES, placesLike, showFigure } from "./alike";
import { nextDoor, standsOut, surprise } from "./character";
import { AreaHomes, HOMES_LEFT_OUT, HOMES_NOTE, KindChoice, pick, pickArea } from "./homes";
import { ArrowIcon, LAYER_ICONS, SurpriseIcon } from "./icons";
import { PARK_ROWS, PARKS_CAVEAT } from "./parks-card";
import { Loading } from "./ferry";
import Finder from "./finder";
import { findHash, findPlaces, type Match, rules, type Want } from "./find";
import { type Dot, dotsFor, isInside, middleOf, viewOf } from "./quiet-map";
import type { Things } from "./real-things";
import Scene from "./scene";
import Shape from "./shape";
import { BUSINESS_KINDS, SHOP_COLORS } from "./shop-dots";
import type { Sight } from "./sights";
import { summarizeNeighborhood } from "./summary";
import {
  CALLS_CAVEAT,
  NAMES,
  number,
  percent,
  REQUESTS_NOTE,
  Strip,
  Summary,
} from "./what-changed";

// The map library needs a browser, so it is not rendered on the server.
const CityMap = dynamic(() => import("./city-map"), { ssr: false });

/** In the order people are likely to care: living conditions first. */
const MEASURES: Record<
  Measure,
  { title: string; tab: string; noun: string; note: string }
> = {
  service_requests: {
    title: "Street requests",
    tab: "Street requests",
    noun: "street requests",
    note: REQUESTS_NOTE,
  },
  fire_calls: {
    title: "Fire and medical activity",
    tab: "Fire and medical",
    noun: "fire and medical calls",
    note: `Area totals only, never a single call. Small totals are hidden, and so are any that would give one away. More calls can mean more people in the area, not more danger. ${CALLS_CAVEAT}`,
  },
  transit: {
    title: "Transit",
    tab: "Transit",
    noun: "weekday trips",
    note: "Planned trips within half a mile of a typical address, whatever period you choose. Schedules have no past to compare with. A frequent bus comes every 15 minutes or better on weekdays, at one or more Seattle stops.",
  },
  parks: {
    title: "Parks",
    tab: "Parks",
    noun: "parks",
    note: `Counts what the city lists as parks, including boulevards, greenbelts, golf courses and community gardens, whatever period you choose. A large park counts in each neighborhood that holds a quarter acre of it. ${PARKS_CAVEAT} The lists have no past to compare with.`,
  },
  attractions: {
    title: "Places to visit",
    tab: "Places",
    noun: "places to visit",
    note: `Counts museums and sights, viewpoints, libraries and farmers markets, whatever period you choose, and includes places closed for the season or for a while. ${PLACES_CAVEAT} Each place is one point, so a large park counts in one neighborhood only. The lists have no past to compare with.`,
  },
  businesses: {
    title: "Shops and restaurants",
    tab: "Shops",
    noun: "shops and restaurants",
    note: `${BUSINESSES_CAVEAT} The count is for now, whatever period you choose, and the list has no past to compare with. A neighborhood's area includes any lake inside its lines.`,
  },
  homes: {
    title: "Home prices",
    tab: "Home prices",
    noun: "homes sold",
    note: `${HOMES_NOTE} Prices are not adjusted for inflation. ${HOMES_LEFT_OUT} More condos or more houses among the sales also move the median of all homes, so pick one kind to compare places.`,
  },
  building_permits: {
    title: "Building permits",
    tab: "Permits",
    noun: "permits",
    note: "A permit means the city approved the work, not that it has started.",
  },
};
/**
 * What people ask about a place first. Homes lead, as Zach chose. Surveys of
 * renters set the rest down to places to visit. docs/data-sources.md has them.
 */
const KEYS: Measure[] = [
  "homes",
  "businesses",
  "parks",
  "transit",
  "attractions",
  "fire_calls",
  "service_requests",
  "building_permits",
];

/** What to call the figures on show: the kind picked, or the whole measure. */
function titleOf(measure: Measure, kind: string | null) {
  const { title } = MEASURES[measure];
  if (kind && measure === "homes")
    return `${title}: ${HOMES[kind as keyof typeof HOMES].toLowerCase()}`;
  return kind && isDated(measure) ? NAMES[measure][kind] : title;
}

/** What the most and the least are called where they are not changes. */
const ORDERS: Partial<Record<Measure, [string, string]>> = {
  transit: ["Most trips", "Fewest trips"],
  parks: ["Most park area", "Least park area"],
  attractions: ["Most places", "Fewest places"],
  businesses: ["Most per square mile", "Fewest per square mile"],
  homes: ["Highest price", "Lowest price"],
};

/** What was last loaded to draw in a neighborhood, and what it was for. */
type Items = {
  name: string;
  topic: Measure;
  days: number;
  found: Loaded<{ parks: AreaPark[] } | { permits: Permit[] }>;
};

export type CityData = {
  outlines: Loaded<Neighborhoods> | null;
  counts: Loaded<NeighborhoodCounts> | null;
  /** The period of the counts, which can trail the one just chosen. */
  countedDays: number | null;
  transit: Loaded<NeighborhoodTransit> | null;
  parks: Loaded<NeighborhoodParks> | null;
  /** Extras for the maps. Everything else works without them. */
  lines: Loaded<RouteLines> | null;
  stations: Loaded<FireStations> | null;
  attractions: Loaded<NeighborhoodAttractions> | null;
  businesses: Loaded<NeighborhoodBusinesses> | null;
  homes: Loaded<NeighborhoodHomeSales> | null;
};

/** Kept by the page, so looking up an address does not load it all again. */
export function useCityData(days: number): CityData {
  const [outlines, setOutlines] = useState<CityData["outlines"]>(null);
  const [transit, setTransit] = useState<CityData["transit"]>(null);
  const [lines, setLines] = useState<CityData["lines"]>(null);
  const [stations, setStations] = useState<CityData["stations"]>(null);
  const [parks, setParks] = useState<CityData["parks"]>(null);
  const [attractions, setAttractions] = useState<CityData["attractions"]>(null);
  const [businesses, setBusinesses] = useState<CityData["businesses"]>(null);
  const [homes, setHomes] = useState<CityData["homes"]>(null);
  const [counts, setCounts] = useState<Pick<CityData, "counts" | "countedDays">>({
    counts: null,
    countedDays: null,
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    getNeighborhoods(signal).then((found) => signal.aborted || setOutlines(found));
    getNeighborhoodTransit(signal).then((found) => signal.aborted || setTransit(found));
    getRouteLines(signal).then((found) => signal.aborted || setLines(found));
    getFireStations(signal).then((found) => signal.aborted || setStations(found));
    getNeighborhoodParks(signal).then((found) => signal.aborted || setParks(found));
    getNeighborhoodAttractions(signal).then(
      (found) => signal.aborted || setAttractions(found),
    );
    getNeighborhoodBusinesses(signal).then(
      (found) => signal.aborted || setBusinesses(found),
    );
    getNeighborhoodHomes(signal).then((found) => signal.aborted || setHomes(found));
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // The old figures stay until these arrive. They carry their own dates.
    getNeighborhoodCounts(days, signal).then(
      (found) => signal.aborted || setCounts({ counts: found, countedDays: days }),
    );
    return () => controller.abort();
  }, [days]);
  return { outlines, ...counts, transit, lines, stations, parks, attractions, businesses, homes };
}

const onHashChange = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

/** What the address bar says to show. Never an address, which stays private. */
export const useHash = () =>
  useSyncExternalStore(
    onHashChange,
    () => window.location.hash.slice(1),
    () => "",
  );

export const openNeighborhood = (name: string | null) => {
  window.location.hash = name ? slug(name) : "map";
};

/** Changing what is picked is one stop for the back button, not one for each. */
function changePicks(wants: Want[]) {
  history.replaceState(history.state, "", `#${findHash(wants)}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Neighborhoods already seen, so a surprise is one. Forgotten on reload. */
const seen: string[] = [];

export function openSurprise(all: Neighborhood[]) {
  const next = surprise(all, seen);
  if (next) openNeighborhood(next.name);
}

/** Stands for the finder where a neighborhood's name would be. */
const FINDER = Symbol("finder");

/** Where a neighborhood has everything picked, and where it does not. */
const foundColors = (picked: number) => [
  { color: "#1f7a5c", label: picked === 1 ? "Has it" : "Has it all" },
  ...(picked > 1 ? [{ color: "#b9d6c4", label: "One thing short" }] : []),
  { color: "#e6e4dc", label: picked === 1 ? "Does not" : "More missing" },
];

/** Where a pick has no figure, so the map cannot say yes or no. */
const unsureText = ({ unknown }: Match) =>
  unknown.includes("price") ? "Too few sales to say" : "No figure to say";

/** A map of the whole city, and a panel with the figures behind its colors. */
export default function City({
  data,
  selected,
  wants,
  back,
  days,
  focus,
  sight,
  welcome,
  actions,
  period,
}: {
  data: CityData;
  /** The neighborhood that is open. */
  selected: Neighborhood | null;
  /** What is being looked for. Null while the map shows a layer. */
  wants: Want[] | null;
  /** The view of the whole city to go back to from a neighborhood. */
  back: string;
  days: number;
  /** Goes up each time the keyboard should move to the panel's title. */
  focus: number;
  /** Found by name, to be shown once its neighborhood is open. */
  sight: Sight | null;
  /** Above the figures for the whole city. */
  welcome: ReactNode;
  /** What can be done with the open neighborhood. */
  actions: ReactNode;
  /** Chooses the days. */
  period: ReactNode;
}) {
  const [chosen, setMeasure] = useState<Measure | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<
    { name: string; days: number; found: Loaded<StreetSquares> } | null
  >(null);
  const [items, setItems] = useState<Items | null>(null);
  const [expanded, setExpanded] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLElement>(null);

  const { outlines, counts, transit, lines, stations, parks, attractions } = data;
  // Opens on the first topic, or the next one while that cannot be loaded.
  const failed = (key: Measure) => {
    const found = isDated(key) ? counts : data[key];
    return found !== null && "error" in found;
  };
  const measure = chosen ?? KEYS.find((key) => !failed(key)) ?? KEYS[0];
  const homes = data.homes && "data" in data.homes ? data.homes.data : null;
  const neighborhoods =
    outlines && "data" in outlines ? outlines.data.neighborhoods : null;
  const layers = counts && "data" in counts ? counts.data.layers : [];
  const trips = transit && "data" in transit ? transit.data : null;
  const green = parks && "data" in parks ? parks.data : null;
  const sights = attractions && "data" in attractions ? attractions.data : null;
  const shops =
    data.businesses && "data" in data.businesses ? data.businesses.data : null;
  const layer = layers.find(({ key }) => key === measure);

  const by = useMemo(
    () =>
      rules({ transit: trips, parks: green, attractions: sights, businesses: shops, homes }),
    [trips, green, sights, shops, homes],
  );
  const found = useMemo(
    () => findPlaces(neighborhoods ?? [], wants ?? [], by),
    [neighborhoods, wants, by],
  );

  /** Leaves out what is not loaded, as the finder does. */
  const asked = (wants ?? []).filter((want) => by[want]).length;

  const shades = useMemo(() => {
    const result: Record<string, Shade> = {};
    if (wants) {
      const full = new Set(found.full.map(({ one }) => one.name));
      const near = new Set(found.near.map(({ one }) => one.name));
      const colors = foundColors(asked);
      const [all, short, rest] = [colors[0], colors[1], colors.at(-1)!];
      for (const { name } of neighborhoods ?? []) {
        const { color, label } = full.has(name) ? all : near.has(name) ? short : rest;
        result[name] = { color, text: asked ? label : "" };
      }
      for (const match of found.unsure)
        result[match.one.name] = { color: null, text: unsureText(match) };
      return result;
    }
    for (const { name } of neighborhoods ?? []) {
      const figures = layer?.neighborhoods[name];
      result[name] =
        measure === "transit"
          ? tripShade(trips?.neighborhoods[name]?.weekday)
          : measure === "parks"
            ? parkShade(green?.neighborhoods[name]?.share)
            : measure === "attractions"
              ? placeShade(sights?.neighborhoods[name]?.length)
              : measure === "businesses"
                ? businessShade(shops?.neighborhoods[name])
                : measure === "homes"
                  ? priceShade(homes ? pickArea(homes, name, kind) : undefined)
                  : changeShade(kind ? figures?.by_kind[kind] : figures);
    }
    return result;
  }, [neighborhoods, layer, trips, green, sights, shops, homes, measure, kind, wants, asked, found]);

  /** What the list is sorted by, and what the first line names the highest of. */
  const figure = (name: string) => {
    if (measure === "transit") return trips?.neighborhoods[name]?.weekday;
    if (measure === "parks") return green?.neighborhoods[name]?.share;
    if (measure === "attractions") return sights?.neighborhoods[name]?.length;
    if (measure === "businesses") return shops?.neighborhoods[name]?.per_square_mile;
    if (measure === "homes")
      return homes && pickArea(homes, name, kind)?.median_price;
    const figures = layer?.neighborhoods[name];
    return (kind ? figures?.by_kind[kind] : figures)?.change;
  };

  // All of the neighborhood's blocks, however much of it the map shows.
  const dotted = measure === "service_requests" && !wants ? selected : null;
  useEffect(() => {
    if (!dotted) {
      setBlocks(null);
      return;
    }
    const controller = new AbortController();
    getStreetSquares(viewOf(dotted.outline), days, controller.signal).then((found) => {
      if (!controller.signal.aborted) setBlocks({ name: dotted.name, days, found });
    });
    return () => controller.abort();
  }, [dotted, days]);

  /** Null while they load, too. */
  const blocksHere = dotted && blocks?.name === dotted.name ? blocks : null;
  const dots = useMemo(() => {
    if (!dotted || !blocksHere || !("data" in blocksHere.found)) return null;
    const counted = blocksHere.found.data.squares
      .filter((square) => isInside(middleOf(square), dotted.outline))
      .map((square) => ({
        square,
        count: kind ? (square.by_topic[kind as Topic] ?? 0) : square.requests,
      }));
    return dotsFor(counted, blocksHere.days);
  }, [dotted, blocksHere, kind]);

  // The parks or permits in the open neighborhood. Places come with their counts.
  const area = !wants && selected ? selected.name : null;
  const wanted = area && (measure === "parks" || measure === "building_permits") ? measure : null;
  useEffect(() => {
    if (!area || !wanted) return;
    const controller = new AbortController();
    const { signal } = controller;
    const keep = (found: Items["found"]) => {
      if (!signal.aborted) setItems({ name: area, topic: wanted, days, found });
    };
    if (wanted === "parks") getAreaParks(area, signal).then(keep);
    else getAreaPermits(area, days, signal).then(keep);
    return () => controller.abort();
  }, [area, wanted, days]);

  const itemsHere =
    items && items.name === area && items.topic === wanted && (wanted === "parks" || items.days === days)
      ? items
      : null;
  const things = useMemo((): Things | null => {
    if (!area) return null;
    if (measure === "attractions")
      return sights && { topic: measure, places: sights.neighborhoods[area] ?? [] };
    if (!itemsHere || !("data" in itemsHere.found)) return null;
    const found = itemsHere.found.data;
    return "parks" in found
      ? { topic: "parks", parks: found.parks }
      : {
          topic: "building_permits",
          permits: found.permits.filter((permit) => !kind || permit.kind === kind),
        };
  }, [area, measure, sights, itemsHere, kind]);

  /** The open neighborhood's price and the ones around it, to write on the map. */
  const prices = useMemo(() => {
    if (!area || measure !== "homes" || !homes) return null;
    return Object.fromEntries(
      Object.keys(homes.neighborhoods).map((one) => {
        const price = pickArea(homes, one, kind)?.median_price;
        return [one, price ? shortDollars(price) : "Too few sales"];
      }),
    );
  }, [area, measure, homes, kind]);

  // Opening or closing a neighborhood or the finder moves the keyboard to its title.
  const name = selected?.name ?? null;
  const shown = name ?? (wants ? FINDER : null);
  const opened = useRef<string | symbol | null | undefined>(undefined);
  useEffect(() => {
    if (!neighborhoods) return;
    const before = opened.current;
    opened.current = shown;
    if (before === undefined || before === shown) return;
    // The button pointed at has gone, so it cannot say that it was left.
    setHot(null);
    panel.current?.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [neighborhoods, shown]);

  useEffect(() => {
    if (name) seen.push(name);
  }, [name]);

  useEffect(() => {
    if (focus) title.current?.focus({ preventScroll: true });
  }, [focus]);

  const spot = sight?.neighborhood === name ? sight : null;
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!spot) return;
    setMeasure("attractions");
    setKind(null);
    // On a phone the tabs are a row to swipe, and nobody pressed this one.
    const row = tabs.current!;
    const button = row.children[KEYS.indexOf("attractions")].getBoundingClientRect();
    const { left, width } = row.getBoundingClientRect();
    row.scrollLeft += button.left + button.width / 2 - (left + width / 2);
  }, [spot]);

  function choose(next: Measure) {
    if (wants) {
      // The keyboard stays on the tab pressed.
      opened.current = null;
      openNeighborhood(null);
    }
    if (next === measure) return;
    setMeasure(next);
    setKind(null);
  }

  let problem: string | null = null;
  if (outlines && "error" in outlines) problem = outlines.error;
  else if (wants) problem = null; // The finder says what it has to leave out.
  else if (measure === "transit" && transit && "error" in transit)
    problem = transit.error;
  else if (measure === "parks" && parks && "error" in parks) problem = parks.error;
  else if (measure === "attractions" && attractions && "error" in attractions)
    problem = attractions.error;
  else if (measure === "businesses" && data.businesses && "error" in data.businesses)
    problem = data.businesses.error;
  else if (measure === "homes" && data.homes && "error" in data.homes)
    problem = data.homes.error;
  else if (isDated(measure) && counts && "error" in counts)
    problem = counts.error;
  else if (isDated(measure) && counts && !layer)
    problem = `${MEASURES[measure].title}: not loaded yet`;

  // These are slower, so the other layers do not wait for them.
  const isLoading = (key: Measure) =>
    (key === "homes" && !data.homes) ||
    (key === "attractions" && !attractions) ||
    (key === "businesses" && !data.businesses);
  const waiting = isLoading(measure);

  const sources: Source[] = [
    ...layers.map(({ source }) => source),
    ...(trips ? [trips.source] : []),
    ...(stations && "data" in stations ? [stations.data.source] : []),
    ...(green ? [green.source] : []),
    ...(shops ? [shops.source] : []),
  ];

  return (
    <div className={`city${expanded ? " expanded" : ""}${selected ? " opened" : ""}`}>
      <div className="city-map">
        {neighborhoods ? (
          <CityMap
            neighborhoods={neighborhoods}
            shades={shades}
            selected={name}
            hot={hot}
            dots={dots}
            things={things}
            spot={spot}
            shops={!wants && measure === "businesses"}
            prices={prices}
            routes={
              !wants && measure === "transit" && lines && "data" in lines
                ? lines.data.routes
                : null
            }
            stations={
              !wants && measure === "fire_calls" && stations && "data" in stations
                ? stations.data
                : null
            }
            onSelect={openNeighborhood}
          />
        ) : (
          <div className="map-failed">
            {problem ? (
              "The map of Seattle is not available."
            ) : (
              <Loading>Loading the map…</Loading>
            )}
          </div>
        )}
        <div className="tabs" ref={tabs} role="group" aria-label="Show on the map">
          {KEYS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={!wants && key === measure}
              onClick={() => choose(key)}
            >
              <LayerIcon measure={key} />
              {MEASURES[key].tab}
            </button>
          ))}
        </div>
        {neighborhoods && asked > 0 && (
          <div className="legend-box">
            <strong>Where you can find what you picked</strong>
            <ul>
              {foundColors(asked).map(({ color, label }) => (
                <li key={label}>
                  <span style={{ background: color }} aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
            {found.unsure.length > 0 && (
              <p>
                <span className="swatch striped" aria-hidden="true" />
                Striped: {unsureText(found.unsure[0]).toLowerCase()}.
              </p>
            )}
          </div>
        )}
        {neighborhoods && !problem && !wants && (
          <Legend
            measure={measure}
            kind={kind}
            years={layer && baseline(layer.period, layer.past_periods.length)}
            open={name ? shades[name] : null}
            dots={dots}
          >
            {blocksHere && "error" in blocksHere.found && (
              <p>Busiest blocks: {blocksHere.found.error}</p>
            )}
            {measure === "transit" &&
              lines &&
              ("error" in lines ? (
                <p>Route lines: {lines.error}</p>
              ) : (
                lines.data.routes.length > 0 && (
                  <p>
                    <RouteKey />
                  </p>
                )
              ))}
            {measure === "fire_calls" && stations && (
              <p>
                {"error" in stations
                  ? `Fire stations: ${stations.error}`
                  : "Small houses mark fire stations."}
                {name && " Single calls are never shown, to protect the people in them."}
              </p>
            )}
            {selected && (
              <ThingsKey
                measure={measure}
                things={things}
                error={itemsHere && "error" in itemsHere.found ? itemsHere.found.error : null}
              />
            )}
          </Legend>
        )}
      </div>

      <aside ref={panel} className="panel" aria-label="Figures">
        <button
          type="button"
          className="plain sheet"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show the map" : "Show more"}
        </button>
        {!selected && welcome}
        {selected && (
          <button
            type="button"
            className="plain"
            onClick={() => (window.location.hash = back || "map")}
          >
            {back ? "Back to what you picked" : "All of Seattle"}
          </button>
        )}
        <div className={selected ? "hero" : undefined}>
          {selected && (
            <>
              <div className="hero-scene">
                <Scene />
              </div>
              <Shape of={selected} />
            </>
          )}
          <h2 ref={title} tabIndex={-1}>
            {selected
              ? breakable(selected.name)
              : wants
                ? "Find your kind of place"
                : `${titleOf(measure, kind)} across Seattle`}
          </h2>
          {selected && (
            <p>
              Part of {areaName(selected)}.{" "}
              {number(Math.round(selected.square_miles * 10) / 10)}&nbsp;square{" "}
              {Math.round(selected.square_miles * 10) === 10 ? "mile" : "miles"}.
            </p>
          )}
        </div>
        {selected && actions}
        {!selected && !problem && !wants && (
          <Lead
            measure={measure}
            kind={kind}
            layer={layer}
            neighborhoods={neighborhoods ?? []}
            figure={figure}
            onHot={setHot}
          />
        )}
        {selected && neighborhoods && (
          <Character
            all={neighborhoods}
            selected={selected}
            transit={trips}
            parks={green}
            attractions={sights}
            businesses={shops}
            loading={!transit || !parks || !attractions || !data.businesses}
            onHot={setHot}
          />
        )}
        {selected && <h3 className="part">What is changing</h3>}
        {/* The other topics look the same whatever the period. */}
        {!wants && (selected || isDated(measure)) && period}
        {problem && (
          <p className="warning" role="status">
            {problem.replace(/\.$/, "")}. You can still search for an address.
          </p>
        )}
        {wants && neighborhoods ? (
          (["transit", "parks", "attractions", "businesses", "homes"] as const).some(
            (key) => !data[key],
          ) ? (
            <Loading>
              <p role="status">Loading…</p>
            </Loading>
          ) : (
            <Finder
              wants={wants}
              by={by}
              found={found}
              onToggle={(want) =>
                changePicks(
                  wants.includes(want)
                    ? wants.filter((one) => one !== want)
                    : [...wants, want],
                )
              }
              onOpen={(one) => openNeighborhood(one.name)}
              onHot={setHot}
              surprise={
                <div className="actions">
                  <button
                    type="button"
                    className="quiet-button surprise"
                    onClick={() => openSurprise(found.full.map(({ one }) => one))}
                  >
                    <SurpriseIcon />
                    Surprise me with one
                  </button>
                </div>
              }
            />
          )
        ) : problem && !(selected && counts && transit && parks && !waiting) ? null : !neighborhoods ||
          !counts ||
          !transit ||
          !parks ||
          waiting ? (
          <Loading>
            <p role="status">Loading…</p>
          </Loading>
        ) : selected ? (
          <>
            <Summary
              paragraphs={summarizeNeighborhood(layers, selected.name)}
              note={`${data.countedDays === 365 ? "The last year" : `The last ${data.countedDays} days`}, compared with the same dates in the years named.${yearRule(layers.map(({ period }) => period))}`}
            />
            {KEYS.map((key) => (
              <Card
                key={key}
                measure={key}
                open={key === measure}
                onOpen={() => choose(key)}
                kind={kind}
                onKind={setKind}
                name={selected.name}
                layer={layers.find((l) => l.key === key)}
                transit={trips}
                parks={green}
                attractions={sights}
                businesses={shops}
                homes={homes}
                loading={isLoading(key)}
              />
            ))}
          </>
        ) : (
          <Overview
            measure={measure}
            kind={kind}
            onKind={setKind}
            layer={layer}
            transit={trips}
            parks={green}
            attractions={sights}
            businesses={shops}
            homes={homes}
            neighborhoods={neighborhoods}
            figure={figure}
            shades={shades}
            onHot={setHot}
          />
        )}
        <footer>
          {outlines && "data" in outlines && (
            <>
              <p>
                The city says these neighborhood lines are not official. Records
                more than about 80 feet outside every line are left out of the
                neighborhoods.
              </p>
              <SourceNote source={outlines.data.source} />
            </>
          )}
          {sources.map((source) => (
            <SourceNote key={source.name} source={source} />
          ))}
          {sights && (
            <>
              <PlaceSources kinds={sights.kinds} />
              <p>Times are Seattle time.</p>
            </>
          )}
          {homes && <SourceNote source={homes.source} by="county" />}
          {trips?.source.attribution && <p>{trips.source.attribution}</p>}
          {trips?.schedule_ended && (
            <p className="warning">
              These schedules have ended, so service may have changed.
            </p>
          )}
          <p>
            The map background comes from OpenFreeMap, which can see your IP
            address and the area you view.
          </p>
        </footer>
      </aside>
    </div>
  );
}

function LayerIcon({ measure }: { measure: Measure }) {
  const Icon = LAYER_ICONS[measure];
  return <Icon />;
}

/** What makes a neighborhood itself, and where to wander from it. */
function Character({
  all,
  selected,
  transit,
  parks,
  attractions,
  businesses,
  loading,
  onHot,
}: {
  all: Neighborhood[];
  selected: Neighborhood;
  transit: NeighborhoodTransit | null;
  parks: NeighborhoodParks | null;
  attractions: NeighborhoodAttractions | null;
  businesses: NeighborhoodBusinesses | null;
  loading: boolean;
  onHot: (name: string | null) => void;
}) {
  const traits = useMemo(
    () => standsOut(all, selected.name, { transit, parks, attractions, businesses }),
    [all, selected, transit, parks, attractions, businesses],
  );
  const around = useMemo(() => nextDoor(all, selected), [all, selected]);
  const likes = useMemo(
    () => placesLike(all, selected, { transit, parks, attractions, businesses }),
    [all, selected, transit, parks, attractions, businesses],
  );
  const some = transit || parks || attractions || businesses;
  return (
    <>
      {/* All at once, or the list would reorder itself as layers arrive. */}
      {!loading && some && (
        <section aria-labelledby="stands-out-title">
          <h3 className="part" id="stands-out-title">
            What stands out
          </h3>
          {traits.length ? (
            <ul className="traits">
              {traits.map(({ key, icon, text, above, others, only }) => (
                <li key={key} data-layer={icon}>
                  <LayerIcon measure={icon} />
                  <span>
                    <strong>{text}</strong>{" "}
                    <span className="meta">
                      {above === others
                        ? `The most of ${others < all.length - 1 ? "the" : "all"} ${number(others + 1)} neighborhoods${others < all.length - 1 ? " with a figure" : ""}`
                        : `${number(above)} of the other ${number(others)} neighborhoods have ${only ? "none" : "less"}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              Nothing we count here is well above the rest of the city. Its
              figures are below.
            </p>
          )}
        </section>
      )}
      {around.length > 0 && (
        <section aria-labelledby="next-door-title">
          <h3 className="part" id="next-door-title">
            Wander next door
          </h3>
          <ul className="next-door" onPointerLeave={() => onHot(null)}>
            {around.map(({ to, direction }) => (
              <li key={to.name}>
                <button
                  type="button"
                  className="quiet-button"
                  onClick={() => openNeighborhood(to.name)}
                  onPointerEnter={() => onHot(to.name)}
                  onFocus={() => onHot(to.name)}
                  onBlur={() => onHot(null)}
                >
                  <span className="arrow" data-direction={direction}>
                    <ArrowIcon />
                  </span>
                  {to.name}
                  <span className="unseen">, {direction}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!loading && likes && <PlacesLike from={selected} likes={likes} />}
    </>
  );
}

/** Neighborhoods much like this one, further away than next door. */
function PlacesLike({
  from,
  likes: { mine, alike },
}: {
  from: Neighborhood;
  likes: Likes;
}) {
  const keys = Object.keys(LIKENESSES) as Likeness[];
  return (
    <section aria-labelledby="alike-title">
      <h3 className="part" id="alike-title">
        Places like this one
      </h3>
      {alike.length === 0 ? (
        <p>
          {from.name} has its own mix. No place farther away than next door is close
          to it on food and drink, park, transit and sights all at once.
        </p>
      ) : (
        <>
          <p className="meta">
            By food and drink, park, transit and sights. Housing, land use and
            character are not compared.
          </p>
          <ul className="alike">
            {alike.map(({ one, shared }) => (
              <li key={one.name}>
                <button type="button" onClick={() => openNeighborhood(one.name)}>
                  <Shape of={one} />
                  <span>
                    <strong>{breakable(one.name)}</strong>{" "}
                    <span className="meta">{shared}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <details key={from.name}>
            <summary>How they compare</summary>
            <table className="alike-table">
              <caption className="unseen">
                Figures for {from.name} and the places like it
              </caption>
              <thead>
                <tr>
                  <td />
                  {keys.map((key) => (
                    <th scope="col" key={key}>
                      {LIKENESSES[key].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[{ one: from, figures: mine }, ...alike].map(({ one, figures }) => (
                  <tr key={one.name}>
                    <th scope="row">{breakable(one.name)}</th>
                    {keys.map((key) => (
                      <td key={key}>{showFigure(key, figures[key])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="meta">
              With the city lined up by each figure, these are never more than a
              quarter of the line from {from.name}. Up to three are listed, in
              alphabetical order, and none is next door. Food and drink is restaurants,
              coffee shops, bakeries and bars per square mile. Park is a share of the
              area. Trips are near a typical address.
              Sights are museums and sights, viewpoints and farmers markets.
            </p>
          </details>
        </>
      )}
    </section>
  );
}

/** What the lines mean. Zooming in shows the rest of the routes. */
function RouteKey() {
  return (
    <>
      <span className="route-key rail" aria-hidden="true" />
      Rail <span className="route-key frequent" aria-hidden="true" />
      Frequent bus. Zoom in for the rest.
    </>
  );
}

function Legend({
  measure,
  kind,
  years,
  open,
  dots,
  children,
}: {
  measure: Measure;
  kind: string | null;
  /** What the changes are against. Missing until they load. */
  years: string | undefined;
  /** What the open neighborhood's color stands for. Null while none is open. */
  open: Shade | null;
  /** Null while there are none to explain. */
  dots: Dot[] | null;
  children: ReactNode;
}) {
  const what = titleOf(measure, kind);
  if (open)
    return (
      <div className="legend-box">
        <strong>{dots ? `${what}: busiest blocks` : what}</strong>
        <p>
          {!dots
            ? open.text
            : dots.length
              ? "A bigger dot means more requests. Select one for its count."
              : "No block stands out in this period."}
        </p>
        {children}
      </div>
    );
  const [title, keys] =
    measure === "transit"
      ? ["Weekday trips near a typical address", TRIP_COLORS]
      : measure === "parks"
        ? ["Share of the area that is park", PARK_COLORS]
        : measure === "attractions"
          ? ["Places to visit in each neighborhood", PLACE_COLORS]
        : measure === "businesses"
          ? ["Shops and restaurants per square mile", BUSINESS_COLORS]
        : measure === "homes"
          ? [`${what}, median of the last year`, PRICE_COLORS]
          : [years ? `${what}, against the ${years}` : what, CHANGE_COLORS];
  return (
    <div className="legend-box">
      <strong>{title}</strong>
      <ul>
        {keys.map(({ color, label }) => (
          <li key={label}>
            <span style={{ background: color }} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
      <p className="aside">
        Each shape is a neighborhood. <span className="hover">Hover or zoom</span>
        <span className="touch">Zoom</span> in for names.
      </p>
      {(isDated(measure) || measure === "homes") && (
        <p>
          <span className="swatch striped" aria-hidden="true" />
          Striped: {measure === "homes" ? "under 10 sales" : "too few to judge"}
          {measure === "fire_calls" && ", or hidden"}.
        </p>
      )}
      {children}
    </div>
  );
}

/** What is drawn in the open neighborhood, and what selecting it does. */
function ThingsKey({
  measure,
  things,
  error,
}: {
  measure: Measure;
  /** Null while they load, and for topics that draw none. */
  things: Things | null;
  error: string | null;
}) {
  if (error)
    return (
      <p>
        {MEASURES[measure].tab} on the map: {error}
      </p>
    );
  if (measure === "homes")
    return (
      <p className="aside">
        Homes sold in the last year, here and next door. Single sales are not shown.
      </p>
    );
  if (measure === "businesses")
    return (
      <>
        <ColorKey
          keys={BUSINESS_KINDS.map((kind) => [SHOP_COLORS[kind], BUSINESSES[kind]])}
        />
        <p>
          The dots come from OpenStreetMap, so they can differ from the count.
          <span className="aside"> Select one for a link.</span>
        </p>
      </>
    );
  if (things?.topic === "parks" && things.parks.length > 0)
    return <p className="aside">Select a park to see what it has.</p>;
  if (things?.topic === "attractions" && things.places.length > 0)
    return <p className="aside">Select a place for its hours or a link.</p>;
  if (things?.topic === "building_permits")
    return things.permits.length ? (
      <>
        <ColorKey keys={Object.values(KINDS).map(({ color, label }) => [color, label])} />
        <p className="aside">Each dot is a permit. Select one for its address.</p>
      </>
    ) : (
      <p>No permits in this period.</p>
    );
  return null;
}

function ColorKey({ keys }: { keys: [color: string, label: string][] }) {
  return (
    <ul className="color-key">
      {keys.map(([color, label]) => (
        <li key={label}>
          <span style={{ background: color }} aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  );
}

/** Said after each place named first, such as "up 101%". */
function leadFigure(measure: Measure, value: number) {
  if (measure === "transit") return `${number(value)} a weekday`;
  if (measure === "parks") return `${parkShare(value)} of its area`;
  if (measure === "attractions") return number(value);
  if (measure === "businesses") return number(Math.round(value));
  if (measure === "homes") return `${dollars(value)} median`;
  return `up ${Math.round(value * 100)}%`;
}

/** The main finding, in one line, with a way to each place it names. */
function Lead({
  measure,
  kind,
  layer,
  neighborhoods,
  figure,
  onHot,
}: {
  measure: Measure;
  kind: string | null;
  layer: LayerCounts | undefined;
  neighborhoods: Neighborhood[];
  figure: (name: string) => number | null | undefined;
  onHot: (name: string | null) => void;
}) {
  const { top, skipped } = isDated(measure)
    ? leaders(neighborhoods, (name) => {
        const figures = layer?.neighborhoods[name];
        return kind ? figures?.by_kind[kind] : figures;
      })
    : { top: highest(neighborhoods, figure), skipped: false };
  if (!top.length)
    return layer && isDated(measure) ? (
      <p className="lead">
        {skipped
          ? `The only increases are in neighborhoods that average under ${LEAD_FROM}.`
          : "No neighborhood with enough to judge is above its average."}
      </p>
    ) : null;
  return (
    <div className="lead" onPointerLeave={() => onHot(null)}>
      <p>
        <strong>{ORDERS[measure]?.[0] ?? "Biggest increases"}:</strong>{" "}
        {top.map((one, i) => (
          <Fragment key={one.name}>
            {i > 0 && ", "}
            <button
              type="button"
              className="plain"
              onClick={() => openNeighborhood(one.name)}
              onPointerEnter={() => onHot(one.name)}
              onFocus={() => onHot(one.name)}
              onBlur={() => onHot(null)}
            >
              {one.name}
            </button>{" "}
            ({leadFigure(measure, one.value)})
          </Fragment>
        ))}
        .
      </p>
      {skipped && (
        <p className="meta">Leaves out neighborhoods that average under {LEAD_FROM}.</p>
      )}
    </div>
  );
}

function Overview({
  measure,
  kind,
  onKind,
  layer,
  transit,
  parks,
  attractions,
  businesses,
  homes,
  neighborhoods,
  figure,
  shades,
  onHot,
}: {
  measure: Measure;
  kind: string | null;
  onKind: (kind: string | null) => void;
  layer: LayerCounts | undefined;
  transit: NeighborhoodTransit | null;
  parks: NeighborhoodParks | null;
  attractions: NeighborhoodAttractions | null;
  businesses: NeighborhoodBusinesses | null;
  homes: NeighborhoodHomeSales | null;
  neighborhoods: Neighborhood[];
  figure: (name: string) => number | null | undefined;
  shades: Record<string, Shade>;
  onHot: (name: string | null) => void;
}) {
  const city = kind ? layer?.citywide.by_kind[kind] : layer?.citywide;
  const changes = neighborhoods.flatMap(({ name }) => {
    const figures = layer?.neighborhoods[name];
    const change = (kind ? figures?.by_kind[kind] : figures)?.change;
    return typeof change === "number" ? [{ name, change }] : [];
  });
  const above = changes.filter(({ change }) => change >= 0.1).length;
  const below = changes.filter(({ change }) => change < -0.1).length;
  const left = neighborhoods.length - changes.length;
  const [order, setOrder] = useState<Order>("area");
  const groups = arrange(neighborhoods, order, figure);
  return (
    <>
      {measure === "parks" ? (
        parks && (
          <p>
            <strong>{parkShare(parks.city_share)}</strong> of the area of these
            neighborhoods is park. The middle neighborhood has{" "}
            {number(parks.middle.parks)} parks of a quarter acre or more.
          </p>
        )
      ) : measure === "attractions" ? (
        attractions && (
          <>
            <p>
              <strong className="big">
                {number(Object.values(attractions.neighborhoods).flat().length)}
              </strong>{" "}
              places to visit in these neighborhoods. The middle neighborhood has{" "}
              {number(attractions.middle)}.
            </p>
            <NotLoaded kinds={attractions.not_loaded} />
          </>
        )
      ) : measure === "businesses" ? (
        businesses && (
          <p>
            <strong className="big">
              {number(
                Object.values(businesses.neighborhoods).reduce(
                  (sum, { total }) => sum + total,
                  0,
                ),
              )}
            </strong>{" "}
            shops, restaurants and bars in these neighborhoods. The middle
            neighborhood has {number(Math.round(businesses.middle.per_square_mile))} per
            square mile.
          </p>
        )
      ) : measure === "transit" ? (
        transit && (
          <>
            <p>
              The middle Seattle address has{" "}
              <strong>{number(transit.citywide.weekday)}</strong> trips within half a
              mile each weekday.
            </p>
            <p className="meta">
              Counted on {formatDay(transit.typical_days.weekday)}, a typical weekday
              in schedules for {formatPeriod(transit.schedule)}.
            </p>
          </>
        )
      ) : measure === "homes" ? (
        homes && (
          <>
            <KindChoice kind={kind} onKind={onKind} />
            <CityPrice homes={homes} kind={kind} />
          </>
        )
      ) : (
        <>
          <label className="choice">
            Topic{" "}
            <select
              value={kind ?? ""}
              onChange={(event) => onKind(event.target.value || null)}
            >
              <option value="">All {MEASURES[measure].noun}</option>
              {Object.entries(NAMES[measure]).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {city && layer && (
            <>
              <p>
                <strong className="big">{number(city.count ?? 0)}</strong>{" "}
                {MEASURES[measure].noun} citywide
                {against(
                  city.past_average,
                  city.change,
                  baseline(layer.period, layer.past_periods.length),
                )}
                .
              </p>
              <p className="meta">
                {formatPeriod(layer.period)}
                {layer.past_periods.length > 0 &&
                  `, compared with ${sameDates(layer.period)}`}
              </p>
              {measure === "service_requests" && <p>{REQUESTS_NOTE}</p>}
              <p>
                Of {neighborhoods.length} neighborhoods, {above}{" "}
                {above === 1 ? "is" : "are"} at least 10% above average and {below}{" "}
                {below === 1 ? "is" : "are"} more than 10% below.
                {left > 0 &&
                  ` ${left} ${left === 1 ? "has" : "have"} too few to judge${measure === "fire_calls" ? `, or ${left === 1 ? "is" : "are"} hidden` : ""}.`}
              </p>
              <Dots changes={changes} onHot={onHot} />
            </>
          )}
        </>
      )}
      {measure !== "service_requests" && (
        <p className="meta">{MEASURES[measure].note}</p>
      )}
      <h3>All neighborhoods</h3>
      <label className="choice">
        Sort by{" "}
        <select
          value={order}
          onChange={(event) => setOrder(event.target.value as Order)}
        >
          <option value="area">Part of the city</option>
          <option value="most">
            {ORDERS[measure]?.[0] ?? "Most above average"}
          </option>
          <option value="least">
            {ORDERS[measure]?.[1] ?? "Most below average"}
          </option>
        </select>
      </label>
      <div className="areas" onPointerLeave={() => onHot(null)}>
        {groups.map(([group, members]) => (
          <section key={group} aria-label={group}>
            <h4>{group}</h4>
            <ul>
              {members.map(({ name }) => (
                <li key={name}>
                  <button
                    type="button"
                    onClick={() => openNeighborhood(name)}
                    onPointerEnter={() => onHot(name)}
                    onFocus={() => onHot(name)}
                    onBlur={() => onHot(null)}
                  >
                    <span
                      className={shades[name].color ? "swatch" : "swatch striped"}
                      style={{ background: shades[name].color ?? undefined }}
                      aria-hidden="true"
                    />
                    <span>{name}</span>{" "}
                    <span className="meta">{shades[name].text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function CityPrice({
  homes,
  kind,
}: {
  homes: NeighborhoodHomeSales;
  kind: string | null;
}) {
  const city = pick(homes.citywide, kind);
  const [before] = city.past;
  const what = kind ? HOMES[kind as keyof typeof HOMES].toLowerCase() : "homes";
  return (
    <>
      <p>
        {city.median_price === null ? (
          `Too few ${what} sold to give a median price.`
        ) : (
          <>
            <strong className="big">{dollars(city.median_price)}</strong> median price of{" "}
            {number(city.sales)} {what} sold citywide.
          </>
        )}{" "}
        {before &&
          before.median_price !== null &&
          `A year earlier it was ${dollars(before.median_price)}.`}
      </p>
      <p className="meta">{formatPeriod(homes.period)}</p>
    </>
  );
}

/** Every neighborhood on one scale. The list below it says the same in words. */
function Dots({
  changes,
  onHot,
}: {
  changes: { name: string; change: number }[];
  onHot: (name: string | null) => void;
}) {
  const WIDTH = 360;
  const STEP = 11;
  const columns = Math.floor((WIDTH - STEP) / STEP);
  const heights: number[] = Array(columns + 1).fill(0);
  const dots = [...changes]
    .sort((a, b) => a.change - b.change)
    .map(({ name, change }) => {
      const share = (Math.min(Math.max(change, -1), 1) + 1) / 2;
      const column = Math.round(share * columns);
      return { name, change, column, row: heights[column]++ };
    });
  const height = Math.max(...heights) * STEP + 6;
  return (
    <div className="dots" aria-hidden="true">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} onPointerLeave={() => onHot(null)}>
        <line x1={WIDTH / 2} x2={WIDTH / 2} y1="0" y2={height} />
        {dots.map(({ name, change, column, row }) => (
          <circle
            key={name}
            cx={column * STEP + STEP / 2 + 2}
            cy={height - row * STEP - STEP / 2}
            r="4.7"
            fill={changeColor(change)}
            onPointerEnter={() => onHot(name)}
            onClick={() => openNeighborhood(name)}
          >
            <title>{name}</title>
          </circle>
        ))}
        <line x1="0" x2={WIDTH} y1={height} y2={height} />
      </svg>
      <p className="scale">
        <span>None</span>
        <span>Same as average</span>
        <span>Double or more</span>
      </p>
      <p className="meta">Each dot is a neighborhood.</p>
    </div>
  );
}

function homeFigure(prices: Sales | undefined): [string, string] {
  if (!prices) return ["", "No data"];
  const { median_price, sales } = prices;
  return median_price === null
    ? ["", "Too few sales"]
    : [dollars(median_price), `Median of ${number(sales)} homes sold in a year`];
}

function Card({
  measure,
  open,
  onOpen,
  kind,
  onKind,
  name,
  layer,
  transit,
  parks,
  attractions,
  businesses,
  homes,
  loading,
}: {
  measure: Measure;
  open: boolean;
  onOpen: () => void;
  kind: string | null;
  onKind: (kind: string | null) => void;
  name: string;
  layer: LayerCounts | undefined;
  transit: NeighborhoodTransit | null;
  parks: NeighborhoodParks | null;
  attractions: NeighborhoodAttractions | null;
  businesses: NeighborhoodBusinesses | null;
  homes: NeighborhoodHomeSales | null;
  loading: boolean;
}) {
  const { title, note } = MEASURES[measure];
  const total = layer?.neighborhoods[name];
  const trips = transit?.neighborhoods[name];
  const green = parks?.neighborhoods[name];
  const sights = attractions?.neighborhoods[name];
  const shops = businesses?.neighborhoods[name];
  const [figure, text] =
    measure === "transit"
      ? trips
        ? [number(trips.weekday), "Trips a weekday near a typical address here"]
        : ["", "Not loaded"]
      : measure === "parks"
        ? green
          ? [number(green.parks), parkShade(green.share).text]
          : ["", "Not loaded"]
      : measure === "attractions"
        ? attractions && sights
          ? [number(sights.length), kindCounts(sights, attractions)]
          : ["", loading ? "Loading…" : "Not loaded"]
      : measure === "businesses"
        ? shops
          ? [number(shops.total), businessShade(shops).text]
          : ["", loading ? "Loading…" : "Not loaded"]
      : measure === "homes"
        ? homes
          ? homeFigure(homes.neighborhoods[name])
          : ["", loading ? "Loading…" : "Not loaded"]
        : [
            total && total.count !== null ? number(total.count) : "",
            changeShade(total).text,
          ];
  return (
    <section className="area-card" aria-label={title}>
      <h3>
        <button type="button" aria-expanded={open} onClick={onOpen}>
          <span>
            <LayerIcon measure={measure} />
            {title}
          </span>{" "}
          <span>{figure}</span>{" "}
          <span className="meta">{text}</span>
        </button>
      </h3>
      {open && (
        <div>
          {measure === "transit"
            ? transit && trips && <Trips transit={transit} trips={trips} />
            : measure === "parks"
              ? parks && green && <Green parks={parks} here={green} />
            : measure === "attractions"
              ? attractions && sights && <Sights attractions={attractions} here={sights} />
            : measure === "businesses"
              ? businesses && shops && <Shops middle={businesses.middle} here={shops} />
            : measure === "homes"
              ? homes && (
                  <AreaHomes data={homes} name={name} kind={kind} onKind={onKind} />
                )
              : layer &&
              total && (
                <Figures
                  layer={layer}
                  name={name}
                  kind={kind}
                  onKind={onKind}
                />
              )}
          <p className="meta">{note}</p>
        </div>
      )}
    </section>
  );
}

function Trips({
  transit,
  trips,
}: {
  transit: NeighborhoodTransit;
  trips: NeighborhoodTransit["neighborhoods"][string];
}) {
  const { typical_days: on, citywide } = transit;
  const rows: [string, number, number][] = [
    ["Weekday trips", trips.weekday, citywide.weekday],
    ["Weekday trips after 7 PM", trips.weekday_evening, citywide.weekday_evening],
    ["Trips per weekend day", trips.weekend, citywide.weekend],
    ["Frequent routes", trips.frequent_routes, citywide.frequent_routes],
  ];
  return (
    <>
      <table>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Typical address here</th>
            <th scope="col">Middle Seattle address</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, here, city]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{number(here)}</td>
              <td>{number(city)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="meta">
        The middle of {number(trips.addresses)}{" "}
        {trips.addresses === 1 ? "address" : "addresses"} here. Counted on{" "}
        {formatDay(on.weekday)} (weekday), {formatDay(on.saturday)} (Saturday) and{" "}
        {formatDay(on.sunday)} (Sunday). A frequent route averages a departure every
        15 minutes or better from 6 AM to 7 PM on a weekday.
      </p>
    </>
  );
}

/** How many of each kind there are, leaving out those with none. */
export function kindCounts(
  places: AreaAttraction[],
  { kinds }: { kinds: { key: AttractionKind }[] },
) {
  const counts = kinds.flatMap(({ key }) => {
    const count = places.filter(({ kind }) => kind === key).length;
    return count ? [`${ATTRACTIONS[key].many}: ${count}`] : [];
  });
  return counts.join(". ") || "None listed";
}

function Sights({
  attractions,
  here,
}: {
  attractions: NeighborhoodAttractions;
  here: AreaAttraction[];
}) {
  return (
    <>
      <p>The middle neighborhood has {number(attractions.middle)}.</p>
      <NotLoaded kinds={attractions.not_loaded} />
      <PlaceList places={here} />
    </>
  );
}

function Shops({ middle, here }: { middle: BusinessCounts; here: BusinessCounts }) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Kind</th>
          <th scope="col">Here</th>
          <th scope="col">Middle neighborhood</th>
        </tr>
      </thead>
      <tbody>
        {(Object.keys(BUSINESSES) as BusinessKind[]).map((kind) => (
          <tr key={kind}>
            <th scope="row">{BUSINESSES[kind]}</th>
            <td>{number(here.kinds[kind])}</td>
            <td>{number(middle.kinds[kind])}</td>
          </tr>
        ))}
        <tr>
          <th scope="row">All kinds per square mile</th>
          <td>{number(Math.round(here.per_square_mile))}</td>
          <td>{number(Math.round(middle.per_square_mile))}</td>
        </tr>
      </tbody>
    </table>
  );
}

function Green({
  parks: { middle, city_share },
  here,
}: {
  parks: NeighborhoodParks;
  here: NeighborhoodParks["neighborhoods"][string];
}) {
  return (
    <>
      <table>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Here</th>
            <th scope="col">Middle neighborhood</th>
          </tr>
        </thead>
        <tbody>
          {PARK_ROWS.map(({ key, label }) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td>{number(here[key])}</td>
              <td>{number(middle[key])}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">Share of the area that is park</th>
            <td>{parkShare(here.share)}</td>
            <td>{parkShare(middle.share)}</td>
          </tr>
        </tbody>
      </table>
      <p className="meta">
        Across all the neighborhoods together, {parkShare(city_share)} is park.
        The area includes any lake inside the neighborhood&rsquo;s lines.
      </p>
    </>
  );
}

function Figures({
  layer,
  name,
  kind,
  onKind,
}: {
  layer: LayerCounts;
  name: string;
  kind: string | null;
  onKind: (kind: string | null) => void;
}) {
  const total = layer.neighborhoods[name];
  const years = [
    { last_day: layer.period.last_day, count: total.count },
    ...layer.past_periods.map(({ last_day }, i) => ({
      last_day,
      count: total.past[i],
    })),
  ];
  const most = Math.max(...years.map(({ count }) => count ?? 0), 1);
  const kinds = Object.entries(total.by_kind).sort(
    ([, a], [, b]) => (b.count ?? -1) - (a.count ?? -1),
  );
  const { noun } = MEASURES[layer.key];
  const average = baseline(layer.period, layer.past_periods.length);
  return (
    <>
      <p>
        {total.past_average !== null &&
          `The ${average} is about ${about(total.past_average)}. `}
        {total.per_square_mile !== null &&
          `This period has ${about(total.per_square_mile)} per square mile.`}
      </p>
      <p className="meta">
        {formatPeriod(layer.period)}, compared with {sameDates(layer.period)}.
      </p>
      {total.change !== null && (
        <Strip
          change={{ citywide: null, verdict: null }}
          at={total.change}
          color={changeColor(total.change)}
        />
      )}
      {total.past.length > 0 && (
        <figure className="years" role="group" aria-label={`${name} ${noun}, by year`}>
          <ul>
            {years.map(({ last_day, count }, i) => (
              <li key={last_day} className={i === 0 ? "now" : undefined}>
                <span>{last_day.slice(0, 4)}</span>
                <span className="track">
                  {count !== null && (
                    <span className="bar" style={{ width: `${(100 * count) / most}%` }} />
                  )}
                </span>
                <span className="value">{count === null ? "Hidden" : number(count)}</span>
              </li>
            ))}
          </ul>
        </figure>
      )}
      <h4>Pick a topic to see it on the map</h4>
      <ul className="topics">
        {kinds.map(([key, figures]) => (
          <li key={key}>
            <button
              type="button"
              aria-pressed={key === kind}
              onClick={() => onKind(key === kind ? null : key)}
            >
              <span>{NAMES[layer.key][key]}</span>{" "}
              <span className="meta">
                {figures.past_average !== null &&
                  `average ${about(figures.past_average)}`}
              </span>{" "}
              <strong>
                {figures.count === null ? "Hidden" : number(figures.count)}
              </strong>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
