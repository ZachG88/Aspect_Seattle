import type * as GeoJSON from "geojson";
import type * as maplibregl from "maplibre-gl";
import {
  type AreaAttraction,
  type AreaPark,
  ATTRACTIONS,
  describePark,
  formatDay,
  KINDS,
  type Kind,
  type Neighborhood,
  type Permit,
} from "./api";
import { LABEL_FONT, show } from "./map-extras";

/**
 * The real parks, places and permits, drawn one by one. The maps of one
 * neighborhood and of one address share how they look and what they say.
 */

export const PARK_COLOR = "#5f8f1f";
const PARK_INK = "#33520c";
/** Violet, which no other layer uses. */
const PLACE_COLOR = [91, 42, 134];
const PLACE_INK = "#5b2a86";

type Paint = NonNullable<maplibregl.CircleLayerSpecification["paint"]>;

export const PARK_FILL = { "fill-color": PARK_COLOR, "fill-opacity": 0.22 };
export const PARK_EDGE = { "line-color": PARK_COLOR, "line-width": 1.5 };
export const PERMIT_PAINT: Paint = {
  "circle-radius": 6,
  "circle-opacity": 0.8,
  "circle-stroke-color": "#ffffff",
  "circle-stroke-width": 1.5,
  "circle-color": [
    "match",
    ["get", "kind"],
    ...(Object.keys(KINDS) as Kind[]).flatMap((kind) => [kind, KINDS[kind].color]),
    KINDS.other.color,
  ] as unknown as maplibregl.ExpressionSpecification,
};

/** A diamond with a white edge, so it cannot be taken for a stop or a permit. */
export function diamond() {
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

type Link = { label: string; url: string };

/** Where to look a place up when it has no site of its own. */
export function mapLinks({
  name,
  latitude,
  longitude,
}: { name: string } & Neighborhood["label"]): Link[] {
  const query = encodeURIComponent(name);
  const at = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  return [
    {
      label: "Google Maps",
      url: `https://www.google.com/maps/search/${query}/@${at},18z`,
    },
    { label: "Apple Maps", url: `https://maps.apple.com/?q=${query}&ll=${at}` },
  ];
}

/** Built from text nodes, so nothing in the source data can run as HTML. */
export function card(items: { title: string; text: string; links: Link[] }[]) {
  const root = document.createElement("div");
  for (const item of items) {
    const title = document.createElement("strong");
    title.textContent = item.title;
    const text = document.createElement("p");
    text.textContent = item.text;
    root.append(title, text);
    if (!item.links.length) continue;
    const links = document.createElement("p");
    links.className = "card-links";
    for (const { label, url } of item.links) {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = label;
      link.setAttribute("aria-label", `${label}: ${item.title}`);
      links.append(link);
    }
    root.append(links);
  }
  return root;
}

export const permitContent = (permits: Permit[]) =>
  card(
    permits.map((permit) => ({
      title: permit.address ?? "No address given",
      text: `${KINDS[permit.kind].label}, issued ${formatDay(permit.issued_on)}.`,
      links: permit.url ? [{ label: "City record", url: permit.url }] : [],
    })),
  );

export const placeContent = (places: AreaAttraction[]) =>
  card(
    places.map((place) => ({
      title: place.name,
      text: `${ATTRACTIONS[place.kind].one}.${place.open ? ` Open: ${place.open}.` : ""}`,
      links: place.website
        ? [{ label: "Visit its site", url: place.website }]
        : mapLinks(place),
    })),
  );

export const parkContent = (park: AreaPark) => {
  const [longitude, latitude] = middleOfPark(park).coordinates;
  return card([
    {
      title: park.name,
      text: describePark(park),
      links: mapLinks({ name: park.name, latitude, longitude }),
    },
  ]);
};

/** Named under the pointer. A tower can hold many more. */
const MOST_NAMES = 3;

export function namesContent(names: string[]) {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = names.slice(0, MOST_NAMES).join(", ");
  root.append(title);
  if (names.length > MOST_NAMES) root.append(` and ${names.length - MOST_NAMES} more`);
  return root;
}

/** What is drawn in the open neighborhood, one topic at a time. */
export type Things =
  | { topic: "parks"; parks: AreaPark[] }
  | { topic: "attractions"; places: AreaAttraction[] }
  | { topic: "building_permits"; permits: Permit[] };

const LAYERS: Record<Things["topic"], string[]> = {
  parks: ["area-parks", "area-parks-edge", "area-parks-names"],
  attractions: ["area-places"],
  building_permits: ["area-permits"],
};

const collection = (
  features: { properties?: object; geometry: GeoJSON.Geometry }[],
): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: features.map(({ properties, geometry }, index) => ({
    type: "Feature",
    properties: { ...properties, index },
    geometry,
  })),
});

const at = ({ latitude, longitude }: Neighborhood["label"]): GeoJSON.Point => ({
  type: "Point",
  coordinates: [longitude, latitude],
});

/** Where to write a park's name: the middle of its longest piece. */
export function middleOfPark({ outline }: Pick<AreaPark, "outline">): GeoJSON.Point {
  const longest = outline.coordinates
    .map(([ring]) => ring)
    .reduce((best, ring) => (ring.length > best.length ? ring : best));
  const middle = (axis: 0 | 1) => {
    const all = longest.map((corner) => corner[axis]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  };
  return { type: "Point", coordinates: [middle(0), middle(1)] };
}

/** Added empty, because each topic loads when it is first opened. */
export function addThings(map: maplibregl.Map) {
  const empty = { type: "geojson", data: collection([]) } as const;
  const named = map.getStyle().glyphs !== undefined;
  map.addSource("area-parks", empty);
  map.addLayer({ id: "area-parks", type: "fill", source: "area-parks", paint: PARK_FILL });
  map.addLayer({ id: "area-parks-edge", type: "line", source: "area-parks", paint: PARK_EDGE });
  map.addSource("area-permits", empty);
  map.addLayer({
    id: "area-permits",
    type: "circle",
    source: "area-permits",
    paint: PERMIT_PAINT,
  });
  const beside = {
    "text-field": ["get", "name"],
    "text-font": LABEL_FONT,
    "text-size": 12.5,
    "text-max-width": 9,
    "text-variable-anchor": ["left", "right", "top", "bottom"],
    "text-radial-offset": 1,
    "text-justify": "auto",
  } satisfies maplibregl.SymbolLayerSpecification["layout"];
  const halo = { "text-halo-color": "#ffffff", "text-halo-width": 1.6 };
  map.addSource("area-parks-names", empty);
  if (named)
    map.addLayer({
      id: "area-parks-names",
      type: "symbol",
      source: "area-parks-names",
      layout: beside,
      paint: { "text-color": PARK_INK, ...halo },
    });
  map.addImage("diamond", diamond(), { pixelRatio: 2 });
  map.addSource("area-places", empty);
  map.addLayer({
    id: "area-places",
    type: "symbol",
    source: "area-places",
    // A name can be dropped to make room, but never the place itself.
    layout: {
      "icon-image": "diamond",
      "icon-allow-overlap": true,
      ...(named && { ...beside, "text-optional": true }),
    },
    paint: { "text-color": PLACE_INK, ...halo },
  });
}

export function setThings(map: maplibregl.Map, things: Things | null) {
  for (const [topic, layers] of Object.entries(LAYERS))
    show(map, layers, topic === things?.topic);
  if (!things) return;
  const set = (id: string, data: GeoJSON.FeatureCollection) =>
    map.getSource<maplibregl.GeoJSONSource>(id)!.setData(data);
  if (things.topic === "parks") {
    const properties = ({ name }: AreaPark) => ({ name });
    set(
      "area-parks",
      collection(
        things.parks.map((park) => ({
          properties: properties(park),
          geometry: park.outline as GeoJSON.MultiPolygon,
        })),
      ),
    );
    set(
      "area-parks-names",
      collection(
        things.parks.map((park) => ({
          properties: properties(park),
          geometry: middleOfPark(park),
        })),
      ),
    );
  } else if (things.topic === "attractions")
    set(
      "area-places",
      collection(
        things.places.map((place) => ({
          properties: { name: place.name },
          geometry: at(place),
        })),
      ),
    );
  else
    set(
      "area-permits",
      collection(
        things.permits.map((permit) => ({
          properties: { kind: permit.kind },
          geometry: at(permit),
        })),
      ),
    );
}

/** What is at or beside this spot, because a dot is hard to hit exactly. */
export function thingsAt(
  map: maplibregl.Map,
  { x, y }: maplibregl.Point,
  things: Things | null,
): { names: string[]; content: HTMLElement } | null {
  const [layer] = things ? LAYERS[things.topic] : [];
  if (!things || !map.getLayer(layer)) return null;
  const reach = things.topic === "parks" ? 2 : 4;
  const found = map.queryRenderedFeatures(
    [
      [x - reach, y - reach],
      [x + reach, y + reach],
    ],
    { layers: [layer] },
  );
  const indexes = [...new Set(found.map(({ properties }) => properties.index as number))];
  if (!indexes.length) return null;
  const pick = <T,>(all: T[]) => indexes.flatMap((index) => all[index] ?? []);
  if (things.topic === "parks") {
    const [park] = pick(things.parks);
    return park ? { names: [park.name], content: parkContent(park) } : null;
  }
  if (things.topic === "attractions") {
    const places = pick(things.places);
    return { names: places.map(({ name }) => name), content: placeContent(places) };
  }
  const permits = pick(things.permits);
  return {
    names: permits.map(({ address }) => address ?? "No address given"),
    content: permitContent(permits),
  };
}

/**
 * Where to write on a neighborhood: the spot, of those in view and inside it,
 * that is closest to the middle of them all. Null when too little of it is in view.
 */
export function middleSpot(spots: [number, number][]): [number, number] | null {
  if (spots.length < 6) return null;
  const mean = (axis: 0 | 1) =>
    spots.reduce((sum, spot) => sum + spot[axis], 0) / spots.length;
  const [x, y] = [mean(0), mean(1)];
  const away = (spot: [number, number]) => Math.hypot(spot[0] - x, spot[1] - y);
  return spots.reduce((best, spot) => (away(spot) < away(best) ? spot : best));
}
