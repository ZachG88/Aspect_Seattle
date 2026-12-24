import { expect, test } from "@playwright/test";
import type { Square } from "../app/api";
import { busiest, dotRadius, isInside, middleOf, pale, viewOf } from "../app/quiet-map";

const blocks = (...counts: number[]) =>
  counts.map((count, i) => {
    const square: Square = {
      south: i,
      north: i + 1,
      west: 0,
      east: 1,
      requests: count,
      by_topic: {},
    };
    return { square, count };
  });
const counts = (...all: number[]) => busiest(blocks(...all)).map(({ count }) => count);

test("picks the ten blocks with the most requests", () => {
  expect(counts(3, 12, 5, 4, 11, 6, 7, 10, 8, 9, 13, 2)).toEqual([
    13, 12, 11, 10, 9, 8, 7, 6, 5, 4,
  ]);
  expect(counts(2, 5)).toEqual([5, 2]);
});

test("leaves out every block that ties for the last place", () => {
  // Three blocks have 4, and only two of them would fit.
  expect(counts(20, 19, 18, 17, 16, 15, 14, 13, 4, 4, 4)).toEqual([
    20, 19, 18, 17, 16, 15, 14, 13,
  ]);
  // Exactly ten fit, so a tie among them does not matter.
  expect(counts(9, 9, 9, 9, 9, 4, 4, 4, 4, 4, 3)).toHaveLength(10);
  expect(counts(...Array(11).fill(2))).toEqual([]);
});

test("leaves out blocks with one request or none", () => {
  expect(counts(1, 1, 0)).toEqual([]);
  expect(counts(1, 3, 0)).toEqual([3]);
});

test("draws a bigger dot for more requests, allowing for the period", () => {
  expect(dotRadius(15, 90)).toBe(9);
  expect(dotRadius(50, 365)).toBe(9);
  expect(dotRadius(30, 90)).toBeGreaterThan(dotRadius(15, 90));
  expect(dotRadius(2, 365)).toBe(5);
  expect(dotRadius(5000, 30)).toBe(15);
});

test("tells what is inside an outline, its parts and its holes", () => {
  const ring = (west: number, south: number, size: number) => [
    [west, south],
    [west + size, south],
    [west + size, south + size],
    [west, south + size],
    [west, south],
  ];
  const outline = {
    type: "MultiPolygon" as const,
    coordinates: [[ring(0, 0, 10), ring(4, 4, 2)], [ring(20, 5, 2)]],
  };
  expect(isInside([1, 1], outline)).toBe(true);
  expect(isInside([5, 5], outline)).toBe(false);
  expect(isInside([21, 6], outline)).toBe(true);
  expect(isInside([15, 6], outline)).toBe(false);
  expect(viewOf(outline)).toEqual({ south: 0, west: 0, north: 10, east: 22 });
  expect(middleOf({ south: 1, west: 2, north: 3, east: 6 })).toEqual([4, 2]);
});

test("mixes a color with white", () => {
  expect(pale("#000000")).toBe("#8c8c8c");
  expect(pale("#ffffff")).toBe("#ffffff");
});
