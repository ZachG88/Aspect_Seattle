"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { formatDay, KINDS, type Kind, type Permit } from "./api";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
// The bundler moves the library, so it cannot find its own worker file.
maplibregl.setWorkerUrl(
  new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href,
);

const LOAD_TIMEOUT_MS = 10_000;
const METERS_PER_MILE = 1609.344;
const METERS_PER_DEGREE = 111_195;

type Props = {
  latitude: number;
  longitude: number;
  radiusMiles: number;
  permits: Permit[];
};

/** The search area as a polygon, close enough to the API's circle to draw. */
function circle({ latitude, longitude, radiusMiles }: Omit<Props, "permits">) {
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
function popupContent(permits: Permit[]) {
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

export default function PermitMap(props: Props) {
  const { latitude, longitude, radiusMiles, permits } = props;
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    setFailed(false);
    const ring = circle({ latitude, longitude, radiusMiles });
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: STYLE_URL,
        bounds: ring.reduce(
          (bounds, point) => bounds.extend(point),
          new maplibregl.LngLatBounds(),
        ),
        fitBoundsOptions: { padding: 16 },
        cooperativeGestures: true,
      });
    } catch {
      // For example, a browser without WebGL.
      setFailed(true);
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    new maplibregl.Marker({ color: "#1f2933" })
      .setLngLat([longitude, latitude])
      .addTo(map);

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
        paint: { "line-color": "#1f2933", "line-dasharray": [3, 2] },
      });
      map.addSource("permits", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: permits.map((permit, index) => ({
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
        // Several permits often share one point.
        const found = (event.features ?? []).map(
          (feature) => permits[feature.properties.index],
        );
        new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(event.lngLat)
          .setDOMContent(popupContent(found))
          .addTo(map);
      });
      map.on("mouseenter", "permits", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "permits", () => {
        map.getCanvas().style.cursor = "";
      });
    });
    return () => {
      clearTimeout(timer);
      map.remove();
    };
  }, [latitude, longitude, radiusMiles, permits]);

  return (
    <div className="map-frame">
      <div
        ref={container}
        className="map"
        role="region"
        aria-label="Map of permits. The same permits are listed below."
      />
      {failed && (
        <p className="map-failed" role="status">
          The map could not be loaded. The permits are listed below.
        </p>
      )}
    </div>
  );
}
