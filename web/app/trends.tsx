"use client";

import { type KeyboardEvent, type PointerEvent, type ReactNode, useState } from "react";
import {
  formatDay,
  formatMonth,
  type Month,
  type Period,
} from "./api";

/** One area's count now and on the same dates in each past year. */
export type History = {
  now: number;
  past: { last_day: string; count: number }[];
  past_average: number | null;
};

type Area = "nearby" | "citywide";

const AREAS: Record<Area, string> = { nearby: "Nearby", citywide: "Citywide" };
const number = (value: number) => value.toLocaleString("en-US");

/** Charts for one layer. `noun` names what is counted, such as "permits". */
export default function Trends({
  noun,
  period,
  nearby,
  citywide,
  months,
}: {
  noun: string;
  period: Period;
  nearby: History;
  citywide: History;
  months: Month[];
}) {
  const days =
    (Date.parse(period.last_day) - Date.parse(period.first_day)) / 86_400_000 + 1;
  // Without its year: the rows below give one each.
  const lastDay = formatDay(period.last_day).split(",")[0];
  return (
    <>
      {nearby.past.length > 0 && (
        <>
          <h3>This period and past years</h3>
          <p className="meta">
            {number(days)} days ending {lastDay} of each year
          </p>
          <div className="panels">
            <Years title="Nearby" noun={noun} period={period} counts={nearby} />
            <Years title="Citywide" noun={noun} period={period} counts={citywide} />
          </div>
        </>
      )}
      {months.length > 1 && <Months noun={noun} months={months} />}
    </>
  );
}

/** One bar per year, newest first, with a line at the past average. */
function Years({
  title,
  noun,
  period,
  counts,
}: {
  title: string;
  noun: string;
  period: Period;
  counts: History;
}) {
  const years = [{ last_day: period.last_day, count: counts.now }, ...counts.past];
  const most = Math.max(...years.map((year) => year.count), 1);
  const share = (value: number) => `${(100 * value) / most}%`;
  return (
    <figure className="years" role="group" aria-label={`${title} ${noun}, by year`}>
      <figcaption>{title}</figcaption>
      <ul>
        {years.map((year, i) => (
          <li key={year.last_day} className={i === 0 ? "now" : undefined}>
            <span>{year.last_day.slice(0, 4)}</span>
            <span className="track">
              <span className="bar" style={{ width: share(year.count) }} />
              {counts.past_average !== null && (
                <span
                  className="average"
                  style={{ left: share(counts.past_average) }}
                />
              )}
            </span>
            <span className="value">{number(year.count)}</span>
          </li>
        ))}
      </ul>
      {counts.past_average !== null && (
        <p className="meta key">
          <span className="average" /> Past average:{" "}
          {number(counts.past_average)}
        </p>
      )}
    </figure>
  );
}

/** Both areas month by month. Picking a month on either reads out both. */
function Months({ noun, months }: { noun: string; months: Month[] }) {
  const last = months.length - 1;
  const [picked, setPicked] = useState(last);
  // A new report can hold fewer months than the last one.
  const index = Math.min(picked, last);
  const month = months[index];
  const readout = `${formatMonth(month.first_day)}: ${number(month.nearby)} nearby, ${number(month.citywide)} citywide`;
  return (
    <>
      <h3>Month by month</h3>
      <p className="meta">
        Full months from {formatMonth(months[0].first_day)} to{" "}
        {formatMonth(months[last].first_day)}. Each chart has its own scale.
        Tap or hover to read a month.
      </p>
      <p className="readout">{readout}</p>
      <Picker
        label={`Pick a month of ${noun}`}
        readout={readout}
        index={index}
        last={last}
        onPick={setPicked}
      >
        {(Object.keys(AREAS) as Area[]).map((area) => (
          <Line
            key={area}
            area={area}
            noun={noun}
            months={months}
            index={index}
            onPick={setPicked}
          />
        ))}
      </Picker>
      <details>
        <summary>Show every month as a table</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label={`Every month of ${noun}`}>
          <table>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Nearby {noun}</th>
                <th scope="col">Citywide {noun}</th>
              </tr>
            </thead>
            <tbody>
              {months.toReversed().map((row) => (
                <tr key={row.first_day}>
                  <th scope="row">{formatMonth(row.first_day)}</th>
                  <td>{number(row.nearby)}</td>
                  <td>{number(row.citywide)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

/** Charts that share one picked position, which the arrow keys also move. */
export function Picker({
  label,
  readout,
  index,
  last,
  onPick,
  children,
}: {
  label: string;
  readout: string;
  index: number;
  last: number;
  onPick: (index: number) => void;
  children: ReactNode;
}) {
  function move(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const page = Math.max(Math.round(last / 10), 1);
    const target = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      PageDown: index - page,
      PageUp: index + page,
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    // Otherwise the page would scroll too.
    event.preventDefault();
    onPick(Math.min(Math.max(target, 0), last));
  }

  return (
    <div
      className="panels"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={index}
      aria-valuetext={readout}
      onKeyDown={move}
    >
      {children}
    </div>
  );
}

function Line({
  area,
  noun,
  months,
  index,
  onPick,
}: {
  area: Area;
  noun: string;
  months: Month[];
  index: number;
  onPick: (index: number) => void;
}) {
  const last = months.length - 1;
  const top = roundUp(Math.max(...months.map((month) => month[area])));
  const x = (i: number) => (100 * i) / last;
  const y = (value: number) => 100 - (100 * value) / top;
  const points = months.map((month, i) => `${x(i)},${y(month[area])}`).join(" ");

  function pick(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const position = Math.round(((event.clientX - box.left) / box.width) * last);
    onPick(Math.min(Math.max(position, 0), last));
  }

  return (
    <figure className="line" role="group" aria-label={`${AREAS[area]} ${noun}, by month`}>
      <figcaption>{AREAS[area]}</figcaption>
      {/* The arrow keys and table give the same figures without a pointer. */}
      <div className="chart" aria-hidden="true">
        <span className="tick" style={{ top: 0 }}>
          {number(top)}
        </span>
        <span className="tick" style={{ top: "100%" }}>
          0
        </span>
        <div className="plot" onPointerMove={pick} onPointerDown={pick}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <polygon points={`0,100 ${points} 100,100`} />
            <polyline points={points} />
          </svg>
          <span className="crosshair" style={{ left: `${x(index)}%` }} />
          <span
            className="point"
            style={{ left: `${x(index)}%`, top: `${y(months[index][area])}%` }}
          />
        </div>
        {months.map(
          (month, i) =>
            month.first_day.slice(5, 7) === "01" && (
              <span
                key={month.first_day}
                className="year"
                style={{ "--x": x(i) / 100 } as React.CSSProperties}
              >
                {month.first_day.slice(0, 4)}
              </span>
            ),
        )}
      </div>
    </figure>
  );
}

/** The next round number, so the top of the scale is easy to read. */
export function roundUp(value: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  // 2.5 only where it gives a whole number, such as 25 or 250.
  const steps = unit > 1 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  return steps.map((step) => step * unit).find((step) => step >= value)!;
}
