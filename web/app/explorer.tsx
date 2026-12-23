"use client";

import dynamic from "next/dynamic";
import { type FormEvent, useEffect, useState } from "react";
import {
  type Address,
  type Changes,
  findAddress,
  getChanges,
  getReports,
  type Loaded,
  type Reports,
} from "./api";
import ChangeCard from "./change-card";
import FireCard from "./fire-card";
import type { Shown } from "./layer-map";
import StreetCard from "./street-card";
import TransitCard from "./transit-card";
import WhatChanged from "./what-changed";

// The map library needs a browser, so it is not rendered on the server.
const LayerMap = dynamic(() => import("./layer-map"), { ssr: false });

const RADIUS_MILES = 0.5;
const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 60, label: "60 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];

export default function Explorer() {
  const [text, setText] = useState("");
  // A new object for every search, so searching again always refetches.
  const [search, setSearch] = useState<{ address: string } | null>(null);
  const [matches, setMatches] = useState<Address[]>([]);
  const [place, setPlace] = useState<Address | null>(null);
  const [days, setDays] = useState(90);
  const [reports, setReports] = useState<Reports | null>(null);
  const [changes, setChanges] = useState<Loaded<Changes> | null>(null);
  const [shown, setShown] = useState<Shown>({
    permits: true,
    squares: true,
    calls: false,
    stops: true,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    setMatches([]);
    setPlace(null);
    // Cleared here too, or the old figures show beside the new address for a moment.
    setReports(null);
    setChanges(null);
    setError(null);
    findAddress(search.address, controller.signal).then(
      (found) => {
        setMatches(found.matches);
        if (found.matches.length === 1) setPlace(found.matches[0]);
      },
      (reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      },
    );
    return () => controller.abort();
  }, [search]);

  useEffect(() => {
    if (!place) return;
    const controller = new AbortController();
    setReports(null);
    setError(null);
    getReports(place, RADIUS_MILES, days, controller.signal).then((found) => {
      if (!controller.signal.aborted) setReports(found);
    });
    return () => controller.abort();
  }, [place, days]);

  // It covers every period, so choosing another one does not ask again.
  useEffect(() => {
    if (!place) return;
    const controller = new AbortController();
    setChanges(null);
    getChanges(place, controller.signal).then((found) => {
      if (!controller.signal.aborted) setChanges(found);
    });
    return () => controller.abort();
  }, [place]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim()) setSearch({ address: text.trim() });
  }

  const permits = reports && "data" in reports.permits ? reports.permits.data : null;
  const streets = reports && "data" in reports.streets ? reports.streets.data : null;
  const fire = reports && "data" in reports.fire ? reports.fire.data : null;
  const transit = reports && "data" in reports.transit ? reports.transit.data : null;

  let status = "";
  if (error) status = error;
  else if (place && reports)
    status = [
      (permits || streets || fire || transit) && `Showing results near ${place.address}.`,
      "error" in reports.permits && `Building permits: ${reports.permits.error}`,
      "error" in reports.streets && `Street conditions: ${reports.streets.error}`,
      "error" in reports.fire && `Fire and medical activity: ${reports.fire.error}`,
      "error" in reports.transit && `Transit: ${reports.transit.error}`,
      changes && "error" in changes && `What changed: ${changes.error}`,
    ]
      .filter(Boolean)
      .join(" ");
  else if (matches.length > 1 && !place)
    status = "More than one address matches. Choose yours.";
  else if (search) status = "Loading…";

  return (
    <>
      <form onSubmit={submit}>
        <label htmlFor="address">Seattle address</label>
        <div className="row">
          <input
            id="address"
            value={text}
            onChange={(event) => setText(event.target.value)}
            autoComplete="street-address"
            maxLength={100}
            required
          />
          <button type="submit">Search</button>
        </div>
        <p className="hint">
          The address goes only to our own server. The map background comes from
          OpenFreeMap, which can see your IP address and the area you view.
        </p>
      </form>

      <fieldset>
        <legend>Period</legend>
        {PERIODS.map((period) => (
          <label key={period.days}>
            <input
              type="radio"
              name="days"
              checked={days === period.days}
              onChange={() => setDays(period.days)}
            />
            {period.label}
          </label>
        ))}
      </fieldset>

      <p role="status">{status}</p>

      {matches.length > 1 && (
        <ul className="matches" aria-label="Matching addresses">
          {matches.map((match) => (
            <li key={match.address}>
              <button
                type="button"
                aria-pressed={match === place}
                onClick={() => setPlace(match)}
              >
                {match.address}
              </button>
            </li>
          ))}
        </ul>
      )}

      {place && !changes && <p className="card">Loading what changed…</p>}
      {place && changes && "data" in changes && (
        <WhatChanged
          data={changes.data}
          address={place.address}
          days={days}
          periods={PERIODS}
        />
      )}
      {place && (permits || streets || fire?.map || transit) && (
        <LayerMap
          latitude={place.latitude}
          longitude={place.longitude}
          radiusMiles={RADIUS_MILES}
          permits={permits?.permits ?? null}
          squares={streets?.squares ?? null}
          calls={fire?.map ?? null}
          stops={transit?.stops ?? null}
          shown={shown}
          onShownChange={setShown}
        />
      )}
      {permits && <ChangeCard data={permits} radiusMiles={RADIUS_MILES} />}
      {streets && <StreetCard data={streets} radiusMiles={RADIUS_MILES} />}
      {fire && <FireCard data={fire} radiusMiles={RADIUS_MILES} />}
      {transit && <TransitCard data={transit} />}
    </>
  );
}
