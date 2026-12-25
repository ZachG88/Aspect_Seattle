import {
  type RequestCounts,
  type StreetConditions,
  type Topic,
  TOPICS,
} from "./api";
import { CardTitle, Comparison, formatPeriod, More, SourceNote, UsualCount } from "./card-parts";
import Trends, { type History } from "./trends";
import { REQUESTS_NOTE } from "./what-changed";

const toHistory = ({ requests, past, past_average }: RequestCounts): History => ({
  now: requests,
  past: past.map((year) => ({ last_day: year.last_day, count: year.requests })),
  past_average,
});

export default function StreetCard({
  data,
  radiusMiles,
}: {
  data: StreetConditions;
  radiusMiles: number;
}) {
  const { nearby, citywide, period, source } = data;
  const years = nearby.past.length;
  const topics = (Object.keys(TOPICS) as Topic[]).sort(
    (a, b) => nearby.by_topic[b].requests - nearby.by_topic[a].requests,
  );
  return (
    <section className="card" aria-labelledby="street-title">
      <CardTitle id="street-title" layer="service_requests">Street requests</CardTitle>
      <p className="headline">
        <strong>{nearby.requests.toLocaleString("en-US")}</strong>{" "}
        {nearby.requests === 1 ? "request" : "requests"} to the city about
        streets within {radiusMiles} miles
      </p>
      <p>{formatPeriod(period)}</p>
      <UsualCount period={period} counts={nearby} />
      <p>
        {REQUESTS_NOTE}
      </p>

      <More card="street-title" about="street requests">
        <Comparison
          caption="Is that unusual?"
          heading="Area"
          period={period}
          years={years}
          rows={[
            ["Nearby", { ...nearby, now: nearby.requests }],
            ["Citywide", { ...citywide, now: citywide.requests }],
          ]}
        />

        <Trends
          noun="street requests"
          period={period}
          nearby={toHistory(nearby)}
          citywide={toHistory(citywide)}
          months={data.months}
        />

        <Comparison
          caption="Nearby requests by topic"
          heading="Topic"
          period={period}
          years={years}
          rows={topics.map((topic) => [
            TOPICS[topic],
            { ...nearby.by_topic[topic], now: nearby.by_topic[topic].requests },
          ])}
        />

        <p>
          These are requests, not problems: one problem can be reported many
          times, and some are never reported. The count covers only the topics
          above. It leaves out requests entered by city staff, and reports about
          encampments. Citywide figures may include a few requests from just
          outside Seattle. Past years go back only to November 2021, when all
          nine topics could first be compared. Overgrown plants may look lower since August 2026, when
          the city added a separate type for plants near power lines.{" "}
          {data.citywide_without_location > 0 &&
            `Nearby counts leave out requests with no location: ${data.citywide_without_location} citywide in this period.`}
        </p>
      </More>

      <footer>
        <SourceNote source={source} />
      </footer>
    </section>
  );
}
