import {
  type Change,
  type Changes,
  GROUPS,
  KINDS,
  type LayerKey,
  TOPICS,
} from "./api";
import { about, against, baseline, formatPeriod, SourceNote, yearRule } from "./card-parts";

export const LAYERS: Record<LayerKey, { title: string; noun: string }> = {
  building_permits: { title: "Building permits", noun: "permits" },
  service_requests: { title: "Street requests", noun: "requests" },
  fire_calls: { title: "Fire and medical calls", noun: "calls" },
};

// "Other" is a permit kind and a call group, so names depend on the layer.
export const NAMES: Record<LayerKey, Record<string, string>> = {
  building_permits: Object.fromEntries(
    Object.entries(KINDS).map(([kind, { label }]) => [kind, label]),
  ),
  service_requests: TOPICS,
  fire_calls: GROUPS,
};

export const REQUESTS_NOTE =
  "More requests don’t always mean worse streets. They can also mean more people reporting.";

export const CALLS_CAVEAT =
  "Two common types of medical call stop appearing after May 31, 2025, so fewer calls may be a change in how they are recorded.";

const VERDICTS = {
  unusual_rise: "Unusual rise",
  unusual_drop: "Unusual drop",
  typical: "Typical",
  too_few: "Too few to judge",
};

export const number = (value: number) => value.toLocaleString("en-US");

export function percent(change: number) {
  const share = Math.round(Math.abs(change) * 100);
  if (share === 0) return "about the same";
  return `${number(share)}% ${change > 0 ? "more" : "fewer"}`;
}

/** Every layer with a past, for one period in detail and all four in a table. */
export default function WhatChanged({
  data,
  summary,
  address,
  days,
  periods,
}: {
  data: Changes;
  summary: string[];
  address: string;
  days: number;
  periods: { days: number; label: string }[];
}) {
  // Said outside the list of sources, which is closed at first.
  const outdated = data.layers.filter(({ source }) => source.last_attempt_failed);
  // In view when calls dropped, because the change in records may be why.
  const fire = data.layers.find(({ key }) => key === "fire_calls");
  const fewerCalls = (fire?.periods.find((one) => one.days === days)?.change ?? 0) < 0;
  return (
    <section className="card what-changed" aria-labelledby="what-changed-title">
      <h2 id="what-changed-title">What changed near {address}</h2>
      <Summary paragraphs={summary} />
      <p className="meta">
        Within 0.5 miles, compared with the average for the same dates in the
        years named beside each count.
        {yearRule(
          data.layers.map(({ periods }) => periods.find((one) => one.days === days)!.period),
        )}
      </p>
      <StripLegend />

      <ul>
        {data.layers.map((layer) => (
          <Layer
            key={layer.key}
            layer={layer.key}
            change={layer.periods.find((period) => period.days === days)!}
          />
        ))}
      </ul>
      {data.not_loaded.length > 0 && (
        <p className="warning">
          Not loaded yet:{" "}
          {data.not_loaded.map((key) => LAYERS[key].title.toLowerCase()).join(", ")}.
        </p>
      )}
      <p className="meta">
        Unusual does not mean good or bad. {REQUESTS_NOTE}
        {fewerCalls && ` ${CALLS_CAVEAT}`}
      </p>
      <details>
        <summary>See all four periods at once</summary>
        <table>
          <caption>Every period, compared with the same dates in earlier years</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              {data.layers.map(({ key }) => (
                <th key={key} scope="col">
                  {LAYERS[key].title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((period) => (
              <tr key={period.days}>
                <th scope="row">{period.label}</th>
                {data.layers.map(({ key, periods: changes }) => {
                  const change = changes.find((c) => c.days === period.days)!;
                  return (
                    <td key={key}>
                      {change.change !== null && percent(change.change)}{" "}
                      <Verdict change={change} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {/* Another period can have fewer calls when the chosen one does not. */}
        {fire && !fewerCalls && <p className="meta">{CALLS_CAVEAT}</p>}
      </details>

      <UnusualRule />

      <details>
        <summary>Where these figures come from</summary>
        <p>
          Transit is not here, because schedules have no past to compare with.
        </p>
        {data.layers.map(({ key, source }) => (
          <SourceNote key={key} source={source} />
        ))}
      </details>
      {outdated.length > 0 && (
        <p className="warning">
          The latest update failed for{" "}
          {outdated.map(({ key }) => LAYERS[key].title.toLowerCase()).join(", ")}, so
          these are the last figures we could confirm.
        </p>
      )}
    </section>
  );
}

/** The main points in plain English, before the figures behind them. */
export function Summary({ paragraphs, note }: { paragraphs: string[]; note?: string }) {
  if (!paragraphs.length) return null;
  return (
    <section className="summary" aria-label="In short">
      {paragraphs.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {note && <p className="meta">{note}</p>}
    </section>
  );
}

export function StripLegend({
  here = "This address",
  citywide = true,
}: {
  here?: string;
  /** False where nothing is drawn against the rest of the city. */
  citywide?: boolean;
}) {
  return (
    <p className="meta legend">
      <span>
        <span className="here" /> {here}
      </span>
      {citywide && (
        <>
          <span>
            <span className="band" /> 8 in 10 Seattle addresses
          </span>
          <span>
            <span className="middle" /> Middle Seattle address
          </span>
        </>
      )}
    </p>
  );
}

export function UnusualRule() {
  return (
    <details>
      <summary>How we decide what is unusual</summary>
      <p>A count is unusual only if all of these are true:</p>
      <ul className="rule">
        <li>
          It is higher, or lower, than on the same dates in every past year we
          have, up to five.
        </li>
        <li>
          It rose more, or dropped more, against its past average than at 9 in
          10 of the Seattle addresses we can compare. We measure the same
          2,000 addresses each time and leave out those that average fewer than
          10.
        </li>
        <li>This address averages at least 10.</li>
      </ul>
      <p>
        If fewer than 1 in 10 of the measured addresses are left, or they have
        not been measured yet, there is no citywide comparison.
      </p>
    </details>
  );
}

export function Verdict({ change }: { change: Change }) {
  const unusual = change.verdict?.startsWith("unusual");
  return (
    <span className={unusual ? "verdict unusual" : "verdict"}>
      {change.verdict ? VERDICTS[change.verdict] : "No citywide comparison"}
    </span>
  );
}

function Layer({ layer, change }: { layer: LayerKey; change: Change }) {
  const { title, noun } = LAYERS[layer];
  const { count, biggest_difference: biggest } = change;
  return (
    <li>
      <div className="heading">
        <h3>{title}</h3>
        <Verdict change={change} />
      </div>
      <p>
        <strong>{number(count)}</strong> {noun}
        {against(
          change.past_average,
          change.change,
          baseline(change.period, change.past.length),
        )}
      </p>
      {change.change !== null && <Strip change={change} at={change.change} />}
      <p className="meta">
        {explain(change, noun)}{" "}
        {biggest &&
          `Biggest difference: ${NAMES[layer][biggest.name].toLowerCase()}, ${number(biggest.count)} against an average of about ${about(biggest.past_average)}.`}
      </p>
      <p className="meta">{formatPeriod(change.period)}</p>
    </li>
  );
}

/** From none to double the average count. The text beside it says the same. */
export function Strip({
  change,
  at,
  color,
}: {
  change: Pick<Change, "citywide" | "verdict">;
  at: number;
  /** The place's color on the map, if it has one. */
  color?: string;
}) {
  const { citywide, verdict } = change;
  const x = (value: number) => 50 + 50 * Math.min(Math.max(value, -1), 1);
  return (
    <div className="strip" aria-hidden="true">
      <div className="line">
        {citywide && (
          <>
            <span
              className="band"
              style={{
                left: `${x(citywide.low)}%`,
                width: `${x(citywide.high) - x(citywide.low)}%`,
              }}
            />
            <span className="middle" style={{ left: `${x(citywide.middle)}%` }} />
          </>
        )}
        <span
          className={verdict?.startsWith("unusual") ? "here unusual" : "here"}
          data-colored={color ? "" : undefined}
          style={{ left: `${x(at)}%`, background: color }}
        />
      </div>
      <div className="scale">
        <span>None</span>
        <span>Same as average</span>
        <span>Double or more</span>
      </div>
    </div>
  );
}

export function explain(
  { change, citywide, verdict, past, period }: Change,
  noun: string,
) {
  const years = past.length + 1;
  if (past.length === 0) return "There are no past years to compare with.";
  if (change === null)
    return `The ${baseline(period, past.length)} is under 10 ${noun}, so a small difference would look like a big change.`;
  if (!citywide)
    return "We have no citywide range for this period, so we cannot say whether this is unusual.";
  if (verdict === "unusual_rise")
    return `A bigger rise than at 9 in 10 Seattle addresses, and the highest in ${years} years.`;
  if (verdict === "unusual_drop")
    return `A bigger drop than at 9 in 10 Seattle addresses, and the lowest in ${years} years.`;
  if (change >= citywide.high)
    return change > 0
      ? "A bigger rise than at 9 in 10 Seattle addresses, but at least one past year was as high or higher."
      : "A smaller drop than at 9 in 10 Seattle addresses.";
  if (change <= citywide.low)
    return change < 0
      ? "A bigger drop than at 9 in 10 Seattle addresses, but at least one past year was as low or lower."
      : "A smaller rise than at 9 in 10 Seattle addresses.";
  return "Within the range for 8 in 10 Seattle addresses.";
}
