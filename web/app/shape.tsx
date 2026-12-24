import { memo } from "react";
import type { Neighborhood } from "./api";

const SIZE = 100;

/** Outlines as drawing paths, scaled together to fill a square. */
function pathsOf(all: Neighborhood[]) {
  const squeeze = Math.cos((47.6 * Math.PI) / 180);
  const shapes = all.map(({ outline }) =>
    outline.coordinates
      .flat()
      .map((ring) => ring.map(([longitude, latitude]) => [longitude * squeeze, -latitude])),
  );
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of shapes.flat(2)) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const scale = SIZE / Math.max(right - left, bottom - top);
  const place = (value: number, start: number, end: number) =>
    ((value - start) * scale + (SIZE - (end - start) * scale) / 2).toFixed(2);
  return shapes.map((rings) =>
    rings
      .map(
        (ring) =>
          `M${ring.map(([x, y]) => `${place(x, left, right)} ${place(y, top, bottom)}`).join("L")}Z`,
      )
      .join(""),
  );
}

const VIEW = `-3 -3 ${SIZE + 6} ${SIZE + 6}`;

/** The outline of one neighborhood. Decoration only. */
export default memo(function Shape({ of }: { of: Neighborhood }) {
  return (
    <svg className="shape" viewBox={VIEW} aria-hidden="true">
      <path d={pathsOf([of])[0]} fillRule="evenodd" />
    </svg>
  );
});

/** Smaller than this, a lit neighborhood is hard to spot on a phone. */
const SMALL = 9;

/** The middle of a small shape, to draw a ring around. Null for the rest. */
function smallAt(path: string) {
  const points = path.match(/[\d.-]+ [\d.-]+/g)!.map((point) => point.split(" ").map(Number));
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  return Math.max(right - left, bottom - top) < SMALL
    ? { cx: (left + right) / 2, cy: (top + bottom) / 2 }
    : null;
}

/** Every neighborhood without names, with some lit up. */
export const CityShape = memo(function CityShape({
  neighborhoods,
  lit,
  ringed = false,
}: {
  neighborhoods: Neighborhood[];
  lit: string[];
  /** Draws a ring around lit neighborhoods that are hard to spot. */
  ringed?: boolean;
}) {
  const paths = pathsOf(neighborhoods);
  const rings = ringed
    ? neighborhoods.flatMap(({ name }, i) => {
        const at = lit.includes(name) && smallAt(paths[i]);
        return at ? [<circle key={name} {...at} r={SMALL} />] : [];
      })
    : [];
  return (
    <svg className="city-shape" viewBox={VIEW} aria-hidden="true">
      {paths.map((path, i) => (
        <path
          key={neighborhoods[i].name}
          d={path}
          fillRule="evenodd"
          data-lit={lit.includes(neighborhoods[i].name) || undefined}
        />
      ))}
      {rings}
    </svg>
  );
});
