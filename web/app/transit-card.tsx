import { formatDay, type Transit, type TransitMeasures } from "./api";
import { CardTitle, formatPeriod, More, SourceNote } from "./card-parts";
import TransitCharts from "./transit-charts";

const SHOWN = 10;

const MEASURES: { key: keyof TransitMeasures; label: string }[] = [
  { key: "weekday", label: "Weekday trips" },
  { key: "weekday_evening", label: "Weekday trips after 7 PM" },
  { key: "weekend", label: "Trips per weekend day" },
  { key: "frequent_routes", label: "Frequent routes" },
];

const count = (n: number) => n.toLocaleString("en-US");

export default function TransitCard({ data }: { data: Transit }) {
  const { nearby, citywide, typical_days: days, schedule, source, routes } = data;
  return (
    <section className="card" aria-labelledby="transit-title">
      <CardTitle id="transit-title" layer="transit">Transit</CardTitle>
      <p className="headline">
        <strong>{count(nearby.weekday)}</strong> scheduled{" "}
        {nearby.weekday === 1 ? "trip" : "trips"} you can board within{" "}
        {data.radius_miles} miles on a typical weekday
      </p>
      <p>
        Counted on {formatDay(days.weekday)} (weekday),{" "}
        {formatDay(days.saturday)} (Saturday) and {formatDay(days.sunday)}{" "}
        (Sunday)
      </p>
      <p>The middle Seattle address has {count(citywide.weekday)}.</p>

      <More card="transit-title" about="transit">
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
            {MEASURES.map(({ key, label }) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                <td>{count(nearby[key])}</td>
                <td>{count(citywide[key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="meta">
          A weekend day is the average of the Saturday and the Sunday. A frequent
          route averages a departure every 15 minutes or better from 6 AM to 7 PM
          on a weekday, at one nearby stop in one direction. The middle address
          comes from a sample of {count(citywide.addresses)}: at least half have
          this many or fewer.
        </p>

        <TransitCharts data={data} />

        {routes.length > 0 && (
          <>
            <h3>Routes nearby</h3>
            {routes.some((route) => route.mode === "ferry") && (
              <p className="meta">
                A ferry sailing to two destinations is listed under both, but
                counts once in the totals above.
              </p>
            )}
            <RouteList routes={routes.slice(0, SHOWN)} />
            {routes.length > SHOWN && (
              <details>
                <summary>Show {routes.length - SHOWN} more routes</summary>
                <RouteList routes={routes.slice(SHOWN)} />
              </details>
            )}
            <details>
              <summary>
                Show {data.stops.length}{" "}
                {data.stops.length === 1 ? "stop" : "stops"}, closest first
              </summary>
              <ul className="stops">
                {data.stops.map((stop, index) => (
                  <li key={index}>
                    {stop.name}
                    <span className="meta">Routes: {stop.routes.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}

        <p>
          These are planned trips. Schedules do not show late, canceled or
          crowded trips, and they cannot be compared with past years. Distance
          is a straight line, so the walk may be longer. Amtrak is not included.
        </p>
      </More>

      <footer>
        <p>
          Schedules cover {formatPeriod(schedule)}. {source.attribution}
        </p>
        <SourceNote source={source} />
        {data.schedule_ended && (
          <p className="warning">
            These schedules have ended, so service may have changed.
          </p>
        )}
      </footer>
    </section>
  );
}

/** By more than a quarter, so one weekend figure would mislead. */
const daysDiffer = ({ saturday, sunday }: Transit["routes"][number]) =>
  Math.min(saturday, sunday) < 0.75 * Math.max(saturday, sunday);

function RouteList({ routes }: { routes: Transit["routes"] }) {
  return (
    <ul className="permits">
      {routes.map((route, index) => (
        <li key={index}>
          <strong>{route.name}</strong>
          <span className="meta">
            {route.agency}, {route.mode}. Weekday trips: {count(route.weekday)}.
            Per weekend day: {count(route.weekend)}
            {daysDiffer(route) &&
              ` (Saturday ${count(route.saturday)}, Sunday ${count(route.sunday)})`}
            .
            {route.frequent && " Frequent."}
          </span>
        </li>
      ))}
    </ul>
  );
}
