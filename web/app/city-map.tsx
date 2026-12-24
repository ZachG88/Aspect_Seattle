"use client";

import type * as GeoJSON from "geojson";
import * as maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { FireStation, Neighborhood, RouteLine } from "./api";
import { byDistrict, type Shade } from "./city-figures";
import {
  INK,
  LOAD_TIMEOUT_MS,
  squareContent,
  STYLE_URL,
  stripes,
} from "./layer-map";
import {
  addRoutes,
  addStations,
  LABEL_FONT,
  namesOf,
  routesAt,
  setRoutes,
  setStations,
  stationAt,
} from "./map-extras";
import {
  addDots,
  AROUND,
  type Dot,
  dotAt,
  EDGE,
  FAINT,
  pale,
  QUIET_INK,
  quietable,
  setDots,
} from "./quiet-map";

const NEUTRAL = "#e6e4dc";
/** Grayer than the palest "fewer" blue, so a neighborhood never looks like a lake. */
const WATER = "#c9d5d8";
/** Larger areas are named when zoomed out, and neighborhoods soon after. */
const NAMES_FROM_ZOOM = 10.9;
const AREA_INK = "#44545c";

type Props = {
  neighborhoods: Neighborhood[];
  shades: Record<string, Shade>;
  selected: string | null;
  /** Pointed at in the list, so the map can show where it is. */
  hot: string | null;
  /** The busiest blocks of the open neighborhood. Null while it is tinted instead. */
  dots: Dot[] | null;
  /** Null while they are not part of what is shown. */
  routes: RouteLine[] | null;
  stations: FireStation[] | null;
  onSelect: (name: string) => void;
};

const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features,
});

const point = (
  text: string,
  { latitude, longitude }: Neighborhood["label"],
): GeoJSON.Feature => ({
  type: "Feature",
  properties: { text },
  geometry: { type: "Point", coordinates: [longitude, latitude] },
});

function boundsOf(neighborhoods: Neighborhood[]) {
  const bounds = new maplibregl.LngLatBounds();
  for (const { outline } of neighborhoods)
    for (const polygon of outline.coordinates)
      for (const [longitude, latitude] of polygon[0])
        bounds.extend([longitude, latitude]);
  return bounds;
}

/** One name for each larger area, in the middle of its neighborhoods. */
function districtLabels(neighborhoods: Neighborhood[]) {
  return byDistrict(neighborhoods).map(([name, members]) => {
    const size = members.reduce((sum, n) => sum + n.square_miles, 0);
    const middle = (side: "latitude" | "longitude") =>
      members.reduce((sum, n) => sum + n.label[side] * n.square_miles, 0) / size;
    return point(name, {
      latitude: middle("latitude"),
      longitude: middle("longitude"),
    });
  });
}

/** Leaves room for the controls laid over the map. */
function room(map: maplibregl.Map) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  return width < 600 || height < 400
    ? { top: 68, bottom: 150, left: 16, right: 16 }
    : { top: 72, bottom: 32, left: width > 800 ? 200 : 32, right: 32 };
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function CityMap(props: Props) {
  const { neighborhoods, shades, selected, hot, dots, routes, stations } = props;
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  // The map's own listeners are added once, and read the latest props here.
  const latest = useRef(props);
  latest.current = props;
  const popup = useRef<maplibregl.Popup | null>(null);
  /** Switches the map between the whole city and one neighborhood. */
  const quiet = useRef<(quiet: boolean) => void>(() => {});

  useEffect(() => {
    if (!container.current) return;
    setFailed(false);
    const { selected } = latest.current;
    const start = neighborhoods.filter((n) => n.name === selected);
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: STYLE_URL,
        minZoom: 8,
        // Always open: folding it away would hide the credits.
        attributionControl: { compact: false },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch {
      // For example, a browser without WebGL.
      setFailed(true);
      return;
    }
    map.touchZoomRotate.disableRotation();
    map.fitBounds(boundsOf(start.length ? start : neighborhoods), {
      padding: room(map),
      animate: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));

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
      quiet.current = addLayers(map, neighborhoods);
      setReady(map);
    });

    const tip = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      className: "tip",
      offset: 12,
    });
    const nameAt = (event: maplibregl.MapMouseEvent): string | undefined =>
      map.getLayer("hoods") &&
      map.queryRenderedFeatures(event.point, { layers: ["hoods"] })[0]?.properties
        .name;
    map.on("mousemove", (event) => {
      const name = nameAt(event);
      map.getCanvas().style.cursor = name ? "pointer" : "";
      highlight(map, name ?? null);
      // Touching the map also sends this, with nothing left to point at.
      if (!name || popup.current?.isOpen() || !matchMedia("(hover: hover)").matches) {
        tip.remove();
        return;
      }
      const root = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = name;
      const { district } = neighborhoods.find((one) => one.name === name)!;
      root.append(title, district === name ? "" : ` in ${district}`);
      const figure = document.createElement("div");
      figure.textContent = latest.current.shades[name]?.text ?? "";
      root.append(figure);
      const { routes, stations } = latest.current;
      const station = stationAt(map, event.point, stations ?? []);
      const here = namesOf(routesAt(map, event.point, routes ?? []));
      if (station || here.length) {
        const text = document.createElement("div");
        text.textContent = station
          ? `Fire Station ${station.number}`
          : `Routes here: ${here.join(", ")}`;
        root.append(text);
      }
      tip.setLngLat(event.lngLat).setDOMContent(root).addTo(map);
    });
    map.on("mouseout", () => {
      tip.remove();
      highlight(map, null);
    });
    map.on("click", (event) => {
      const name = nameAt(event);
      const { selected, dots, onSelect } = latest.current;
      // First, because a dot can reach over the neighborhood's edge.
      const dot = dotAt(map, event.point, dots ?? []);
      if (!dot) {
        if (name && name !== selected) onSelect(name);
        return;
      }
      tip.remove();
      popup.current = new maplibregl.Popup({ maxWidth: "280px" })
        .setLngLat(event.lngLat)
        .setDOMContent(squareContent(dot.square))
        .addTo(map);
    });
    return () => {
      clearTimeout(timer);
      setReady(null);
      map.remove();
    };
  }, [neighborhoods]);

  // The rest of the city stands back while a neighborhood is open.
  useEffect(() => {
    if (!ready) return;
    const names = Object.keys(shades);
    const colorOf = (name: string) => {
      const color = shades[name].color ?? "#ffffff";
      if (!selected) return color;
      if (name !== selected) return AROUND;
      return dots ? "#ffffff" : pale(color);
    };
    for (const name of names)
      ready.setFeatureState({ source: "hoods", id: name }, { color: colorOf(name) });
    const blank = names.filter((name) => !shades[name].color);
    ready.setFilter("hoods-blank", [
      "in",
      ["get", "name"],
      [
        "literal",
        selected ? blank.filter((name) => name === selected && !dots) : blank,
      ],
    ]);
  }, [ready, shades, selected, dots]);

  useEffect(() => {
    if (!ready) return;
    const open = selected !== null;
    quiet.current(open);
    ready.setPaintProperty("hoods-edge", "line-color", open ? EDGE : "#ffffff");
    ready.setPaintProperty("hoods-edge", "line-width", open ? 1 : 1.5);
    if (ready.getLayer("names"))
      ready.setPaintProperty(
        "names",
        "text-color",
        open ? ["case", ["==", ["get", "text"], selected], INK, FAINT] : INK,
      );
  }, [ready, selected]);

  useEffect(() => {
    if (!ready) return;
    popup.current?.remove();
    setDots(ready, dots ?? []);
  }, [ready, dots]);

  useEffect(() => {
    if (ready) setRoutes(ready, routes ?? []);
  }, [ready, routes]);

  useEffect(() => {
    if (ready) setStations(ready, stations ?? []);
  }, [ready, stations]);

  useEffect(() => {
    if (ready) highlight(ready, hot);
  }, [ready, hot]);

  // Not on the first load, which already starts in the right place.
  const placed = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!ready) return;
    ready.setFilter("hoods-selected", ["==", ["get", "name"], selected ?? ""]);
    const before = placed.current;
    placed.current = selected;
    if (before === undefined || before === selected) return;
    const target = neighborhoods.filter((n) => n.name === selected);
    // On a phone the panel has just changed height, and the map with it.
    ready.resize();
    ready.fitBounds(boundsOf(target.length ? target : neighborhoods), {
      padding: room(ready),
      animate: !still(),
      maxZoom: 15,
    });
  }, [ready, selected, neighborhoods]);

  return (
    <>
      <div
        ref={container}
        className="map"
        role="region"
        aria-label="Map of Seattle neighborhoods. The panel lists the same neighborhoods and figures."
      />
      {failed && (
        <p className="map-failed" role="status">
          The map could not be loaded. The list of neighborhoods still works.
        </p>
      )}
    </>
  );
}

function highlight(map: maplibregl.Map, name: string | null) {
  if (map.getLayer("hoods-hot"))
    map.setFilter("hoods-hot", ["==", ["get", "name"], name ?? ""]);
}

/**
 * Neighborhoods go under the water and streets, so lakes and shorelines show
 * even where an outline covers them. Returns what switches the quiet on and off.
 */
function addLayers(map: maplibregl.Map, neighborhoods: Neighborhood[]) {
  const { layers, glyphs } = map.getStyle();
  const above = layers.find(
    ({ type }) => type !== "background" && type !== "fill",
  )?.id;
  for (const layer of layers) {
    const kind = "source-layer" in layer ? layer["source-layer"] : undefined;
    if (kind === "water") map.setPaintProperty(layer.id, "fill-color", WATER);
    // Every side street in solid white would hide the colors.
    if (layer.id === "highway_minor" || layer.id === "highway_path")
      map.setPaintProperty(layer.id, "line-opacity", 0.4);
    // Our own names replace the ones the background has for parts of the city.
    if (kind === "building" || (kind === "place" && layer.id !== "label_town"))
      map.setLayoutProperty(layer.id, "visibility", "none");
  }

  const quiet = quietable(map);

  map.addSource("hoods", {
    type: "geojson",
    promoteId: "name",
    data: collection(
      neighborhoods.map(({ name, outline }) => ({
        type: "Feature",
        properties: { name },
        geometry: outline,
      })),
    ),
  });
  map.addLayer(
    {
      id: "hoods",
      type: "fill",
      source: "hoods",
      paint: {
        "fill-color": ["coalesce", ["feature-state", "color"], NEUTRAL],
        "fill-antialias": false,
      },
    },
    above,
  );
  map.addImage("stripes", stripes());
  map.addLayer(
    {
      id: "hoods-blank",
      type: "fill",
      source: "hoods",
      filter: ["literal", false],
      paint: { "fill-pattern": "stripes" },
    },
    above,
  );
  map.addLayer(
    {
      id: "hoods-edge",
      type: "line",
      source: "hoods",
      paint: { "line-color": "#ffffff", "line-width": 1.5 },
    },
    above,
  );
  for (const layer of layers)
    if (layer.type === "fill" && layer["source-layer"] === "water")
      map.moveLayer(layer.id, above);
  addRoutes(map, { wholeCity: true });
  addDots(map);
  addStations(map);
  for (const [id, color, width] of [
    ["hoods-hot", INK, 2],
    ["hoods-selected", QUIET_INK, 2],
  ] as const)
    map.addLayer({
      id,
      type: "line",
      source: "hoods",
      filter: ["literal", false],
      paint: { "line-color": color, "line-width": width },
    });

  // Names need the background's font.
  if (!glyphs) return quiet;
  const names = {
    districts: districtLabels(neighborhoods),
    names: neighborhoods.map((n) => point(n.name, n.label)),
  };
  for (const [id, features] of Object.entries(names)) {
    map.addSource(id, { type: "geojson", data: collection(features) });
    map.addLayer({
      id,
      type: "symbol",
      source: id,
      ...(id === "names"
        ? { minzoom: NAMES_FROM_ZOOM }
        : { maxzoom: NAMES_FROM_ZOOM }),
      layout: {
        "text-field": ["get", "text"],
        "text-font": LABEL_FONT,
        "text-size": id === "names" ? 13 : 12,
        "text-max-width": 8,
        // Spaced out, because a larger area covers several colors.
        "text-letter-spacing": id === "names" ? 0 : 0.12,
        "text-transform": id === "names" ? "none" : "uppercase",
      },
      paint: {
        "text-color": id === "names" ? INK : AREA_INK,
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.6,
      },
    });
  }
  return quiet;
}
