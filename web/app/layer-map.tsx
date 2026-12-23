"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import {
  type Attraction,
  ATTRACTIONS,
  type CallSquare,
  describePark,
  type FireCalls,
  type FireStations,
  formatDay,
  formatMonth,
  KINDS,
  type Kind,
  type Park,
  type Permit,
  type RouteLine,
  type Square,
  type Stop,
  type Topic,
  type View,
  TOPICS,
} from "./api";
import {
  addRoutes,
  addStations,
  pickRoutes,
  ROUTE_LAYERS,
  routesAt,
  routesContent,
  setRoutes,
  setStations,
  show,
  STATION_LAYERS,
  stationContent,
} from "./map-extras";

export const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
// The bundler moves the library, so it cannot find its own worker file.
maplibregl.setWorkerUrl(
  new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href,
);

export const LOAD_TIMEOUT_MS = 10_000;
const METERS_PER_MILE = 1609.344;
const METERS_PER_DEGREE = 111_195;

type Props = {
  latitude: number;
  longitude: number;
  radiusMiles: number;
  /** Null when the layer could not be loaded. */
  permits: Permit[] | null;
  squares: Square[] | null;
  calls: FireCalls["map"];
  stops: Stop[] | null;
  /** These two can arrive after the map is drawn. */
  routes: RouteLine[] | null;
  stations: FireStations | null;
  parks: Park[] | null;
  places: Attraction[] | null;
  /** Kept by the page, so a choice outlasts the map when the period changes. */
  shown: Shown;
  onShownChange: (shown: Shown) => void;
};

const LAYERS = {
  squares: "Street requests",
  calls: "Fire and medical calls",
  stations: "Fire stations",
  routes: "Transit routes",
  stops: "Transit stops",
  parks: "Parks",
  places: "Places to visit",
  permits: "Building permits",
};
type Layer = keyof typeof LAYERS;

export type Shown = Record<Layer, boolean>;

// The map cannot read the page's color variables. This one is --ink.
export const INK = "#12303a";
const SQUARE_COLOR = "#0f4635";
/** Violet, which no other layer uses. */
const PLACE_COLOR = [91, 42, 134];
const CALL_COLOR = "#9a3412";
const PARK_COLOR = "#5f8f1f";
/** How dark each range is, by its lowest count. */
const CALL_RANGES = [
  { atLeast: 20, label: "20 to 49", opacity: 0.1 },
  { atLeast: 50, label: "50 to 99", opacity: 0.24 },
  { atLeast: 100, label: "100 to 199", opacity: 0.4 },
  { atLeast: 200, label: "200 to 499", opacity: 0.58 },
  { atLeast: 500, label: "500 or more", opacity: 0.76 },
];

/** Both layers are shaded squares, so only one can be read at a time. */
function toggle(shown: Shown, layer: Layer): Shown {
  const next = { ...shown, [layer]: !shown[layer] };
  if (next[layer] && layer === "squares") next.calls = false;
  if (next[layer] && layer === "calls") next.squares = false;
  return next;
}

/** Corners of a square, as the map library wants them. */
export const outline = ({ south, west, north, east }: View) => [
  [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ],
];

/** Diagonal lines, so a blank square cannot be mistaken for a low count. */
export function stripes() {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if ((x + y) % 8 === 0) data.set([82, 96, 109, 110], (y * size + x) * 4);
  return { width: size, height: size, data };
}

/** A diamond with a white edge, so it cannot be taken for a stop or a permit. */
function diamond() {
  const size = 40;
  const data = new Uint8Array(size * size * 4);
  const middle = (size - 1) / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const out = Math.abs(x - middle) + Math.abs(y - middle);
      if (out > middle) continue;
      const color = out > middle - 5 ? [255, 255, 255] : PLACE_COLOR;
      data.set([...color, 255], (y * size + x) * 4);
    }
  return { width: size, height: size, data };
}

/** The search area as a polygon, close enough to the API's circle to draw. */
function circle({ latitude, longitude, radiusMiles }: Pick<Props, "latitude" | "longitude" | "radiusMiles">) {
  const dLat = (radiusMiles * METERS_PER_MILE) / METERS_PER_DEGREE;
  const dLon = dLat / Math.cos((latitude * Math.PI) / 180);
  return Array.from({ length: 65 }, (_, i): [number, number] => {
    const angle = (i / 64) * 2 * Math.PI;
    return [
      longitude + dLon * Math.cos(angle),
      latitude + dLat * Math.sin(angle),
    ];
  });
}

/** Built from text nodes, so nothing in the source data can run as HTML. */
export function squareContent(square: Square) {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = `${square.requests.toLocaleString("en-US")} street ${square.requests === 1 ? "request" : "requests"} in this square`;
  const list = document.createElement("ul");
  const topics = Object.entries(square.by_topic) as [Topic, number][];
  for (const [topic, requests] of topics.sort((a, b) => b[1] - a[1])) {
    const item = document.createElement("li");
    item.textContent = `${TOPICS[topic]}: ${requests}`;
    list.append(item);
  }
  root.append(title, list);
  return root;
}

function callContent({ calls }: CallSquare) {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  const range = CALL_RANGES.find((r) => r.atLeast === calls?.at_least);
  title.textContent = range
    ? `${range.label} fire and medical calls in this square`
    : "Calls not shown for this square";
  root.append(title);
  return root;
}

function permitContent(permits: Permit[]) {
  const root = document.createElement("div");
  for (const permit of permits) {
    const title = document.createElement("strong");
    title.textContent = permit.address ?? "No address given";
    const text = document.createElement("p");
    text.textContent = `${KINDS[permit.kind].label}, issued ${formatDay(permit.issued_on)}.`;
    root.append(title, text);
  }
  return root;
}

function stopContent(stops: Stop[]) {
  const root = document.createElement("div");
  for (const stop of stops) {
    const title = document.createElement("strong");
    title.textContent = stop.name;
    const text = document.createElement("p");
    text.textContent = `Transit stop. Routes: ${stop.routes.join(", ")}.`;
    root.append(title, text);
  }
  return root;
}

function placeContent(places: Attraction[]) {
  const root = document.createElement("div");
  for (const place of places) {
    const title = document.createElement("strong");
    title.textContent = place.name;
    const text = document.createElement("p");
    text.textContent = `${ATTRACTIONS[place.kind].one}.${place.open ? ` Open: ${place.open}.` : ""}`;
    root.append(title, text);
  }
  return root;
}

function parkContent(park: Park) {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = park.name;
  const text = document.createElement("p");
  text.textContent = describePark(park);
  root.append(title, text);
  return root;
}

export default function LayerMap(props: Props) {
  const { latitude, longitude, radiusMiles, permits, squares, calls, stops, routes, stations, parks, places, shown } =
    props;
  // The map's own listeners are added once, and read the latest props here.
  const latest = useRef(props);
  latest.current = props;
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const popup = useRef<maplibregl.Popup | null>(null);
  const most = Math.max(0, ...(squares ?? []).map((square) => square.requests));

  useEffect(() => {
    if (!container.current) return;
    setFailed(false);
    const ring = circle({ latitude, longitude, radiusMiles });
    const bounds = ring.reduce(
      (all, point) => all.extend(point),
      new maplibregl.LngLatBounds(),
    );
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: STYLE_URL,
        bounds,
        fitBoundsOptions: { padding: 16 },
        cooperativeGestures: true,
      });
    } catch {
      // For example, a browser without WebGL.
      setFailed(true);
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    // The map changes size as the page fills in. Keep the whole circle in view
    // unless the visitor has moved the map. A resize alone keeps the center and
    // zoom, so any difference is theirs.
    const view = () => {
      const { lng, lat } = map.getCenter();
      return [lng, lat, map.getZoom()];
    };
    let fitted = view();
    map.on("resize", () => {
      if (view().some((value, i) => Math.abs(value - fitted[i]) > 1e-6)) return;
      map.fitBounds(bounds, { padding: 16, animate: false });
      fitted = view();
    });
    new maplibregl.Marker({ color: INK })
      .setLngLat([longitude, latitude])
      .addTo(map);

    /** Something drawn on top of a square or park opens instead of it. */
    const covered = (point: maplibregl.Point) =>
      map.queryRenderedFeatures(point, { layers: ["permits", "stops", "stations", "places"] })
        .length > 0 || routesAt(map, point, latest.current.routes ?? []).length > 0;
    /** Darken these routes for as long as the popup about them is open. */
    const pick = (names: string[]) => {
      const about = popup.current;
      pickRoutes(map, names);
      about?.on("close", () => {
        if (popup.current === about) pickRoutes(map, []);
      });
    };

    // Once the map has loaded, a missing background tile is only a gap in it.
    let loaded = false;
    const fail = () => {
      if (!loaded) setFailed(true);
    };
    const timer = setTimeout(fail, LOAD_TIMEOUT_MS);
    map.on("error", fail);
    map.on("load", () => {
      loaded = true;
      setFailed(false);
      // Under everything else.
      map.addSource("parks", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: (parks ?? []).map((park, index) => ({
            type: "Feature",
            properties: { index },
            geometry: park.outline,
          })),
        },
      });
      map.addLayer({
        id: "parks",
        type: "fill",
        source: "parks",
        paint: { "fill-color": PARK_COLOR, "fill-opacity": 0.22 },
      });
      map.addLayer({
        id: "parks-edge",
        type: "line",
        source: "parks",
        paint: { "line-color": PARK_COLOR, "line-width": 1.5 },
      });
      map.addSource("squares", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: (squares ?? []).map((square, index) => ({
            type: "Feature",
            properties: { index, share: square.requests / most },
            geometry: {
              type: "Polygon",
              coordinates: outline(square),
            },
          })),
        },
      });
      map.addLayer({
        id: "squares",
        type: "fill",
        source: "squares",
        paint: {
          "fill-color": SQUARE_COLOR,
          "fill-opacity": [
            "interpolate",
            ["linear"],
            ["get", "share"],
            0,
            0.12,
            1,
            0.75,
          ],
        },
      });
      map.addImage("stripes", stripes());
      map.addSource("calls", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: (calls?.squares ?? []).map((square, index) => ({
            type: "Feature",
            properties: { index, atLeast: square.calls?.at_least ?? 0 },
            geometry: { type: "Polygon", coordinates: outline(square) },
          })),
        },
      });
      map.addLayer({
        id: "calls",
        type: "fill",
        source: "calls",
        paint: {
          "fill-color": CALL_COLOR,
          "fill-opacity": [
            "match",
            ["get", "atLeast"],
            ...CALL_RANGES.flatMap((r) => [r.atLeast, r.opacity]),
            0,
          ] as unknown as maplibregl.ExpressionSpecification,
        },
      });
      map.addLayer({
        id: "calls-blank",
        type: "fill",
        source: "calls",
        filter: ["==", ["get", "atLeast"], 0],
        paint: { "fill-pattern": "stripes" },
      });
      map.addLayer({
        id: "calls-edge",
        type: "line",
        source: "calls",
        paint: { "line-color": CALL_COLOR, "line-opacity": 0.35 },
      });
      map.addSource("area", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: [ring] },
        },
      });
      map.addLayer({
        id: "area",
        type: "line",
        source: "area",
        paint: { "line-color": INK, "line-dasharray": [3, 2] },
      });
      addRoutes(map, { wholeCity: false });
      // Under the permits, and hollow, so that the two are easy to tell apart.
      map.addSource("stops", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: (stops ?? []).map((stop, index) => ({
            type: "Feature",
            properties: { index },
            geometry: {
              type: "Point",
              coordinates: [stop.longitude, stop.latitude],
            },
          })),
        },
      });
      map.addLayer({
        id: "stops",
        type: "circle",
        source: "stops",
        paint: {
          "circle-radius": 5,
          "circle-color": "#ffffff",
          "circle-stroke-color": INK,
          "circle-stroke-width": 2,
        },
      });
      map.on("click", "stops", (event) => {
        // A permit or place drawn over the stop answers the click instead.
        const above = { layers: ["permits", "places"] };
        if (map.queryRenderedFeatures(event.point, above).length) return;
        const found = (event.features ?? []).map(
          (feature) => stops![feature.properties.index],
        );
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(stopContent(found))
          .addTo(map);
        pick(found.flatMap(({ routes }) => routes));
      });
      addStations(map);
      map.on("click", "stations", (event) => {
        // A permit, stop or place beside it can cover it.
        const above = { layers: ["permits", "stops", "places"] };
        if (map.queryRenderedFeatures(event.point, above).length) return;
        const index = event.features![0].properties.index;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(stationContent(latest.current.stations!.stations[index], latest.current.stations!.source))
          .addTo(map);
      });
      // Not for one layer, because a thin line is hard to hit exactly.
      map.on("click", (event) => {
        const above = { layers: ["permits", "stops", "stations", "places"] };
        if (map.queryRenderedFeatures(event.point, above).length) return;
        const found = routesAt(map, event.point, latest.current.routes ?? []);
        if (!found.length) return;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(routesContent(found))
          .addTo(map);
        pick(found.map(({ name }) => name));
      });
      map.addSource("permits", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: (permits ?? []).map((permit, index) => ({
            type: "Feature",
            properties: { index, kind: permit.kind },
            geometry: {
              type: "Point",
              coordinates: [permit.longitude, permit.latitude],
            },
          })),
        },
      });
      const kinds = Object.keys(KINDS) as Kind[];
      map.addLayer({
        id: "permits",
        type: "circle",
        source: "permits",
        paint: {
          "circle-radius": 7,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
          "circle-color": [
            "match",
            ["get", "kind"],
            ...kinds.flatMap((kind) => [kind, KINDS[kind].color]),
            KINDS.other.color,
          ] as unknown as maplibregl.ExpressionSpecification,
        },
      });
      map.on("click", "permits", (event) => {
        // A place drawn over the permit answers the click instead.
        if (map.queryRenderedFeatures(event.point, { layers: ["places"] }).length)
          return;
        // Several permits often share one point.
        const found = (event.features ?? []).map(
          (feature) => permits![feature.properties.index],
        );
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(permitContent(found))
          .addTo(map);
      });
      map.addImage("diamond", diamond(), { pixelRatio: 2 });
      map.addSource("places", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: (places ?? []).map((place, index) => ({
            type: "Feature",
            properties: { index },
            geometry: {
              type: "Point",
              coordinates: [place.longitude, place.latitude],
            },
          })),
        },
      });
      map.addLayer({
        id: "places",
        type: "symbol",
        source: "places",
        // Never dropped to make room for a label or another place.
        layout: { "icon-image": "diamond", "icon-allow-overlap": true },
      });
      map.on("click", "places", (event) => {
        // Some places share a building.
        const found = (event.features ?? []).map(
          (feature) => places![feature.properties.index],
        );
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(placeContent(found))
          .addTo(map);
      });
      map.on("click", "squares", (event) => {
        if (covered(event.point)) return;
        const index = event.features![0].properties.index;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(squareContent(squares![index]))
          .addTo(map);
      });
      map.on("click", "calls", (event) => {
        if (covered(event.point)) return;
        const index = event.features![0].properties.index;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(callContent(calls!.squares[index]))
          .addTo(map);
      });
      map.on("click", "parks", (event) => {
        // Anything drawn on top of the park opens instead.
        const squares = { layers: ["squares", "calls"] };
        if (covered(event.point)) return;
        if (map.queryRenderedFeatures(event.point, squares).length) return;
        const index = event.features![0].properties.index;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(parkContent(parks![index]))
          .addTo(map);
      });
      for (const layer of Object.keys(LAYERS)) {
        map.on("mouseenter", layer, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layer, () => {
          map.getCanvas().style.cursor = "";
        });
      }
      setReady(map);
    });
    return () => {
      clearTimeout(timer);
      setReady(null);
      map.remove();
    };
  }, [latitude, longitude, radiusMiles, permits, squares, calls, stops, parks, places, most]);

  useEffect(() => {
    if (ready) setRoutes(ready, routes ?? []);
  }, [ready, routes]);

  useEffect(() => {
    if (ready) setStations(ready, stations?.stations ?? []);
  }, [ready, stations]);

  useEffect(() => {
    // It may describe a layer that is now hidden.
    popup.current?.remove();
    if (!ready) return;
    const more: Partial<Record<Layer, string[]>> = {
      calls: ["calls", "calls-blank", "calls-edge"],
      routes: ROUTE_LAYERS,
      stations: STATION_LAYERS,
      parks: ["parks", "parks-edge"],
    };
    for (const layer of Object.keys(LAYERS) as Layer[])
      show(ready, more[layer] ?? [layer], shown[layer]);
  }, [ready, shown]);

  return (
    <>
      <fieldset>
        <legend>On the map</legend>
        {(Object.keys(LAYERS) as Layer[])
          .filter((layer) => props[layer])
          .map((layer) => (
            <label key={layer}>
              <input
                type="checkbox"
                checked={shown[layer]}
                onChange={() => props.onShownChange(toggle(shown, layer))}
              />
              {LAYERS[layer]}
            </label>
          ))}
      </fieldset>
      <div className="map-frame">
        <div
          ref={container}
          className="map"
          role="region"
          aria-label="Map of permits, street requests, fire and medical calls, fire stations, transit routes and stops, parks and places to visit. The cards below list the same permits, routes, stops, parks and places and give the request and call totals."
        />
        {failed && (
          <p className="map-failed" role="status">
            The map could not be loaded. The figures are below.
          </p>
        )}
      </div>
      {most > 0 && shown.squares && !failed && (
        <p className="hint">
          <span
            className="swatch"
            style={{ background: SQUARE_COLOR }}
            aria-hidden="true"
          />
          Each square is about one block. Darker squares have more street
          requests, up to {most.toLocaleString("en-US")}. Select one for its
          total. Only requests inside the dashed circle count.
        </p>
      )}
      {routes && shown.routes && !failed && (
        <p className="hint">
          Lines are the routes you can board within the dashed circle. Thicker ones
          are rail or frequent nearby. Select a line or a stop to follow its routes.
        </p>
      )}
      {(parks?.length ?? 0) > 0 && shown.parks && !failed && (
        <p className="hint">
          <span
            className="swatch"
            style={{
              borderColor: PARK_COLOR,
              background: `color-mix(in srgb, ${PARK_COLOR} 22%, white)`,
            }}
            aria-hidden="true"
          />
          Parks and green spaces with any part inside the dashed circle. A shore
          park&rsquo;s outline can include water. Select one to see what it has.
          If squares cover it, turn them off first.
        </p>
      )}
      {calls && shown.calls && !failed && (
        <div className="hint">
          <ul className="key" aria-label="Fire and medical calls in each square">
            {CALL_RANGES.map((range) => (
              <li key={range.atLeast}>
                <span
                  className="swatch"
                  style={{
                    borderColor: CALL_COLOR,
                    background: `color-mix(in srgb, ${CALL_COLOR} ${range.opacity * 100}%, white)`,
                  }}
                  aria-hidden="true"
                />
                {range.label}
              </li>
            ))}
            <li>
              <span className="swatch striped" aria-hidden="true" />
              Not shown
            </li>
          </ul>
          Each square is about a quarter mile wide and counts all of its calls,
          including any outside the dashed circle, from{" "}
          {formatMonth(calls.period.first_day)} to{" "}
          {formatMonth(calls.period.last_day)}. The period you choose does not
          change them. Darker often means more people live in or pass through a
          square, not more danger. Squares marked &ldquo;Not shown&rdquo; have few
          calls or addresses, or get a large share of their calls from one place.
        </div>
      )}
    </>
  );
}
