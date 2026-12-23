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
  permits: Array.from({ length: 12 }, (_, i) => permit(`P${i}`, "alteration")),
};

type Options = {
  address?: (route: Route) => Promise<void>;
  report?: object;
  map?: boolean;
};

/** Answer every request the page makes, so no test reaches a live site. */
async function open(page: Page, options: Options = {}) {
  const asked: { days: string | null; latitude: string | null }[] = [];
  await page.route(
    (url) => url.hostname !== "localhost",
    (route) =>
      options.map === false
        ? route.abort()
        : route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  );
  await page.route(
    "**/v1/address",
    options.address ?? ((route) => route.fulfill({ json: { matches: [PINE] } })),
  );
  await page.route("**/v1/building-permits?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push({ days: query.get("days"), latitude: query.get("latitude") });
    return route.fulfill({ json: { ...REPORT, ...options.report } });
  });
  await page.goto("/");
  return asked;
}

async function search(page: Page, text = "1 Pine St") {
  await page.getByLabel("Seattle address").fill(text);
  await page.keyboard.press("Enter");
}

const card = (page: Page) => page.getByRole("region", { name: "Change" });

test("shows each number with its comparison, dates and source", async ({
  page,
}) => {
  await open(page);
  await search(page);
  await expect(page.getByRole("status").first()).toContainText(PINE.address);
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
    "Dec 22, 2026, 4:18 PM Seattle time",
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
  expect(asked).toEqual([{ days: "90", latitude: "47.65" }]);
});

test("changing the period asks for new figures", async ({ page }) => {
  const asked = await open(page);
  await search(page);
  await expect(card(page)).toBeVisible();
  await page.getByLabel("1 year").check();
  await expect.poll(() => asked.map((a) => a.days)).toEqual(["90", "365"]);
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
  await open(page, { map: false });
  await search(page);
  await expect(page.getByText("The map could not be loaded")).toBeVisible();
  await expect(card(page)).toContainText("12 building permits");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBe(0);
});

test("draws permits on the map and describes the ones clicked", async ({ page }) => {
  await open(page);
  await search(page);
  const map = page.getByRole("region", { name: /Map of permits/ });
  await expect(map.locator("canvas")).toBeVisible();
  // The made-up permits sit just north-west of the centre of the map.
  await expect(async () => {
    const box = (await map.boundingBox())!;
    for (let x = 0; x <= 40; x += 5)
      for (let y = 0; y <= 60; y += 5) {
        await page.mouse.click(
          box.x + box.width / 2 - x,
          box.y + box.height / 2 - y,
        );
        if (await page.locator(".maplibregl-popup").count()) return;
      }
    throw new Error("no permit was clicked");
  }).toPass();
  await expect(page.locator(".maplibregl-popup")).toContainText(
    "Addition or alteration, issued Dec 1, 2026.",
  );
});
