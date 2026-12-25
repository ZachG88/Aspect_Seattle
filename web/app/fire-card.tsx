import {
  type CallCounts,
  type CallGroup,
  type FireCalls,
  GROUPS,
} from "./api";
import { CardTitle, Comparison, formatPeriod, More, SourceNote, UsualCount } from "./card-parts";
import Trends, { type History } from "./trends";

const toHistory = ({ calls, past, past_average }: CallCounts): History => ({
  now: calls,
  past: past.map((year) => ({ last_day: year.last_day, count: year.calls })),
  past_average,
});

/** Totals only. Single calls are never listed or put on the map. */
export default function FireCard({
  data,
  radiusMiles,
}: {
  data: FireCalls;
  radiusMiles: number;
}) {
  const { nearby, citywide, period, source } = data;
  const years = nearby.past.length;
  return (
    <section className="card" aria-labelledby="fire-title">
      <CardTitle id="fire-title" layer="fire_calls">Fire and medical activity</CardTitle>
      <p className="headline">
        <strong>{nearby.calls.toLocaleString("en-US")}</strong> fire and medical{" "}
        {nearby.calls === 1 ? "call" : "calls"} within {radiusMiles} miles
      </p>
      <p>{formatPeriod(period)}</p>
      <UsualCount period={period} counts={nearby} />
      <p>
        Most Fire Department calls are medical. More calls can mean more people
        in the area, not more danger.
      </p>

      <More card="fire-title" about="fire and medical activity">
        <Comparison
          caption="Is that unusual?"
          heading="Area"
          period={period}
          years={years}
          rows={[
            ["Nearby", { ...nearby, now: nearby.calls }],
            ["Citywide", { ...citywide, now: citywide.calls }],
          ]}
        />
        <p className="meta">
          Two common types of medical call stop appearing after May 31, 2025, so
          fewer calls since then may be a change in how they are recorded.
        </p>
        <Trends
          noun="calls"
          period={period}
          nearby={toHistory(nearby)}
          citywide={toHistory(citywide)}
          months={data.months}
        />

        <Comparison
          caption="Nearby calls by group"
          heading="Group"
          period={period}
          years={years}
          rows={(Object.keys(GROUPS) as CallGroup[]).map((group) => [
            GROUPS[group],
            { ...nearby.by_group[group], now: nearby.by_group[group].calls },
          ])}
        />

        <p>
          These are calls the Fire Department was sent to, not confirmed fires
          or injuries, and they include false alarms. Everything else means
          crashes, rescues, violence, hazards and calls the city does not explain.
          Single calls are never listed or put on the map.{" "}
          {data.citywide_without_location > 0 &&
            `Nearby counts leave out calls with no location: ${data.citywide_without_location} citywide in this period.`}
        </p>
      </More>

      <footer>
        <SourceNote source={source} />
      </footer>
    </section>
  );
}
