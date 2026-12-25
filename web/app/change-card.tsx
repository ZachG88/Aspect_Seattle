import {
  type BuildingPermits,
  type Counts,
  formatDay,
  KINDS,
  type Kind,
} from "./api";
import { CardTitle, Comparison, formatPeriod, More, SourceNote, UsualCount } from "./card-parts";
import Trends, { type History } from "./trends";

const SHOWN = 10;

const toHistory = ({ issued, past, past_average }: Counts): History => ({
  now: issued,
  past: past.map((year) => ({ last_day: year.last_day, count: year.issued })),
  past_average,
});

export default function ChangeCard({
  data,
  radiusMiles,
}: {
  data: BuildingPermits;
  radiusMiles: number;
}) {
  const { nearby, citywide, period, source, permits } = data;
  return (
    <section className="card" aria-labelledby="change-title">
      <CardTitle id="change-title" layer="building_permits">Building permits</CardTitle>
      <p className="headline">
        <strong>{nearby.issued.toLocaleString("en-US")}</strong> building{" "}
        {nearby.issued === 1 ? "permit" : "permits"} issued within {radiusMiles}{" "}
        miles
      </p>
      <p>{formatPeriod(period)}</p>
      <UsualCount period={period} counts={nearby} />

      <More card="change-title" about="building permits">
        <Comparison
          caption="Is that unusual?"
          heading="Area"
          period={period}
          years={nearby.past.length}
          rows={[
            ["Nearby", { ...nearby, now: nearby.issued }],
            ["Citywide", { ...citywide, now: citywide.issued }],
          ]}
        />

        <Trends
          noun="permits"
          period={period}
          nearby={toHistory(nearby)}
          citywide={toHistory(citywide)}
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

        <p>
          A permit means the city approved the work, not that it has started.
          One project can have several permits. The last few days may be missing
          permits the city recorded late.{" "}
          {data.citywide_without_location > 0 &&
            `Nearby counts leave out permits with no location: ${data.citywide_without_location} citywide in this period.`}
        </p>
      </More>

      <footer>
        <SourceNote source={source} />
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
