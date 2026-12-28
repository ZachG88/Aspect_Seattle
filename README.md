# Aspect Seattle
See what is actually happening around any Seattle address, with a source for every number.

## Current status

[![CI on dev](https://github.com/ZachG88/Aspect_Seattle/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/ZachG88/Aspect_Seattle/actions/workflows/ci.yml?query=branch%3Adev)

**Last updated:** December 28, 2026, 11:04 AM Pacific, in [PR 82](https://github.com/ZachG88/Aspect_Seattle/pull/82)

**Now:** all four layers work from start to finish: street requests, fire and medical activity, transit, and building permits. All four are on `main` ([PR 31](https://github.com/ZachG88/Aspect_Seattle/pull/31)), with everything up to [PR 58](https://github.com/ZachG88/Aspect_Seattle/pull/58) ([PR 62](https://github.com/ZachG88/Aspect_Seattle/pull/62)). PRs 60, 61 and later are only on `dev`. A map of Seattle needs no address ([PR 41](https://github.com/ZachG88/Aspect_Seattle/pull/41)). It colors the city's 94 neighborhoods by how each layer compares with the average of past years, which it names, or by transit trips. Open one for its figures, and choose Street requests to see the blocks with the most. Searching an address shows street requests, transit stops and permits on a map, and a card for each layer. Fire and medical calls appear only as area totals: exact on their card, and as ranges for quarter-mile squares on the map. The street, fire and medical, and permit cards compare with past years and the whole city, and chart each past year and the last 60 months. The transit card compares with the middle Seattle address and charts trips by hour, because schedules have no past data. A "What changed" view above the map also shows how each of those three layers changed over 30, 60 and 90 days and a year, and whether that is unusual for Seattle. The site has the "Shoreline" look Zach picked, with building permits after the living conditions ([PR 38](https://github.com/ZachG88/Aspect_Seattle/pull/38)). You can also compare up to four places side by side, addresses ([PR 37](https://github.com/ZachG88/Aspect_Seattle/pull/37)) or neighborhoods ([PR 43](https://github.com/ZachG88/Aspect_Seattle/pull/43)). Every page has one header, with a search box that suggests neighborhoods, a way back to the start, and links to the map and the comparison. The map leads with what is highest or rose the most, and names neighborhoods on hover and when zoomed in ([PR 56](https://github.com/ZachG88/Aspect_Seattle/pull/56)). An address's page keeps its map beside the figures on a wide screen, names the neighborhood it is in, and compares the two in one click ([PR 45](https://github.com/ZachG88/Aspect_Seattle/pull/45)). The comparison leads with how much each place changed, and offers places to begin with ([PR 46](https://github.com/ZachG88/Aspect_Seattle/pull/46)). Phase 2 has begun with parks, for addresses and neighborhoods ([PR 47](https://github.com/ZachG88/Aspect_Seattle/pull/47)). An address's page, the main map and the comparison show them ([PR 49](https://github.com/ZachG88/Aspect_Seattle/pull/49)). Median home prices, for houses, townhouses and condos, are on the main map, the address page and the comparison ([PR 52](https://github.com/ZachG88/Aspect_Seattle/pull/52)). An address's page also shows places to visit nearby: museums and sights, viewpoints, libraries and farmers markets ([PR 51](https://github.com/ZachG88/Aspect_Seattle/pull/51)). The main map and the comparison show them too ([PR 54](https://github.com/ZachG88/Aspect_Seattle/pull/54)). Both maps also draw transit routes as thin lines, thicker for rail and frequent buses, and mark fire stations ([PR 50](https://github.com/ZachG88/Aspect_Seattle/pull/50)). An address's page also shows apartment rents and vacancy in its census tract ([PR 55](https://github.com/ZachG88/Aspect_Seattle/pull/55)). It shows homes for sale in its zip code too ([PR 57](https://github.com/ZachG88/Aspect_Seattle/pull/57)). It counts shops and restaurants within half a mile as well ([PR 60](https://github.com/ZachG88/Aspect_Seattle/pull/60)), and the main map and the comparison show them too ([PR 63](https://github.com/ZachG88/Aspect_Seattle/pull/63)). Each address and neighborhood opens with a few plain-English sentences on what is changing, written by fixed rules from the figures on the page ([PR 61](https://github.com/ZachG88/Aspect_Seattle/pull/61)). A neighborhood also opens with what stands out there, links to the ones next door, and a "Surprise me" button ([PR 65](https://github.com/ZachG88/Aspect_Seattle/pull/65)). "Find your kind of place" lights up the neighborhoods that have everything you pick, such as a view and plenty of coffee ([PR 66](https://github.com/ZachG88/Aspect_Seattle/pull/66)). The site opens on a welcome page with a drawing of the city, ideas for a day out, and neighborhoods to wander, with the map one click away ([PR 67](https://github.com/ZachG88/Aspect_Seattle/pull/67)). A short guessing game asks how well you know the neighborhoods ([PR 68](https://github.com/ZachG88/Aspect_Seattle/pull/68)). An address's page now shares the neighborhood pages' look, with its neighborhood's outline and an icon on each card ([PR 69](https://github.com/ZachG88/Aspect_Seattle/pull/69)). The maps of a neighborhood and of an address are now calm: the surroundings fade, a few dots mark the blocks with the most street requests, and an address's map shows one topic at a time ([PR 70](https://github.com/ZachG88/Aspect_Seattle/pull/70)). Topics now follow what people look for, with home prices first ([PR 71](https://github.com/ZachG88/Aspect_Seattle/pull/71)). An open neighborhood now has a plain outline with its own prices, shops, parks, routes, places, stations or permits drawn inside, each with a name or links, and shading is only for comparing neighborhoods ([PR 72](https://github.com/ZachG88/Aspect_Seattle/pull/72)). The welcome page's Seattle is on the other pages too: a skyline behind each place's name, a small ferry that sails along the header, another that crosses while something loads, and a mountain and ferry logo ([PR 73](https://github.com/ZachG88/Aspect_Seattle/pull/73)). An open neighborhood also suggests up to three places like it, farther away than next door, and says what they share ([PR 74](https://github.com/ZachG88/Aspect_Seattle/pull/74)). The site is not online yet. Each topic on an address's page opens to its main figure, with its tables and charts one click away ([PR 75](https://github.com/ZachG88/Aspect_Seattle/pull/75)). The fire and medical squares on an address's map are now a quiet plum that stays apart from the water ([PR 76](https://github.com/ZachG88/Aspect_Seattle/pull/76)). Pages fit the smallest phones, and an address's page says why it is gone after a reload ([PR 77](https://github.com/ZachG88/Aspect_Seattle/pull/77)). The search box understands short names, nicknames such as SLU, and misspellings of neighborhoods ([PR 78](https://github.com/ZachG88/Aspect_Seattle/pull/78)). Two places compared on a phone sit side by side ([PR 79](https://github.com/ZachG88/Aspect_Seattle/pull/79)). Every page opens at its top, and the header no longer covers what the keyboard selects ([PR 80](https://github.com/ZachG88/Aspect_Seattle/pull/80)). A name searched while the page loads now waits for the neighborhoods, and lists every match ([PR 81](https://github.com/ZachG88/Aspect_Seattle/pull/81)). The search box also finds sights such as the Space Needle, and opens each one's card on the map ([PR 82](https://github.com/ZachG88/Aspect_Seattle/pull/82)).

This section describes the `dev` branch and changes when a pull request merges. For anything newer, see the [open pull requests](https://github.com/ZachG88/Aspect_Seattle/pulls) and [recent merges](https://github.com/ZachG88/Aspect_Seattle/pulls?q=is%3Apr+is%3Amerged+sort%3Aupdated-desc).

### Build steps

| Step | Status |
|---|---|
| 1. Repo setup, schema and tests | ✅ Done ([PR 1](https://github.com/ZachG88/Aspect_Seattle/pull/1)) |
| 2. Building permits, start to finish | ✅ Done ([PR 12](https://github.com/ZachG88/Aspect_Seattle/pull/12) added the card and map) |
| 3. Remaining three layers | ✅ Done: street requests ([PR 24](https://github.com/ZachG88/Aspect_Seattle/pull/24)), fire and medical activity ([PR 28](https://github.com/ZachG88/Aspect_Seattle/pull/28)) and transit ([PR 29](https://github.com/ZachG88/Aspect_Seattle/pull/29)). The API, page and map have shared code for all layers ([PR 20](https://github.com/ZachG88/Aspect_Seattle/pull/20)) |
| 4. "What changed" view and citywide comparisons | ✅ Done ([PR 33](https://github.com/ZachG88/Aspect_Seattle/pull/33)). Here is [what counts as unusual](docs/data-sources.md#what-counts-as-unusual) |
| 5. Plain-English summary | ✅ Done ([PR 61](https://github.com/ZachG88/Aspect_Seattle/pull/61)). Here are [its rules](docs/data-sources.md#the-plain-english-summary) |
| 6. Public launch and feedback | Not started |

### Layers

| Layer | Source checked | Ingestion | API | Card and map |
|---|---|---|---|---|
| Building permits | ✅ Done | ✅ Done ([PR 4](https://github.com/ZachG88/Aspect_Seattle/pull/4)) | ✅ Done ([PR 6](https://github.com/ZachG88/Aspect_Seattle/pull/6), more tests in [PR 11](https://github.com/ZachG88/Aspect_Seattle/pull/11)) | ✅ Done ([PR 12](https://github.com/ZachG88/Aspect_Seattle/pull/12), charts in [PR 19](https://github.com/ZachG88/Aspect_Seattle/pull/19)) |
| Street requests | ✅ Done | ✅ Done ([PR 16](https://github.com/ZachG88/Aspect_Seattle/pull/16)) | ✅ Done ([PR 23](https://github.com/ZachG88/Aspect_Seattle/pull/23)) | ✅ Done ([PR 24](https://github.com/ZachG88/Aspect_Seattle/pull/24), charts in [PR 27](https://github.com/ZachG88/Aspect_Seattle/pull/27)) |
| Fire and medical activity | ✅ Done | ✅ Done ([PR 17](https://github.com/ZachG88/Aspect_Seattle/pull/17)) | ✅ Done ([PR 25](https://github.com/ZachG88/Aspect_Seattle/pull/25)) | ✅ Done ([PR 28](https://github.com/ZachG88/Aspect_Seattle/pull/28), map squares in [PR 35](https://github.com/ZachG88/Aspect_Seattle/pull/35)) |
| Transit | ✅ Done ([what we found](docs/data-sources.md#replacement-feeds)) | ✅ Done ([PR 18](https://github.com/ZachG88/Aspect_Seattle/pull/18)) | ✅ Done ([PR 26](https://github.com/ZachG88/Aspect_Seattle/pull/26)) | ✅ Done ([PR 29](https://github.com/ZachG88/Aspect_Seattle/pull/29), charts in [PR 30](https://github.com/ZachG88/Aspect_Seattle/pull/30), route lines in [PR 50](https://github.com/ZachG88/Aspect_Seattle/pull/50)) |
| Parks (phase 2) | ✅ Done ([what we found](docs/data-sources.md#parks)) | ✅ Done ([PR 47](https://github.com/ZachG88/Aspect_Seattle/pull/47)) | ✅ Done ([PR 47](https://github.com/ZachG88/Aspect_Seattle/pull/47)) | ✅ Done ([PR 49](https://github.com/ZachG88/Aspect_Seattle/pull/49)) |
| Home prices (phase 2) | ✅ Done ([what we found](docs/data-sources.md#home-sales)) | ✅ Done ([PR 48](https://github.com/ZachG88/Aspect_Seattle/pull/48)) | ✅ Done ([PR 48](https://github.com/ZachG88/Aspect_Seattle/pull/48)) | ✅ Done ([PR 52](https://github.com/ZachG88/Aspect_Seattle/pull/52)) |
| Apartment rents (phase 2) | ✅ Done ([what we found](docs/data-sources.md#apartment-rents-and-vacancy)) | ✅ Done ([PR 55](https://github.com/ZachG88/Aspect_Seattle/pull/55)) | ✅ Done for addresses ([PR 55](https://github.com/ZachG88/Aspect_Seattle/pull/55)) | ✅ Done on the address page ([PR 55](https://github.com/ZachG88/Aspect_Seattle/pull/55)) |
| Homes for sale (phase 2) | ✅ Done ([what we found](docs/data-sources.md#homes-for-sale)) | ✅ Done ([PR 57](https://github.com/ZachG88/Aspect_Seattle/pull/57)) | ✅ Done for addresses ([PR 57](https://github.com/ZachG88/Aspect_Seattle/pull/57)) | ✅ Done on the address page ([PR 57](https://github.com/ZachG88/Aspect_Seattle/pull/57)) |
| Places to visit (phase 2) | ✅ Done ([what we found](docs/data-sources.md#places-to-visit)) | ✅ Done ([PR 51](https://github.com/ZachG88/Aspect_Seattle/pull/51)) | ✅ Done ([PR 51](https://github.com/ZachG88/Aspect_Seattle/pull/51), neighborhoods in [PR 54](https://github.com/ZachG88/Aspect_Seattle/pull/54)) | ✅ Done ([PR 51](https://github.com/ZachG88/Aspect_Seattle/pull/51), main map and comparison in [PR 54](https://github.com/ZachG88/Aspect_Seattle/pull/54)) |
| Shops and restaurants (phase 2) | ✅ Done ([what we found](docs/data-sources.md#shops-and-restaurants)) | ✅ Done ([PR 60](https://github.com/ZachG88/Aspect_Seattle/pull/60)) | ✅ Done ([PR 60](https://github.com/ZachG88/Aspect_Seattle/pull/60), neighborhoods in [PR 63](https://github.com/ZachG88/Aspect_Seattle/pull/63)) | ✅ Done ([PR 60](https://github.com/ZachG88/Aspect_Seattle/pull/60), main map and comparison in [PR 63](https://github.com/ZachG88/Aspect_Seattle/pull/63)) |

Address search, which every card needs, is ready in the API ([PR 10](https://github.com/ZachG88/Aspect_Seattle/pull/10)). It uses the city's own address list, stored in our database, so typed addresses never leave our server.

### Needs Zach

- Try places to visit, using the steps in [PR 51](https://github.com/ZachG88/Aspect_Seattle/pull/51) and [PR 54](https://github.com/ZachG88/Aspect_Seattle/pull/54), and say what is missing from our [list of museums and sights](ingest/attractions.csv). Claude chose the kinds and measures.
- Try street requests, using the steps in [PR 24](https://github.com/ZachG88/Aspect_Seattle/pull/24).
- Try the "What changed" view, using the steps in [PR 33](https://github.com/ZachG88/Aspect_Seattle/pull/33).
- Try comparing addresses and neighborhoods, using the steps in [PR 46](https://github.com/ZachG88/Aspect_Seattle/pull/46). Claude chose the newest design overnight.
- Try the transit card and map, using the steps in [PR 29](https://github.com/ZachG88/Aspect_Seattle/pull/29).
- Try the new main map, using the steps in [PR 41](https://github.com/ZachG88/Aspect_Seattle/pull/41).
- Try your five changes to the main page, using the steps in [PR 56](https://github.com/ZachG88/Aspect_Seattle/pull/56). Claude chose the wording and which increases to leave out as too small.
- Try the new header and first page, using the steps in [PR 44](https://github.com/ZachG88/Aspect_Seattle/pull/44). Claude chose the design overnight, so say what to change.
- Try the new address page, using the steps in [PR 45](https://github.com/ZachG88/Aspect_Seattle/pull/45). Claude chose this design too.
- Look over the new colors, font and card order, using the steps in [PR 38](https://github.com/ZachG88/Aspect_Seattle/pull/38).
- Try the route lines and fire stations, using the steps in [PR 50](https://github.com/ZachG88/Aspect_Seattle/pull/50). Claude chose the design, so say what to change.
- Try parks on the main map and an address's page, using the steps in [PR 49](https://github.com/ZachG88/Aspect_Seattle/pull/49). Claude chose how parks are counted and shown, so say what to change.
- Try home prices, using the steps in [PR 52](https://github.com/ZachG88/Aspect_Seattle/pull/52). Claude chose the measures and design, listed there, so say what to change.
- Try apartment rents, using the steps in [PR 55](https://github.com/ZachG88/Aspect_Seattle/pull/55). Claude chose the measures and design.
- Read the plain-English summaries, using the steps in [PR 61](https://github.com/ZachG88/Aspect_Seattle/pull/61). Claude chose the wording and rules.
- Try homes for sale, using the steps in [PR 57](https://github.com/ZachG88/Aspect_Seattle/pull/57). Claude chose the measures and design.
- Try shops and restaurants, using the steps in [PR 60](https://github.com/ZachG88/Aspect_Seattle/pull/60) and [PR 63](https://github.com/ZachG88/Aspect_Seattle/pull/63). Claude chose the source, kinds and measures.
- Try what stands out, next door and "Surprise me", using the steps in [PR 65](https://github.com/ZachG88/Aspect_Seattle/pull/65). Claude chose the rules and design.
- Try "Find your kind of place", using the steps in [PR 66](https://github.com/ZachG88/Aspect_Seattle/pull/66). Claude chose the picks and Zach approved the rules.
- Try the welcome page, using the steps in [PR 67](https://github.com/ZachG88/Aspect_Seattle/pull/67). Claude chose the design. Photos of real places would need pictures from Zach.
- Try the guessing game, using the steps in [PR 68](https://github.com/ZachG88/Aspect_Seattle/pull/68). Claude chose the questions and Zach approved the rules.
- Try the new look of the address page, using the steps in [PR 69](https://github.com/ZachG88/Aspect_Seattle/pull/69). Claude chose the design.
- Try the tabs on a neighborhood's map, using the steps in [PR 72](https://github.com/ZachG88/Aspect_Seattle/pull/72). Claude chose what each tab draws, and Zach chose the shop dots.
- Look over the Seattle drawings, the ferry and the logo, using the steps in [PR 73](https://github.com/ZachG88/Aspect_Seattle/pull/73). Zach picked the logo.
- Try the shorter address page, using the steps in [PR 75](https://github.com/ZachG88/Aspect_Seattle/pull/75). Claude chose what each topic shows before it is opened.
- Look at the quieter fire and medical squares, using the steps in [PR 76](https://github.com/ZachG88/Aspect_Seattle/pull/76). Claude chose the color and to quieten this map.
- Try "Places like this one", using the steps in [PR 74](https://github.com/ZachG88/Aspect_Seattle/pull/74). Claude chose the look, and Zach approved the rule.
- Try the site on your phone's width, using the steps in [PR 77](https://github.com/ZachG88/Aspect_Seattle/pull/77). Claude chose the wording and the shorter price labels.
- Try searching "cap hill", "SLU" and "Freemont", using the steps in [PR 78](https://github.com/ZachG88/Aspect_Seattle/pull/78). Claude chose the nicknames.
- Compare two places on your phone, using the steps in [PR 79](https://github.com/ZachG88/Aspect_Seattle/pull/79). Claude chose to keep three or more places stacked.
- Move between pages and tab back up a long one, using the steps in [PR 80](https://github.com/ZachG88/Aspect_Seattle/pull/80). Claude chose that going back opens a page at its top.
- Search "Park" and "Capital Hill", using the steps in [PR 81](https://github.com/ZachG88/Aspect_Seattle/pull/81). Claude chose the wording.
- - Try searching "Space Needle" and "Kerry Park", using the steps in [PR 82](https://github.com/ZachG88/Aspect_Seattle/pull/82). Claude chose which places can be found and what opens.
- Before launch, send Sound Transit a question about its data terms. A draft is in the transit thread.

### Up next

Zach is trying the new map tabs and the Seattle look on `dev`. Photos of real places on the welcome page need pictures from Zach. The rest of the ideas are under [Also planned](#also-planned).

### Known gaps

- Shops and restaurants come from business licenses, so some have closed, and some "other shops" are offices or sell only online. The license map and the land use map we use to leave out homes state no license. Confirm both with the city before launch. See [the limits](docs/data-sources.md#shops-and-restaurants).
- Our list of museums and sights is checked by hand, so it goes out of date unless someone checks it again. Theaters and stadiums are not in it.
- Before launch, store the places to visit in each neighborhood or let browsers keep them. The API works them out again each time the main page loads, which takes about half a second.
- The city's lists of viewpoints, libraries and farmers markets state no license. Confirm their terms with the city before launch.
- **Home prices cannot go live yet.** King County's site asks for written permission before its content is published. Zach asked on December 23, 2026. Do not put the site online with home prices until the county agrees. See [the terms](docs/data-sources.md#home-sales).
- **Homes for sale cannot go live yet.** Nobody has read Zillow's full terms, so confirm that they allow this site. Zach chose on December 23, 2026 to build first. See [the terms](docs/data-sources.md#homes-for-sale).
- Home prices stop about four weeks before the county's latest file, because sales take that long to reach it.
- Apartment rents are for a whole census tract and year, and no neighborhood has a figure. The city calls them both a median and an average, so ask it which. See [the limits](docs/data-sources.md#apartment-rents-and-vacancy).
- Many neighborhoods hide some fire and medical figures, because small totals could point to a single call. Over 90 days, 2 of 94 hide their total and 41 hide the fire group. See [the rules](docs/data-sources.md#neighborhoods).
- The [neighborhood outlines](docs/data-sources.md#neighborhoods) are the city's, but not official, and their areas include lakes such as Green Lake. Records up to 25 meters outside an outline count in the nearest neighborhood, and a few of those are just outside Seattle.
- Before launch, keep search locations out of the server logs and limit how often one visitor can search. See [what we keep about searches](docs/data-sources.md#address-search).
- A comparison says whether an address's change is unusual, but not a neighborhood's. That rule is set for addresses only.
- A comparison is lost when the page reloads and cannot be shared as a link, because a link would put addresses in a URL.
- The city last edited its [fire station list](docs/data-sources.md#fire-stations) in November 2023, and it states no license. The point for Station 31 is its interim site and will be wrong once its new building opens, unless the city updates the list.
- The dots, squares, route lines, parks and fire stations on the maps cannot be reached by keyboard. The transit card lists the routes, but nothing lists the stations. The cards and the neighborhood panel give the totals, but not each block's or square's.
- The map of a neighborhood marks its ten busiest blocks at most.
- "Places like this one" compares only food and drink, park, transit and sights, so it can pair a port with a quiet residential area. See [the limits](docs/data-sources.md#places-like-this-one).
- The dots for shops come from OpenStreetMap, so they differ from the counts, which come from business licenses. See [shops on the maps](docs/data-sources.md#shops-on-the-maps).
- Over half of the fire and medical squares near a typical address are blank, because their calls could point to one place. See [the rules](docs/data-sources.md#real-time-fire-911-calls).
- The city's address list states no license. Confirm its terms with the city before launch.
- Nothing refreshes the data nightly yet. That needs a choice of host.
- Permit data is treated as complete through the day before the city's last update. That rests on one observed update, so check more before showing the latest days as complete.
- Fire and medical call groups go by what each type's name says, because the city publishes no list. Ask the Fire Department to confirm them before launch. If the city renames a common type, the load stops until we add the new name.
- The transit terms do not say whether computing measures counts as changing the data. Ask Sound Transit before launch.
- Before the transit API is public, it needs to pass on the [data terms](docs/data-sources.md#puget-sound-consolidated-gtfs-schedule), because anyone who gets the data from us must get the same terms.
- Two common types of medical call stop appearing after May 31, 2025. The "What changed" view can call a drop in calls unusual when part of it is that change. It says so below the figures.
- The city's park lists state no license, and do not say what is in parks run by others, such as Seattle Center. See [how parks are counted](docs/data-sources.md#parks).
- Transit schedules cover only current and coming service, so the transit card cannot compare with past years. The agency feeds also leave out Amtrak.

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

A resident explores a map of the city by neighborhood, or enters an address and gets:

- A map of activity within a chosen distance (default: half a mile)
- Four cards: street requests, fire and medical activity, transit, change
- A "what changed" view covering the last 30, 60 and 90 days and year, with charts of past years
- A short plain-English summary built only from the computed numbers

**Not in version 1:** user accounts, email alerts, crime data, forecasts, home prices, advertising, other cities.

## Data sources

| Layer | Dataset | ID |
|---|---|---|
| Change | Seattle Building Permits | `76t5-zqzr` |
| Street requests | Seattle Customer Service Requests | `5ngg-rpne` |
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

## Later (phase 2)

### Next up

Planned for December 23, 2026. The aim is a site people can explore and compare with, not only look up an address. Confirm each new source's coverage, cost and terms before building it.

- **Start from a map of Seattle:** done in [PR 41](https://github.com/ZachG88/Aspect_Seattle/pull/41).
- **Compare places:** done for up to four addresses in [PR 37](https://github.com/ZachG88/Aspect_Seattle/pull/37), and for neighborhoods in [PR 43](https://github.com/ZachG88/Aspect_Seattle/pull/43).
- **Housing:** median prices and homes available. Median prices are done in [PR 48](https://github.com/ZachG88/Aspect_Seattle/pull/48) and [PR 52](https://github.com/ZachG88/Aspect_Seattle/pull/52). Homes for sale are in [PR 57](https://github.com/ZachG88/Aspect_Seattle/pull/57), and need Zillow's terms confirmed before launch.
- **Parks and attractions:** public parks and things to visit nearby. Parks are done in [PR 47](https://github.com/ZachG88/Aspect_Seattle/pull/47) and [PR 49](https://github.com/ZachG88/Aspect_Seattle/pull/49). Places to visit are done, for addresses in [PR 51](https://github.com/ZachG88/Aspect_Seattle/pull/51) and for neighborhoods in [PR 54](https://github.com/ZachG88/Aspect_Seattle/pull/54).

### Also planned

- **Nearby places:** a card counting coffee shops, restaurants and other businesses within half a mile, by type, compared with the rest of the city. Done in [PR 60](https://github.com/ZachG88/Aspect_Seattle/pull/60) and [PR 63](https://github.com/ZachG88/Aspect_Seattle/pull/63), from the city's business licenses.
  - It shows how many places exist, not how many people visit, so it is not a busyness score.
  - Possible paid addition: ratings and one-line review summaries, from a provider such as Google or Yelp. Confirm the cost and the terms for storing and summarizing reviews first.
- Saved places and a neighborhood email digest
- Chart data as tables and data export, with the developer edition
- Public API, bulk downloads, versioned snapshots and a methods page
- Labeled local business sponsorships
- More layers, including crime if location quality and context can be handled well

## Development

Needs Docker, [uv](https://docs.astral.sh/uv/) and Node 22. If Docker Desktop is open but Terminal on a Mac says `docker: command not found`, run `export PATH="$PATH:/Applications/Docker.app/Contents/Resources/bin"`.

```
cp .env.example .env
docker compose up -d --wait
uv run --env-file .env python -m db.migrate
uv run --env-file .env python -m ingest.addresses          # about two minutes, before the others
uv run --env-file .env python -m ingest.neighborhoods      # about a minute if the data below is loaded
uv run --env-file .env python -m ingest.building_permits   # about a minute
uv run --env-file .env python -m ingest.service_requests   # about two minutes
uv run --env-file .env python -m ingest.fire_calls         # about two minutes
uv run --env-file .env python -m ingest.transit            # about a minute
uv run --env-file .env python -m ingest.fire_stations      # a few seconds
uv run --env-file .env python -m ingest.parks              # a few seconds
uv run --env-file .env python -m ingest.attractions        # a few seconds
uv run --env-file .env python -m ingest.businesses         # about a minute
uv run --env-file .env python -m ingest.home_sales         # about three minutes, for a 150 MB file
uv run --env-file .env python -m ingest.rents              # a few seconds
uv run --env-file .env python -m ingest.homes_for_sale     # a few seconds
uv run --env-file .env pytest
uv run --env-file .env uvicorn api.main:app --reload   # http://localhost:8000/v1/health
cd web && npm ci && npm run dev                        # http://localhost:3000
cd web && npm run build && npm test                    # first time: npx playwright install chromium
```

If a connection drops, each `ingest` command tries again up to five times and goes on from where it stopped when the source allows it. If one still fails, it saves nothing new for that data and keeps what you had, so run it again.

Schema changes go in a new numbered file in `db/migrations/`. Never edit one that has been merged.

## Secrets

Keep API keys in the host's settings. Never commit them.
