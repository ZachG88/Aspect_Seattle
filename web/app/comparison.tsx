import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import {
  type Address,
  type AreaAttraction,
  type BusinessKind,
  BUSINESSES,
  ATTRACTIONS,
  type AttractionKind,
  type Figures,
  formatDay,
  getFigures,
  type Home,
  type HomePrices,
  HOMES,
  type HomeSales,
  type LayerKey,
  type Loaded,
  nameOf,
  type ParkMeasures,
  type Place,
  type Source,
  type Transit,
} from "./api";
import { BUSINESSES_CAVEAT } from "./businesses-card";
import { NotLoaded, placeMiles, PLACES_CAVEAT, PlaceSources } from "./attractions-card";
import { about, against, baseline, formatPeriod, SourceNote, yearRule } from "./card-parts";
import { type CityData, kindCounts } from "./city";
import { businessShade, changeShade, dollars, parkShare } from "./city-figures";
import { HOMES_LEFT_OUT, HOMES_NOTE } from "./homes";
import { miles, PARKS_CAVEAT } from "./parks-card";
import {
  CALLS_CAVEAT,
  explain,
  LAYERS,
  number,
  percent,
  REQUESTS_NOTE,
  Strip,
  StripLegend,
  UnusualRule,
  Verdict,
} from "./what-changed";

export const MAX_PLACES = 4;

/** One figure for one place. The dates are null until there is a figure. */
type Cell = { dates: string | null; body: ReactNode };

const LOADING: Cell = { dates: null, body: <p>Loading…</p> };

/** What an address and a neighborhood both have. */
type TransitFigures = Pick<
  Transit,
  "source" | "citywide" | "typical_days" | "schedule_ended"
>;

const unique = <T,>(values: T[]) => [
  ...new Map(values.map((value) => [JSON.stringify(value), value])).values(),
];

export function Letter({ index }: { index: number }) {
  return <span className="letter">{"ABCD"[index]}</span>;
}

/** The places chosen so far, each with a button that takes it out. */
export function PlaceList({
  places,
  onRemove,
}: {
  places: Place[];
  onRemove: (place: Place) => void;
}) {
  return (
    <ul className="places" aria-label="Places to compare">
      {places.map((place, index) => (
        <li key={nameOf(place)}>
          <Letter index={index} />
          <span>{nameOf(place)}</span>
          <button
            type="button"
            className="plain"
            aria-label={`Remove ${nameOf(place)}`}
            onClick={() => onRemove(place)}
          >
            <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The same measures for each place, side by side. Nothing here ranks the places
 * or adds the layers up.
 */
export default function Comparison({
  places,
  city,
  days,
  onRemove,
}: {
  places: Place[];
  /** Holds the figures of every neighborhood. */
  city: CityData;
  days: number;
  onRemove: (place: Place) => void;
}) {
  const [figures, setFigures] = useState<Record<string, Figures>>({});
  const addresses = places.filter((place) => "address" in place);
  const areas = places.length - addresses.length;
  const loaded = addresses.flatMap((place) => figures[place.address] ?? []);
  const changes = loaded.flatMap((f) => ("data" in f.changes ? [f.changes.data] : []));
  const areaCounts =
    areas && city.counts && "data" in city.counts ? city.counts.data.layers : [];
  const transit: TransitFigures[] = [
    ...loaded.flatMap((f) => ("data" in f.transit ? [f.transit.data] : [])),
    ...(areas && city.transit && "data" in city.transit ? [city.transit.data] : []),
  ];
  const nearParks = loaded.flatMap((f) => ("data" in f.parks ? [f.parks.data] : []));
  const areaParks = areas && city.parks && "data" in city.parks ? city.parks.data : null;
  const nearPlaces = loaded.flatMap((f) =>
    "data" in f.attractions ? [f.attractions.data] : [],
  );
  const areaPlaces =
    areas && city.attractions && "data" in city.attractions
      ? city.attractions.data
      : null;
  const lists = [...nearPlaces, ...(areaPlaces ? [areaPlaces] : [])];
  const nearShops = loaded.flatMap((f) =>
    "data" in f.businesses ? [f.businesses.data] : [],
  );
  const areaShops =
    areas && city.businesses && "data" in city.businesses ? city.businesses.data : null;
  const homes = [
    ...loaded.flatMap((f) => ("data" in f.homes ? [f.homes.data] : [])),
    ...(areas && city.homes && "data" in city.homes ? [city.homes.data] : []),
  ];
  const outlines = areas && city.outlines && "data" in city.outlines && city.outlines.data;
  const sources: Source[] = unique([
    ...(outlines ? [outlines.source] : []),
    ...changes.flatMap((data) => data.layers.map((layer) => layer.source)),
    ...areaCounts.map((layer) => layer.source),
    ...transit.map((data) => data.source),
    ...nearParks.map((data) => data.source),
    ...(areaParks ? [areaParks.source] : []),
    ...nearShops.map((data) => data.source),
    ...(areaShops ? [areaShops.source] : []),
  ]);

  const cells = (
    ofAddress: (figures: Figures) => Cell,
    ofArea: (name: string) => Cell,
  ) =>
    places.map((place): Cell => {
      if (!("address" in place)) return ofArea(place.name);
      const found = figures[place.address];
      return found ? ofAddress(found) : LOADING;
    });
  const layer = (key: LayerKey) =>
    cells(
      (found) => layerCell(found, key, days),
      (name) => areaCell(city, name, key, days),
    );

  return (
    <div
      className="compare"
      data-places={places.length}
      style={{ "--places": places.length } as CSSProperties}
    >
      {addresses.map((place) => (
        <Loader
          key={place.address}
          place={place}
          onLoad={(found) =>
            setFigures((all) => ({ ...all, [place.address]: found }))
          }
        />
      ))}
      <PlaceList places={places} onRemove={onRemove} />
      <details>
        <summary>What each place covers</summary>
        <p className="meta">
          {[
            addresses.length > 0 && "Within 0.5 miles of each address.",
            areas > 0 && "Inside the lines of each neighborhood, or just outside them.",
            areas > 1 &&
              "The counts per square mile allow for the size of a neighborhood.",
            addresses.length > 1 &&
              "Addresses less than a mile apart share some of the same area, so one record can count for both.",
            addresses.length > 0 &&
              areas > 0 &&
              "An address can share records with a neighborhood it is in or near.",
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </details>
      <p className="meta">
        Changes are against the average for the same dates in the years named
        with each count.
        {yearRule([
          ...changes.flatMap(({ layers }) =>
            layers.flatMap(({ periods }) =>
              periods.flatMap((one) => (one.days === days ? [one.period] : [])),
            ),
          ),
          ...areaCounts.map(({ period }) => period),
        ])}
        {areas > 0 &&
          " Places differ in size, so compare the changes, not the counts."}
      </p>
      <StripLegend
        here={areas ? "This place" : undefined}
        citywide={addresses.length > 0}
      />

      <Row title="Street requests" places={places} cells={layer("service_requests")}>
        {REQUESTS_NOTE}
      </Row>
      <Row title="Fire and medical activity" places={places} cells={layer("fire_calls")}>
        Area totals only, never a single call. Most calls are medical. More calls
        can mean more people in the area, not more danger. {CALLS_CAVEAT}
        {areas > 0 &&
          " Small neighborhood totals are hidden, and so are any that would give one away."}
      </Row>
      <Row title="Transit" places={places} cells={cells(transitCell, (name) => areaTransitCell(city, name))}>
        {unique(transit.map((data) => data.citywide)).map((middle) => (
          <span key={JSON.stringify(middle)}>
            The middle Seattle address has {number(middle.weekday)} weekday trips,{" "}
            {number(middle.weekend)} per weekend day and{" "}
            {number(middle.frequent_routes)} frequent routes.{" "}
          </span>
        ))}
        {areas > 0 && "For a neighborhood, the figures are for a typical address there. "}
        These are planned trips, whatever period you choose, and schedules have
        no past to compare with. A frequent route averages a departure every 15
        minutes or better from 6 AM to 7 PM on a weekday.
      </Row>
      <Row title="Parks" places={places} cells={cells(parksCell, (name) => areaParksCell(city, name))}>
        {unique(nearParks.flatMap((data) => data.citywide ?? [])).map((middle) => (
          <span key={JSON.stringify(middle)}>
            The middle Seattle address has {number(middle.parks)} parks within 0.5
            miles, and the nearest is {miles(middle.nearest_miles)} away.{" "}
          </span>
        ))}
        {areaParks &&
          `The middle neighborhood has ${number(areaParks.middle.parks)} parks, and ${parkShare(areaParks.middle.share)} of its area is park. `}
        Parks here are a quarter acre or more. Play areas and restrooms count at
        any size. {PARKS_CAVEAT} There is no past to compare with.
      </Row>
      <Row title="Places to visit" places={places} cells={cells(placesCell, (name) => areaPlacesCell(city, name))}>
        {unique(nearPlaces.flatMap((data) => data.citywide ?? [])).map((middle) => (
          <span key={JSON.stringify(middle)}>
            The middle Seattle address has {number(middle.nearby)} within 0.5
            miles.{" "}
          </span>
        ))}
        {areaPlaces && `The middle neighborhood has ${number(areaPlaces.middle)}. `}
        {nearPlaces.length > 0 ? "Counts and distances" : "Counts"} include places
        closed for the season or for a while. Each place is one point, even a
        large park or a trail
        {nearPlaces.length > 0 && ", so its nearest edge may be closer than shown"}
        .{" "}
        {PLACES_CAVEAT} There is no past to compare with.
      </Row>
      <NotLoaded kinds={unique(lists.flatMap((data) => data.not_loaded))} />

      <Row
        title="Shops and restaurants"
        places={places}
        cells={cells(shopsCell, (name) => areaShopsCell(city, name))}
      >
        {unique(nearShops.flatMap((data) => data.citywide ?? [])).map((middle) => (
          <span key={JSON.stringify(middle)}>
            The middle Seattle address has {number(middle.nearby)} within 0.5
            miles.{" "}
          </span>
        ))}
        {areaShops &&
          `The middle neighborhood has ${number(Math.round(areaShops.middle.per_square_mile))} per square mile. `}
        {BUSINESSES_CAVEAT} There is no past to compare with.
      </Row>
      <Row
        title="Home prices"
        places={places}
        cells={cells(homeCell, (name) => areaHomeCell(city, name))}
      >
        {unique(homes.map((data) => data.citywide)).map((all) => (
          <span key={JSON.stringify(all)}>
            Citywide, the median is {homeList(all)}.{" "}
          </span>
        ))}
        {HOMES_NOTE} {HOMES_LEFT_OUT} Compare one kind of home at a time.
      </Row>
      <Row title="Building permits" places={places} cells={layer("building_permits")}>
        A permit means the city approved the work, not that it has started.
      </Row>

      {addresses.length > 0 && <UnusualRule />}
      <footer>
        <p>
          This is not a ranking, and no place gets an overall score.{" "}
          {addresses.length > 0 && "Unusual does not mean good or bad. "}
          {addresses.length > 0 &&
            areas > 0 &&
            "Only addresses are checked for unusual changes."}
        </p>
        {areas > 0 && (
          <p>
            The city says these neighborhood lines are not official. Records more
            than about 80 feet outside every line are left out of the
            neighborhoods.
          </p>
        )}
        {sources.map((source) => (
          <SourceNote key={JSON.stringify(source)} source={source} />
        ))}
        {lists.length > 0 && (
          <PlaceSources
            kinds={unique(
              lists.flatMap(({ kinds }) => kinds.map(({ key, source }) => ({ key, source }))),
            )}
          />
        )}
        {unique(homes.map((data) => data.source)).map((source) => (
          <SourceNote key={JSON.stringify(source)} source={source} by="county" />
        ))}
        {unique(transit.map((data) => data.source.attribution)).map((text) => (
          <p key={text}>{text}</p>
        ))}
        {transit.some((data) => data.schedule_ended) && (
          <p className="warning">
            These schedules have ended, so service may have changed.
          </p>
        )}
      </footer>
    </div>
  );
}

/** One per address, so adding or removing a place leaves the others alone. */
function Loader({
  place,
  onLoad,
}: {
  place: Address;
  onLoad: (figures: Figures) => void;
}) {
  useEffect(() => {
    const controller = new AbortController();
    getFigures(place, controller.signal).then((found) => {
      if (!controller.signal.aborted) onLoad(found);
    });
    return () => controller.abort();
    // onLoad is new on every render, but always does the same thing.
  }, [place]);
  return null;
}

function Row({
  title,
  places,
  cells,
  children,
}: {
  title: string;
  places: Place[];
  cells: Cell[];
  children: ReactNode;
}) {
  // A data refresh between two requests can leave places on different dates.
  const dates = unique(cells.flatMap((cell) => cell.dates ?? []));
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {dates.length === 1 && <p className="meta">{dates[0]}</p>}
      <ul className="columns-of-places">
        {cells.map((cell, index) => (
          <li key={nameOf(places[index])}>
            <p className="who">
              <Letter index={index} />
              <span>{nameOf(places[index])}</span>
            </p>
            {cell.body}
            {dates.length > 1 && <p className="meta">{cell.dates}</p>}
          </li>
        ))}
      </ul>
      <p className="meta">{children}</p>
    </section>
  );
}

function layerCell({ changes }: Figures, key: LayerKey, days: number): Cell {
  if ("error" in changes) return { dates: null, body: <p>{changes.error}</p> };
  const change = changes.data.layers
    .find((layer) => layer.key === key)
    ?.periods.find((period) => period.days === days);
  if (!change) return { dates: null, body: <p>Not loaded yet.</p> };
  const { noun } = LAYERS[key];
  return {
    dates: formatPeriod(change.period),
    body: (
      <>
        <Figure
          change={change.change}
          instead={change.verdict === "too_few" ? "Too few to judge" : null}
        >
          {number(change.count)} {noun}
          {against(
            change.past_average,
            null,
            baseline(change.period, change.past.length),
          )}
        </Figure>
        {change.verdict !== "too_few" && (
          <p>
            <Verdict change={change} />
          </p>
        )}
        {change.change !== null && <Strip change={change} at={change.change} />}
        <p className="meta">{explain(change, noun)}</p>
      </>
    ),
  };
}

/** Found in the figures the main map already holds for every neighborhood. */
function areaCell(
  { counts, countedDays }: CityData,
  name: string,
  key: LayerKey,
  days: number,
): Cell {
  // The map keeps the old period until the new one arrives. Here it would sit
  // beside figures that have already changed.
  if (!counts || countedDays !== days) return LOADING;
  if ("error" in counts) return { dates: null, body: <p>{counts.error}</p> };
  const layer = counts.data.layers.find((one) => one.key === key);
  const figures = layer?.neighborhoods[name];
  if (!layer || !figures) return { dates: null, body: <p>Not loaded yet.</p> };
  const { count, change, past_average, per_square_mile: rate } = figures;
  const years = baseline(layer.period, layer.past_periods.length);
  return {
    dates: formatPeriod(layer.period),
    body: (
      <>
        <Figure change={change} instead={changeShade(figures).text}>
          {count === null
            ? past_average !== null && `The ${years} is about ${about(past_average)}`
            : `${number(count)} ${LAYERS[key].noun}${against(past_average, null, years)}`}
        </Figure>
        {rate !== null && <p>{about(rate)} per square mile</p>}
        {change !== null && (
          // No map color, because its strip marks the average with the line
          // that means the middle Seattle address here.
          <Strip change={{ citywide: null, verdict: null }} at={change} />
        )}
      </>
    ),
  };
}

/**
 * The change comes first, because it can be compared between places of any
 * size. The count behind it follows.
 */
function Figure({
  change,
  instead,
  children,
}: {
  change: number | null;
  /** Said where there is no change to show. */
  instead: string | null;
  children: ReactNode;
}) {
  return (
    <p>
      {change !== null ? (
        <strong className="big">{percent(change)}</strong>
      ) : (
        instead && <strong className="big none">{instead}</strong>
      )}{" "}
      {children}
    </p>
  );
}

function areaTransitCell({ transit }: CityData, name: string): Cell {
  const nearby =
    transit && "data" in transit ? transit.data.neighborhoods[name] : undefined;
  if (transit && "data" in transit && !nearby)
    return { dates: null, body: <p>No data.</p> };
  return transitFigures(
    transit &&
      ("error" in transit ? transit : { data: { ...transit.data, nearby: nearby! } }),
  );
}

const HOME_KEYS = Object.keys(HOMES) as Home[];

/** The median of each kind of home that has one, in a sentence. */
const homeList = (prices: HomePrices) =>
  HOME_KEYS.flatMap((key) => {
    const { median_price } = prices.by_home[key];
    return median_price === null
      ? []
      : [`${dollars(median_price)} for ${HOMES[key].toLowerCase()}`];
  }).join(", ");

function homeFigures(period: HomeSales["period"], prices: HomePrices): Cell {
  return {
    dates: formatPeriod(period),
    body: (
      <>
        <p>
          <strong className={`big${prices.median_price === null ? " none" : ""}`}>
            {prices.median_price === null ? "Too few sales" : dollars(prices.median_price)}
          </strong>{" "}
          {prices.median_price !== null && "median of "}
          {number(prices.sales)} {prices.sales === 1 ? "home" : "homes"} sold
        </p>
        {HOME_KEYS.map((key) => {
          const { sales, median_price } = prices.by_home[key];
          return (
            <p key={key}>
              {HOMES[key]}:{" "}
              {median_price === null ? "too few sales" : dollars(median_price)}{" "}
              <span className="meta">({number(sales)} sold)</span>
            </p>
          );
        })}
      </>
    ),
  };
}

function homeCell({ homes }: Figures): Cell {
  if ("error" in homes) return { dates: null, body: <p>{homes.error}</p> };
  return homeFigures(homes.data.period, homes.data.nearby);
}

function areaHomeCell({ homes }: CityData, name: string): Cell {
  if (!homes) return LOADING;
  if ("error" in homes) return { dates: null, body: <p>{homes.error}</p> };
  const prices = homes.data.neighborhoods[name];
  if (!prices) return { dates: null, body: <p>No data.</p> };
  return homeFigures(homes.data.period, prices);
}

const transitCell = ({ transit }: Figures) => transitFigures(transit);

function transitFigures(
  transit: Loaded<Pick<Transit, "nearby" | "typical_days">> | null,
): Cell {
  if (!transit) return LOADING;
  if ("error" in transit) return { dates: null, body: <p>{transit.error}</p> };
  const { nearby, typical_days: days } = transit.data;
  return {
    dates: `Counted on ${formatDay(days.weekday)} (weekday), ${formatDay(days.saturday)} (Saturday) and ${formatDay(days.sunday)} (Sunday)`,
    body: (
      <p>
        <strong className="big">{number(nearby.weekday)}</strong> weekday trips,{" "}
        {number(nearby.weekend)} per weekend day. Frequent routes:{" "}
        {number(nearby.frequent_routes)}.
      </p>
    ),
  };
}

function parksCell({ parks }: Figures): Cell {
  if ("error" in parks) return { dates: null, body: <p>{parks.error}</p> };
  const { nearby } = parks.data;
  return parkFigures(
    nearby,
    nearby.nearest_miles !== null &&
      (nearby.nearest_miles === 0
        ? "It is inside or beside one."
        : `The nearest is ${miles(nearby.nearest_miles)} away.`),
  );
}

function areaParksCell({ parks }: CityData, name: string): Cell {
  if (!parks) return LOADING;
  if ("error" in parks) return { dates: null, body: <p>{parks.error}</p> };
  const here = parks.data.neighborhoods[name];
  if (!here) return { dates: null, body: <p>No data.</p> };
  return parkFigures(here, `${parkShare(here.share)} of its area is park.`);
}

const parkFigures = (counts: ParkMeasures, more: ReactNode): Cell => ({
  dates: null,
  body: (
    <p>
      <strong className="big">{number(counts.parks)}</strong>{" "}
      {counts.parks === 1 ? "park" : "parks"}. {more} With a play area:{" "}
      {number(counts.play_areas)}. With restrooms: {number(counts.restrooms)}.
    </p>
  ),
});

function placesCell({ attractions }: Figures): Cell {
  if ("error" in attractions)
    return { dates: null, body: <p>{attractions.error}</p> };
  const { places, kinds } = attractions.data;
  return placeFigures(
    places,
    kinds,
    <p>
      The closest of each kind:{" "}
      {kinds
        .map(({ key, nearest }) => `${ATTRACTIONS[key].one.toLowerCase()} ${placeMiles(nearest.miles)}`)
        .join(", ")}
      .
    </p>,
  );
}

function areaPlacesCell({ attractions }: CityData, name: string): Cell {
  if (!attractions) return LOADING;
  if ("error" in attractions)
    return { dates: null, body: <p>{attractions.error}</p> };
  const here = attractions.data.neighborhoods[name];
  if (!here) return { dates: null, body: <p>No data.</p> };
  return placeFigures(here, attractions.data.kinds, null);
}

function shopsCell({ businesses }: Figures): Cell {
  if ("error" in businesses) return { dates: null, body: <p>{businesses.error}</p> };
  const { nearby, kinds } = businesses.data;
  return shopFigures(nearby, kinds, "within 0.5 miles");
}

function areaShopsCell({ businesses }: CityData, name: string): Cell {
  if (!businesses) return LOADING;
  if ("error" in businesses) return { dates: null, body: <p>{businesses.error}</p> };
  const here = businesses.data.neighborhoods[name];
  if (!here) return { dates: null, body: <p>No data.</p> };
  return shopFigures(here.total, here.kinds, `in all, ${businessShade(here).text}`);
}

const shopFigures = (
  total: number,
  kinds: Record<BusinessKind, number>,
  scope: string,
): Cell => ({
  dates: null,
  body: (
    <>
      <p>
        <strong className="big">{number(total)}</strong> {scope}.
      </p>
      <p>
        {(Object.keys(BUSINESSES) as BusinessKind[])
          .map((kind) => `${BUSINESSES[kind]}: ${number(kinds[kind])}`)
          .join(". ")}
        .
      </p>
    </>
  ),
});

const placeFigures = (
  places: AreaAttraction[],
  kinds: { key: AttractionKind }[],
  more: ReactNode,
): Cell => ({
  dates: null,
  body: (
    <>
      <p>
        <strong className="big">{number(places.length)}</strong>{" "}
        {places.length === 1 ? "place" : "places"} to visit.
        {places.length > 0 && ` ${kindCounts(places, { kinds })}.`}
      </p>
      {more}
    </>
  ),
});
