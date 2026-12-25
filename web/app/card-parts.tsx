import { LAYER_ICONS } from "./icons";
import { createContext, Fragment, type ReactNode, useContext } from "react";
import { formatDay, formatTime, type Period, type Source } from "./api";

/** A card's name beside its layer's icon, as on the main map. */
export function CardTitle({
  id,
  layer,
  children,
}: {
  id: string;
  layer: keyof typeof LAYER_ICONS;
  children: string;
}) {
  const Icon = LAYER_ICONS[layer];
  return (
    <h2 id={id} className="card-title" data-layer={layer}>
      <Icon />
      {children}
    </h2>
  );
}

/** Which cards are open, by the id of their title. Kept by the page, so another
 * period or address leaves them as they are. */
export const OpenCards = createContext<{
  open: ReadonlySet<string>;
  onToggle: (card: string, open: boolean) => void;
}>({ open: new Set(), onToggle: () => {} });

/** The tables, charts and notes behind a card's main figure, closed at first. */
export function More({
  card,
  about,
  children,
}: {
  /** The id of the card's title. */
  card: string;
  about: string;
  children: ReactNode;
}) {
  const { open, onToggle } = useContext(OpenCards);
  return (
    <details
      className="more"
      open={open.has(card)}
      onToggle={(event) => {
        // A list that opens inside this one is not this one.
        if (event.target === event.currentTarget)
          onToggle(card, event.currentTarget.open);
      }}
    >
      <summary>More about {about}</summary>
      {children}
    </details>
  );
}

type Figures = { now: number; past_average: number | null };

const number = (value: number) => value.toLocaleString("en-US");

export const formatPeriod = (period: Period) =>
  `${formatDay(period.first_day)} to ${formatDay(period.last_day)}`;

/**
 * Averages of a few years are estimates, so their last digits mean nothing:
 * 31,886.2 is shown as 31,900. Counts are always shown in full. Under 10 keeps
 * its decimal, because 9.6 is too few to judge and 10 is not.
 */
export function about(average: number) {
  if (average < 10) return number(average);
  return number(average < 1000 ? Math.round(average) : Number(average.toPrecision(3)));
}

/** "2022–2025 average": the past years a figure is compared with, by name. */
export function baseline(period: Period, years: number) {
  if (years === 0) return "past average";
  const last = Number(period.last_day.slice(0, 4)) - 1;
  return years === 1 ? `${last} figure` : `${last - years + 1}–${last} average`;
}

const crossesNewYear = ({ first_day, last_day }: Period) =>
  first_day.slice(0, 4) !== last_day.slice(0, 4);

/** Says which dates the averages cover. A span over New Year needs the rule. */
export const sameDates = (period: Period) =>
  crossesNewYear(period)
    ? "the same dates each year, named by the year they end in"
    : "the same dates each year";

/** The same rule, where the years are named further down. */
export const yearRule = (periods: Period[]) =>
  periods.some(crossesNewYear) ? " Years are named by the year they end in." : "";

/** Follows a count, such as ", 19% fewer than the 2022–2025 average of about 956". */
export function against(
  average: number | null,
  change: number | null,
  years: string,
) {
  if (average === null) return "";
  if (change === null) return `, against a ${years} of about ${about(average)}`;
  const share = Math.round(Math.abs(change) * 100);
  const how = share
    ? `${number(share)}% ${change > 0 ? "more" : "fewer"} than`
    : "about the same as";
  return `, ${how} the ${years} of about ${about(average)}`;
}

/** What the count is on the same dates in past years, beside the main figure. */
export function UsualCount({
  period,
  counts,
}: {
  period: Period;
  counts: { past: unknown[]; past_average: number | null };
}) {
  if (counts.past_average === null) return null;
  return (
    <p>
      The {baseline(period, counts.past.length)} is about{" "}
      {about(counts.past_average)} for {sameDates(period)}.
    </p>
  );
}

/** Each row compares this period with the same dates in past years. */
export function Comparison({
  caption,
  heading,
  period,
  years,
  rows,
}: {
  caption: string;
  heading: string;
  period: Period;
  years: number;
  rows: [string, Figures][];
}) {
  return (
    <table>
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{heading}</th>
          <th scope="col">This period</th>
          <th scope="col">
            {years > 0
              ? `Same dates, ${baseline(period, years)}`
              : "Same dates in the past"}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, figures]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{number(figures.now)}</td>
            <td>
              {figures.past_average === null
                ? "No data"
                : about(figures.past_average)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SourceNote({
  source,
  by = "city",
}: {
  source: Source;
  /** Who updates it. */
  by?: string;
}) {
  return (
    <>
      <p>
        Source: <a href={source.url}>{source.name}</a>, {source.publisher}.{" "}
        {source.source_updated_at &&
          `Updated by the ${by} ${formatTime(source.source_updated_at)}. `}
        Downloaded {formatTime(source.last_updated)}. Times are Seattle time.
      </p>
      {source.last_attempt_failed && (
        <p className="warning">
          The latest update failed, so these are the last figures we could
          confirm.
        </p>
      )}
    </>
  );
}

/** Lets a long name such as "Harrison/Denny-Blaine" wrap after its slash. */
export const breakable = (name: string) =>
  name.split("/").map((part, i) => (
    <Fragment key={part}>
      {i > 0 && (
        <>
          /<wbr />
        </>
      )}
      {part}
    </Fragment>
  ));
