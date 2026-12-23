"use client";

import { type PointerEvent, useState } from "react";
import type { Transit, TransitHour, TransitMeasures } from "./api";
import { roundUp } from "./trends";

const TRIPS: { key: keyof TransitMeasures; label: string }[] = [
  { key: "weekday", label: "Weekday" },
  { key: "weekday_evening", label: "Weekday after 7 PM" },
  { key: "weekend", label: "Weekend day" },
];

const DAYS = { weekday: "Weekday", weekend: "Weekend day" };
type Day = keyof typeof DAYS;

const number = (value: number) => value.toLocaleString("en-US");

/** Charts of planned trips. Schedules hold no past, so none shows a trend. */
export default function TransitCharts({ data }: { data: Transit }) {
  if (data.nearby.weekday === 0 && data.nearby.weekend === 0) return null;
  return (
    <>
      <Comparison nearby={data.nearby} citywide={data.citywide} />
      <Hours hours={data.hours} />
    </>
  );
}

/** Every bar shares one scale, so the kinds of day can be compared too. */
function Comparison({
  nearby,
  citywide,
}: {
  nearby: TransitMeasures;
  citywide: TransitMeasures;
}) {
  const most = Math.max(
    ...TRIPS.flatMap(({ key }) => [nearby[key], citywide[key]]),
  );
  return (
    <>
      <h3>Trips compared with the city</h3>
      <p className="meta">City is the middle Seattle address.</p>
      <div className="stack">
        {TRIPS.map(({ key, label }) => (
          <figure
            key={key}
            className="years"
            role="group"
            aria-label={`${label} trips, here and in the city`}
          >
            <figcaption>{label}</figcaption>
            <ul>
              {[
                { name: "Here", value: nearby[key] },
                { name: "City", value: citywide[key] },
              ].map(({ name, value }) => (
                <li key={name} className={name === "Here" ? "now" : undefined}>
                  <span>{name}</span>
                  <span className="track">
                    <span
                      className="bar"
                      style={{ width: `${(100 * value) / most}%` }}
                    />
                  </span>
                  <span className="value">{number(value)}</span>
                </li>
              ))}
            </ul>
          </figure>
        ))}
      </div>
    </>
  );
}

/** Both kinds of day on one scale. One slider picks the hour read out for both. */
function Hours({ hours }: { hours: TransitHour[] }) {
  const [index, setIndex] = useState(() =>
    Math.max(
      hours.findIndex((hour) => hour.hour === 17),
      0,
    ),
  );
  const top = roundUp(
    Math.max(...hours.flatMap((hour) => [hour.weekday, hour.weekend])),
  );
  const picked = hours[index];
  const readout = `${span(picked.hour)}: ${number(picked.weekday)} on a weekday, ${number(picked.weekend)} on a weekend day`;
  return (
    <>
      <h3>Trips by hour</h3>
      <p className="meta">
        Each trip counts once, in the hour it first leaves a nearby stop. So the
        hours from 7 PM may not add up to “Weekday after 7 PM”, which also counts
        trips that left nearby earlier and are still running.
      </p>
      <p className="readout">{readout}</p>
      <div className="panels">
        {(Object.keys(DAYS) as Day[]).map((day) => (
          <Columns
            key={day}
            day={day}
            hours={hours}
            top={top}
            index={index}
            onPick={setIndex}
          />
        ))}
      </div>
      <label className="month-picker">
        Pick an hour
        <input
          type="range"
          min={0}
          max={hours.length - 1}
          value={index}
          aria-label="Pick an hour of transit trips"
          aria-valuetext={readout}
          onChange={(event) => setIndex(Number(event.target.value))}
        />
      </label>
      <details>
        <summary>Show every hour as a table</summary>
        <div
          className="scroll"
          tabIndex={0}
          role="region"
          aria-label="Every hour of transit trips"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Hour</th>
                <th scope="col">Weekday trips</th>
                <th scope="col">Trips per weekend day</th>
              </tr>
            </thead>
            <tbody>
              {hours.map((hour) => (
                <tr key={hour.hour}>
                  <th scope="row">{span(hour.hour)}</th>
                  <td>{number(hour.weekday)}</td>
                  <td>{number(hour.weekend)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function Columns({
  day,
  hours,
  top,
  index,
  onPick,
}: {
  day: Day;
  hours: TransitHour[];
  top: number;
  index: number;
  onPick: (index: number) => void;
}) {
  function pick(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const position = Math.floor(
      ((event.clientX - box.left) / box.width) * hours.length,
    );
    onPick(Math.min(Math.max(position, 0), hours.length - 1));
  }

  return (
    <figure role="group" aria-label={`${DAYS[day]} trips by hour`}>
      <figcaption>{DAYS[day]}</figcaption>
      {/* The slider and table give the same figures without a pointer. */}
      <div className="chart" aria-hidden="true">
        <span className="tick" style={{ top: 0 }}>
          {number(top)}
        </span>
        <span className="tick" style={{ top: "100%" }}>
          0
        </span>
        <div className="plot columns" onPointerMove={pick} onPointerDown={pick}>
          {hours.map((hour, i) => (
            <span
              key={hour.hour}
              className={i === index ? "picked" : undefined}
              style={{ height: `${(100 * hour[day]) / top}%` }}
            />
          ))}
        </div>
        {hours.map(
          (hour, i) =>
            hour.hour % 6 === 0 && (
              <span
                key={hour.hour}
                className="year"
                style={
                  { "--x": (i + 0.5) / hours.length } as React.CSSProperties
                }
              >
                {clock(hour.hour)}
              </span>
            ),
        )}
      </div>
    </figure>
  );
}

function clock(hour: number) {
  if (hour % 24 === 0) return "midnight";
  if (hour === 12) return "noon";
  return `${hour % 12} ${hour < 12 ? "AM" : "PM"}`;
}

const span = (hour: number) => `${clock(hour)} to ${clock((hour + 1) % 24)}`;
