import type * as GeoJSON from "geojson";
import type * as maplibregl from "maplibre-gl";
import { type BusinessKind, BUSINESSES } from "./api";
import { card, mapLinks } from "./real-things";

/**
 * Shops and restaurants, drawn from OpenStreetMap, which the background comes
 * from too. Choosing them asks for a few more of its tiles and sends nothing else.
 * The counts elsewhere come from business licenses and can differ.
 */

export const SHOP_COLORS: Record<BusinessKind, string> = {
  restaurants: "#c2553a",
  coffee_and_bakeries: "#8a5a2b",
  bars: "#6b4fa0",
  groceries: "#2f7d4f",
  shops: "#1f6580",
};

export const BUSINESS_KINDS = Object.keys(SHOP_COLORS) as BusinessKind[];

const PLACES_ZOOM = 14;
/** Further out, a neighborhood is too small to tell its shops apart. */
const FROM_ZOOM = 10;
const BACKGROUND = "openmaptiles";
const LAYER = "shops";

/** Services that OpenStreetMap files under shops, and the counts leave out. */
const SERVICES = [
  "beauty", "car_repair", "copyshop", "dry_cleaning", "funeral_directors",
  "hairdresser", "laundry", "locksmith", "massage", "storage_rental", "tailor",
  "tattoo", "ticket", "travel_agency", "vacant",
];

/** OpenStreetMap's words for each of our kinds. Null for anything else. */
export function shopKind(group: string, type: string): BusinessKind | null {
  if (["restaurant", "fast_food"].includes(group)) return "restaurants";
  if (["cafe", "bakery", "ice_cream"].includes(group)) return "coffee_and_bakeries";
  if (["bar", "beer"].includes(group)) return "bars";
  if (group === "grocery" || type === "convenience") return "groceries";
  if (["shop", "clothing_store", "alcohol_shop", "music"].includes(group))
    return SERVICES.includes(type) ? null : "shops";
  return null;
}

const GROUPS = [
  "restaurant", "fast_food", "cafe", "bakery", "ice_cream", "bar", "beer",
  "grocery", "shop", "clothing_store", "alcohol_shop", "music",
];

const expression = (value: unknown) => value as maplibregl.ExpressionSpecification;

type Area = GeoJSON.Polygon | GeoJSON.MultiPolygon;

const inside = (area: Area) =>
  expression([
    "all",
    ["has", "name"],
    ["in", ["get", "class"], ["literal", GROUPS]],
    ["!", ["in", ["get", "subclass"], ["literal", SERVICES]]],
    ["within", area],
  ]);

/**
 * For the map's settings: stop at the most detailed tiles, zoom 14, in place of
 * cutting each into smaller ones, which would ask for the same tile many times.
 */
export const WHOLE_TILES = { zoomLevelsToOverscale: 8 };

/** The corners of an area, west and south first, as the map wants them. */
export function boxOf(area: Area): [number, number, number, number] {
  const corners = (
    area.type === "Polygon" ? area.coordinates : area.coordinates.flat()
  ).flat();
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Draws the shops inside this area, or none. Loads only the tiles that the area
 * touches. Without the usual background there are no dots.
 */
export function setShops(map: maplibregl.Map, area: Area | null) {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(LAYER)) map.removeSource(LAYER);
  const background = map.getSource<maplibregl.VectorTileSource>(BACKGROUND);
  if (!area || background?.type !== "vector") return;
  map.addSource(LAYER, {
    type: "vector",
    tiles: background.tiles,
    // Every place is in the tiles of this zoom, and only there.
    minzoom: PLACES_ZOOM,
    maxzoom: PLACES_ZOOM,
    bounds: boxOf(area),
  });
  // The map picks tiles by their size on screen, 512 pixels for these. Calling
  // them smaller loads the most detailed ones from further out.
  const source = map.getSource<maplibregl.VectorTileSource>(LAYER)!;
  source.tileSize = 512 / 2 ** (PLACES_ZOOM - FROM_ZOOM);
  source.reparseOverscaled = false;
  map.addLayer(
    {
      id: LAYER,
      type: "circle",
      source: LAYER,
      "source-layer": "poi",
      minzoom: FROM_ZOOM,
      filter: inside(area),
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2, 14, 4.5, 16, 7],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 11, 0.5, 14, 1.2],
        "circle-color": expression([
          "case",
          ["==", ["get", "subclass"], "convenience"],
          SHOP_COLORS.groceries,
          [
            "match",
            ["get", "class"],
            ...GROUPS.flatMap((group) => [group, SHOP_COLORS[shopKind(group, "")!]]),
            SHOP_COLORS.shops,
          ],
        ]),
      },
    },
    map.getLayer("dots") && "dots",
  );
}

export type Shop = {
  name: string;
  kind: BusinessKind;
  latitude: number;
  longitude: number;
};

/** The ones at or beside this spot, the closest first. */
export function shopsAt(map: maplibregl.Map, { x, y }: maplibregl.Point): Shop[] {
  if (!map.getLayer(LAYER)) return [];
  const reach = 4;
  const found = map.queryRenderedFeatures(
    [
      [x - reach, y - reach],
      [x + reach, y + reach],
    ],
    { layers: [LAYER] },
  );
  const shops = found.flatMap(({ properties, geometry }) => {
    const kind = shopKind(properties.class, properties.subclass);
    if (!kind || geometry.type !== "Point") return [];
    const [longitude, latitude] = geometry.coordinates;
    const at = map.project([longitude, latitude]);
    return { name: String(properties.name), kind, latitude, longitude, away: Math.hypot(at.x - x, at.y - y) };
  });
  // A place at the edge of a tile is in the next one as well.
  const seen = new Set<string>();
  return shops
    .sort((a, b) => a.away - b.away)
    .filter(({ name }) => !seen.has(name) && seen.add(name));
}

export const shopContent = (shops: Shop[]) =>
  card(
    shops.map((shop) => ({
      title: shop.name,
      text: `${BUSINESSES[shop.kind]}. Listed in OpenStreetMap.`,
      links: mapLinks(shop),
    })),
  );
