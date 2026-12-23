import { formatDay, formatTime, type Period, type Source } from "./api";

type Figures = { now: number; past_average: number | null };

const number = (value: number) => value.toLocaleString("en-US");

export const formatPeriod = (period: Period) =>
  `${formatDay(period.first_day)} to ${formatDay(period.last_day)}`;

/** Each row compares this period with the same dates in past years. */
export function Comparison({
  caption,
  heading,
  years,
  rows,
}: {
  caption: string;
  heading: string;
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
              ? `Same time of year, average of past ${years} ${years === 1 ? "year" : "years"}`
              : "Same time of year in the past"}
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
                : number(figures.past_average)}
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
