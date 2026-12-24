import type { Neighborhood } from "./api";

const SIZE = 100;

/** The outline of one neighborhood, scaled to fill a square. Decoration only. */
export default function Shape({ of: { outline } }: { of: Neighborhood }) {
  const squeeze = Math.cos((47.6 * Math.PI) / 180);
  const rings = outline.coordinates
    .flat()
    .map((ring) => ring.map(([longitude, latitude]) => [longitude * squeeze, -latitude]));
  const xs = rings.flat().map(([x]) => x);
  const ys = rings.flat().map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  const scale = SIZE / Math.max(width, height);
  const place = (value: number, start: number, size: number) =>
    ((value - start) * scale + (SIZE - size * scale) / 2).toFixed(1);
  const path = rings
    .map(
      (ring) =>
        `M${ring.map(([x, y]) => `${place(x, left, width)} ${place(y, top, height)}`).join("L")}Z`,
    )
    .join("");
  return (
    <svg className="shape" viewBox={`-3 -3 ${SIZE + 6} ${SIZE + 6}`} aria-hidden="true">
      <path d={path} fillRule="evenodd" />
    </svg>
  );
}
