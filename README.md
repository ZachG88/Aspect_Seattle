# Aspect Seattle
See what is actually happening around any Seattle address, with a source for every number.

## Current status

[![CI on dev](https://github.com/ZachG88/Aspect_Seattle/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/ZachG88/Aspect_Seattle/actions/workflows/ci.yml?query=branch%3Adev)

**Last updated:** December 22, 2026, 4:35 PM Pacific, in [PR 9](https://github.com/ZachG88/Aspect_Seattle/pull/9)

**Now:** building permits, the first of four layers. The data downloads into the database and the API serves it. Address search is merged but has serious problems to fix. The site shows no data yet.

This section describes the `dev` branch and changes when a pull request merges. For anything newer, see the [open pull requests](https://github.com/ZachG88/Aspect_Seattle/pulls) and [recent merges](https://github.com/ZachG88/Aspect_Seattle/pulls?q=is%3Apr+is%3Amerged+sort%3Aupdated-desc).

### Build steps

| Step | Status |
|---|---|
| 1. Repo setup, schema and tests | ✅ Done ([PR 1](https://github.com/ZachG88/Aspect_Seattle/pull/1)) |
| 2. Building permits, start to finish | 🔨 In progress |
| 3. Remaining three layers | Not started |
| 4. "What changed" view and citywide comparisons | Not started, except permit comparisons in the API |
| 5. Plain-English summary | Not started |
| 6. Public launch and feedback | Not started |

### Layers

| Layer | Source checked | Ingestion | API | Card and map |
|---|---|---|---|---|
| Building permits | ✅ Done | ✅ Done ([PR 4](https://github.com/ZachG88/Aspect_Seattle/pull/4)) | ⚠️ Merged, [tests to add](https://github.com/ZachG88/Aspect_Seattle/pull/6#issuecomment-7973577290) ([PR 6](https://github.com/ZachG88/Aspect_Seattle/pull/6)) | 🔨 Built, no pull request yet |
| Street conditions | ✅ Done | Not started | Not started | Not started |
| Fire and medical activity | ✅ Done | Not started | Not started | Not started |
| Transit | Partly: agency feeds not opened yet | Not started | Not started | Not started |

Address search, which every card needs, is ⚠️ merged with [five serious review findings](https://github.com/ZachG88/Aspect_Seattle/pull/8#pullrequestreview-6471116235) to fix ([PR 8](https://github.com/ZachG88/Aspect_Seattle/pull/8)).

### Needs Zach

- Confirm the permit metric definitions in [PR 6](https://github.com/ZachG88/Aspect_Seattle/pull/6), such as "nearby" meaning within half a mile.
- Confirm you are comfortable sending the addresses people type to the U.S. Census Bureau, which finds their location ([PR 8](https://github.com/ZachG88/Aspect_Seattle/pull/8)).

### Up next

1. Add the missing permits API tests its review found. The review found no wrong numbers.
2. Fix the address search findings, then open the permit card and map.
3. Start the remaining three layers.

### Known gaps

- Address search can match an address in another city to one in Seattle, and by default the server log records typed addresses beside visitors' IP addresses. Fix both before launch.
- Nothing refreshes the data nightly yet. That needs a choice of host.
- Permit data is treated as complete through the day before the city's last update. That rests on one observed update, so check more before showing the latest days as complete.
- The transit terms do not say whether computing measures counts as changing the data. Ask Sound Transit before launch.

## Why

Neighborhood sites tend to boil a place down to a score. This project shows the evidence instead: what is being built, what neighbors are reporting, how often emergency crews respond, and how good transit really is.

## Who it is for

1. **Residents (version 1).** "What is changing near me, and is it unusual?"
2. **Journalists, statisticians and developers (later).** The same data through a documented API, bulk downloads and published methods.

Both use the same API, so the site never shows a number that a researcher cannot reproduce.

## Principles

- **Every number has a source.** Show the dataset, time window and last update.
- **Always give a comparison.** Show the citywide figure and the same area's past.
- **Say what the data misses.** More service requests may mean more engaged neighbors, not worse streets.
- **No overall neighborhood score.** Users choose the layers they care about.
- **No individual-level views.** Do not show names or build profiles of people or households.
- **Fire and medical calls appear only as area totals.** The source lists exact addresses beside medical call types, so never show a single call, its address or its point on the map.
- **Money never changes the data.** Any future sponsorship is labeled and kept separate from the findings.

## Version 1

A resident enters an address and gets:

- A map of activity within a chosen distance (default: half a mile)
- Four cards: change, street conditions, fire and medical activity, transit
- A "what changed" view covering the last 30 days, 90 days and year
- A short plain-English summary built only from the computed numbers

**Not in version 1:** user accounts, email alerts, crime data, forecasts, home prices, advertising, other cities.

## Data sources

| Layer | Dataset | ID |
|---|---|---|
| Change | Seattle Building Permits | `76t5-zqzr` |
| Street conditions | Seattle Customer Service Requests | `5ngg-rpne` |
| Fire and medical activity | Seattle Real Time Fire 911 Calls | `kzjm-xkqj` |
| Transit | Separate GTFS Schedule feeds from the agencies serving Seattle, [listed here](docs/data-sources.md#replacement-feeds) | n/a |

IDs refer to Seattle's open data portal. Transit uses separate feeds because Sound Transit is [retiring its consolidated file](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/consolidated-schedule-decommissioning) at the end of 2026. Before building each layer, confirm its columns, location accuracy, refresh schedule, and terms for commercial use and attribution. Record the answers in `docs/data-sources.md`.

## Proposed architecture

```
Public datasets -> Python ingestion -> Postgres + PostGIS -> API -> Website
                                                               \-> Researchers (later)
```

- **Ingestion:** Python, one module per dataset, scheduled nightly
- **Storage:** Postgres with PostGIS
- **API:** FastAPI, versioned from the start (`/v1/...`)
- **Website:** Next.js, TypeScript and MapLibre

```
ingest/    one module per dataset
api/       metrics and endpoints
web/       resident site
db/        connection and schema migrations, shared by ingest/ and api/
docs/      data sources and methods
tests/     fixtures and shared tests
```

## Definition of done for version 1

- [ ] Any valid Seattle address returns all four cards or a clear "no data" message
- [ ] Every number shows its source, time window and last update
- [ ] Metric calculations are tested against small, hand-checked fixtures
- [ ] Re-running ingestion does not create duplicates
- [ ] A failed refresh keeps the old data and shows its age
- [ ] The summary contains no number that is missing from the API response
- [ ] The site works on a phone and with a keyboard

## Build order

1. Repo setup, database schema and automated tests
2. Building permits from start to finish: ingestion, API, card and map
3. Remaining three layers, in parallel
4. "What changed" view and citywide comparisons
5. Plain-English summary
6. Public launch and resident feedback

## Later

- Saved places and a neighborhood email digest
- Public API, bulk downloads, versioned snapshots and a methods page
- Labeled local business sponsorships
- More layers, including crime if location quality and context can be handled well

## Development

Needs Docker, [uv](https://docs.astral.sh/uv/) and Node 22.

```
cp .env.example .env
docker compose up -d --wait
uv run --env-file .env python -m db.migrate
uv run --env-file .env python -m ingest.building_permits   # about a minute
uv run --env-file .env pytest
uv run --env-file .env uvicorn api.main:app --reload   # http://localhost:8000/v1/health
cd web && npm ci && npm run dev                        # http://localhost:3000
```

Schema changes go in a new numbered file in `db/migrations/`. Never edit one that has been merged.

## Secrets

Keep API keys in the host's settings. Never commit them.
