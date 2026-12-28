"use client";

import dynamic from "next/dynamic";
import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type Address,
  ATTRACTIONS,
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
import AttractionsCard from "./attractions-card";
import { OpenCards, SourceNote } from "./card-parts";
import ChangeCard from "./change-card";
import City, { openNeighborhood, openSurprise, useCityData, useHash } from "./city";
import { findHash, wantsIn } from "./find";
import {
  findNeighborhoods,
  neighborhoodAt,
  similarNeighborhoods,
  slug,
} from "./city-figures";
import Comparison, { MAX_PLACES, PlaceList } from "./comparison";
import { Loading, Waterline } from "./ferry";
import FireCard from "./fire-card";
import BusinessesCard from "./businesses-card";
import ForSaleCard from "./for-sale-card";
import { HomeCard } from "./homes";
import RentsCard from "./rents-card";
import { CompareIcon, MapIcon, Mark, SearchIcon, SurpriseIcon } from "./icons";
import type { Shown } from "./layer-map";
import { linesNear } from "./map-extras";
import ParksCard from "./parks-card";
import Scene from "./scene";
import {
  findSights,
  matchPart,
  type Sight,
  sightsOf,
  similarSights,
  suggest,
} from "./sights";
import SearchBox from "./search-box";
import Shape from "./shape";
import StreetCard from "./street-card";
import Play from "./play";
import { summarizeAddress } from "./summary";
import TransitCard from "./transit-card";
import Welcome from "./welcome";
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

/**
 * What the address bar says after "#". Anything else is a neighborhood on the
 * map, or the whole map. Never an address, which stays out of the URL.
 */
const ADDRESS = "address";
const COMPARE = "compare";
const MAP = "map";
const PLAY = "play";
/** The first page. */
const HOME = "";
/** Pages that are not about a place, so nothing goes back to them. */
const ASIDE = [HOME, PLAY];

/** Offered to someone who has not chosen a place yet. */
const EXAMPLES = ["Ballard", "Broadway", "Columbia City"];

/** Where the ferry under the header waits on each page, in percent from the left. */
const HARBORS = { home: 16, play: 20, address: 24, compare: 50, map: 71 };

export default function Explorer() {
  const [text, setText] = useState("");
  // Set until it is answered. A new object each time, so the same text refetches.
  const [search, setSearch] = useState<{ address: string; add: boolean } | null>(null);
  const [matches, setMatches] = useState<Address[]>([]);
  const [areas, setAreas] = useState<Neighborhood[]>([]);
  const [sights, setSights] = useState<Sight[]>([]);
  /** Found, and shown on the map while its neighborhood is open. */
  const [sight, setSight] = useState<Sight | null>(null);
  /** Picked while comparing, which compares neighborhoods and addresses. */
  const [within, setWithin] = useState<Sight | null>(null);
  /** A name that nothing here has. */
  const [unknown, setUnknown] = useState<string | null>(null);
  /** A search made before the page or the neighborhoods had loaded. */
  const [held, setHeld] = useState(false);
  const [place, setPlace] = useState<Address | null>(null);
  const [days, setDays] = useState(90);
  const city = useCityData(days);
  const neighborhoods =
    city.outlines && "data" in city.outlines ? city.outlines.data.neighborhoods : [];
  const hash = useHash();
  /** These start everything over, as if the map had just opened. */
  const at = ASIDE.includes(hash) ? MAP : hash;
  /** The last thing looked at that was not the comparison. */
  const [base, setBase] = useState(MAP);
  if (at !== COMPARE && at !== base) setBase(at);
  /** The last thing looked at on the map. */
  const [mapHash, setMapHash] = useState(MAP);
  if (at !== COMPARE && at !== ADDRESS && at !== mapHash) setMapHash(at);
  /** What was being looked for, to come back to from a neighborhood. */
  const wants = useMemo(() => wantsIn(mapHash), [mapHash]);
  const [picks, setPicks] = useState("");
  if (wants && mapHash !== picks) setPicks(mapHash);
  else if (mapHash === MAP && picks) setPicks("");
  /** Until something is opened, the page says how to begin. */
  const [started, setStarted] = useState(false);
  if (hash && hash !== MAP && !started) setStarted(true);
  /** Closed by hand. Starting over does not bring it back, but a reload does. */
  const [dismissed, setDismissed] = useState(false);
  /** Goes up to start the map again. */
  const [round, setRound] = useState(0);
  const [mapFocus, setMapFocus] = useState(0);
  const [reports, setReports] = useState<Reports | null>(null);
  const [changes, setChanges] = useState<Loaded<Changes> | null>(null);
  const [shown, setShown] = useState<Shown>("streets");
  /** Cards open to their charts and tables. The rest show their main figure. */
  const [openCards, setOpenCards] = useState<ReadonlySet<string>>(new Set());
  const onToggle = useCallback((card: string, open: boolean) => {
    setOpenCards((cards) => {
      if (cards.has(card) === open) return cards;
      const next = new Set(cards);
      if (open) next.add(card);
      else next.delete(card);
      return next;
    });
  }, []);
  const cards = useMemo(() => ({ open: openCards, onToggle }), [openCards, onToggle]);
  const [error, setError] = useState<string | null>(null);
  /** Kept only in this page: a link to it would put addresses in a URL. */
  const [compared, setCompared] = useState<Place[]>([]);
  const [added, setAdded] = useState<string | null>(null);
  /** What starting over took out of the comparison, until something is added. */
  const [cleared, setCleared] = useState<Place[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const compareLink = useRef<HTMLAnchorElement>(null);
  const top = useRef<HTMLElement>(null);

  // Messages make the bar taller, and what sticks or scrolls below it must clear it.
  useEffect(() => {
    const bar = top.current!;
    const observer = new ResizeObserver(() =>
      document.documentElement.style.setProperty("--bar", `${bar.offsetHeight}px`),
    );
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const allSights = useMemo(
    () =>
      // Each is shown in its neighborhood, so without those there is nowhere to go.
      neighborhoods.length && city.attractions && "data" in city.attractions
        ? sightsOf(city.attractions.data)
        : [],
    [neighborhoods, city.attractions],
  );
  const neighborhood = neighborhoods.find(({ name }) => slug(name) === mapHash) ?? null;
  // Reloading the page forgets the address, so there may be none to show.
  const view =
    hash === COMPARE
      ? "compare"
      : hash === ADDRESS && place
        ? "address"
        : hash === HOME
          ? "home"
          : hash === PLAY
            ? "play"
            : "map";
  const comparing = view === "compare";
  /** What the page is about, which can be added to the comparison. */
  const open: Place | null = base === ADDRESS && place ? place : neighborhood;
  const waiting = search !== null || held;
  /** Hidden during a search, and back if it finds nothing. */
  const current = view === "address" && !waiting ? place : null;

  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    setMatches([]);
    setError(null);
    findAddress(search.address, controller.signal).then(
      (found) => {
        setSearch(null);
        setMatches(found.matches);
        if (found.matches.length !== 1) return;
        if (search.add) addFound(found.matches[0]);
        else choose(found.matches[0]);
      },
      (reason: Error) => {
        if (controller.signal.aborted) return;
        setSearch(null);
        setError(reason.message);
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

  // Must stay above the effect that drops a search on leaving its page. Both can
  // run at once, and this one may hold the search again.
  useEffect(() => {
    // The page must know where it is, to add to a comparison. A name also needs
    // the lists of neighborhoods and sights.
    if (!held || hash !== window.location.hash.slice(1)) return;
    if (!city.outlines && !/\d/.test(text)) return;
    setHeld(false);
    // This holds it again if it turns out to need the sights as well.
    submit();
  }, [held, hash, city.outlines, city.attractions]);

  // Leaving a page also drops what was being searched for there. It follows what
  // is on screen, not the browser's event, which can come after a new search.
  const left = useRef<string | null>(null);
  useEffect(() => {
    // The first render does not know the address bar yet. Learning it is not
    // leaving a page, and must not clear what was typed while the page loaded.
    left.current ??= window.location.hash.slice(1);
    if (hash === left.current || (hash === "" && window.location.hash.length > 1)) return;
    if (hash !== ADDRESS || left.current === COMPARE) clearSearch();
    if (sight && hash !== slug(sight.neighborhood)) setSight(null);
    left.current = hash;
  }, [hash]);

  /** Also stops a search that has not been answered. */
  function clearSearch() {
    setSearch(null);
    setMatches([]);
    setAreas([]);
    setSights([]);
    setWithin(null);
    setUnknown(null);
    setHeld(false);
    setAdded(null);
    setError(null);
    setText("");
  }

  function choose(found: Address) {
    // Already open: clearing its figures would leave nothing to load them again.
    if (found === place) return;
    setPlace(found);
    // Cleared here too, or the old figures show beside the new address for a moment.
    setReports(null);
    setChanges(null);
    window.location.hash = ADDRESS;
    scrollTo(0, 0);
  }

  function choosePlace(found: Neighborhood) {
    clearSearch();
    // Already open, so nothing else would say that it was found.
    if (view === "map" && neighborhood === found) setMapFocus((count) => count + 1);
    openNeighborhood(found.name);
  }

  /** Back to how the page first opened. */
  function restart(event: MouseEvent) {
    // Leave opening it in a new tab to the browser.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    clearSearch();
    setPlace(null);
    if (compared.length || started) setCleared(compared);
    setCompared([]);
    setDays(90);
    setOpenCards(new Set());
    window.location.hash = HOME;
    setStarted(false);
    setRound((count) => count + 1);
    scrollTo(0, 0);
  }

  function undo() {
    setCompared(cleared);
    setCleared([]);
    window.location.hash = COMPARE;
    // From the map, the comparison takes the keyboard when it opens.
    title.current?.focus();
  }

  function submit() {
    if (comparing && compared.length >= MAX_PLACES) {
      setError(`You can compare up to ${MAX_PLACES} places. Remove one first.`);
      return;
    }
    // An address starts with its number, so without one it can only be a name.
    const isName = !/\d/.test(text);
    if (isName && !city.outlines) return hold();
    const named = findNeighborhoods(neighborhoods, text);
    if (named.length) return offer(named, []);
    // The sights load last, and could be what is meant.
    if (isName && !city.attractions) return hold();
    const exact = findSights(allSights, text);
    if (exact.length) return offer([], exact);
    if (!isName || !neighborhoods.length) {
      setAreas([]);
      setSights([]);
      setWithin(null);
      setUnknown(null);
      setSearch({ address: text.trim(), add: comparing });
      return;
    }
    const part = matchPart(neighborhoods, allSights, text);
    if (part.areas.length || part.sights.length) return offer(part.areas, part.sights);
    const typed = text.trim();
    const similar = similarNeighborhoods(neighborhoods, typed);
    clearSearch();
    // Left in the box, to be corrected there.
    setText(typed);
    setUnknown(typed);
    setAreas(similar);
    if (!similar.length) setSights(similarSights(allSights, typed));
  }

  /** Until the names have loaded. */
  function hold() {
    setError(null);
    setHeld(true);
  }

  /** Opens the only match, or lists them all. */
  function offer(areas: Neighborhood[], sights: Sight[]) {
    clearSearch();
    if (areas.length + sights.length > 1) {
      setAreas(areas);
      setSights(sights);
    } else if (areas.length) pick(areas[0]);
    else pickSight(sights[0]);
  }

  function pick(found: Neighborhood) {
    if (!comparing) choosePlace(found);
    else if (compared.length >= MAX_PLACES)
      setError(`You can compare up to ${MAX_PLACES} places. Remove one first.`);
    else addFound(found);
  }

  /** Opens the neighborhood it is in, with its card on the map. */
  function pickSight(found: Sight) {
    if (comparing && compared.length >= MAX_PLACES) {
      setError(`You can compare up to ${MAX_PLACES} places. Remove one first.`);
      return;
    }
    clearSearch();
    if (comparing) {
      setWithin(found);
      setAreas(neighborhoods.filter(({ name }) => name === found.neighborhood));
      return;
    }
    // A copy, so that the same one can be found twice.
    setSight({ ...found });
    if (neighborhood?.name === found.neighborhood) setMapFocus((count) => count + 1);
    openNeighborhood(found.neighborhood);
  }

  /** One already there is replaced, which loads its figures again if they failed. */
  function add(found: Place) {
    setCleared([]);
    setCompared((list) => {
      if (list.some((p) => nameOf(p) === nameOf(found)))
        return list.map((p) => (nameOf(p) === nameOf(found) ? found : p));
      return list.length < MAX_PLACES ? [...list, found] : list;
    });
  }

  /** From the search box while comparing. It is then ready for the next one. */
  function addFound(found: Place) {
    add(found);
    clearSearch();
    setAdded(nameOf(found));
  }

  /** The button pressed is about to go, so keep the keyboard nearby. */
  function addChoice(found: Place) {
    addFound(found);
    input.current?.focus();
  }

  function remove(gone: Place) {
    setCompared((list) => list.filter((p) => nameOf(p) !== nameOf(gone)));
    setAdded(null);
    setUnknown(null);
    setError(null);
    if (comparing && compared.length === 1) input.current?.focus();
    else if (view === "map") setMapFocus((count) => count + 1);
    else title.current?.focus();
  }

  // "Add to comparison" turns into the next step, so the keyboard goes there.
  const justAdded = useRef(false);
  function addOpen(found: Place) {
    justAdded.current = true;
    add(found);
  }
  useEffect(() => {
    if (justAdded.current) compareLink.current?.focus();
    justAdded.current = false;
  }, [compared]);

  // After the first render, moving between pages moves the keyboard too.
  const page = view === "address" ? place : view;
  const before = useRef(page);
  /** The first render does not know the address bar yet. Learning it is not
      moving to another page, and someone may be typing already. */
  const loading = useRef(false);
  const typing = useRef(false);
  useEffect(() => {
    // With no address to open yet, that page moves nothing.
    loading.current = !["", ADDRESS].includes(window.location.hash.slice(1));
    typing.current = loading.current && document.activeElement === input.current;
  }, []);
  useEffect(() => {
    // An address has no title to go to until a search left behind is dropped.
    if (page === before.current || (view === "address" && !current)) return;
    // Pages are long, and the next one would open as far down.
    scrollTo(0, 0);
    before.current = page;
    if (loading.current) {
      loading.current = false;
      // The comparison has a search box of its own, so the first one is gone.
      if (typing.current) input.current?.focus({ preventScroll: true });
    } else if (page === "map") setMapFocus((count) => count + 1);
    else title.current?.focus({ preventScroll: true });
  }, [page, current]);

  const permits = reports && "data" in reports.permits ? reports.permits.data : null;
  const streets = reports && "data" in reports.streets ? reports.streets.data : null;
  const fire = reports && "data" in reports.fire ? reports.fire.data : null;
  const transit = reports && "data" in reports.transit ? reports.transit.data : null;
  const { lines } = city;
  const routes = useMemo(() => {
    if (!transit || !lines || !("data" in lines)) return null;
    const near = linesNear(lines.data.routes, transit.routes);
    return near.length ? near : null;
  }, [transit, lines]);
  const stations =
    city.stations && "data" in city.stations ? city.stations.data : null;

  const parks = reports && "data" in reports.parks ? reports.parks.data : null;
  const attractions =
    reports && "data" in reports.attractions ? reports.attractions.data : null;
  const businesses =
    reports && "data" in reports.businesses ? reports.businesses.data : null;
  const forSale = reports && "data" in reports.forSale ? reports.forSale.data : null;
  const rents = reports && "data" in reports.rents ? reports.rents.data : null;
  const homes = reports && "data" in reports.homes ? reports.homes.data : null;

  const choosing =
    areas.length > 0 ||
    sights.length > 0 ||
    unknown !== null ||
    (matches.length > 1 && !matches.includes(place!));
  /** The page forgets the address on a reload, and when it starts over. */
  const forgotten = hash === ADDRESS && !place && !waiting && !error && !choosing;
  const canUndo =
    cleared.length > 0 && (!started || comparing) && !error && !choosing && !waiting;
  // Someone who asks for Capitol Hill may not know the names of its parts.
  const [first] = areas;
  const sharedArea =
    first && areas.every(({ district }) => district === first.district)
      ? ` in ${first.district}`
      : "";
  let status = "";
  if (error) status = error;
  else if (unknown !== null)
    status = areas.length
      ? `No neighborhood is called “${unknown}”. Did you mean ${areas.length === 1 ? "this one" : `one of these${sharedArea}`}?`
      : sights.length
        ? `No neighborhood or sight is called “${unknown}”. Did you mean ${sights.length === 1 ? "this one" : "one of these"}?`
        : `No neighborhood is called “${unknown}”. Check the spelling, or search for a street address with its number.`;
  else if (within)
    status = `${within.place.name} is in ${within.neighborhood}. Compare that neighborhood?`;
  else if (sights.length) status = "More than one name matches. Choose yours.";
  else if (areas.length) status = `More than one neighborhood matches${sharedArea}. Choose yours.`;
  else if (choosing) status = "More than one address matches. Choose yours.";
  else if (waiting) status = "Loading…";
  else if (forgotten)
    status = "This page forgets an address when it reloads or starts over. Search for it again.";
  else if (canUndo)
    status = `Your comparison of ${cleared.length} ${cleared.length === 1 ? "place" : "places"} was cleared.`;
  else if (comparing)
    status =
      added && compared.some((p) => nameOf(p) === added)
        ? `${added} is in the comparison.`
        : "";
  else if (current && reports)
    status = [
      (permits || streets || fire || transit || parks || attractions || businesses || homes || rents || forSale) && `Showing results near ${current.address}.`,
      "error" in reports.streets && `Street requests: ${reports.streets.error}`,
      "error" in reports.fire && `Fire and medical activity: ${reports.fire.error}`,
      "error" in reports.transit && `Transit: ${reports.transit.error}`,
      "error" in reports.parks && `Parks: ${reports.parks.error}`,
      "error" in reports.attractions &&
        `Places to visit: ${reports.attractions.error}`,
      "error" in reports.businesses &&
        `Shops and restaurants: ${reports.businesses.error}`,
      "error" in reports.homes && `Home prices: ${reports.homes.error}`,
      "error" in reports.forSale && `Homes for sale: ${reports.forSale.error}`,
      "error" in reports.rents && `Apartment rents: ${reports.rents.error}`,
      "error" in reports.permits && `Building permits: ${reports.permits.error}`,
      changes && "error" in changes && `What changed: ${changes.error}`,
    ]
      .filter(Boolean)
      .join(" ");
  else if (current) status = "Loading…";
  else if (sight && neighborhood?.name === sight.neighborhood)
    status = `${sight.place.name} is in ${sight.neighborhood}.`;

  const failed =
    current && [...Object.values(reports ?? {}), changes].some((one) => one && "error" in one);
  // A line of its own under the header, so it never covers what is on the page.
  // Anything else is said on the page too, or is over in a moment.
  const statusClass = comparing
    ? "found"
    : error || choosing || forgotten || canUndo
      ? "found strip"
      : matches.length > 1
        ? "found strip chosen"
        : failed
          ? "found strip"
          : waiting && view !== "address"
            ? "found over"
            : "found quiet";

  const searchBox = (
    <>
      <SearchBox
        label={
          comparing
            ? "Add a Seattle address or neighborhood"
            : "Seattle address or neighborhood"
        }
        button={comparing ? "Add" : "Search"}
        text={text}
        onText={(typed) => {
          setText(typed);
          setHeld(false);
        }}
        suggested={suggest(neighborhoods, allSights, text).map((one) =>
          "place" in one
            ? {
                name: one.place.name,
                note: `${ATTRACTIONS[one.place.kind].one} in ${one.neighborhood}`,
                pick: () => pickSight(one),
              }
            : { name: one.name, note: one.district, pick: () => pick(one) },
        )}
        onSubmit={submit}
        onEarlySubmit={(typed) => {
          setText(typed);
          setHeld(true);
        }}
        input={input}
      />
      <div className={statusClass}>
        <p role="status">{status}</p>
        {canUndo && (
          <button type="button" className="plain" onClick={undo}>
            Undo
          </button>
        )}
        {areas.length > 0 && (
          <ul className="matches" aria-label="Matching neighborhoods">
            {areas.map((area) => (
              <li key={area.name}>
                <button
                  type="button"
                  onClick={() => (comparing ? addChoice(area) : choosePlace(area))}
                >
                  {area.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {sights.length > 0 && (
          <ul className="matches" aria-label="Matching sights">
            {sights.map((one) => (
              <li key={`${one.place.name}, ${one.neighborhood}`}>
                <button
                  type="button"
                  onClick={() => {
                    pickSight(one);
                    if (comparing) input.current?.focus();
                  }}
                >
                  {one.place.name} in {one.neighborhood}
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
      </div>
    </>
  );

  const period = (
    <fieldset className="period">
      <legend>Last</legend>
      {PERIODS.map((one) => (
        <label key={one.days}>
          <input
            type="radio"
            name="days"
            checked={days === one.days}
            onChange={() => setDays(one.days)}
          />
          <span>{one.label}</span>
        </label>
      ))}
    </fieldset>
  );

  // Somewhere to begin: what was just open, where the address is, then two
  // well-known neighborhoods.
  const partners = [
    neighborhood,
    ...compared.map((p) => ("address" in p ? neighborhoodAt(neighborhoods, p) : null)),
    ...EXAMPLES.map((name) => neighborhoods.find((one) => one.name === name)),
  ]
    .filter((one) => one != null)
    .filter((one, i, all) => all.indexOf(one) === i && !compared.includes(one))
    .slice(0, 3);

  /** The neighborhood the address is in. */
  const around = place && neighborhoodAt(neighborhoods, place);

  function compareWithAround(address: Address, area: Neighborhood) {
    add(address);
    add(area);
    window.location.hash = COMPARE;
  }

  const surpriseMe = neighborhoods.length > 1 && (
    <button
      type="button"
      className="quiet-button surprise"
      onClick={() => openSurprise(neighborhoods)}
    >
      <SurpriseIcon />
      Surprise me
    </button>
  );

  const included = open !== null && compared.some((p) => nameOf(p) === nameOf(open));
  const actions = open && (
    <div className="actions">
      {included ? (
        <>
          <a className="button" ref={compareLink} href={`#${COMPARE}`}>
            {compared.length > 1
              ? `Compare ${compared.length} places`
              : "Add another place"}
          </a>
          <button type="button" className="quiet-button" onClick={() => remove(open)}>
            Remove from comparison
          </button>
        </>
      ) : compared.length < MAX_PLACES ? (
        <button type="button" onClick={() => addOpen(open)}>
          Add to comparison
        </button>
      ) : (
        <p className="meta">
          You are comparing {MAX_PLACES} places, which is the most. Remove one to
          add another.
        </p>
      )}
      {view === "address" && place && around && compared.length === 0 && (
        <button
          type="button"
          className="quiet-button"
          onClick={() => compareWithAround(place, around)}
        >
          Compare with {around.name}
        </button>
      )}
      {view === "map" && surpriseMe}
    </div>
  );

  const sections = [
    changes && "data" in changes && ["what-changed-title", "What changed"],
    homes && ["homes-title", "Home prices"],
    forSale && ["for-sale-title", "Homes for sale"],
    rents && ["rents-title", "Apartment rents"],
    businesses && ["businesses-title", "Shops and restaurants"],
    parks && ["parks-title", "Parks"],
    transit && ["transit-title", "Transit"],
    attractions && ["attractions-title", "Places to visit"],
    fire && ["fire-title", "Fire and medical"],
    streets && ["street-title", "Street requests"],
    permits && ["change-title", "Permits"],
  ].filter((one) => Array.isArray(one));
  /** The ones that open. "What changed" shows its figures already. */
  const topics = sections.map(([id]) => id).filter((id) => id !== "what-changed-title");
  const allOpen = topics.every((id) => openCards.has(id));

  /** Not a link, because the address bar says which page this is. */
  function jump(id: string) {
    const heading = document.getElementById(id);
    if (!heading) return;
    // Before scrolling, so there is a page below to scroll to.
    const more = heading.closest("section")?.querySelector<HTMLDetailsElement>(".more");
    if (more) more.open = true;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView();
  }

  const welcome = !started && !dismissed && (
    <section className="welcome" aria-label="About this site">
      <p>
        Choose a neighborhood on the map to see what is changing there, or search
        for an address.
      </p>
      <button
        type="button"
        className="plain"
        aria-label="Hide this introduction"
        onClick={() => {
          setDismissed(true);
          setMapFocus((count) => count + 1);
        }}
      >
        ×
      </button>
    </section>
  );

  return (
    <>
      <header className="top" ref={top}>
        <h1>
          <a href="/" title="Start over" onClick={restart}>
            <Mark />
            Aspect Seattle
          </a>
        </h1>
        {!comparing && searchBox}
        <nav aria-label="Main">
          <a href={`#${MAP}`} aria-current={view === "map" ? "page" : undefined}>
            <MapIcon />
            Map
          </a>
          <a href={`#${COMPARE}`} aria-current={comparing ? "page" : undefined}>
            <CompareIcon />
            Compare
            {compared.length > 0 && (
              <span className="count">
                {compared.length}
                <span className="unseen">
                  {compared.length === 1 ? " place" : " places"}
                </span>
              </span>
            )}
          </a>
        </nav>
        <Waterline at={neighborhood && view === "map" ? 76 : HARBORS[view]} />
      </header>
      {(comparing || view === "play") && (
        <div className="band">
          <Scene wide />
        </div>
      )}
      <main>
        {view === "home" ? (
          <Welcome city={city} title={title} />
        ) : view === "play" ? (
          <Play city={city} title={title} />
        ) : view === "map" ? (
          <City
            key={round}
            data={city}
            selected={neighborhood}
            wants={wants}
            back={picks}
            days={days}
            focus={mapFocus}
            sight={sight}
            welcome={
              <>
                {welcome}
                {surpriseMe && !wants && (
                  <div className="actions">
                    {surpriseMe}
                    <a className="button quiet-button find" href={`#${findHash([])}`}>
                      <SearchIcon />
                      Find your kind of place
                    </a>
                  </div>
                )}
                {wants && (
                  <a className="back" href={`#${MAP}`}>
                    All of Seattle
                  </a>
                )}
              </>
            }
            actions={actions}
            period={period}
          />
        ) : comparing ? (
          <section className="card" aria-label="Compare places">
            <button
              type="button"
              className="plain"
              onClick={() =>
                (window.location.hash = open && open === place ? ADDRESS : mapHash)
              }
            >
              {open ? `Back to ${nameOf(open)}` : "Back to the map of Seattle"}
            </button>
            <h2 ref={title} tabIndex={-1}>
              {compared.length < 2
                ? "Compare places"
                : `${compared.length} places, ${days === 365 ? "past year" : `last ${days} days`}`}
            </h2>
            {searchBox}
            {period}
            {compared.length < 2 ? (
              <>
                <PlaceList places={compared} onRemove={remove} />
                <p>
                  Add {compared.length ? "one more place" : "two places"} with the
                  search box. Each can be an address or a neighborhood.
                </p>
                <ul className="slots" aria-hidden="true">
                  {["A", "B"].slice(compared.length).map((letter) => (
                    <li key={letter}>
                      <span className="letter">{letter}</span>
                      {letter === "A" ? "First place" : "Second place"}
                    </li>
                  ))}
                </ul>
                {partners.length > 0 && (
                  <div className="actions">
                    <span className="meta">
                      {compared.length ? "Compare with:" : "Start with:"}
                    </span>
                    {partners.map((area) => (
                      <button
                        key={area.name}
                        type="button"
                        className="quiet-button"
                        // An address still being looked up is added as well.
                        onClick={() => {
                          add(area);
                          setUnknown(null);
                          setError(null);
                          setAdded(area.name);
                          input.current?.focus();
                        }}
                      >
                        {area.name}
                      </button>
                    ))}
                  </div>
                )}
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
          <div className="address-page">
            <div className="page-head">
              <button
                type="button"
                className="plain"
                onClick={() => (window.location.hash = mapHash)}
              >
                {neighborhood
                  ? `Back to ${neighborhood.name}`
                  : "Back to the map of Seattle"}
              </button>
              {current && (
                <>
                  <div className="hero">
                    <div className="hero-scene">
                      <Scene />
                    </div>
                    {around && <Shape of={around} />}
                    <h2 ref={title} tabIndex={-1}>
                      {current.address}
                    </h2>
                    <p>
                      {around && (
                        <>
                          In <a href={`#${slug(around.name)}`}>{around.name}</a>.{" "}
                        </>
                      )}
                      The figures cover half a mile around it.
                    </p>
                  </div>
                  {actions}
                  {period}
                  {sections.length > 1 && (
                    <nav className="jump" aria-label="On this page">
                      {sections.map(([id, label]) => (
                        <button key={id} type="button" onClick={() => jump(id)}>
                          {label}
                        </button>
                      ))}
                    </nav>
                  )}
                  {topics.length > 1 && (
                    <button
                      type="button"
                      className="plain"
                      onClick={() => setOpenCards(new Set(allOpen ? [] : topics))}
                    >
                      {allOpen ? "Close every topic" : "Open every topic"}
                    </button>
                  )}
                </>
              )}
            </div>
            {(waiting || !reports) && (
              <div className="card" aria-hidden="true">
                <Loading>Loading…</Loading>
              </div>
            )}
            {current && changes && "data" in changes && (
              <WhatChanged
                data={changes.data}
                summary={summarizeAddress(changes.data, days, PERIODS)}
                address={current.address}
                days={days}
                periods={PERIODS}
              />
            )}
            {current && !reports && <div className="address-map" />}
            {current && (permits || streets || fire?.map || transit || parks || attractions) && (
              <div className="address-map">
                <LayerMap
                  latitude={current.latitude}
                  longitude={current.longitude}
                  radiusMiles={RADIUS_MILES}
                  permits={permits?.permits ?? null}
                  streets={streets}
                  calls={fire?.map ?? null}
                  stops={transit?.stops ?? null}
                  routes={routes}
                  stations={stations}
                  parks={parks?.parks ?? null}
                  places={attractions?.places ?? null}
                  shown={shown}
                  onShownChange={setShown}
                />
              </div>
            )}
            <OpenCards value={cards}>
            {current && homes && <HomeCard data={homes} />}
            {current && forSale && <ForSaleCard data={forSale} />}
            {current && rents && <RentsCard data={rents} />}
            {current && businesses && <BusinessesCard data={businesses} />}
            {current && parks && <ParksCard data={parks} />}
            {current && transit && <TransitCard data={transit} />}
            {current && attractions && <AttractionsCard data={attractions} />}
            {current && fire && <FireCard data={fire} radiusMiles={RADIUS_MILES} />}
            {current && streets && <StreetCard data={streets} radiusMiles={RADIUS_MILES} />}
            {current && permits && <ChangeCard data={permits} radiusMiles={RADIUS_MILES} />}
            </OpenCards>
            <footer>
              {stations && <SourceNote source={stations.source} />}
              The map background comes from OpenFreeMap, which can see your IP
              address and the area you view.
            </footer>
          </div>
        )}
      </main>
    </>
  );
}
