import {
  type BuildingPermits,
  formatDay,
  formatTime,
  KINDS,
  type Kind,
} from "./api";
import Trends from "./trends";

const SHOWN = 10;

export default function ChangeCard({
  data,
  radiusMiles,
}: {
  data: BuildingPermits;
  radiusMiles: number;
}) {
  const { nearby, citywide, period, source, permits } = data;
  const years = nearby.past.length;
  const dates = `${formatDay(period.first_day)} to ${formatDay(period.last_day)}`;
  return (
    <section className="card" aria-labelledby="change-title">
      <h2 id="change-title">Change</h2>
      <p className="headline">
        <strong>{nearby.issued.toLocaleString("en-US")}</strong> building{" "}
        {nearby.issued === 1 ? "permit" : "permits"} issued within {radiusMiles}{" "}
        miles
      </p>
      <p>{dates}</p>

      <table>
        <caption>Is that unusual?</caption>
        <thead>
          <tr>
            <th scope="col">Area</th>
            <th scope="col">This period</th>
            <th scope="col">
              {years > 0
                ? `Same time of year, average of past ${years} ${years === 1 ? "year" : "years"}`
                : "Same time of year in the past"}
            </th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ["Nearby", nearby],
              ["Citywide", citywide],
            ] as const
          ).map(([label, counts]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{counts.issued.toLocaleString("en-US")}</td>
              <td>
                {counts.past_average?.toLocaleString("en-US") ?? "No data"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <Trends
        noun="permits"
        period={period}
        nearby={nearby}
        citywide={citywide}
        months={data.months}
      />

      <h3>Nearby permits by type</h3>
      <ul className="kinds">
        {(Object.keys(KINDS) as Kind[]).map((kind) => (
          <li key={kind}>
            <span
              className="dot"
              style={{ background: KINDS[kind].color }}
              aria-hidden="true"
            />
            {KINDS[kind].label}: {nearby.by_kind[kind]}
          </li>
        ))}
      </ul>

      {permits.length > 0 && (
        <>
          <h3>Most recent</h3>
          <PermitList permits={permits.slice(0, SHOWN)} />
          {permits.length > SHOWN && (
            <details>
              <summary>Show {permits.length - SHOWN} more</summary>
              <PermitList permits={permits.slice(SHOWN)} />
            </details>
          )}
        </>
      )}

      <footer>
        <p>
          A permit means the city approved the work, not that it has started.
          One project can have several permits. The last few days may be missing
          permits the city recorded late.{" "}
          {data.citywide_without_location > 0 &&
            `Nearby counts leave out permits with no location: ${data.citywide_without_location} citywide in this period.`}
        </p>
        <p>
          Source: <a href={source.url}>{source.name}</a>, {source.publisher}.{" "}
          {source.source_updated_at &&
            `Updated by the city ${formatTime(source.source_updated_at)}. `}
          Downloaded {formatTime(source.last_updated)}. Times are Seattle time.
        </p>
        {source.last_attempt_failed && (
          <p className="warning">
            The latest update failed, so these are the last figures we could
            confirm.
          </p>
        )}
      </footer>
    </section>
  );
}

function PermitList({ permits }: { permits: BuildingPermits["permits"] }) {
  return (
    <ul className="permits">
      {permits.map((permit) => (
        <li key={permit.number}>
          <strong>{permit.address ?? "No address given"}</strong>
          <span className="meta">
            <span
              className="dot"
              style={{ background: KINDS[permit.kind].color }}
              aria-hidden="true"
            />
            {KINDS[permit.kind].label}, issued {formatDay(permit.issued_on)}
            {permit.status && `. Status: ${permit.status}`}
          </span>
          {permit.url && (
            <a href={permit.url}>City record for permit {permit.number}</a>
          )}
        </li>
      ))}
    </ul>
  );
}
