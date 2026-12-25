"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Attraction,
  BUSINESSES,
  type CallSquare,
  type FireCalls,
  type FireStations,
  formatMonth,
  type Park,
  type Permit,
  type RouteLine,
  type Square,
  type StreetConditions,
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
import { Loading } from "./ferry";
import {
  diamond,
  namesContent,
  PARK_COLOR,
  PARK_EDGE,
  PARK_FILL,
  parkContent,
  PERMIT_PAINT,
  permitContent,
  placeContent,
} from "./real-things";
import {
  BUSINESS_KINDS,
  setShops,
  SHOP_COLORS,
  shopContent,
  shopsAt,
  WHOLE_TILES,
} from "./shop-dots";
import { addDots, AROUND, dotAt, dotsFor, QUIET_INK, quietable, setDots } from "./quiet-map";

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
  streets: Pick<StreetConditions, "period" | "squares"> | null;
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

/** One is shown at a time, so the map stays easy to read. */
const CHOICES = {
  shops: "Shops",
  parks: "Parks",
  transit: "Transit",
  places: "Places",
  fire: "Fire and medical",
  streets: "Street requests",
  permits: "Permits",
};
export type Shown = keyof typeof CHOICES;

const LAYERS: Record<Shown, string[]> = {
  // Added when chosen.
  shops: [],
  streets: ["dots"],
  fire: ["calls-land", "calls", "calls-blank", "calls-edge", ...STATION_LAYERS],
  transit: [...ROUTE_LAYERS, "stops"],
  parks: ["parks", "parks-edge"],
  places: ["places"],
  permits: ["permits"],
};
/** What the pointer shows can be selected. */
const SELECTABLE = ["shops", "dots", "calls", "stations", "routes", "stops", "parks", "places", "permits"];

// The map cannot read the page's color variables. This one is --ink.
export const INK = "#12303a";
/** A quiet plum. Blue would make the water look like one of the ranges. */
const CALL_COLOR = "#84475f";
/** The street map's own land color. */
const LAND = "#f2f3f0";
/** How dark each range is, by its lowest count. Pale, so streets still show. */
const CALL_RANGES = [
  { atLeast: 20, label: "20 to 49", opacity: 0.11 },
  { atLeast: 50, label: "50 to 99", opacity: 0.19 },
  { atLeast: 100, label: "100 to 199", opacity: 0.27 },
  { atLeast: 200, label: "200 to 499", opacity: 0.35 },
  { atLeast: 500, label: "500 or more", opacity: 0.43 },
];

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
export function stripes({ apart = 8, alpha = 110 } = {}) {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if ((x + y) % apart === 0) data.set([82, 96, 109, alpha], (y * size + x) * 4);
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
  title.textContent = `${square.requests.toLocaleString("en-US")} street ${square.requests === 1 ? "request" : "requests"} around this block`;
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

/** What a layer has at this spot, by name. */
function named(
  map: maplibregl.Map,
  point: maplibregl.Point,
  layer: string,
  all: { name: string }[] | null,
): string[] {
  if (!map.getLayer(layer)) return [];
  const found = map.queryRenderedFeatures(point, { layers: [layer] });
  const indexes = new Set(found.map(({ properties }) => properties.index as number));
  return [...indexes].flatMap((index) => all?.[index]?.name ?? []);
}

export default function LayerMap(props: Props) {
  const { latitude, longitude, radiusMiles, permits, streets, calls, stops, routes, stations, parks, places } =
    props;
  const container = useRef<HTMLDivElement>(null);
  const choices = useRef<HTMLFieldSetElement>(null);
  const [ready, setReady] = useState<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const popup = useRef<maplibregl.Popup | null>(null);
  const days = streets
    ? Math.round(
        (Date.parse(streets.period.last_day) - Date.parse(streets.period.first_day)) /
          86_400_000,
      ) + 1
    : 0;
  const dots = useMemo(
    () =>
      dotsFor(
        (streets?.squares ?? []).map((square) => ({ square, count: square.requests })),
        days,
      ),
    [streets, days],
  );
  const has: Record<Shown, boolean> = {
    // They come with the background.
    shops: true,
    streets: !!streets,
    fire: !!(calls || stations),
    transit: !!(stops || routes),
    parks: !!parks,
    places: !!places,
    permits: !!permits,
  };
  const topics = (Object.keys(CHOICES) as Shown[]).filter((topic) => has[topic]);
  // What was chosen can be missing after the period or the address changes.
  // Shops come from the background, so they say nothing about what is missing.
  const topic = has[props.shown]
    ? props.shown
    : (topics.find((one) => one !== "shops") ?? "shops");
  // The map's own listeners are added once, and read the latest of these here.
  const latest = useRef({ routes, stations, dots });
  latest.current = { routes, stations, dots };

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
        ...WHOLE_TILES,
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
    new maplibregl.Marker({ color: INK, scale: 0.8 })
      .setLngLat([longitude, latitude])
      .addTo(map);

    /** A station on top of a square opens instead of it. */
    const covered = (point: maplibregl.Point) =>
      map.queryRenderedFeatures(point, { layers: ["stations"] }).length > 0;
    /** Darken these routes for as long as the popup about them is open. */
    const pick = (names: string[]) => {
      const about = popup.current;
      pickRoutes(map, names);
      about?.on("close", () => {
        if (popup.current === about) pickRoutes(map, []);
      });
    };

    // A name for whatever is under the pointer. Touch screens select it instead.
    const tip = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      className: "tip",
      offset: 12,
    });
    map.on("mousemove", (event) => {
      const names = matchMedia("(hover: hover)").matches && !popup.current?.isOpen()
        ? [
            ...shopsAt(map, event.point).map(({ name }) => name),
            ...named(map, event.point, "places", places),
            ...named(map, event.point, "parks", parks),
          ]
        : [];
      if (names.length) tip.setLngLat(event.lngLat).setDOMContent(namesContent(names)).addTo(map);
      else tip.remove();
    });
    map.on("mouseout", () => tip.remove());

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
      quietable(map)(true);
      // Fades what is outside the circle, under everything else.
      const far = [
        [longitude - 1, latitude - 1],
        [longitude + 1, latitude - 1],
        [longitude + 1, latitude + 1],
        [longitude - 1, latitude + 1],
        [longitude - 1, latitude - 1],
      ];
      map.addSource("around", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: [far, ring.toReversed()] },
        },
      });
      map.addLayer({
        id: "around",
        type: "fill",
        source: "around",
        paint: { "fill-color": AROUND, "fill-opacity": 0.7 },
      });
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
        paint: PARK_FILL,
      });
      map.addLayer({
        id: "parks-edge",
        type: "line",
        source: "parks",
        paint: PARK_EDGE,
      });
      // Fainter than on the map of Seattle, because they often cover half of this one.
      map.addImage("stripes", stripes({ apart: 16, alpha: 70 }));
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
      // Covers the water, which would tint a square like the next range up.
      // Under the streets, so they still show.
      map.addLayer(
        {
          id: "calls-land",
          type: "fill",
          source: "calls",
          filter: [">", ["get", "atLeast"], 0],
          paint: { "fill-color": LAND, "fill-antialias": false },
        },
        map.getStyle().layers.find(
          (layer) =>
            "source-layer" in layer && layer["source-layer"] === "transportation",
        )?.id ?? "around",
      );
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
        paint: { "line-color": "#ffffff", "line-opacity": 0.6 },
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
        paint: { "line-color": QUIET_INK, "line-width": 1.5 },
      });
      addRoutes(map, { wholeCity: false });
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
          "circle-radius": 4,
          "circle-color": "#ffffff",
          "circle-stroke-color": INK,
          "circle-stroke-width": 1.5,
        },
      });
      map.on("click", "stops", (event) => {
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
        const index = event.features![0].properties.index;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(stationContent(latest.current.stations!.stations[index], latest.current.stations!.source))
          .addTo(map);
      });
      // Not for one layer, because a thin line is hard to hit exactly.
      map.on("click", (event) => {
        const above = { layers: ["stops"] };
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
      map.addLayer({
        id: "permits",
        type: "circle",
        source: "permits",
        paint: PERMIT_PAINT,
      });
      map.on("click", "permits", (event) => {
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
      map.on("click", "calls", (event) => {
        if (covered(event.point)) return;
        const index = event.features![0].properties.index;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(callContent(calls!.squares[index]))
          .addTo(map);
      });
      map.on("click", "parks", (event) => {
        const index = event.features![0].properties.index;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(parkContent(parks![index]))
          .addTo(map);
      });
      map.on("click", "shops", (event) => {
        const found = shopsAt(map, event.point);
        if (!found.length) return;
        tip.remove();
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(shopContent(found))
          .addTo(map);
      });
      addDots(map);
      map.on("click", (event) => {
        const dot = dotAt(map, event.point, latest.current.dots);
        if (!dot) return;
        popup.current = new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(squareContent(dot.square))
          .addTo(map);
      });
      for (const layer of SELECTABLE) {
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
  }, [latitude, longitude, radiusMiles, permits, calls, stops, parks, places]);

  useEffect(() => {
    popup.current?.remove();
    if (ready) setDots(ready, dots);
  }, [ready, dots]);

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
    for (const [one, layers] of Object.entries(LAYERS))
      show(ready, layers, one === topic);
    const area = {
      type: "Polygon" as const,
      coordinates: [circle({ latitude, longitude, radiusMiles })],
    };
    setShops(ready, topic === "shops" ? area : null);
  }, [ready, topic, latitude, longitude, radiusMiles]);

  // On a phone the topics are one row to swipe, and the chosen one can be past
  // its end. Only the row moves, never the page.
  useEffect(() => {
    const row = choices.current!;
    const chosen = row.querySelector("label:has(:checked)");
    if (!chosen) return;
    const [all, one] = [row.getBoundingClientRect(), chosen.getBoundingClientRect()];
    row.scrollLeft += one.left + one.width / 2 - (all.left + all.width / 2);
  }, [topic]);

  return (
    <>
      <fieldset className="pills" ref={choices}>
        <legend>On the map</legend>
        {topics.map((one) => (
          <label key={one}>
            <input
              type="radio"
              name="on-the-map"
              checked={one === topic}
              onChange={() => props.onShownChange(one)}
            />
            {CHOICES[one]}
          </label>
        ))}
      </fieldset>
      <div className="map-frame">
        <div
          ref={container}
          className="map"
          role="region"
          aria-label="Map of permits, street requests, fire and medical calls, fire stations, transit routes and stops, shops, parks and places to visit. The cards below list the same permits, routes, stops, parks and places and give the request, call and shop totals."
        />
        {!ready && !failed && (
          <div className="map-wait" aria-hidden="true">
            <Loading />
          </div>
        )}
        {failed && (
          <p className="map-failed" role="status">
            The map could not be loaded. The figures are below.
          </p>
        )}
      </div>
      {topic === "shops" && !failed && (
        <div className="hint">
          <ul className="key">
            {BUSINESS_KINDS.map((kind) => (
              <li key={kind}>
                <span
                  className="swatch disc"
                  style={{ borderColor: SHOP_COLORS[kind], background: SHOP_COLORS[kind] }}
                  aria-hidden="true"
                />
                {BUSINESSES[kind]}
              </li>
            ))}
          </ul>
          The dots come from OpenStreetMap, so they can differ from the count
          below. Select one for a link.
        </div>
      )}
      {topic === "streets" && !failed && (
        <p className="hint">
          {dots.length
            ? "Dots mark the blocks with the most street requests, ten at most. A bigger dot means more. Select one for its count. Only requests inside the circle count."
            : "No block stands out for street requests in this period."}
        </p>
      )}
      {topic === "transit" && routes && !failed && (
        <p className="hint">
          Lines are the routes you can board within the circle. Thicker ones
          are rail or frequent nearby. Select a line or a stop to follow its routes.
        </p>
      )}
      {topic === "parks" && (parks?.length ?? 0) > 0 && !failed && (
        <p className="hint">
          <span
            className="swatch"
            style={{
              borderColor: PARK_COLOR,
              background: `color-mix(in srgb, ${PARK_COLOR} 22%, white)`,
            }}
            aria-hidden="true"
          />
          Parks and green spaces with any part inside the circle. A shore
          park&rsquo;s outline can include water. Select one to see what it has.
        </p>
      )}
      {topic === "fire" && stations && !failed && (
        <p className="hint">Small houses mark fire stations.</p>
      )}
      {topic === "fire" && calls && !failed && (
        <div className="hint">
          <ul className="key" aria-label="Fire and medical calls in each square">
            {CALL_RANGES.map((range) => (
              <li key={range.atLeast}>
                <span
                  className="swatch"
                  style={{
                    borderColor: CALL_COLOR,
                    background: `color-mix(in srgb, ${CALL_COLOR} ${range.opacity * 100}%, ${LAND})`,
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
          including any outside the circle, from{" "}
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
