"use client";

import dynamic from "next/dynamic";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  type Address,
  type Changes,
  findAddress,
  getChanges,
  getReports,
  type Loaded,
  nameOf,
  type Neighborhood,
  type Place,
  type Reports,
} from "./api";
import ChangeCard from "./change-card";
import City, { openNeighborhood, useCityData, useOpenNeighborhood } from "./city";
import { findNeighborhoods } from "./city-figures";
import Comparison, { MAX_PLACES, PlaceList } from "./comparison";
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
  const [search, setSearch] = useState<{ address: string; add: boolean } | null>(null);
  const [matches, setMatches] = useState<Address[]>([]);
  const [areas, setAreas] = useState<Neighborhood[]>([]);
  const [place, setPlace] = useState<Address | null>(null);
  /** The map of the city, until an address is chosen. */
  const [exploring, setExploring] = useState(true);
  const [days, setDays] = useState(90);
  const city = useCityData(days);
  const neighborhood = useOpenNeighborhood(city);
  const [mapFocus, setMapFocus] = useState(0);
  const [reports, setReports] = useState<Reports | null>(null);
  const [changes, setChanges] = useState<Loaded<Changes> | null>(null);
  const [shown, setShown] = useState<Shown>({
    permits: true,
    squares: true,
    calls: false,
    stops: true,
  });
  const [error, setError] = useState<string | null>(null);
  /** Kept only in this page: a link to it would put addresses in a URL. */
  const [compared, setCompared] = useState<Place[]>([]);
  const [comparing, setComparing] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement & HTMLParagraphElement>(null);
  const compareButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    setMatches([]);
    setError(null);
    if (!search.add) {
      setPlace(null);
      // Cleared here too, or the old figures show beside the new address for a moment.
      setReports(null);
      setChanges(null);
    }
    findAddress(search.address, controller.signal).then(
      (found) => {
        setMatches(found.matches);
        if (found.matches.length !== 1) return;
        if (search.add) addFound(found.matches[0]);
        else choose(found.matches[0]);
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

  // The back button can return to a neighborhood from an address.
  useEffect(() => {
    const explore = () => showMap();
    window.addEventListener("hashchange", explore);
    return () => window.removeEventListener("hashchange", explore);
  }, []);

  /** What the page is about, which can be added to the comparison. */
  const open: Place | null = exploring ? neighborhood : place;

  function choose(found: Address) {
    setPlace(found);
    setExploring(false);
    scrollTo(0, 0);
  }

  /** Also stops a search that has not been answered. */
  function showMap() {
    setExploring(true);
    setComparing(false);
    setPlace(null);
    setReports(null);
    setChanges(null);
    setSearch(null);
    setMatches([]);
    setAreas([]);
    setError(null);
    setText("");
  }

  /** From a button that is about to go, so the keyboard moves to the panel. */
  function returnToMap() {
    showMap();
    setMapFocus((count) => count + 1);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setAreas([]);
    if (comparing && compared.length >= MAX_PLACES) {
      setError(`You can compare up to ${MAX_PLACES} places. Remove one first.`);
      return;
    }
    const found =
      city.outlines && "data" in city.outlines
        ? findNeighborhoods(city.outlines.data.neighborhoods, text)
        : [];
    if (!found.length) {
      setSearch({ address: text.trim(), add: comparing });
      return;
    }
    if (!comparing) showMap();
    // Also drops what an earlier search left behind.
    else showComparison(true);
    if (found.length > 1) setAreas(found);
    else if (comparing) addFound(found[0]);
    else openNeighborhood(found[0].name);
  }

  /** One already there is replaced, which loads its figures again if they failed. */
  function add(found: Place) {
    setCompared((list) => {
      if (list.some((p) => nameOf(p) === nameOf(found)))
        return list.map((p) => (nameOf(p) === nameOf(found) ? found : p));
      return list.length < MAX_PLACES ? [...list, found] : list;
    });
  }

  /** From the search box while comparing. It is then ready for the next one. */
  function addFound(found: Place) {
    add(found);
    setAdded(nameOf(found));
    setSearch(null);
    setMatches([]);
    setAreas([]);
    setText("");
  }

  /** The button pressed is about to go, so keep the keyboard nearby. */
  function addChoice(found: Place) {
    addFound(found);
    input.current?.focus();
  }

  function remove(gone: Place) {
    setCompared((list) => list.filter((p) => nameOf(p) !== nameOf(gone)));
    setAdded(null);
    setError(null);
    // The button pressed is about to go, so keep the keyboard nearby.
    const staysOpen = comparing || open || compared.length > 1;
    (staysOpen ? title : input).current?.focus();
  }

  function showComparison(show: boolean) {
    setComparing(show);
    // Also stops a search that has not been answered.
    setSearch(null);
    setMatches([]);
    setAreas([]);
    setAdded(null);
    setError(null);
    setText("");
  }

  // After the first render, moving between the two views moves the keyboard too.
  const wasComparing = useRef(false);
  useEffect(() => {
    if (comparing === wasComparing.current) return;
    wasComparing.current = comparing;
    (comparing ? title : compareButton).current?.focus();
  }, [comparing]);

  const permits = reports && "data" in reports.permits ? reports.permits.data : null;
  const streets = reports && "data" in reports.streets ? reports.streets.data : null;
  const fire = reports && "data" in reports.fire ? reports.fire.data : null;
  const transit = reports && "data" in reports.transit ? reports.transit.data : null;

  let status = "";
  if (error) status = error;
  else if (areas.length) status = "More than one neighborhood matches. Choose yours.";
  else if (matches.length > 1 && (comparing || !place))
    status = "More than one address matches. Choose yours.";
  else if (comparing)
    status = search
      ? "Loading…"
      : added && compared.some((p) => nameOf(p) === added)
        ? `${added} is in the comparison.`
        : "";
  else if (place && reports)
    status = [
      (permits || streets || fire || transit) && `Showing results near ${place.address}.`,
      "error" in reports.streets && `Street conditions: ${reports.streets.error}`,
      "error" in reports.fire && `Fire and medical activity: ${reports.fire.error}`,
      "error" in reports.transit && `Transit: ${reports.transit.error}`,
      "error" in reports.permits && `Building permits: ${reports.permits.error}`,
      changes && "error" in changes && `What changed: ${changes.error}`,
    ]
      .filter(Boolean)
      .join(" ");
  else if (search || place) status = "Loading…";

  const onMap = exploring && !comparing;
  // On the map, the panel's own title is the only heading of its level.
  const CompareTitle = onMap ? "p" : "h2";
  const compareCard = (open || compared.length > 0) && (
    <section className="card compared" aria-labelledby="compare-title">
      <CompareTitle id="compare-title" ref={title} tabIndex={-1}>
        Compare places
      </CompareTitle>
      {compared.length > 0 && <PlaceList places={compared} onRemove={remove} />}
      {open && !compared.some((p) => nameOf(p) === nameOf(open)) && (
        compared.length < MAX_PLACES ? (
          <button
            type="button"
            onClick={() => {
              add(open);
              title.current?.focus();
            }}
          >
            Add to comparison
          </button>
        ) : (
          <p>That is the most you can compare. Remove one to add another.</p>
        )
      )}
      {compared.length > 0 && (
        <button
          type="button"
          ref={compareButton}
          onClick={() => showComparison(true)}
        >
          {compared.length > 1
            ? `Compare ${compared.length} places`
            : "Add another place"}
        </button>
      )}
    </section>
  );

  return (
    <>
      <form onSubmit={submit}>
        <label htmlFor="address">
          {comparing
            ? "Add a Seattle address or neighborhood"
            : "Seattle address or neighborhood"}
        </label>
        <div className="row">
          <input
            id="address"
            ref={input}
            value={text}
            onChange={(event) => setText(event.target.value)}
            autoComplete="street-address"
            list="neighborhoods"
            maxLength={100}
            required
          />
          <datalist id="neighborhoods">
            {city.outlines &&
              "data" in city.outlines &&
              city.outlines.data.neighborhoods.map(({ name }) => (
                <option key={name} value={name} />
              ))}
          </datalist>
          <button type="submit">{comparing ? "Add" : "Search"}</button>
        </div>
        <p className="hint">
          The address goes only to our own server.
          {!onMap &&
            " The map background comes from OpenFreeMap, which can see your IP address and the area you view."}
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

      {areas.length > 0 && (
        <ul className="matches" aria-label="Matching neighborhoods">
          {areas.map((area) => (
            <li key={area.name}>
              <button
                type="button"
                onClick={() => {
                  if (comparing) {
                    addChoice(area);
                    return;
                  }
                  returnToMap();
                  openNeighborhood(area.name);
                }}
              >
                {area.name}
              </button>
            </li>
          ))}
        </ul>
      )}

      {matches.length > 1 && (
        <ul className="matches" aria-label="Matching addresses">
          {matches.map((match) => (
            <li key={match.address}>
              <button
                type="button"
                aria-pressed={match === place}
                onClick={() => (comparing ? addChoice(match) : choose(match))}
              >
                {match.address}
              </button>
            </li>
          ))}
        </ul>
      )}

      {onMap ? (
        <City data={city} selected={neighborhood} days={days} focus={mapFocus}>
          {compareCard}
        </City>
      ) : comparing ? (
        <section className="card" aria-label="Compare places">
          <button type="button" className="plain" onClick={() => showComparison(false)}>
            {open ? `Back to ${nameOf(open)}` : "Back to the map of Seattle"}
          </button>
          <h2 ref={title} tabIndex={-1}>
            {compared.length < 2
              ? "Compare places"
              : `${compared.length} places, ${days === 365 ? "past year" : `last ${days} days`}`}
          </h2>
          {compared.length < 2 ? (
            <>
              <PlaceList places={compared} onRemove={remove} />
              <p>
                Add {compared.length ? "one more place" : "two places"} with the
                search box. Each can be an address or a neighborhood.
              </p>
            </>
          ) : (
            <Comparison
              places={compared}
              city={city}
              days={days}
              onRemove={remove}
            />
          )}
        </section>
      ) : (
        <>
          <button type="button" className="plain" onClick={returnToMap}>
            Back to the map of Seattle
          </button>
          {compareCard}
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
          {streets && <StreetCard data={streets} radiusMiles={RADIUS_MILES} />}
          {fire && <FireCard data={fire} radiusMiles={RADIUS_MILES} />}
          {transit && <TransitCard data={transit} />}
          {permits && <ChangeCard data={permits} radiusMiles={RADIUS_MILES} />}
        </>
      )}
    </>
  );
}
