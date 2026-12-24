import type * as GeoJSON from "geojson";
import type * as maplibregl from "maplibre-gl";
import type { Neighborhood, Square, View } from "./api";

/**
 * What keeps the maps of one neighborhood and of one address quiet: a paler
 * background, and a few dots in place of every block. Both maps share it.
 */

/** Dots and outlines. Not one of the shades that stand for a figure. */
export const QUIET_INK = "#1f6580";
/** Around the neighborhood or the circle that is open. */
export const AROUND = "#eff1ef";
export const EDGE = "#dde2e1";
export const FAINT = "#8b999e";
const QUIET_WATER = "#dfe7e9";

/** More would bring back the clutter that the dots replace. */
export const MOST_DOTS = 10;
/** A count that draws a middling dot. Longer periods hold more requests. */
const TYPICAL: Record<number, number> = { 30: 7, 60: 11, 90: 15, 365: 50 };

/** Counts can be for one topic, and are never zero. */
export type Counted = { square: Square; count: number };
export type Dot = Counted & { radius: number };

/**
 * The blocks with the most requests, ten at most. Blocks that tie for the last
 * place are all left out, because picking some of them would be arbitrary. So
 * is a block with a single request.
 */
export function busiest(blocks: Counted[]): Counted[] {
  const sorted = blocks
    .filter(({ count }) => count > 1)
    .sort((a, b) => b.count - a.count);
  const next = sorted[MOST_DOTS]?.count ?? 0;
  return sorted.slice(0, MOST_DOTS).filter(({ count }) => count > next);
}

/** In pixels. The same count gives the same dot in every place. */
export function dotRadius(count: number, days: number) {
  const size = 3 + 6 * Math.sqrt(count / TYPICAL[days]);
  return Math.min(15, Math.max(5, size));
}

export const dotsFor = (blocks: Counted[], days: number): Dot[] =>
  busiest(blocks).map((one) => ({ ...one, radius: dotRadius(one.count, days) }));

export const middleOf = ({ south, west, north, east }: View): [number, number] => [
  (west + east) / 2,
  (south + north) / 2,
];

/** Whether a longitude and latitude are in an outline, and not in a hole in it. */
export function isInside([x, y]: [number, number], outline: Neighborhood["outline"]) {
  let inside = false;
  for (const ring of outline.coordinates.flat())
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring.at(i - 1)!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
        inside = !inside;
    });
  return inside;
}

/** The view that just holds an outline. */
export function viewOf(outline: Neighborhood["outline"]): View {
  const points = outline.coordinates.flat(2);
  const longitudes = points.map(([longitude]) => longitude);
  const latitudes = points.map(([, latitude]) => latitude);
  return {
    south: Math.min(...latitudes),
    west: Math.min(...longitudes),
    north: Math.max(...latitudes),
    east: Math.max(...longitudes),
  };
}

const collection = (dots: Dot[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: dots.map(({ square, radius }, index) => ({
    type: "Feature",
    properties: { index, radius },
    geometry: { type: "Point", coordinates: middleOf(square) },
  })),
});

export function addDots(map: maplibregl.Map) {
  map.addSource("dots", { type: "geojson", data: collection([]) });
  map.addLayer({
    id: "dots",
    type: "circle",
    source: "dots",
    paint: {
      // Smaller when zoomed out, as on a phone, so neighbors do not overlap.
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        13,
        ["*", ["get", "radius"], 0.6],
        14.5,
        ["get", "radius"],
      ],
      "circle-color": QUIET_INK,
      "circle-opacity": 0.55,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1.5,
    },
  });
}

export function setDots(map: maplibregl.Map, dots: Dot[]) {
  map.getSource<maplibregl.GeoJSONSource>("dots")!.setData(collection(dots));
}

/** The dot at or beside this spot, because a small one is hard to hit exactly. */
export function dotAt(
  map: maplibregl.Map,
  { x, y }: maplibregl.Point,
  dots: Dot[],
): Dot | undefined {
  if (!map.getLayer("dots")) return undefined;
  const reach = 6;
  const found = map.queryRenderedFeatures(
    [
      [x - reach, y - reach],
      [x + reach, y + reach],
    ],
    { layers: ["dots"] },
  );
  const away = (dot: Dot) => {
    const at = map.project(middleOf(dot.square));
    return Math.hypot(at.x - x, at.y - y);
  };
  return found
    .flatMap(({ properties }) => dots[properties.index] ?? [])
    .sort((a, b) => away(a) - away(b))[0];
}

/**
 * Prepares a quieter background: no buildings or landmarks, paler water and
 * fainter streets that keep their names. Call it before adding other layers.
 * What it returns switches the quiet on and off.
 */
export function quietable(map: maplibregl.Map): (quiet: boolean) => void {
  const switches: ((quiet: boolean) => void)[] = [];
  const paint = (id: string, name: string, value: unknown) => {
    const usual = map.getPaintProperty(id, name as never);
    switches.push((quiet) =>
      map.setPaintProperty(id, name as never, (quiet ? value : usual) as never),
    );
  };
  const hide = (id: string) => {
    const usual = map.getLayoutProperty(id, "visibility") ?? "visible";
    switches.push((quiet) =>
      map.setLayoutProperty(id, "visibility", quiet ? "none" : usual),
    );
  };
  for (const layer of map.getStyle().layers) {
    const kind = "source-layer" in layer ? layer["source-layer"] : undefined;
    const { id, type } = layer;
    if (kind === "building") hide(id);
    else if (kind === "water" && type === "fill") paint(id, "fill-color", QUIET_WATER);
    else if (kind === "transportation" && type === "line")
      paint(id, "line-opacity", /minor|path/.test(id) ? 0.55 : 0.9);
    else if (type !== "symbol") continue;
    // Shields and landmarks go. Street names stay, or nobody could find a block.
    else if (kind === "transportation_name" && !/shield/.test(id))
      paint(id, "text-color", FAINT);
    else if (kind && !kind.startsWith("water")) hide(id);
  }
  return (quiet) => switches.forEach((change) => change(quiet));
}

/** Mixed with white, so an area can be tinted and its streets still show. */
export function pale(color: string) {
  const parts = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const mixed = parts.map((part) => Math.round(255 - (255 - part) * 0.45));
  return `#${mixed.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}
