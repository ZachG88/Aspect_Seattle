import { describePark, type Park, type ParkMeasures, type Parks } from "./api";
import { CardTitle, More, SourceNote } from "./card-parts";
import { number } from "./what-changed";

const SHOWN = 6;

export const PARK_ROWS: { key: keyof ParkMeasures; label: string }[] = [
  { key: "parks", label: "Parks of a quarter acre or more" },
  { key: "small_parks", label: "Smaller green spaces" },
  { key: "play_areas", label: "With a play area, any size" },
  { key: "restrooms", label: "With restrooms, any size" },
];

export const PARKS_CAVEAT =
  "The city does not list what is in parks run by others, such as Seattle Center, so their play areas and restrooms are not counted. Some restrooms close in winter or for repairs.";

export const miles = (distance: number | null) =>
  distance === null ? "No data" : `${distance} ${distance === 1 ? "mile" : "miles"}`;

export default function ParksCard({ data }: { data: Parks }) {
  const { nearby, citywide, parks, source } = data;
  const large = parks.filter((park) => !park.small);
  const small = parks.filter((park) => park.small);
  return (
    <section className="card" aria-labelledby="parks-title">
      <CardTitle id="parks-title" layer="parks">Parks</CardTitle>
      <p className="headline">
        <strong>{number(nearby.parks)}</strong>{" "}
        {nearby.parks === 1 ? "park or green space" : "parks and green spaces"} of
        a quarter acre or more within {data.radius_miles} miles
      </p>
      {nearby.nearest !== null && (
        <p>
          {nearby.nearest_miles === 0
            ? `This address is inside or beside ${nearby.nearest}.`
            : `The nearest is ${nearby.nearest}, ${miles(nearby.nearest_miles)} away.`}
        </p>
      )}
      {citywide && <p>The middle Seattle address has {number(citywide.parks)}.</p>}

      <More card="parks-title" about="parks">
        <table>
          <caption>How does that compare?</caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Near here</th>
              <th scope="col">Middle Seattle address</th>
            </tr>
          </thead>
          <tbody>
            {PARK_ROWS.map(({ key, label }) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                <td>{number(nearby[key])}</td>
                <td>{citywide ? number(citywide[key]) : "No data"}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">Distance to the nearest</th>
              <td>
                {nearby.nearest_miles === 0
                  ? "Inside or beside"
                  : miles(nearby.nearest_miles)}
              </td>
              <td>{miles(citywide?.nearest_miles ?? null)}</td>
            </tr>
          </tbody>
        </table>
        <p className="meta">
          {citywide &&
            `The middle address comes from a sample of ${number(citywide.addresses)}: at least half have this many or fewer. `}
          The nearest is the nearest of a quarter acre or more.
        </p>

        {large.length > 0 && (
          <>
            <h3>Closest first</h3>
            <ParkList parks={large.slice(0, SHOWN)} />
            {large.length > SHOWN && (
              <details>
                <summary>Show {large.length - SHOWN} more</summary>
                <ParkList parks={large.slice(SHOWN)} />
              </details>
            )}
          </>
        )}
        {small.length > 0 && (
          <details>
            <summary>
              Show {small.length} smaller green {small.length === 1 ? "space" : "spaces"}
            </summary>
            <ParkList parks={small} />
          </details>
        )}

        <p>
          This counts what the city lists as parks, including boulevards,
          greenbelts, golf courses and community gardens. Some may not be open or
          finished yet. Distance is a straight line to a park&rsquo;s edge, so the
          walk may be longer. {PARKS_CAVEAT} There is no past to compare with.
        </p>
      </More>

      <footer>
        <SourceNote source={source} />
      </footer>
    </section>
  );
}

function ParkList({ parks }: { parks: Park[] }) {
  return (
    <ul className="permits">
      {parks.map((park) => (
        <li key={park.name}>
          <strong>{park.name}</strong>
          <span className="meta">
            {park.miles === 0 ? "Here" : miles(park.miles)}. {describePark(park)}
          </span>
        </li>
      ))}
    </ul>
  );
}
