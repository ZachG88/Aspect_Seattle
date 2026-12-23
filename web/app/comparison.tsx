import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import {
  type Address,
  type Figures,
  formatDay,
  getFigures,
  type LayerKey,
  type Source,
} from "./api";
import { formatPeriod, SourceNote } from "./card-parts";
import {
  againstUsual,
  CALLS_CAVEAT,
  explain,
  LAYERS,
  number,
  Strip,
  StripLegend,
  UnusualRule,
  Verdict,
} from "./what-changed";

export const MAX_PLACES = 4;

/** One figure for one place. The dates are null until there is a figure. */
type Cell = { dates: string | null; body: ReactNode };

const unique = <T,>(values: T[]) => [
  ...new Map(values.map((value) => [JSON.stringify(value), value])).values(),
];

export function Letter({ index }: { index: number }) {
  return <span className="letter">{"ABCD"[index]}</span>;
}

/** The addresses chosen so far, each with a button that takes it out. */
export function PlaceList({
  places,
  onRemove,
}: {
  places: Address[];
  onRemove: (place: Address) => void;
}) {
  return (
    <ul className="places" aria-label="Addresses to compare">
      {places.map((place, index) => (
        <li key={place.address}>
          <Letter index={index} />
          <span>{place.address}</span>
          <button
            type="button"
            className="plain"
            aria-label={`Remove ${place.address}`}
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
  days,
  onRemove,
}: {
  places: Address[];
  days: number;
  onRemove: (place: Address) => void;
}) {
  const [figures, setFigures] = useState<Record<string, Figures>>({});
  const loaded = places.flatMap((place) => figures[place.address] ?? []);
  const changes = loaded.flatMap((f) => ("data" in f.changes ? [f.changes.data] : []));
  const transit = loaded.flatMap((f) => ("data" in f.transit ? [f.transit.data] : []));
  const sources: Source[] = unique([
    ...changes.flatMap((data) => data.layers.map((layer) => layer.source)),
    ...transit.map((data) => data.source),
  ]);

  const cells = (make: (figures: Figures) => Cell) =>
    places.map((place): Cell => {
      const found = figures[place.address];
      return found ? make(found) : { dates: null, body: <p>Loading…</p> };
    });
  const layer = (key: LayerKey) => cells((found) => layerCell(found, key, days));

  return (
    <div
      className="compare"
      data-places={places.length}
      style={{ "--places": places.length } as CSSProperties}
    >
      {places.map((place) => (
        <Loader
          key={place.address}
          place={place}
          onLoad={(found) =>
            setFigures((all) => ({ ...all, [place.address]: found }))
          }
        />
      ))}
      <PlaceList places={places} onRemove={onRemove} />
      <p className="meta">
        Within 0.5 miles of each address, compared with the same dates in past
        years. Addresses less than a mile apart share some
        of the same area, so one record can count for both.
      </p>
      <StripLegend />

      <Row title="Street conditions" places={places} cells={layer("service_requests")}>
        More requests can mean more neighbors reporting, not worse streets.
      </Row>
      <Row title="Fire and medical activity" places={places} cells={layer("fire_calls")}>
        Area totals only, never a single call. Most calls are medical. More calls
        can mean more people in the area, not more danger. {CALLS_CAVEAT}
      </Row>
      <Row title="Transit" places={places} cells={cells(transitCell)}>
        {unique(transit.map((data) => data.citywide)).map((middle) => (
          <span key={JSON.stringify(middle)}>
            The middle Seattle address has {number(middle.weekday)} weekday trips,{" "}
            {number(middle.weekend)} per weekend day and{" "}
            {number(middle.frequent_routes)} frequent routes.{" "}
          </span>
        ))}
        These are planned trips, whatever period you choose, and schedules have
        no past to compare with. A frequent route averages a departure every 15
        minutes or better from 6 AM to 7 PM on a weekday.
      </Row>
      <Row title="Building permits" places={places} cells={layer("building_permits")}>
        A permit means the city approved the work, not that it has started.
      </Row>

      <UnusualRule />
      <footer>
        <p>
          This is not a ranking, and no address gets an overall score. Unusual
          does not mean good or bad.
        </p>
        {sources.map((source) => (
          <SourceNote key={JSON.stringify(source)} source={source} />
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

/** One per place, so adding or removing a place leaves the others alone. */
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
  places: Address[];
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
          <li key={places[index].address}>
            <p className="who">
              <Letter index={index} />
              <span>{places[index].address}</span>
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
        <p>
          <strong className="big">{number(change.count)}</strong> {noun}
          {againstUsual(change)}
        </p>
        <p>
          <Verdict change={change} />
        </p>
        {change.change === null ? (
          <p className="meta">{explain(change, noun)}</p>
        ) : (
          <Strip change={change} at={change.change} />
        )}
      </>
    ),
  };
}

function transitCell({ transit }: Figures): Cell {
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
