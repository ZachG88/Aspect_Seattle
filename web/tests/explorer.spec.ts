import { expect, type Page, type Route, test } from "@playwright/test";

/** Made-up API replies. Every number on the page must come from these. */
const PINE = {
  address: "1 PINE ST",
  latitude: 47.6,
  longitude: -122.33,
};
const N_PINE = { ...PINE, address: "1 N PINE ST" };

const permit = (number: string, kind: string) => ({
  number,
  issued_on: "2026-12-01",
  kind,
  type: null,
  status: "Issued",
  address: `${number} TEST ST`,
  url: `https://example.org/${number}`,
  latitude: 47.601,
  longitude: -122.331,
});

const REPORT = {
  source: {
    name: "Building Permits",
    publisher: "Test publisher",
    url: "https://example.org/data",
    last_updated: "2026-12-23T00:18:00Z",
    source_updated_at: "2026-12-22T02:00:00Z",
    last_attempt_failed: false,
  },
  period: { first_day: "2026-09-22", last_day: "2026-12-20" },
  radius_miles: 0.5,
  nearby: {
    issued: 12,
    past: [
      { first_day: "2025-09-22", last_day: "2025-12-20", issued: 7 },
      { first_day: "2024-09-22", last_day: "2024-12-20", issued: 8 },
    ],
    past_average: 7.5,
    by_kind: { new_building: 1, alteration: 8, demolition: 2, other: 1 },
  },
  citywide: { issued: 1234, past: [], past_average: 1300.4 },
  citywide_without_location: 3,
  months: [
    { first_day: "2025-11-01", nearby: 2, citywide: 400 },
    { first_day: "2025-12-01", nearby: 0, citywide: 380 },
    { first_day: "2026-01-01", nearby: 5, citywide: 1200 },
  ],
  permits: Array.from({ length: 12 }, (_, i) => permit(`P${i}`, "alteration")),
};

type Options = {
  address?: (route: Route) => Promise<void>;
  report?: object;
  permits?: (route: Route) => Promise<void> | undefined;
  map?: (route: Route) => Promise<void>;
};

/** Answer every request the page makes, so no test reaches a live site. */
async function open(page: Page, options: Options = {}) {
  const asked: Record<string, string>[] = [];
  await page.route(
    (url) => url.hostname !== "localhost",
    options.map ??
      ((route) =>
        route.fulfill({ json: { version: 8, sources: {}, layers: [] } })),
  );
  await page.route(
    "**/v1/address",
    options.address ?? ((route) => route.fulfill({ json: { matches: [PINE] } })),
  );
  await page.route("**/v1/building-permits?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(Object.fromEntries(query));
    return (
      options.permits?.(route) ??
      route.fulfill({ json: { ...REPORT, ...options.report } })
    );
  });
  await page.goto("/");
  return asked;
}

async function search(page: Page, text = "1 Pine St") {
  await page.getByLabel("Seattle address").fill(text);
  await page.keyboard.press("Enter");
}

const mapOf = (page: Page) =>
  page.getByRole("region", { name: /Map of permits/ });

/** A permit 0.3 miles north of the address. One degree is 111,195 metres. */
const NORTH = {
  ...permit("NORTH", "alteration"),
  latitude: PINE.latitude + (0.3 * 1609.344) / 111_195,
  longitude: PINE.longitude,
};

/**
 * Click where NORTH belongs until its popup opens. The circle, half a mile in
 * radius, fills the height of the map except for a margin of 16 pixels.
 */
async function clickNorth(page: Page) {
  await expect(async () => {
    const box = (await mapOf(page).boundingBox())!;
    const pixelsPerMile = (box.height / 2 - 16) / 0.5;
    await page.mouse.click(
      box.x + box.width / 2,
      box.y + box.height / 2 - 0.3 * pixelsPerMile,
    );
    await expect(page.locator(".maplibregl-popup")).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

const card = (page: Page) => page.getByRole("region", { name: "Change" });

test("shows each number with its comparison, dates and source", async ({
  page,
}) => {
  const asked = await open(page);
  await search(page);
  await expect(page.getByRole("status").first()).toContainText(PINE.address);
  expect(asked).toEqual([
    { latitude: "47.6", longitude: "-122.33", radius_miles: "0.5", days: "90" },
  ]);
  await expect(card(page)).toContainText("12 building permits issued within 0.5 miles");
  await expect(card(page)).toContainText("Sep 22, 2026 to Dec 20, 2026");
  await expect(page.getByRole("row", { name: /Nearby/ })).toHaveText("Nearby127.5");
  await expect(page.getByRole("row", { name: /Citywide/ })).toHaveText(
    "Citywide1,2341,300.4",
  );
  await expect(card(page)).toContainText("average of past 2 years");
  for (const text of [
    "New building: 1",
    "Addition or alteration: 8",
    "Demolition: 2",
    "Other: 1",
    "no location: 3 citywide",
    "Updated by the city Dec 21, 2026, 6:00 PM. Downloaded Dec 22, 2026, 4:18 PM.",
    "The last few days may be missing permits the city recorded late.",
  ])
    await expect(card(page)).toContainText(text);
  await expect(card(page).getByRole("link", { name: "Building Permits" })).toHaveAttribute(
    "href",
    REPORT.source.url,
  );
  await expect(card(page)).not.toContainText("latest update failed");
});

test("lists ten permits and the rest on request", async ({ page }) => {
  await open(page);
  await search(page);
  await expect(card(page).getByRole("listitem").filter({ hasText: "P9 TEST ST" })).toContainText(
    "Addition or alteration, issued Dec 1, 2026. Status: Issued",
  );
  await expect(card(page).getByText("P9 TEST ST")).toBeVisible();
  await expect(card(page).getByText("P10 TEST ST")).toBeHidden();
  await card(page).getByText("Show 2 more").click();
  await expect(card(page).getByText("P11 TEST ST")).toBeVisible();
  await expect(
    card(page).getByRole("link", { name: "City record for permit P11" }),
  ).toHaveAttribute("href", "https://example.org/P11");
});

test("sends the address in the request body and never in a URL", async ({ page }) => {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  let body: unknown;
  await open(page, {
    address: (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ json: { matches: [PINE] } });
    },
  });
  await search(page, "1 Pine St");
  await expect(card(page)).toBeVisible();
  expect(body).toEqual({ address: "1 Pine St" });
  expect(urls.filter((url) => /pine/i.test(url))).toEqual([]);
});

test("asks which address when several match", async ({ page }) => {
  const asked = await open(page, {
    address: (route) =>
      route.fulfill({ json: { matches: [PINE, { ...N_PINE, latitude: 47.65 }] } }),
  });
  await search(page);
  await expect(page.getByRole("status")).toContainText("More than one address");
  expect(asked).toEqual([]);
  const choice = page.getByRole("button", { name: N_PINE.address });
  await choice.focus();
  await page.keyboard.press("Enter");
  await expect(card(page)).toBeVisible();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ days: "90", latitude: "47.65" });
});

test("changing the period asks for new figures", async ({ page }) => {
  const asked = await open(page);
  await search(page);
  await expect(card(page)).toBeVisible();
  await page.getByLabel("1 year").check();
  await expect.poll(() => asked.map((a) => a.days)).toEqual(["90", "365"]);
});

test("clears old figures while new ones load, and says when they fail", async ({
  page,
}) => {
  let answer: (() => void) | undefined;
  await open(page, {
    permits: (route) => {
      if (!route.request().url().includes("days=365")) return;
      return new Promise((resolve) => {
        answer = () =>
          resolve(route.fulfill({ status: 503, json: { detail: "Database unavailable" } }));
      });
    },
  });
  await search(page);
  await expect(card(page)).toBeVisible();
  await page.getByLabel("1 year").check();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Loading…");
  await expect.poll(() => answer).toBeDefined();
  answer!();
  await expect(page.getByRole("status")).toHaveText(
    "Building permits: Database unavailable",
  );
  await expect(card(page)).toHaveCount(0);
});

test("clears old figures when a new search starts", async ({ page }) => {
  let searches = 0;
  await open(page, {
    address: (route) =>
      searches++ ? new Promise(() => {}) : route.fulfill({ json: { matches: [PINE] } }),
  });
  await search(page);
  await expect(card(page)).toBeVisible();
  await search(page, "2 Pine St");
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Loading…");
});

test("never shows old figures beside a new address, even for a moment", async ({
  page,
}) => {
  const second = { address: "2 PINE ST", latitude: 47.65, longitude: -122.33 };
  await open(page, {
    address: (route) => {
      const { address } = route.request().postDataJSON();
      return route.fulfill({ json: { matches: [address === "2 Pine St" ? second : PINE] } });
    },
    permits: (route) => {
      if (!route.request().url().includes("latitude=47.65")) return;
      return route.fulfill({
        json: { ...REPORT, nearby: { ...REPORT.nearby, issued: 34 } },
      });
    },
  });
  await search(page);
  await expect(card(page)).toContainText("12 building permits");
  // Look after every change to the page, because a mismatch can last one frame.
  const seen = await page.evaluateHandle(() => {
    const pages: string[] = [];
    new MutationObserver(() => pages.push(document.body.innerText)).observe(
      document.body,
      { childList: true, characterData: true, subtree: true },
    );
    return pages;
  });
  await search(page, "2 Pine St");
  await expect(card(page)).toContainText("34 building permits");
  const pages = await seen.jsonValue();
  expect(pages.some((text) => text.includes("near 2 PINE ST"))).toBe(true);
  expect(
    pages.filter((text) => text.includes("near 2 PINE ST") && text.includes("12 building")),
  ).toEqual([]);
});

test("gives a plain message when the visitor is offline", async ({ page }) => {
  await open(page, { address: (route) => route.abort() });
  await search(page);
  await expect(page.getByRole("status")).toContainText("Could not connect");
});

test("shows the API's message and no figures when an address is refused", async ({
  page,
}) => {
  await open(page, {
    address: (route) =>
      route.fulfill({ status: 404, json: { detail: "Outside the city" } }),
  });
  await search(page);
  await expect(page.getByRole("status")).toHaveText("Outside the city");
  await expect(card(page)).toHaveCount(0);
});

test("says so when the latest update failed or there is no past data", async ({
  page,
}) => {
  await open(page, {
    report: {
      source: { ...REPORT.source, last_attempt_failed: true },
      nearby: { ...REPORT.nearby, past: [], past_average: null },
    },
  });
  await search(page);
  await expect(card(page)).toContainText("latest update failed");
  await expect(page.getByRole("row", { name: /Nearby/ })).toHaveText(
    "Nearby12No data",
  );
});

test("keeps the card when the map cannot load, on a phone-sized screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page, { map: (route) => route.abort() });
  await search(page);
  await expect(page.getByText("The map could not be loaded")).toBeVisible();
  await expect(card(page)).toContainText("12 building permits");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBe(0);
});

test("says so when the map service does not answer", async ({ page }) => {
  await page.clock.install();
  await open(page, { map: () => new Promise(() => {}) });
  await search(page);
  await expect(mapOf(page)).toBeVisible();
  await expect(page.getByText("The map could not be loaded")).toHaveCount(0);
  await page.clock.fastForward(10_000);
  await expect(page.getByText("The map could not be loaded")).toBeVisible();
});

test("draws permits to scale inside the search area", async ({ page }) => {
  await open(page, { report: { permits: [NORTH] } });
  await search(page);
  await expect(mapOf(page).locator("canvas")).toBeVisible();
  await clickNorth(page);
  await expect(page.locator(".maplibregl-popup")).toContainText(
    "Addition or alteration, issued Dec 1, 2026.",
  );
});

test("keeps the map when a background tile fails after it has loaded", async ({
  page,
}) => {
  let broken = false;
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  await open(page, {
    report: { permits: [NORTH] },
    map: (route) => {
      if (!route.request().url().endsWith(".png"))
        return route.fulfill({
          json: {
            version: 8,
            sources: {
              tiles: {
                type: "raster",
                tiles: ["https://tiles.example.org/{z}/{x}/{y}.png"],
                tileSize: 256,
              },
            },
            layers: [{ id: "tiles", type: "raster", source: "tiles" }],
          },
        });
      return broken
        ? route.abort()
        : route.fulfill({ contentType: "image/png", body: pixel });
    },
  });
  await search(page);
  await clickNorth(page);
  const failure = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith(".png"),
  );
  broken = true;
  await page.getByRole("button", { name: "Zoom in" }).click();
  await failure;
  await page.waitForTimeout(500);
  await expect(page.getByText("The map could not be loaded")).toHaveCount(0);
});

test("hides and shows a layer without losing the map", async ({ page }) => {
  await open(page, { report: { permits: [NORTH] } });
  await search(page);
  await expect(mapOf(page).locator("canvas")).toBeVisible();
  const popup = page.locator(".maplibregl-popup");
  await clickNorth(page);
  await popup.getByRole("button", { name: "Close popup" }).click();

  const box = (await mapOf(page).boundingBox())!;
  const clickAgain = () =>
    page.mouse.click(
      box.x + box.width / 2,
      box.y + box.height / 2 - (0.3 * (box.height / 2 - 16)) / 0.5,
    );
  await page.getByLabel("Building permits").uncheck();
  await page.waitForTimeout(500);
  await clickAgain();
  await page.waitForTimeout(500);
  await expect(popup).toHaveCount(0);

  await page.getByLabel("Building permits").check();
  await clickNorth(page);
  await expect(popup).toContainText("Addition or alteration");
});

test("draws each year's count to scale, with the past average", async ({ page }) => {
  await open(page);
  await search(page);
  const years = card(page).getByRole("group", { name: "Nearby permits, by year" });
  await expect(card(page)).toContainText("90 days ending Dec 20 of each year");
  await expect(years.getByRole("listitem")).toHaveText(["202612", "20257", "20248"]);
  await expect(years).toContainText("Past average: 7.5");
  // Each bar's length, as a share of the longest: 12, 7 and 8 out of 12.
  const widths = await years
    .locator(".bar")
    .evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().width));
  expect(widths[1] / widths[0]).toBeCloseTo(7 / 12, 2);
  expect(widths[2] / widths[0]).toBeCloseTo(8 / 12, 2);
});

test("shows every bar in high contrast mode", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page);
  await search(page);
  const years = card(page).getByRole("group", { name: "Nearby permits, by year" });
  await expect(years.getByRole("listitem")).toHaveCount(3);
  // The browser swaps other colors for the page's own, which hides the bar.
  const colors = await years.locator(".bar").evaluateAll((bars) => {
    const text = document.createElement("span");
    text.style.color = "CanvasText";
    document.body.append(text);
    return [text, ...bars].map((element, i) =>
      i === 0
        ? getComputedStyle(element).color
        : getComputedStyle(element).backgroundColor,
    );
  });
  expect(new Set(colors).size).toBe(1);
});

test("reads out any month by keyboard, pointer or table", async ({ page }) => {
  await open(page);
  await search(page);
  await expect(card(page)).toContainText("January 2026: 5 nearby, 1,200 citywide");
  const slider = card(page).getByLabel("Pick a month");
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(card(page)).toContainText("December 2025: 0 nearby, 380 citywide");
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    "December 2025: 0 nearby, 380 citywide",
  );
  await card(page).locator(".plot").first().hover({ position: { x: 1, y: 40 } });
  await expect(card(page)).toContainText("November 2025: 2 nearby, 400 citywide");
  await card(page).getByText("Show every month as a table").click();
  await expect(page.getByRole("row", { name: /December 2025/ })).toHaveText(
    "December 20250380",
  );
});

test("draws the monthly line to scale", async ({ page }) => {
  await open(page);
  await search(page);
  // Nearby runs from 0 to 5 and citywide from 0 to 2,000. 100 is the bottom.
  const lines = card(page).locator("polyline");
  await expect(lines.nth(0)).toHaveAttribute("points", "0,60 50,100 100,0");
  await expect(lines.nth(1)).toHaveAttribute("points", "0,80 50,81 100,40");
});

test("leaves out charts that have no history to draw", async ({ page }) => {
  await open(page, {
    report: {
      nearby: { ...REPORT.nearby, past: [], past_average: null },
      months: [],
    },
  });
  await search(page);
  await expect(card(page)).toContainText("12 building permits");
  await expect(card(page).getByText("past years")).toHaveCount(0);
  await expect(card(page).getByText("Month by month")).toHaveCount(0);
});

test("offers 60 days", async ({ page }) => {
  const asked = await open(page);
  await page.getByLabel("60 days").check();
  await search(page);
  await expect.poll(() => asked.map((a) => a.days)).toEqual(["60"]);
});
