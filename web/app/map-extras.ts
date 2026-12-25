import type * as GeoJSON from "geojson";
import type * as maplibregl from "maplibre-gl";
import { type FireStation, formatTime, type RouteLine, type Source, type Transit } from "./api";

/**
 * Transit routes and fire stations, drawn quietly under what each map is about.
 * Both maps share them.
 */

const BUS = "#9db4c4";
const FREQUENT_BUS = "#5d86a3";
const RAIL = "#0b5a7a";
const PICKED = "#12303a";
/** Not a red, which stands for more calls on the map of neighborhoods. */
const STATION_COLOR = "#12303a";
/** Bus routes that are not frequent would crowd a map of the whole city. */
const ALL_ROUTES_FROM_ZOOM = 12;
const NAMES_FROM_ZOOM = 12.5;
/** How close to a line a pointer has to be, in pixels. */
const REACH = 4;

/** The background's own font, which the map needs to write names. */
export const LABEL_FONT = ["Noto Sans Bold"];

const RAIL_MODES = ["light rail", "train", "streetcar", "monorail"];
const isRail = ["in", ["get", "mode"], ["literal", RAIL_MODES]];
const isFerry = ["==", ["get", "mode"], "ferry"];

const routeKey = ({ name, agency }: { name: string; agency: string }) =>
  JSON.stringify([name, agency]);

/**
 * The lines of the routes near an address. Whether each is frequent is about
 * the stops nearby, as in the transit card, and not the whole route.
 */
export function linesNear(lines: RouteLine[], nearby: Transit["routes"]) {
  const frequent = new Map(nearby.map((route) => [routeKey(route), route.frequent]));
  return lines.flatMap((line) => {
    const found = frequent.get(routeKey(line));
    return found === undefined ? [] : [{ ...line, frequent: found }];
  });
}

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export const ROUTE_LAYERS = [
  "routes",
  "routes-ferry",
  "routes-picked",
  "routes-names",
];
export const STATION_LAYERS = ["stations"];

const expression = (value: unknown) =>
  value as maplibregl.ExpressionSpecification;

/** Added empty, because the lines can arrive after the map is drawn. */
export function addRoutes(
  map: maplibregl.Map,
  /** On a map of the whole city, less frequent buses wait until it is zoomed in. */
  { wholeCity }: { wholeCity: boolean },
) {
  map.addSource("routes", { type: "geojson", data: EMPTY });
  const base = expression([
    "case",
    isRail,
    3,
    ["get", "frequent"],
    2,
    1.2,
  ]);
  const width = expression([
    "interpolate",
    ["linear"],
    ["zoom"],
    10,
    ["*", base, 0.6],
    14,
    base,
    17,
    ["*", base, 1.6],
  ]);
  const color = expression([
    "case",
    isRail,
    RAIL,
    ["get", "frequent"],
    FREQUENT_BUS,
    BUS,
  ]);
  const shown = wholeCity
    ? ["any", isRail, ["get", "frequent"], [">=", ["zoom"], ALL_ROUTES_FROM_ZOOM]]
    : true;
  // Neighborhoods with many trips are dark, and would swallow the lines.
  if (wholeCity)
    map.addLayer({
      id: "routes-edge",
      type: "line",
      source: "routes",
      filter: expression(["all", ["!", isFerry], shown]),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#ffffff",
        "line-opacity": 0.6,
        "line-width": 1,
        "line-gap-width": width,
      },
    });
  map.addLayer({
    id: "routes",
    type: "line",
    source: "routes",
    filter: expression(["all", ["!", isFerry], shown]),
    layout: {
      "line-cap": "round",
      "line-join": "round",
      // Rail over frequent buses over the rest.
      "line-sort-key": expression(["case", isRail, 2, ["get", "frequent"], 1, 0]),
    },
    paint: { "line-color": color, "line-width": width },
  });
  map.addLayer({
    id: "routes-ferry",
    type: "line",
    source: "routes",
    filter: expression(isFerry),
    paint: { "line-color": FREQUENT_BUS, "line-width": 1.5, "line-dasharray": [3, 3] },
  });
  map.addLayer({
    id: "routes-picked",
    type: "line",
    source: "routes",
    filter: ["literal", false],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": PICKED, "line-width": 3 },
  });
  if (map.getStyle().glyphs)
    map.addLayer({
      id: "routes-names",
      type: "symbol",
      source: "routes",
      minzoom: NAMES_FROM_ZOOM,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 220,
        "symbol-sort-key": expression(["case", isRail, 0, ["get", "frequent"], 1, 2]),
        "text-field": ["get", "name"],
        "text-font": LABEL_FONT,
        "text-size": 11,
        "text-rotation-alignment": "viewport",
      },
      paint: {
        "text-color": RAIL,
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.8,
      },
    });
}

const setData = (map: maplibregl.Map, id: string, features: GeoJSON.Feature[]) =>
  map
    .getSource<maplibregl.GeoJSONSource>(id)!
    .setData({ type: "FeatureCollection", features });

export function setRoutes(map: maplibregl.Map, routes: RouteLine[]) {
  setData(
    map,
    "routes",
    routes.map(({ name, mode, frequent, line }, index) => ({
      type: "Feature",
      properties: { index, name, mode, frequent },
      geometry: line,
    })),
  );
}

/** Which routes run by this spot on the screen, without repeats. */
export function routesAt(
  map: maplibregl.Map,
  { x, y }: maplibregl.Point,
  routes: RouteLine[],
): RouteLine[] {
  if (!map.getLayer("routes")) return [];
  const found = map.queryRenderedFeatures(
    [
      [x - REACH, y - REACH],
      [x + REACH, y + REACH],
    ],
    { layers: ["routes", "routes-ferry"] },
  );
  const indexes = new Set(found.map(({ properties }) => properties.index as number));
  return [...indexes].sort((a, b) => a - b).flatMap((index) => routes[index] ?? []);
}

/** Draw some routes darker, along their whole length. */
export function pickRoutes(map: maplibregl.Map, names: string[]) {
  if (map.getLayer("routes-picked"))
    map.setFilter("routes-picked", ["in", ["get", "name"], ["literal", names]]);
}

const byNumber = new Intl.Collator("en-US", { numeric: true });

/** Route names in the order people look for them: 2 before 10. */
export const namesOf = (routes: { name: string }[]) =>
  [...new Set(routes.map(({ name }) => name))].sort(byNumber.compare);

export function routesContent(routes: RouteLine[]) {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = routes.length === 1 ? "Transit route here" : "Transit routes here";
  root.append(title);
  for (const [label, members] of [
    ["Frequent near this address", routes.filter(({ frequent }) => frequent)],
    ["Less often", routes.filter(({ frequent }) => !frequent)],
  ] as const) {
    if (!members.length) continue;
    const text = document.createElement("p");
    text.textContent = `${label}: ${namesOf(members).join(", ")}.`;
    root.append(text);
  }
  return root;
}

/** A small house with a flame in it, so it does not look like a fire. */
function stationIcon() {
  const scale = 2;
  const size = 20 * scale;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const draw = canvas.getContext("2d")!;
  draw.scale(scale, scale);
  const house = new Path2D("M10 1.5 18.5 8V18.500H1.500V8Z");
  draw.lineJoin = "round";
  draw.strokeStyle = "#ffffff";
  draw.lineWidth = 2.5;
  draw.stroke(house);
  draw.fillStyle = STATION_COLOR;
  draw.fill(house);
  draw.fillStyle = "#ffffff";
  draw.fill(
    new Path2D(
      "M10.3 5.500C10.8 8.2 14 9.3 14 12.600A4 4 0 0 1 6 12.600C6 11.2 6.7 10.2 7.5 9.5 7.7 10.5 8.1 11 8.8 11.3 8.5 9 9.1 7 10.3 5.500Z",
    ),
  );
  return { image: draw.getImageData(0, 0, size, size), scale };
}

export function addStations(map: maplibregl.Map) {
  const { image, scale } = stationIcon();
  map.addImage("station", image, { pixelRatio: scale });
  map.addSource("stations", { type: "geojson", data: EMPTY });
  map.addLayer({
    id: "stations",
    type: "symbol",
    source: "stations",
    layout: {
      "icon-image": "station",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.55, 14, 0.9],
      ...(map.getStyle().glyphs && {
        "text-field": ["get", "text"],
        "text-font": LABEL_FONT,
        "text-size": 12.5,
        "text-anchor": "left",
        "text-offset": [1, 0],
        "text-optional": true,
      }),
    },
    paint: {
      "text-color": STATION_COLOR,
      "text-halo-color": "#ffffff",
      "text-halo-width": 1.6,
    },
  });
}

export function setStations(
  map: maplibregl.Map,
  stations: FireStation[],
  /** Written beside each one. Too much for a map of the whole city. */
  named = false,
) {
  setData(
    map,
    "stations",
    stations.map(({ number, latitude, longitude }, index) => ({
      type: "Feature",
      properties: { index, text: named ? `Fire Station ${number}` : "" },
      geometry: { type: "Point", coordinates: [longitude, latitude] },
    })),
  );
}

export function stationAt(
  map: maplibregl.Map,
  point: maplibregl.Point,
  stations: FireStation[],
): FireStation | undefined {
  if (!map.getLayer("stations")) return undefined;
  const [found] = map.queryRenderedFeatures(point, { layers: ["stations"] });
  return found && stations[found.properties.index];
}

/** The list is old, so the popup says when the city last edited it. */
export function stationContent({ number, address }: FireStation, source: Source) {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = `Fire Station ${number}`;
  root.append(title);
  if (address) {
    const text = document.createElement("p");
    text.textContent = address;
    root.append(text);
  }
  if (source.source_updated_at) {
    const age = document.createElement("p");
    age.textContent = `City list last updated ${formatTime(source.source_updated_at)}.`;
    root.append(age);
  }
  return root;
}

export function show(map: maplibregl.Map, layers: string[], visible: boolean) {
  for (const id of layers)
    if (map.getLayer(id))
      map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
}
