import { CardTitle, More } from "./card-parts";
import {
  type AreaAttraction,
  type Attraction,
  type AttractionKind,
  ATTRACTIONS,
  type Attractions,
  formatDate,
  formatTime,
  type Source,
} from "./api";

const SHOWN = 8;

/** What to know about the lists, wherever they are counted. */
export const PLACES_CAVEAT =
  "We picked and checked the museums and sights by hand, so some are missing. Theaters, stadiums, public art and historic buildings are not included. Viewpoints are city parks known for their views.";

export const placeMiles = (distance: number) =>
  distance < 0.05 ? "under 0.1 miles" : `${distance.toFixed(1)} miles`;

const list = (words: string[]) => new Intl.ListFormat("en-US").format(words);

export default function AttractionsCard({ data }: { data: Attractions }) {
  const { nearby, citywide, kinds, places, not_loaded: missing } = data;
  const compared = kinds.some((kind) => kind.citywide_nearest_miles !== null);
  return (
    <section className="card" aria-labelledby="attractions-title">
      <CardTitle id="attractions-title" layer="attractions">Places to visit</CardTitle>
      <p className="headline">
        <strong>{nearby}</strong> {nearby === 1 ? "place" : "places"} to visit
        within {data.radius_miles} miles
      </p>
      {citywide && (
        <p>
          The middle Seattle address has {citywide.nearby}. That comes from a
          sample of {citywide.addresses.toLocaleString("en-US")}: at least half
          have this many or fewer.
        </p>
      )}

      <NotLoaded kinds={missing} />

      <More card="attractions-title" about="places to visit">
        <table>
          <caption>How far is the closest?</caption>
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col">Nearby</th>
              <th scope="col">Closest</th>
              {compared && <th scope="col">Middle address</th>}
            </tr>
          </thead>
          <tbody>
            {kinds.map((kind) => (
              <tr key={kind.key}>
                <th scope="row">{ATTRACTIONS[kind.key].many}</th>
                <td>{kind.nearby}</td>
                <td>
                  {placeMiles(kind.nearest.miles)}
                  <span className="meta">{kind.nearest.name}</span>
                  {kind.nearest.open && (
                    <span className="meta">Open: {kind.nearest.open}</span>
                  )}
                </td>
                {compared && (
                  <td>
                    {kind.citywide_nearest_miles === null
                      ? "No data"
                      : placeMiles(kind.citywide_nearest_miles)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        {places.length > 0 && (
          <>
            <h3>Nearby, closest first</h3>
            <PlaceList places={places.slice(0, SHOWN)} />
            {places.length > SHOWN && (
              <details>
                <summary>Show {places.length - SHOWN} more</summary>
                <PlaceList places={places.slice(SHOWN)} />
              </details>
            )}
          </>
        )}

        <p>
          These are places as they are now, so there are no past years to compare
          with. {PLACES_CAVEAT} Check a place&rsquo;s own site before you go, because hours change. Distance is
          a straight line, so the walk may be longer.
        </p>
        <p>
          Counts and distances include places closed for the season or for a
          while. Each place is one point, even a large park or a trail, so its
          nearest edge may be closer than shown.
        </p>
      </More>

      <footer>
        <PlaceSources kinds={kinds} />
        <p>Times are Seattle time.</p>
      </footer>
    </section>
  );
}

/** Says which kinds are missing from the figures. */
export function NotLoaded({ kinds }: { kinds: AttractionKind[] }) {
  if (!kinds.length) return null;
  return (
    <p className="warning">
      Not loaded yet, so not counted:{" "}
      {list(kinds.map((kind) => ATTRACTIONS[kind].many.toLowerCase()))}.
    </p>
  );
}

export function PlaceSources({
  kinds,
}: {
  kinds: { key: AttractionKind; source: Source }[];
}) {
  const failed = kinds.filter(({ source }) => source.last_attempt_failed);
  return (
    <>
      <ul className="plain-list">
        {kinds.map(({ key, source }) => (
          <li key={key}>
            {ATTRACTIONS[key].many}: <a href={source.url}>{source.name}</a>,{" "}
            {source.publisher}.{" "}
            {source.source_updated_at &&
              (key === "museums_and_sights"
                ? `Checked by hand ${formatDate(source.source_updated_at)}. `
                : `Updated by the city ${formatTime(source.source_updated_at)}. `)}
            {key !== "museums_and_sights" &&
              `Downloaded ${formatTime(source.last_updated)}.`}
          </li>
        ))}
      </ul>
      {failed.length > 0 && (
        <p className="warning">
          The latest update failed for{" "}
          {list(failed.map(({ key }) => ATTRACTIONS[key].many.toLowerCase()))}, so
          these are the last figures we could confirm.
        </p>
      )}
    </>
  );
}

export function PlaceList({ places }: { places: (AreaAttraction | Attraction)[] }) {
  return (
    <ul className="stops">
      {places.map((place) => (
        <li key={`${place.kind} ${place.name}`}>
          {place.website ? <a href={place.website}>{place.name}</a> : place.name}
          <span className="meta">
            {ATTRACTIONS[place.kind].one}
            {"miles" in place && `, ${placeMiles(place.miles)}`}
            {place.address && `, ${place.address}`}
          </span>
          {place.open && <span className="meta">Open: {place.open}</span>}
        </li>
      ))}
    </ul>
  );
}
