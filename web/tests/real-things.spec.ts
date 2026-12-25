import { expect, test } from "@playwright/test";
import { shortDollars } from "../app/city-figures";
import { mapLinks, middleOfPark, middleSpot } from "../app/real-things";
import { boxOf, shopKind } from "../app/shop-dots";

test("writes prices short enough for a map", () => {
  expect(shortDollars(252_500)).toBe("$253K");
  expect(shortDollars(999_499)).toBe("$999K");
  expect(shortDollars(999_500)).toBe("$1M");
  expect(shortDollars(1_090_000)).toBe("$1.09M");
  expect(shortDollars(1_200_000)).toBe("$1.2M");
  expect(shortDollars(10_000_000)).toBe("$10M");
});

test("sorts OpenStreetMap's places into our kinds", () => {
  expect(shopKind("fast_food", "fast_food")).toBe("restaurants");
  expect(shopKind("cafe", "cafe")).toBe("coffee_and_bakeries");
  expect(shopKind("beer", "pub")).toBe("bars");
  expect(shopKind("shop", "convenience")).toBe("groceries");
  expect(shopKind("shop", "books")).toBe("shops");
  // Services, which the counts leave out too, and things that sell nothing.
  expect(shopKind("shop", "hairdresser")).toBeNull();
  expect(shopKind("bicycle_parking", "bicycle_parking")).toBeNull();
});

test("writes on the spot closest to the middle of what is in view", () => {
  const row = [0, 10, 20, 30, 40, 50, 60].map((x): [number, number] => [x, 5]);
  expect(middleSpot(row)).toEqual([30, 5]);
  // The middle of an L is outside it, so the closest spot inside it is used.
  const bend: [number, number][] = [[0, 0], [0, 10], [0, 20], [0, 30], [10, 30], [20, 30], [30, 30]];
  expect(bend).toContainEqual(middleSpot(bend));
  expect(middleSpot(row.slice(0, 5))).toBeNull();
});

test("names a park in the middle of its most detailed piece", () => {
  const square = (west: number, size: number, extra: number[][] = []) => [
    [[west, 0], ...extra, [west + size, 0], [west + size, size], [west, size], [west, 0]],
  ];
  const outline = {
    type: "MultiPolygon" as const,
    coordinates: [square(0, 1), square(10, 4, [[11, 0], [12, 0]])],
  };
  expect(middleOfPark({ outline }).coordinates).toEqual([12, 2]);
  expect(boxOf(outline)).toEqual([0, 0, 14, 4]);
});

test("escapes a name in a link", () => {
  const [google, apple] = mapLinks({ name: "Mel's & Co/2?", latitude: 47.6, longitude: -122.3 });
  expect(google.url).toBe(
    "https://www.google.com/maps/search/Mel's%20%26%20Co%2F2%3F/@47.600000,-122.300000,18z",
  );
  expect(apple.url).toBe(
    "https://maps.apple.com/?q=Mel's%20%26%20Co%2F2%3F&ll=47.600000,-122.300000",
  );
});
