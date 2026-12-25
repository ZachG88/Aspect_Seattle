# Data sources

Checked: **2026-12-22, about 4 PM Pacific** (2026-12-23 UTC). Counts are from that moment and will drift.

This records what each version 1 source contains and allows. "Last 12 months" means records dated 2025-12-22 or later. Items marked **Gap** could not be confirmed. Items marked *Inference* are our reading, not a statement by the publisher.

## Summary

| Source | Columns | Location | Refresh | Commercial use | Attribution |
|---|---|---|---|---|---|
| [Building Permits](#building-permits) | 41, confirmed | Street address and point | Daily | Allowed (public domain) | Not required by the dataset; credit City of Seattle |
| [Customer Service Requests](#customer-service-requests) | 16, confirmed | Street address and point | Daily | Allowed (public domain) | Same |
| [Real Time Fire 911 Calls](#real-time-fire-911-calls) | 7, confirmed | Street address or intersection, and point | Every 5 minutes | Allowed (public domain) | Same |
| [Home sales](#home-sales) | 24, confirmed | Joined by parcel number | Weekly, it seems | **Needs King County's permission** | Asked, no answer yet |
| [Apartment rents and vacancy](#apartment-rents-and-vacancy) (2 lists) | Used ones confirmed 2026-12-23 | Census tract | Yearly, it seems | Allowed (public domain) | Not required; the city names CoStar Group as its source |
| [Homes for sale](#homes-for-sale) (2 files) | Confirmed 2026-12-23 | Zip code and city | Monthly | **Unconfirmed:** Zillow's full terms are unread | Credit Zillow |
| [Neighborhood outlines](#neighborhoods) | 3 used, confirmed | Outlines | Rarely | Allowed (public domain) | Not required; the city calls them unofficial |
| [Fire stations](#fire-stations) | 2 used, confirmed | Points | Rarely; last edited in November 2023 | **Gap:** no license stated | None stated |
| [Parks](#parks) (5 lists) | Used ones confirmed 2026-12-23 | Outlines and points | Edited December 2026; the city says weekly for some | **Gap:** no license stated | None stated; credit Seattle Parks and Recreation |
| [Places to visit](#places-to-visit) (3 city lists and our own) | Confirmed 2026-12-23 | Points | City lists: from weekly to yearly. Ours: by hand | No license stated; confirm before launch | The city names itself as the source |
| [Shops and restaurants](#shops-and-restaurants) (2 lists) | Used ones confirmed 2026-12-23 | Points and lot outlines | Licenses: nightly. Land use: last edited November 2, 2026 | Licenses: public domain as a table; the map version we read states no license. Land use: **Gap**, none stated | None stated; credit City of Seattle |
| [Transit agency feeds](#replacement-feeds) (7) | Confirmed 2026-12-23 | Stop coordinates | Each agency's own schedule | Not excluded, but conditions apply | Pierce Transit asks for a credit line; agency names and marks restricted |
| [Consolidated GTFS](#puget-sound-consolidated-gtfs-schedule) | 13 files, confirmed | Stop coordinates | **Retires at the end of 2026** | Same | None required; agency names and marks restricted |

## What this changes in the version 1 plan

1. **The transit source is being retired.** Sound Transit says the consolidated file "will be decommissioned at the end of 2026" and that "there is no single file replacing it" ([notice](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/consolidated-schedule-decommissioning)). The transit layer needs separate agency feeds, listed [below](#replacement-feeds).
2. **Locations are not blurred, which is a privacy problem.** Fire calls pair full house addresses with medical types such as "Aid Response" and "Medic Response- Overdose". Mapping them as points would conflict with the README rule against individual-level views. Suggested rule: show fire and medical activity only as area totals, and never show an address or a single medical call.
3. **Contractor names can be people's names.** *Inference* from the free-text `contractorcompanyname` field. Suggested rule: do not display it.
4. **Service request types change over time.** Comparing with the past needs a list of which types existed when. See [caveats](#service-request-caveats).
5. **Service requests cannot show response times.** There is a current status, but no closed or updated date.
6. **Transit terms travel with the data.** Anyone who receives the data from us must get the same terms. This matters for the later public API and bulk downloads.

## City of Seattle datasets: shared terms

- **License:** all three datasets carry the license `PUBLIC_DOMAIN` in the portal's metadata (linked under each dataset).
- **Commercial use:** allowed. The city's [Open Data Policy](https://www.seattle.gov/documents/Departments/Tech/OpenData/COS_OpenDataPolicy.pdf) defines an open license as no restrictions on use "for a noncommercial or commercial purpose".
- **Attribution:** none of the three datasets states a requirement. The metadata names "City of Seattle" as the source. The policy says a department "may require" a third party to identify the source and version of a dataset and describe modifications. Showing the source and last update on every number, as the README already requires, covers the source part; also say how figures were derived.
- **Gap:** no separate portal-wide terms of use page was found, and API rate limits were not checked.
- **Gap:** no dataset publishes a positional error in feet or meters.
- **Dates have no time zone in the API.** *Inference:* they are Pacific time, because the newest fire call read 16:01 when it was 16:06 in Seattle.

## Building Permits

ID `76t5-zqzr` · [dataset](https://data.seattle.gov/d/76t5-zqzr) · [metadata](https://data.seattle.gov/api/views/76t5-zqzr.json) · published by the Seattle Department of Construction & Inspections

**Columns (41)**

- Identity: `permitnum`, `relatedmup`, `parentpermitnum`, `dependentbuilding`, `development_site`, `link`
- Type: `permitclass`, `permitclassmapped`, `permittypemapped`, `permittypedesc`, `description`, `dwellingunittype`, `housingcategory`, `standardplan`, `zoning`
- Size: `housingunits` (net change), `housingunitsremoved`, `housingunitsadded`, `estprojectcost`
- Dates and status: `applieddate`, `issueddate`, `expiresdate`, `completeddate`, `readytoissuedate`, `initialreviewcompletedate`, `planreviewcompletedate`, `statuscurrent`
- Review times: `totaldaysplanreview`, `daysinitialplanreview`, `daysplanreviewcity`, `daysoutcorrections`, `numberreviewcycles`, `daysissuepermitcity`
- Place: `originaladdress1`, `originalcity`, `originalstate`, `originalzip`, `latitude`, `longitude`, `location1`
- Other: `contractorcompanyname`

**Key:** `permitnum` is unique across all 194,985 rows.

**Location accuracy:** the metadata describes the point as the "worksite where permit activity occurs" and says it may be missing for "unaddressable" permits. It is missing on 1,152 rows (0.6%), and on 6 of 6,326 permits issued in the last 12 months.

**Refresh:** daily, per the metadata. Last refreshed 2026-12-21 at 6:05 PM Pacific; the newest issue date was 2026-12-20.

**Caveats**

- Despite the description "issued or in progress", 53,159 rows have no issue date. Count issued permits by `issueddate`, not by row.
- Some dates are placeholders: 5 issue dates fall before 1990, the earliest being 1900-01-01.
- `applieddate` is empty on 46,347 rows. Yearly counts are low before 2006, so do not treat earlier years as complete.
- The metadata says `description` and `estprojectcost` can change, and that long descriptions are cut off.
- Do not add up `housingunits` across permits. One project can hold several permits that each carry its units: at 1001 S Jackson St, the demolition permit (6982287-DM) lists 71 new homes and the construction permit (6982286-CN) lists 70.
- An update leaves out permits issued that same day. The 2026-12-21 evening update, a Monday, had none dated 2026-12-21. *Inference:* the data is complete through the day before the update.

**What we store:** every permit, with its number, issue date, point, class, type, status, address, city link, and application and completion dates. We do not download `contractorcompanyname` or `description`: some descriptions contain residents' names and phone numbers. The city link leads to the description.

## Customer Service Requests

ID `5ngg-rpne` · [dataset](https://data.seattle.gov/d/5ngg-rpne) · [metadata](https://data.seattle.gov/api/views/5ngg-rpne.json) · [city's guide (PDF)](https://cos-data.seattle.gov/api/views/5ngg-rpne/files/1689147e-c729-473f-9159-930ee14c8918?filename=Customer_Service_Requests_metadata.pdf), dated July 15, 2025 · published by the Department of Finance and Administrative Services

**Columns (16):** `servicerequestnumber`, `webintakeservicerequests` (request type), `departmentname`, `createddate`, `methodreceivedname`, `servicerequeststatusname`, `location`, `x_value`, `y_value`, `latitude`, `longitude`, `latitude_longitude`, `zipcode`, `councildistrict`, `policeprecinct`, `community_reporting_area`

**Key:** `servicerequestnumber` is unique across all 2,584,666 rows, which start 2013-01-01.

**Location accuracy:** full street addresses, with coordinates for "validated locations only". The guide mentions no blurring. It says names, contact details, photos and free text are left out. Coordinates are missing on 78,516 rows (3.0%), and on 3,780 of 325,671 (1.2%) in the last 12 months. The `location` text is mostly an address or crossing, but across all years a few entries hold phone numbers or an email address, and about 3,300 name an apartment or unit.

**Refresh:** daily, "current through the previous calendar day", per the guide. Last refreshed 2026-12-22 at 8:14 AM Pacific.

<a id="service-request-caveats"></a>**Caveats**

- The guide says types are launched, discontinued and resumed. Examples from the data: "Unauthorized Encampment" first appears in June 2022 and is now 25% of requests; "Abandoned Vehicle" was replaced by a renamed type in autumn 2021; "Street Sign and Traffic Signal Maintenance" was split in May 2023.
- The guide says one request can be copied to a second type. In the last 12 months, 9,236 requests (2.8%) also have a duplicate status.
- Some requests come from city staff, and some departments record phone and email requests elsewhere.
- Some locations fall outside Seattle.
- Some addresses may be defaults. 534 general inquiries in the last 12 months share the address 1900 2nd Ave. *Inference:* these are not about that spot, so consider leaving "General Inquiry" types out of the street conditions card.
- City staff log some requests themselves, through "Mass Entry" and the "PremierOne CSR Mobile Apps" channel, according to the guide. Their graffiti entries rose from 4,195 in 2024 to 12,227 in 2025, which would look like a rise in graffiti.
- "Abandoned Vehicle" requests nearly stopped from April 2020 until the renamed type began on 2021-10-14.
- Duplicate statuses are added later, so recent requests have fewer of them. Leaving duplicates out would make recent periods look busier than past ones.

**What we store:** requests made since 2021-11-01 by the public, not staff, for the street request topics below. For each: its number, type, date and point. We do not download `location`, because of the personal details above. Zach approved the topics and counting rules on 2026-12-22 (Pacific).

| Topic | Request types |
|---|---|
| Dumping | Illegal Dumping / Needles |
| Graffiti | Graffiti |
| Abandoned vehicles | Abandoned Vehicle/72hr Parking Ordinance |
| Potholes | Pothole |
| Sidewalks | Damaged Sidewalk |
| Storm drains | Clogged Storm Drain |
| Signs and signals | Street Sign Maintenance; Traffic Signal Maintenance; before June 2023, Street Sign and Traffic Signal Maintenance |
| Streetlights | Streetlight Maintenance |
| Overgrown plants | Overgrown Vegetation |

- **Why 2021-11-01:** it is the first full month in which people could choose all nine topics.
- **Counting:** every request counts, including repeats about the same problem. The number is requests, not problems.
- **Left out:** "Unauthorized Encampment" (it concerns where people live, and began in June 2022), "Parking Enforcement" (it stopped in September 2025), types that began too recently to compare (such as "Bicycle Facility Maintenance"), and types not about street conditions (general inquiries, parks, animals, noise, businesses).
- **Places:** the API gives totals per square, about 111 m on a side, and never a single request's point or address. Only requests inside the search area count. Many squares hold just one request, so a square can still show which block it was on.
- **If a type is renamed or split:** a refresh fails and keeps the old data when the source uses a type name that is not on our lists of types to count or leave out, or when a current type has no request in the latest 10 days. Since November 2021 the longest gap for any current type is under 6 days. A new type of any kind therefore stops refreshes until someone adds it to a list in `ingest/service_requests.py`.
- **Overgrown plants since August 2026:** "Vegetation Near Power Lines" began on 2026-08-13 and has 997 requests, which we do not count. *Inference:* some may have been "Overgrown Vegetation" before, so a recent drop in overgrown plants may not be real.
- **Outside the city:** in the last 12 months, 864 of the 146,572 requests we store (0.6%) have a point but no council district, so citywide totals may include a few from outside Seattle. 12 have no point.

## Real Time Fire 911 Calls

ID `kzjm-xkqj` · [dataset](https://data.seattle.gov/d/kzjm-xkqj) · [metadata](https://data.seattle.gov/api/views/kzjm-xkqj.json) · published by the Seattle Fire Department

**Columns (7):** `address`, `type`, `datetime`, `latitude`, `longitude`, `report_location`, `incident_number`. The API also returns five portal-generated `:@computed_region_…` fields, which we should ignore.

**Key:** `incident_number` is unique across all 2,237,887 rows, which start 2003-11-07.

**Location accuracy:** not blurred to the block. No address in the last 12 months uses an "XX" block mask, and 17,987 of 113,864 (16%) are intersections. Coordinates are missing on 2,279 rows (0.1%), and on 318 (0.3%) in the last 12 months. **Gap:** the metadata only says "Location of Incident"; no official statement of precision was found.

**Refresh:** "Updated every 5 minutes", per the metadata. Confirmed as current: the newest call was 5 minutes old when checked.

**Caveats**

- Most calls are medical, not fires. "Aid Response" and "Medic Response" alone are 60% of the last 12 months, so the card should not be labeled as fires.
- The data has dispatches only: no outcome, severity or response time.
- **Gap:** no official list of `type` values was found, so our groups go by what each name says.
- The way calls are typed changes. "Nurseline/AMR" and "Triaged Incident", 52,750 calls since January 2020, both stop on 2025-05-31. *Inference:* similar calls now get another type or no fire dispatch, so a fall after that date may not mean fewer emergencies.

- The number of calls recorded drops by about two thirds on a few days, such as 2020-06-21 and 2024-09-19 (92 calls each). *Inference:* some calls are missing on those days.

**What we store:** each call's number, time, point and broad group, from January 1 six years back through the last finished day. We never ask for `address` or `report_location`, and we drop the exact type after grouping. The site shows exact totals within half a mile, never a single call, its address or its point. The API accepts no smaller distance and no period under 30 days.

- **Medical:** types that name aid, medics, patients, a nurse line or an ambulance company ("AMR"), plus poison control, the crisis center and "Triaged Incident" (*inference*).
- **Fires and fire alarms:** types that name a fire, burning or a fire alarm, including false alarms.
- **Everything else:** crashes, rescues, violence, gas, power, water, hazardous materials, carbon monoxide alarms, help sent to other cities, and codes the city does not explain, such as "1RED 1 Unit". These win over medical when a name fits both, so "MVI Medic" is a crash. A type we have not seen before also lands here, and the refresh prints its name. If new types pass 1% of the last 30 days, the refresh stops and keeps the old data, because a common type was probably renamed.
- **Left out:** the two test types.

Small totals are shown exactly, so someone who compares many overlapping searches could work out where a single call was. Zach accepted this on 2026-12-22, because the city already publishes every call.

**On the map:** shaded squares, each with one range for all types of call. Zach approved these rules on 2026-12-22.

- The squares are fixed for the whole city, 1/250 of a degree north and 1/168.75 east, which is about 444 meters or a quarter mile. Everyone sees the same squares, and each counts all of its calls, so moving the search point reveals nothing more.
- They always cover the last 12 full months, whatever period is chosen. Otherwise, someone could subtract one period from another.
- A square shows a range (20 to 49, 50 to 99, 100 to 199, 200 to 499, or 500 or more), never its exact count and never how many calls were medical.
- A square is blank if it has fewer than 20 calls, 10 places or 50 addresses, if one place has over a third of all its calls or of its medical calls, or if the calls within 100 meters of one point are over half. A place is every call within 40 meters of a point, because one building can have several points. Blank squares do not say why. **Limit:** the address list is public, and comparing the card's totals can show that a square has 20 or more calls. Then the reason left is that its calls are concentrated, but not in which building.

These limits come from the calls of December 2025 to November 2026. In over 90% of block-sized squares, most calls came from one spot, so squares like the street request ones would point to single buildings. At a quarter mile, 373 of the 1,213 squares with calls pass, holding 45% of the calls with a location. **Limit:** the ranges cannot be subtracted from the card's exact totals, but those totals still have the weakness described above.

## Puget Sound Consolidated GTFS Schedule

[Download page](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/otd-downloads) · [file](https://gtfs.sound.obaweb.org/prod/gtfs_puget_sound_consolidated.zip) · [terms](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/transit-data-terms-use)

**Status:** retiring at the end of 2026. It still downloaded when checked (last modified 2026-12-11).

**Files and main columns**

- `agency` (12 agencies), `feed_info`, `areas`
- `stops`: `stop_id`, `stop_name`, `stop_lat`, `stop_lon`, `location_type`, `parent_station`, `wheelchair_boarding` and others
- `routes`: `route_id`, `agency_id`, `route_short_name`, `route_type` and others
- `trips`: `trip_id`, `route_id`, `service_id`, `direction_id`, `shape_id` and others
- `stop_times`: `trip_id`, `stop_id`, `arrival_time`, `departure_time`, `stop_sequence` and others
- `calendar`, `calendar_dates`, `shapes`, `transfers`, `fare_attributes`, `fare_rules`

**Location accuracy:** stops have coordinates to about six decimals. **Gap:** no accuracy statement was found.

**Refresh:** **Gap** for the consolidated file; no schedule is published. For agency feeds, Sound Transit says some update quarterly and others more often, and that a daily check is reasonable.

**Terms** (they cover data from Sound Transit's portal)

- **Commercial use:** not mentioned by name. You are "free to use the Data in any way you choose", except for malicious intent, crime, or sharing riders' or workers' personal information. The license is "limited, revocable".
- **Attribution:** not required. We may name the listed agencies as the source on an "AS IS" basis. We may not use their marks, or put an agency's name in the name of a business or app.
- **Passing data on:** we must give the same terms to anyone who receives the data from us.
- **Other duties:** provide an email address, share usage figures on request, use the most current data, "not change the Data as published", and indemnify the agencies.
- **Gap:** the terms do not say whether computing measures from the data counts as changing it. They were read again on 2026-12-23 and this is still unclear. Ask open_transit_data@soundtransit.org before launch.
- **Gap:** Kitsap Transit and the monorail are not named in the terms. Their own terms were not checked.

### Replacement feeds

Checked 2026-12-23. All seven feeds were downloaded from the links on Sound Transit's [downloads page](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/otd-downloads) and opened. No key is needed. "Seattle stops" are stops with departures inside a rough rectangle around the city (latitude 47.48 to 47.745, longitude -122.45 to -122.22), so a few are just outside it.

| Feed | What it runs in Seattle | Seattle stops | Schedule dates | Last changed |
|---|---|---|---|---|
| [King County Metro](https://www.soundtransit.org/GTFS-KCM/google_transit.zip) | Metro buses, Seattle Streetcar, Water Taxi, ST Express 522, 542, 545, 547 | 2,976 | 2026-12-17 to 2027-03-26 | 2026-12-17 |
| [Sound Transit](https://www.soundtransit.org/GTFS-rail/40_gtfs.zip) | 1 and 2 Lines, Sounder N and S Lines, replacement shuttles | 48 | 2026-12-22 to 2027-03-26 | 2026-12-22 |
| [Pierce Transit](https://www.soundtransit.org/GTFS-PT/gtfs.zip) | ST Express 560, 577, 578, 590, 592, 594, 595, 597 | 45 | 2026-12-13 to 2027-03-27 | 2026-11-30 |
| [Community Transit](https://www.soundtransit.org/GTFS-CT/current.zip) | ST Express 510, 512 | 18 | 2026-11-30 to 2027-03-26 | 2026-12-02 |
| [Washington State Ferries](https://business.wsdot.wa.gov/Transit/csv_files/wsf/google_transit.zip) | Seattle and Fauntleroy terminals | 2 | 2026-12-22 to 2027-02-14 | 2026-12-22 |
| [Seattle Center Monorail](https://raw.githubusercontent.com/Seattle-Monorail-Services/gtfs/main/96_gtfs.zip) | Westlake Center and Seattle Center | 2 | 2026-12-17 to 2027-05-27 | Not given |
| [Kitsap Transit](https://pride.kitsaptransit.com/gtfs/google_transit.zip) | Fast ferries from Pier 50 | 1 | 2026-12-06 to 2027-03-13 | 2026-11-25 |

Dates come from `feed_info`, except Washington State Ferries, which has no `feed_info` file and whose dates come from `calendar`. "Last changed" is the date the download reported, in Pacific time. Everett Transit and Intercity Transit had no stops in Seattle. **Gap:** Amtrak Cascades stops in Seattle and is in the consolidated file (8 trips), but in none of these seven feeds, so the transit layer will leave it out and should say so.

**Files and columns we need.** Every feed has `agency`, `stops`, `routes`, `trips`, `stop_times` and `calendar` with these columns:

- `stops`: `stop_id`, `stop_name`, `stop_lat`, `stop_lon`
- `routes`: `route_id`, `agency_id`, `route_short_name`, `route_long_name`, `route_type`
- `trips`: `trip_id`, `route_id`, `service_id`, `direction_id`
- `stop_times`: `trip_id`, `stop_id`, `departure_time`, `stop_sequence`; `pickup_type` in every feed but the monorail's
- `calendar`: `service_id`, `monday` to `sunday`, `start_date`, `end_date`
- `calendar_dates`: `service_id`, `date`, `exception_type`; missing from Washington State Ferries

**What we found**

- **No route is in two feeds.** Each ST Express route is only in the feed of the agency that operates it, so adding feeds together does not count a trip twice.
- **One ferry sailing can be two trips.** Washington State Ferries lists a Fauntleroy sailing that serves both Vashon and Southworth once for each destination. On 2027-01-12, Fauntleroy has 59 trips but 37 departure times; in all 22 pairs, the part of `block_id` after the last `_` matches. *Inference:* that part is the vessel. Count trips of this feed as one sailing when the terminal, departure time and vessel all match. Time alone is not enough: at 06:10 one boat leaves Seattle for Bainbridge Island and another for Bremerton. No other feed has trips that share a stop, time and block.
- **`direction_id` is blank on every Washington State Ferries trip.** Each direction has its own `route_id`, so use that instead.
- **IDs do repeat.** 3 Community Transit and 5 Pierce Transit stop IDs in the Seattle area match unrelated King County Metro ones. Prefix every ID by feed.
- **Stops do repeat.** 60 pairs of stops from different feeds are within 15 m of each other, mostly King County Metro with Pierce Transit (31) or Community Transit (12). Count trips (or ferry sailings, as above), not stops, or one place looks like two.
- **Departure times run past 24:00** for trips after midnight that belong to the day before. No departure time is blank.
- **The last stop of a trip is an arrival**, not a departure anyone can board, though it has a departure time.
- **`calendar` alone is not enough.** The King County Metro feed has 732 dated exceptions. Holidays run less: 6,615 of its trips serve the Seattle area on December 25, against 9,118 on most January weekdays.
- **One day is not every day.** Sound Transit adds shuttles only on January 19 to 21, 2027, and runs slightly fewer trips on January 26 to 28. The monorail's trips vary from weekday to weekday. Choose an ordinary day for a "typical weekday" and show its date.
- **`route_type` for the monorail** is 12 in its own feed but 2 (rail) in the consolidated file.
- Some text files begin with a byte order mark, which must be skipped when reading column names.

**What we store:** for stops within half a mile of any address in the city, the departures someone can board on one typical weekday, Saturday and Sunday, with each trip's route, direction, agency and type of vehicle. A refresh reads all seven feeds and replaces everything, or keeps the old schedules if any feed fails or loses more than half its departures.

**How the measures are counted** (the code is in `db/transit.py`)

- **Nearby** means within half a mile, in a straight line.
- **Typical day:** of the next 42 days that every feed covers, the one closest to each feed's usual (median) number of trips. The earliest wins a tie. A shorter window could settle on a school holiday, when Metro's school routes (981 to 989) do not run.
- **Trips:** trips that someone can board at a nearby stop. Each counts once, however many nearby stops it makes, and a doubled ferry sailing counts once. A trip belongs to the day it is scheduled under, even after midnight. **Evening** trips have a nearby departure at 7 PM or later on a weekday.
- **Weekend trips:** the average of the typical Saturday and the typical Sunday, so it is trips per weekend day and compares fairly with a weekday. For the citywide comparison, each address's average comes first, then the middle one. The two days are close at almost every address: in the 2026-12-23 load, the day with fewer trips was more than 20% below the other at 4 of the 2,000 sampled. Single routes can differ more (the G Line has 166 trips on Saturday and 88 on Sunday), so the API also gives both days for each route.
- **Frequent routes:** routes with at least 52 weekday departures from 6 AM up to 7 PM, in one direction at one nearby stop. That averages one every 15 minutes; it does not promise even gaps.
- **Trips by hour:** each trip counts once, in the clock hour it first leaves a nearby stop. Trips after midnight move to the early hours, so 25:10 counts at 1 AM. The hours add up to the weekday and weekend figures. The hours from 7 PM may not add up to the evening figure, which also counts trips that first left nearby before 7 PM. There is no citywide figure by hour.
- **Citywide comparison:** the middle value among 2,000 addresses from the city's list. They are picked by a hash of the address ID, so they stay the same between refreshes.

**Downloading:** Kitsap Transit's server refuses Python's default name for itself (error 406), so the loader calls itself `transit-schedule-loader`.

**Route lines on the map** (`transit_route`, read from each feed's `shapes` file)

- All seven feeds have `shapes`, and every trip has a `shape_id` (checked 2026-12-23). The columns used are `shape_id`, `shape_pt_lat`, `shape_pt_lon` and `shape_pt_sequence`.
- A route's line joins every path its stored trips take on the three typical days, in both directions. A path used by a single trip is drawn like any other. In the 2026-12-23 load that made 110 lines, one for every route.
- Lines are drawn with fewer points than published: points are rounded to a meter and bends under about 5 meters are dropped. No figure is computed from them.
- On an address's map, only routes with a stop within half a mile are drawn, and "frequent" is the card's own answer for the stops nearby. On the city map, a route is frequent if any stop within reach of a Seattle address meets the same rule, so parts of its line may have less service.
- If a feed has no line for a route, the route is left off the map and the refresh says so. The figures do not change.
- **Terms:** this passes on more of the agencies' data than the figures do, in a simplified form. Include it in the question to Sound Transit about "not change the Data as published" before launch.

**What schedules cannot show**

- Lateness, cancellations or crowding. These are planned times.
- The past. Each feed holds only current and coming service, so a comparison with earlier years is not possible from this source.

**Terms.** The [terms above](#puget-sound-consolidated-gtfs-schedule) cover data offered through Sound Transit's portal, which links to all seven feeds. Pierce Transit's feed adds its own `license.txt`: copying and use in applications are allowed if the source is credited, it suggests the words "Transit data provided by Pierce Transit via GTFS.", and we may not imply its endorsement. The other six feeds contain no license file. **Gap:** Kitsap Transit, the monorail and Washington State Ferries may publish separate terms on their own sites; these were not checked.

## Home sales

Checked 2026-12-23. This is a phase 2 layer. It gives the median price of homes sold near an address and in each neighborhood.

**Not to be published yet.** The county's [sales search page](https://info.kingcounty.gov/assessor/esales/Residential.aspx) says visitors may not "publish, display, distribute or commercially exploit any of the Web content" without written permission. Whether that covers the downloadable file is unclear. Zach asked the county on 2026-12-23 and chose to build with the file in the meantime, on a site only Zach runs. Until the county agrees, do not put the site online with these figures, and do not put rows or prices from the file in this repository.

- **Prices:** [Real Property Sales](https://info.kingcounty.gov/assessor/DataDownload/default.aspx) from the King County Department of Assessments, a 150 MB zip file with one row per parcel sold. It has 2,456,135 rows and 24 columns. We use `ExciseTaxNbr`, `Major`, `Minor`, `DocumentDate`, `SalePrice`, `PropertyType`, `PrincipalUse`, `PropertyClass`, `SaleInstrument`, `SaleReason` and `SaleWarning`. The meaning of each code is in the county's own `EXTR_LookUp.csv`, in its Lookup download.
- **Places:** [King County Tax Parcel Centroids with select City of Seattle geographic overlays](https://data-seattlecitygis.opendata.arcgis.com/datasets/f068ed28bace4d00bd0d91a1c4626068), from the City of Seattle. It has the center point and land use of all 189,290 parcels in the city, and is public domain ([PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/)). A sale counts as in Seattle if its parcel is here. A condo unit takes the point of its building.
- **Privacy:** the file names every buyer and seller. We never store those columns, the parcel number or the address. For each home sale we keep the county's sale number, day, point, price, kind of home and neighborhood. The API returns only counts and medians, and no median of fewer than 10 sales.

**What counts as a home sale** (the code is in `ingest/home_sales.py`)

- **Houses:** improved residential property on a parcel the city calls single family. **Townhouses:** the same, on a parcel it calls a townhouse plat. **Condos:** residential condominium units, including some backyard cottages sold as condos. Buildings of two or more homes are left out.
- **Market prices only:** a sale is left out if the county's codes say that the price was not for one whole home on the open market, such as a sale between relatives, a part share, a gift, a forced sale, a price-restricted home or a home sold to be torn down. The full list is in the code. In the year to 2026-11-19 this removes about 14% of the home sales that have a price. Transfers with a price of $0 are left out as well.
- **Several parcels at once:** left out, because each row repeats the whole price.
- **Under $100,000:** left out. There were about 10 in that year, all condos. *Inference:* they are parking, storage or shares of a home.

**The measures** (the code is in `api/home_sales.py`)

- **Median price:** half of the homes sold for more and half for less. It is not adjusted for inflation, and is not an estimate of what any home is worth.
- **Always a full year:** a shorter period has too few sales. Within half a mile of 400 random homes, all had at least 10 sales in a year, but only 99% had 10 house sales, 68% had 10 condo sales and 45% had 10 townhouse sales.
- **Comparison:** the same dates in each of the past five years, and the whole city.
- **By kind of home:** the median of all homes also moves when more condos or more houses sell. So compare one kind at a time, between places or years.
- **Neighborhoods:** a sale counts in one by the same rules as other records, [below](#neighborhoods). 87 of 94 have at least 10 sales in the year.

**Limits**

- **The last four weeks are left out.** Sales reach the file over several weeks: the last week before the file was made had a quarter of the usual number or less, and the fourth week back about two thirds. We treat it as complete up to 28 days before it was made. The fifth week back was still about a fifth below usual, which is well under 1% of a year's sales. *Inference* from one file, so check again with a later one.
- **Warnings are added later.** About 11% of the latest sales have one, against 16 to 28% of older ones. So the newest months include a few sales that will later be left out.
- **A few whole buildings may count as one condo.** *Inference* from a few very high prices each year. They barely move a median.
- **Homes replaced since they sold are missing or misfiled,** because the city's map has only today's parcels. An old house whose lot now holds townhouses may be absent, or count as a townhouse. In parts of the county's numbering that lie in Seattle, about 1 to 3% of past house sales have no parcel on the map.
- **Homes for sale** are not here. The file has only finished sales.

## Apartment rents and vacancy

Checked 2026-12-23. This is a phase 2 layer. It gives the rent and vacancy of apartments in the census tract around an address.

- **Source:** two lists from the City of Seattle's Office of Planning and Community Development, [Apartment Market Rent Prices by Census Tract](https://data-seattlecitygis.opendata.arcgis.com/datasets/d4e6fde8b2684a4cb9d9fda25014a76c) and [Apartment Market Vacancy by Census Tract](https://data-seattlecitygis.opendata.arcgis.com/datasets/51f542fa322a49289ec193750f0c22d6). Both are made from CoStar Group's list of apartment buildings. The license of each is public domain ([PDDL](https://opendatacommons.org/licenses/pddl/1-0/)).
- **Columns used:** `GEOID`, `TRACT_NAME`, `YEAR`, `PRICE_NOM` (rent per apartment), `PRICE_SQFT` (rent per square foot), `VACANCY_RATE`, `UNIT_COUNT` and `PROPERTIES`.
- **Coverage:** 180 census tracts in every year from 2001 to 2025, on the same outlines throughout. Of 20,000 random Seattle addresses, 20 are in no tract.
- **Which apartments:** buildings with 5 or more, at market rent or with some income-restricted homes. The city leaves out student, senior, corporate and military housing. Rented houses, condos and smaller buildings are not here.
- **No figures:** the city writes zeros for rent, vacancy, apartments and buildings together. In 2025 that is 20 tracts, holding about 11% of addresses. We return null, never zero. No tract with figures has fewer than 2 buildings.

**The measures** (the code is in `api/rents.py`)

- **Rent:** the tract's figure as the city gives it, for the latest year and five before. It is not adjusted for inflation. **Vacancy:** the share of apartments that are empty.
- **Comparison:** the middle value among the tracts with figures in the same year. Each measure has its own middle. With an even number of tracts, it is the lower of the two in the middle. It is not the citywide median rent, which cannot be worked out from tract figures.
- **No distance:** a tract is one figure, so it cannot be measured within half a mile. An address near a tract's edge can be close to a different figure.

**Limits**

- **Median or average is unclear.** The column names say "median", and the list's description says "average". **Gap:** ask the city which it is. The card says so too.
- **The vacancy list's labels name a larger area.** Its column is called "Community Reporting Area Vacancy Rate". But tracts in the same reporting area have different rates, and each rate times the tract's apartments gives a whole number of homes, so the figures are by tract. *Inference.* Ask the city to confirm.
- **The time of year is not stated.** The lists say only the year. The 2025 figures were last edited on 2026-02-04.
- **Advertised or paid is unclear.** The column name says "contract rent", which usually means the rent in the lease. The lists do not say how it is collected.
- **New buildings raise vacancy** while they fill up, and change the mix of rents, so a jump in one tract may be one building. In 2025 the highest vacancy is 33%, in a tract with 416 apartments. *Inference.*
- **Neighborhoods have no figure yet.** Tract lines and neighborhood lines differ, and medians cannot be combined.

## Homes for sale

Checked 2026-12-23. This is a phase 2 layer. It gives the number of homes listed for sale in an address's zip code and in Seattle, by month.

**Not to be published yet.** Zillow says its data is ["free for public use"](https://zillowgroup.com/developers/api/public-data/real-estate-metrics) under its [terms of use](https://www.zillow.com/z/corp/terms/), with "proper and clear attribution". We could not open the full terms, so whether they allow a site that may later carry sponsors is unknown. On 2026-12-23 Zach chose to build with the counts in the meantime, on a site only Zach runs. Confirm the terms before launch.

- **Source:** Zillow's For-Sale Inventory, raw monthly counts for houses and condos, in one file for [cities](https://files.zillowstatic.com/research/public_csvs/invt_fs/City_invt_fs_uc_sfrcondo_month.csv) and one for [zip codes](https://files.zillowstatic.com/research/public_csvs/invt_fs/Zip_invt_fs_uc_sfrcondo_month.csv).
- **What it counts:** "the count of unique listings that were active at any time in a given month" ([Zillow](https://www.zillow.com/research/data/)). So it is higher than the number for sale on any one day.
- **Coverage:** every month from January 2018 to November 2026. Zillow says it updates the counts monthly.
- **Comparison:** the same month in each of the past five years, because sales are seasonal, and the whole city.

**Limits**

- **The files could disappear.** Zillow's download page offers this measure for metro areas only. The city and zip code files are at matching addresses that the page does not list.
- **Zip codes are not distances.** We use the zip code of the nearest Seattle address. Some reach into the next city, and their count covers all of it. So zip codes do not add up to the city.
- **Two zip codes have no count:** 98134 (SoDo) and 98195 (the University of Washington), with about 2,100 addresses, or 1%. The card says that Zillow gives none.
- **Zillow's own listings.** Homes sold without being listed there are not counted.

## The order of topics

Zach asked on 2026-12-24 for home prices first, and the rest by what people are interested in. The map of Seattle, a neighborhood's page, an address's page and the comparison share one order: home prices, shops and restaurants, parks, transit, places to visit, fire and medical, street requests, building permits. Homes for sale and rents follow home prices on an address's page.

It rests on two surveys of renters across the country, checked 2026-12-24. Neither is about Seattle or home buyers.

- [Apartments.com, May 2026](https://www.apartments.com/blog/renters-are-more-likely-to-search-for-apartments-near-grocery-stores-than-friends-and-family): what renters want nearby. Grocery stores 47%, parks 29%, restaurants and cafes 28%, public transportation 25%, entertainment such as museums 9%.
- [Zillow, 2024](https://www.zillow.com/research/renters-housing-trends-report-2024-34387): what recent renters call very or extremely important. A walkable neighborhood 55%, close to shopping, services or leisure 53%, close to public transportation 33%.

Shops come before parks because our shops topic includes groceries. The two larger answers left out, work (54%) and friends or family (34%), have no topic here.

**Inference:** neither survey asked about fire calls, street requests or permits, so those come last, with permits after living conditions as before.

## What counts as unusual

Zach approved this rule on 2026-12-22 (Pacific). It covers permits, street requests, and fire and medical calls, for the last 30, 60, 90 and 365 days. Transit has no past data. The code is in `api/changes.py` and `ingest/change_ranges.py`.

A count within half a mile is called an unusual rise or drop only if all three are true:

1. It is higher, or lower, than on the same dates in every past year the source covers, up to five.
2. Its percent change from the past average is at or beyond the point that 1 in 10 compared Seattle addresses reach in that direction.
3. The past average is at least 10. Otherwise the site says "Too few to judge".

- **Compared addresses:** the same 2,000 as for transit, leaving out those whose own past average is under 10. If fewer than 1 in 10 are left, there is no citywide comparison. In the 2026-12-22 load that happened only for permits over 30 days, where only 55 addresses were left, mostly in and near downtown.
- **How often it happens:** over 90 days in that load, 13% of the 2,000 addresses had an unusual permit count, 18% an unusual street request count and 16% an unusual call count. 40% had at least one. Quieter areas get the label more often, because small counts swing more.
- **What it cannot say:** why a count changed, or whether that is good or bad. Being unusual for one layer says nothing about the others, so the site never adds them up.
- **Changes in recording:** comparing with other addresses cancels out a change that affects the whole city equally. It does not cancel one that affects some areas more, such as the two types of medical call that stop on 2025-05-31.
- **When it is measured:** in each dataset's refresh, so the ranges and the counts always cover the same dates. The addresses must be loaded first.
- **Biggest difference:** the type of permit, request topic or call group whose count is furthest from its own past average, in number of records. It is not judged as unusual or typical.

## The plain-English summary

A few sentences at the top of "What changed" near an address, and at the top of a neighborhood's figures. Fixed rules in `web/app/summary.ts` put them together from figures the API has already sent, so they need no AI service and add no number of their own. Percentages are rounded as elsewhere on the page. They cover street requests, permits, and fire and medical calls, because the other layers are not counted by date.

- **Near an address:** each layer with an unusual count comes first, by [the rule above](#what-counts-as-unusual), with its change from the past average. The rest are "not unusual", "too few to judge", or cannot be compared. It also names the other periods in which a layer is unusual.
- **In a neighborhood:** a layer at least 10% above or more than 10% below its past average gets its own sentences, with the change for the whole city beside it. Those are the same limits as the map's colors. The word "unusual" is never used, because that rule is set for addresses only.
- **What "rose the most" means:** the topic, permit kind or call group furthest from its own past average, in number of records, in the same direction as the total. None is named when two moved equally far, or when it is a mixed group such as "Other".
- **Hidden fire and medical totals:** if a neighborhood's total is hidden, this year or in a past year, the summary leaves the layer out and says that some totals are hidden, not that they are small. If any call group is hidden, it does not say which rose or fell the most.
- **Cautions:** a rise in street requests comes with a note that more people may be reporting. A rise in fire and medical calls comes with a note that more people may be in the area, and a drop with a note that part of it may be a [change in recording](#real-time-fire-911-calls).

## What stands out

The short list at the top of a neighborhood's panel. Fixed rules in `web/app/character.ts` put it together from figures the page already shows, so it adds no measure of its own. It is not a score: it never adds figures together or says that a place is good or bad.

- **What it can name:** the share of the area that is park, parks with a play area, museums and sights, viewpoints, libraries, farmers markets, weekday transit trips near a typical address, restaurants, coffee shops and bakeries, bars, and groceries. It never uses street requests, fire and medical calls, permits or home prices.
- **When it names one:** at least two thirds of the other neighborhoods with a figure have less. Figures are compared as they are shown, so two that look equal are equal. Having none never stands out.
- **Order:** the figure that beats the largest share of the others first, up to four, with at most two kinds of business. Counts are plain counts, so a large neighborhood has more chance of a high one.
- **Next door:** neighborhoods whose [outlines](#neighborhoods) come within 5 meters of each other, some of which meet only over water. The arrow points from one name to the other on the map.
- **Surprise me:** any neighborhood, at random, apart from the ones seen most recently. Nothing is stored or sent.

## Places like this one

Up to three neighborhoods much like the open one, under "Wander next door" in its panel. Fixed rules in `web/app/alike.ts` pick them in the browser, from figures the site already loads. It says that two places are alike, never that one is better.

- **What is compared:** four figures.
  - Restaurants, coffee shops, bakeries and bars, added together, for each square mile. The [limits of the license list](#shops-and-restaurants) apply.
  - The share of the area that is [park](#parks).
  - Weekday transit trips near a typical address.
  - Museums and sights, viewpoints and farmers markets [on our lists](#places-to-visit). Libraries are left out, because they say little about what a place is like.
- **What is never used:** home prices, street requests, fire and medical calls, and permits.
- **What counts as alike:** line up the city's neighborhoods by one figure. Two are close if they are no more than a quarter of the line apart. They must be close on all four figures. Equal figures share the middle of their places in the line, and figures are compared as they are shown.
- **Which three:** the ones whose furthest-apart figure is closest, then those closest on all four together, then by name. They are listed in alphabetical order, without a percentage or rank.
- **Next door:** neighborhoods that touch the open one are left out, because the panel lists them just above.
- **What they share, in words:** "plenty" or "lots" means that at least two thirds of the others have less, for both places. "Few", "little" and "less than most" mean that at least two thirds have more. If they share only one of these, or only things they lack, it also says what both are near the middle for. If they share none of these, it says only what both are near the middle for, or failing that, "Close on everything we compare".
- **No match:** the page says so, and names the four figures. In the 2026-12-24 load, 7 of 94 neighborhoods had none: Industrial District, Meadowbrook, North Beacon Hill, Pinehurst, Riverview, Roosevelt and Whittier Heights.
- **Missing data:** without all four layers, the list is not shown. A neighborhood without one of the figures is not compared.

**Limits:** it compares places in line, not amounts, so two busy places can be close in line and still far apart in number. Fremont and the International District both have more transit than most, but one has 779 trips and the other 4,561. Harbor Island and Windermere both have less than most, with 0 and 330. "How they compare" shows every figure. It knows nothing about housing, land use, people or character, and the panel says so. That is why it pairs Harbor Island, which is a port, with Windermere, which is mostly homes.

## Finding a kind of place

"Find your kind of place" on the main map lights up the neighborhoods that have everything someone picks. Fixed rules in `web/app/find.ts` turn each pick into a yes or no, from figures the site already shows. Nothing is added up into a score, and matches are listed in alphabetical order.

| Pick | What counts |
|---|---|
| A view, a farmers market, a museum or sight, a library | At least one on [our lists](#places-to-visit) |
| A play area | At least one [park with a play area](#parks) |
| Lots of park | A larger share of its area is park than in the middle neighborhood |
| Plenty of coffee, plenty to eat, a night out, groceries | More coffee shops and bakeries, restaurants, bars, or groceries than the middle neighborhood |
| Lots of transit | More weekday trips near a typical address than the middle Seattle address has |
| Lower home prices | A median price of all homes sold below the city's. A neighborhood with [too few sales](#home-sales) is left out of the matches, but is not called a no |

- Figures are compared as they are shown, so two that look equal are equal.
- The page states the rule behind each pick, and the figure for each match.
- Where there is no figure to go by, the map says "Too few sales to say", in stripes, and the page says how many neighborhoods that is.
- If nothing or little matches, neighborhoods that lack just one thing are listed apart, with what they lack.
- Counts are plain counts, so a large neighborhood matches more often.
- Picks are kept in the page's address, so they can be shared. They never include a street address.

## The guessing game

Six questions made in the browser from figures the site already shows (`web/app/game.ts`). Answers are not stored or sent.

- **Which neighborhood is lit up?** Any neighborhood, on a map without names. The other three choices are random. Screen readers get the names of the neighborhoods next to it.
- **Where would you find a museum or sight?** From [our list](#places-to-visit), unless the name shares a word with its neighborhood or larger area.
- **Which has more?** Restaurants, coffee shops and bakeries, bars, parks of a quarter acre or more, or weekday transit trips near a typical address. Two neighborhoods are only compared when neither has zero, and one has at least 1.5 times as many and at least 3 more. The answer gives both figures.
- It never asks about street requests, fire and medical calls, permits or home prices.

## Neighborhoods

Checked 2026-12-23. The main map counts permits, street requests, and fire and medical calls in each neighborhood. Zach approved this on 2026-12-22 (Pacific).

- **Source:** [Neighborhood Map Atlas Neighborhoods](https://data-seattlecitygis.opendata.arcgis.com/datasets/b4a142f592e94d39a3bf787f3c112c1d), from the city's Office of Planning and Community Development. It has 94 areas, each with a unique name (`S_HOOD`), one of 20 larger areas (`L_HOOD`) and other names (`S_HOOD_ALT_NAMES`). Its data was last edited 2025-03-04.
- **Terms:** public domain ([PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/)), so commercial use is allowed and no credit is required.
- **Not official:** the areas come from the City Clerk's index for filing legislation and photographs. The city says they "are not intended to represent any 'official' City of Seattle neighborhood map". Say so wherever they appear. Some names may surprise people: there is no neighborhood called Capitol Hill, which is a larger area made of Broadway, Stevens, Montlake, Portage Bay and Madison Park.
- **What they cover:** 83.6 square miles without overlaps, from Pike-Market (0.08) up. They follow the shoreline, so places over the water, such as the houseboats on Portage Bay, are in no neighborhood, and neither are some shoreline streets. Records there count if they are within 25 meters, as explained below. Lakes inside the city, such as Green Lake, do count toward an area's size, which lowers its figures per square mile.
- **Left out of every neighborhood:** records more than 25 meters outside every outline, and those without a location. In the last 12 months the first kind were 0.1% of permits (9 of 6,325), 0.2% of street requests (352 of 146,559) and 0.1% of fire and medical calls (112 of 113,147). So neighborhoods add up to slightly less than the city.

**How the figures are counted** (the code is in `ingest/neighborhoods.py`)

- **Periods:** the last 30, 60, 90 and 365 days that the dataset covers, and the same dates in up to five past years, as on the cards. Each dataset's refresh replaces its own counts, so they always match its dates.
- **Which neighborhood:** the published outline that contains the record's point. A point exactly on a shared border counts once, for the first name in the alphabet.
- **Just outside the edge:** a record outside every outline counts in the nearest neighborhood if it is within 25 meters. Zach approved this on 2026-12-22 (Pacific), because the outlines miss some shoreline streets. It adds 655 records in the last 12 months: 466 street requests, 183 fire and medical calls and 6 permits. Most of the difference is in South Lake Union, whose street requests go from 3,182 to 3,573, largely abandoned vehicle reports at one spot 6 meters outside its outline. It also adds calls on streets along the city limits, such as 52 to Olympic Hills. Nearly all of those are on the border street itself, within centimeters of the line. Across the city, 11 added calls are more than 5 meters outside Seattle.
- **Kinds:** the same permit kinds, street topics and call groups as on the cards.
- **Transit:** the [transit measures](#replacement-feeds) at 15 addresses per neighborhood, picked by a hash of the address ID so they stay the same, then the middle value of each measure. Addresses on one edge can have far more or less service than the middle one.
- **On the map:** a copy of the outlines with fewer points and no gaps. It strays up to 22 meters from the original, except on the Matthews Beach outline (53 meters). Nothing is counted with it.

**Small fire and medical totals are hidden** (the code is in `api/hiding.py`). Zach approved hiding totals under 20. The other rules here stop someone from working those out by subtracting:

- A total under 20 is hidden, for all calls together and for each call group, in this year and past years.
- If one call group is hidden, so is the next smallest, because the total less the other two would give it. If the hidden groups add up to under 20, the third is hidden too. When the total is hidden, all three groups are.
- In the same way, if one neighborhood is hidden, so is the next smallest, because the city's total less the others would nearly give it. The hidden ones must add up to at least 20.
- When a longer period has fewer than 20 calls more than a shorter one, the shorter is hidden, because the difference would count the days between.
- An average or change that uses a hidden total is hidden too.

In the 2026-12-22 load this hides the total for 9 of 94 neighborhoods over 30 days, 3 over 60, 2 over 90 and none over 365. It hides the fire group and everything else in 77, 76, 41 and 2.

We tested this on that load for this year and all five past years, by working out every value each hidden total could have, given everything shown and assuming the calls outside all neighborhoods were known. None could be narrowed to fewer than 7 values. The map's quarter-mile squares give only ranges, over different dates, so they cannot be subtracted from these totals.

**Limits:** the fire and medical card still gives exact totals within half a mile of any point, as Zach chose, so someone could use it to work out a hidden total exactly where one circle holds all of a neighborhood's calls and no others. Harbor Island is one such place. Comparing these totals from one day to the next can also show how many calls a single day had. And while each figure is protected between periods, two call groups together are not: the total less the medical calls can show that a neighborhood had, say, 4 fire and other calls in the 30 days between two periods, though not how many of each. This happens in 24 to 37 cases a year in the 2026-12-22 load, always for fire and everything else together, never for medical calls.

**Street requests on the map:** while one neighborhood is open, dots mark its busiest blocks. The blocks are the squares described under [Customer Service Requests](#customer-service-requests), each counting all of its requests, and one belongs to the neighborhood its middle is in.

- An address's map marks its busiest blocks the same way, counting only the requests inside the circle.
- At most ten blocks get a dot. A block with one request gets none. When blocks tie for the last place, all of them are left out, because picking some would be arbitrary. In the 2026-12-23 load, neighborhoods had 3 to 10 dots over 90 days. A few had fewer over 30 days, and Harbor Island had none.
- This only decides what is drawn. No count changes, and the cards still count every request.
- A dot's size grows with the square root of its count, between a smallest and a largest size, and allows for the period. The same count gives the same dot in every place.

**What an open neighborhood's map draws:** the real things behind each topic, inside a plain outline. Color shading is only on the map of all of Seattle, where neighborhoods are compared. Zach asked for this on 2026-12-24.

- **Home prices:** the median price, written on the neighborhood and on the others in view, or "Too few sales". Single sales are never shown, and the map uses only the medians on the page.
- **Parks:** the outline of each park that the panel counts, small ones included.
- **Places to visit:** each place in the panel's list. Its card links to the place's own site when our list has one.
- **Permits:** each permit that the panel counts, for the period chosen, including any up to 25 meters outside the outline. Its card links to the city's record. The city publishes these permits one by one, and an address's page already lists them.
- **Transit:** routes. Their stops are on an address's map. **Street requests:** the busiest blocks, as above.
- **Fire and medical:** the stations only. Single calls are not shown and the card says so.
- **Shops:** see [shops on the maps](#shops-on-the-maps).

In the 2026-12-23 load, the parks and permits drawn matched the panel's counts in all 94 neighborhoods.

## Fire stations

Checked 2026-12-23. The maps mark each station with its number and address. They are places only: no figure uses them, and a station's position says nothing about how fast help arrives.

- **Source:** [Fire Stations](https://data.seattle.gov/dataset/Fire-Stations/jt4j-einu), from the city's ArcGIS server. It has 36 rows. The columns used are `STNID`, `ADDRESS` and the point.
- **Left out:** the department's headquarters (`SFD HQ`), which the city says is not an active station, and Harborview Medical Center (`HMC`). That leaves 34 stations.
- **Age:** the city last edited it on 2023-11-30 (UTC). The site shows that date. All 34 station numbers match the Fire Department's [own list](https://seattle.gov/fire/about-us/fire-stations), read from a stored copy, and so do the addresses except Station 32's, which the page gives as 4700 38th Ave SW and the dataset as 3715 SW Alaska St.
- **Station 31** is listed at its interim address, 10503 Interlake Ave N, which appears to be right as of 2026-12-23. The city's permit record [7174697-CN](https://data.seattle.gov/resource/76t5-zqzr.json?permitnum=7174697-CN) asks to keep the interim station there for 24 more months while the new one is built. The record has no date, but neighboring numbers are from December 2026. The Fire Department has not confirmed it. The point will be wrong once the new building at 11302 Meridian Ave N opens, unless the city updates the list.
- **Terms:** the dataset disclaims accuracy and states no license. *Inference:* the city's Open Data Policy covers it. Confirm before launch, together with the address list.

## Parks

Checked 2026-12-23. The API counts parks within half a mile of an address and in each neighborhood. All five lists come from Seattle Parks and Recreation, are free and need no key.

| List | Rows | What we use |
|---|---|---|
| [Park Boundaries, outlines](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Park_Boundaries/FeatureServer/1) | 512 | `NAME`, `PMA` (management area), outline |
| [Park Boundaries, parks not run by the department](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Park_Boundaries/FeatureServer/3) | 81 | `NAME`, outline |
| [Park Features](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Park_Features_PT_VW/FeatureServer/0) | 505 | `NAME`, `PMA`, `PMA_Name`, and 23 yes or no columns |
| [Play Area](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Play_Area/FeatureServer/0) | 158 | `PROPNAME`, `PMAID`, point |
| [Park Restrooms](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Parks_Restrooms/FeatureServer/0) | 157 | `PARK`, `PMAID`, `LIFECYCLESTATUSTXT`, `OPENTOPUBLIC`, point |

**Terms:** the lists carry an accuracy disclaimer but state no license. A related table, [Park Features by PMAID](https://data.seattle.gov/d/xrnu-8eiq), is marked public domain. *Inference:* the city's Open Data Policy covers these too. Ask the city before launch.

**How parks are counted** (the code is in `ingest/parks.py` and `api/parks.py`)

- **What counts:** every park and green space on the two outline lists, including boulevards, greenbelts, golf courses and community gardens. Pieces with the same name are one park. The 2026-12-23 load has 488.
- **Left out:** 33 names that are not an outdoor place to visit: work yards, buildings such as pools and community centers, marinas, the zoo, homes that become parks later, and water beside a park, such as Green Lake itself. The list is in `ingest/parks.py`. A refresh prints any of these names that the city no longer uses, because a renamed one would start to count.
- **Small ones apart:** 93 of the 488 are under a quarter acre, and many of those are traffic triangles. They are listed and counted separately, as "small". The size is that of the whole outline.
- **Near an address:** any part of the outline within half a mile, in a straight line. The walk can be longer, and an outline's edge is not always an entrance.
- **Nearest park:** the straight-line distance to the edge of the nearest one of at least a quarter acre.
- **Play areas and restrooms:** the number of parks, of any size, with at least one. They come from their own lists, because Park Features disagrees with both. By management area, it misses 11 with a play area and 12 with an open restroom, and names 4 and 2 that those lists do not have. Only restrooms marked active and open to the public count. Some close in winter or for repairs, and we do not show that.
- **Citywide comparison:** the middle value among the same 2,000 addresses as for transit. In the 2026-12-23 load that is 4 parks, 1 small one, 2 with a play area, 1 with restrooms, and 0.13 miles to the nearest.
- **In a neighborhood:** a park counts in every neighborhood that holds at least a quarter acre of it, so a large one can count in several. One with no such neighborhood counts where most of it is, or in the nearest within 25 meters. A park farther out than that, such as Salmon Cove Park, counts in none.
- **Share of a neighborhood that is park:** the park area inside its outline over its whole area. Both can include water: a neighborhood's outline can hold a lake, and a shore park's outline can hold tidelands. Together, 9.7% of the neighborhoods' area is park.

**Date shown:** the oldest of the five lists' last edits, so no figure looks newer than its source. In the 2026-12-23 load that is the restrooms list, edited December 8.

**What the lists cannot show**

- Whether a park is open, developed, safe, crowded or in good condition. Some are land the city has bought but not yet built on.
- What is in the parks not run by the department, such as Seattle Center and the Olympic Sculpture Park. They count, but the features list does not cover them, so their play areas and restrooms are missing. 30 parks have no features listed.
- Exactly where a feature is when several parks share a management area. The city then gives each park the same answers, so Foster Island is listed with everything the Arboretum has. Play areas and restrooms have points, so this does not affect them.
- The past. The lists hold only the present, so this layer has no comparison with earlier years.
- School playgrounds, and private gardens or plazas that the city does not list.

One play area is at no park we count: Southwest Community Center. A second, listed as Woodland Park, is 481 meters from the park's outline. Neither counts.

## Places to visit

Checked 2026-12-23. The "Places to visit" card and the main map count four kinds of place. Claude chose these kinds and measures while Zach was away, so Zach may change them.

| Kind | Source | Places | Last edited |
|---|---|---|---|
| Museums and sights | [Our own list](../ingest/attractions.csv) | 40 | Each checked 2026-12-23 |
| Viewpoints | [Viewpoints](https://data-seattlecitygis.opendata.arcgis.com/datasets/c6f8216d1747442b8c14d687b56b6e60), Seattle Parks and Recreation | 97 | 2026-12-21 |
| Libraries | [Seattle Public Libraries](https://data-seattlecitygis.opendata.arcgis.com/datasets/1f1acee596164245968375e9a456e07c) | 27 | 2024-11-18 |
| Farmers markets | [Farmers Market](https://data-seattlecitygis.opendata.arcgis.com/datasets/e84d213c7e104a8b8a46b28b36b2cd53) | 17 | 2026-04-02 |

- **City lists:** each row has a unique `OBJECTID`, a name and a point. We store the name, address, website and, for markets, the days and months. We leave out phone numbers, and the library list's 28th row, Mobile Services, which is not a place.
- **Terms:** all three say the city makes "no representation or warranty" on accuracy. **Gap:** none states a license. *Inference:* the Open Data Policy covers them. Confirm with the city before launch.
- **Viewpoints are parks known for their views,** so most also count as [parks](#parks). Both can be right, but never add the two counts together.

**Our own list of museums and sights** is there because no free source was reliable enough. The city has no list, and [Overture Maps](https://docs.overturemaps.org/guides/places) includes duplicates, old names and places that are not in Seattle.

- **What belongs:** a museum, or a sight people travel to see, that is open to visitors at set times. We drew the names from Visit Seattle's museum and attraction pages and Wikipedia's list of Seattle museums.
- **How each was checked:** we read each place's own website, or its operator's, for its address and for any sign that it had closed. Two needed a second source: the Museum of Illusions site gives no address or hours, so those came from [ParentMap](https://www.parentmap.com/article/museum-of-illusions-seattle) and Visit Seattle, and the Henry Art Gallery gives a street corner, so its street number is from the city's address list.
- **Points:** from the city's [address list](#address-search), so a large place such as the zoo is one point at its address, not its nearest gate.
- **Outside the city:** the Museum of Flight is in Tukwila, just south of the city limits. It is listed because it is the closest museum for some Seattle addresses.
- **"Open" notes** appear only for places open on few days or for part of the year. They are ours, in short form, and give the usual days only. We leave out one-off closures, such as the Henry Art Gallery's from January 5 to February 19, 2027, because a note about one would go stale. The card links to each place's own site for those.
- **Not confirmed, so not listed:** the Gates Foundation Discovery Center, Northwest Seaport, the Virginia V, the Seattle Metropolitan Police Museum, the Unity Museum and the Northwest Nikkei Museum.
- **Keeping it current:** nothing updates this list by itself. Check it again a few times a year, and change the `checked` date on each row you check. The card shows the oldest one.

**Left out on purpose**

- **City landmarks** (559): protected buildings, including private homes, not places to visit.
- **Public art** (542): last edited in February 2021, so too old.
- **Theaters, stadiums, commercial galleries and community centers:** no list was checked.

**How the figures are counted** (the code is in `api/attractions.py`)

- **Nearby:** places whose point is within half a mile of the address, in a straight line.
- **Closest:** the nearest place of each kind, however far. It is the main comparison, because most addresses have no museum or library within half a mile, so the middle count for one kind would usually be zero.
- **Middle Seattle address:** the same 2,000 sampled addresses as the transit card. We work out the count for all kinds together, and the distance to the closest of each kind, at every one, then take the middle value. On 2026-12-23 those were 1 place, 1.2 miles to a museum or sight, 0.6 to a viewpoint, 0.7 to a library and 1.0 to a farmers market. These distances are measured on a flat map grid that is right to 0.04% in Seattle.
- **In a neighborhood:** places whose point is inside its outline, or outside every outline and nearest to it within 25 meters, the [same rule](#neighborhoods) as for permits. On 2026-12-23 that places all but the Museum of Flight, which is outside the city. Four count from just outside an outline: the Center for Wooden Boats, Charles Richey Sr Viewpoint, Chinook Beach Park and Andover Place. A place on a shared border counts for the first name in the alphabet.
- **Across the neighborhoods:** 180 places. The middle neighborhood has 1, 24 have none and the most is 7. The map colors the plain count, not a rate per square mile, because with so few places a rate would mostly show which neighborhoods are small. Larger neighborhoods can have more for their size alone.
- **One point per place:** the city gives each viewpoint as one point, even where the park is large or is a trail. Discovery Park reaches 0.8 miles from its point, and the Burke-Gilman Trail over 5. So the nearest edge may be closer than the card says, and parks, which are measured to the edge, can show a shorter distance to the same place. In the review of PR 51, 15% of the sampled addresses were within half a mile of a listed park's edge but counted no viewpoint nearby.
- **Closed for the season:** counts and distances include places that are closed at this time of year. 11 of the 17 farmers markets run for only part of it, so the card shows the days and months beside the closest place too.
- **No past years:** the lists show places as they are now.

## Shops and restaurants

Checked 2026-12-23. The card, the main map and the comparison count everyday places, from the city's list of business licenses. Claude chose the source, kinds and measures, so Zach may change them.

- **Licenses:** [Seattle Business License](https://data-seattlecitygis.opendata.arcgis.com/datasets/2b2fcf14f20c4e66a3c2c6ed538054ef), "a nightly export" of the city's active licenses, 55,035 on that day. Each has an ID for its location (`BUSLIC_LOCATION_ID`), an industry code (NAICS), an expiry date, an address and a point.
- **Terms:** the page says the city makes "no representation or warranty" on accuracy and states no license. The same licenses as a table, [Active Business License Tax Certificate](https://data.seattle.gov/d/wnbq-64tb), are marked public domain, but without points. 8,576 of the map's 8,641 account numbers in the industries we looked at are in both. *Inference:* the map version has the same terms. Confirm before launch.
- **Privacy:** the list names owners, and gives phone numbers and some home addresses. We store only the kind, the point and the location ID. The API gives only totals.
- **Land use:** [Existing Land Use](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Existing_Land_Use_%2810-category%29/FeatureServer/0), the city's map of lots, made from the King County Assessor's records. We read it only to leave out homes, and store and show nothing from it. **Gap:** it states no terms, and the county wants permission before [its own content](#home-sales) is published. Ask the city before launch.

**Why not Overture Maps?** It was the first idea, and it is free to use. But on 2026-12-23 it listed 9,160 places to eat and drink in Seattle that it did not mark as closed, against about 3,400 active licenses for restaurants, bars, coffee and bakeries. The extra ones include delivery-only kitchens, company filings such as a car service listed as a restaurant, and several entries for one place. It also needs a new package to read.

| Kind | Industry codes | Counted |
|---|---|---|
| Restaurants | 722511, 722513, 722514 | 2,138 |
| Coffee, snacks and bakeries | 722515, 311811, 445291 | 358 |
| Bars | 722410 | 221 |
| Grocery and convenience stores | 445110, 445131, 457110, 455211 (which the city uses for QFC) | 416 |
| Other shops | The rest of 44 and 45, without vehicle and boat dealers, vending machines, sellers without a shop, and sellers of fuel alone | 2,056 |

**What is left out** (the code is in `ingest/businesses.py`)

- **Homes:** 1,423 of the 3,699 licenses we first looked at for other shops were at homes, by a rule close to this one. A license is left out when:
  - its lot is a mobile home, mobile home park or houseboat;
  - its lot has only homes, and is a house, townhouse, duplex, triplex or fourplex, or its address has a unit number; or
  - it is in an apartment or residential condominium building, and its unit number is 200 or more.
- **Homes we miss:** a license with no unit number in an apartment or residential condominium building still counts, because some of those are real shops on the ground floor. The review of PR 60 found about 30 on condominium lots that look like homes, nearly all under other shops.
- **Long expired:** licenses run to December 31, and the list keeps some for years. We drop those that ended over a year before the list's date, because owners can renew late. That keeps about 480 of the 5,189 (9%) whose license ended on December 31, 2025, and is the main reason a closed place would still count.
- **Repeats:** the same name and kind at the same point counts once.
- **Not counted at all:** food trucks, caterers, breweries, wineries and hotels.

**How good is it?** We looked for each license's name in Overture Maps within about two blocks. It was there for 79% of restaurants, 77% of bars, 75% of grocery and convenience stores, 74% of coffee, snacks and bakeries, and 58% of other shops, against 5% of the shop licenses at homes. A missing name does not mean a missing place: many licenses use a company's name. But "other shops" is the weakest group, because offices and online sellers in business buildings still count.

- **Coffee shops:** the city files some, including 31 of 57 Starbucks licenses, as limited-service restaurants, so they count as restaurants.
- **Head offices:** a license at a company's office counts there. A shared kitchen with many brands counts once for each brand.

**How the figures are counted** (the code is in `api/businesses.py`)

- **Nearby:** licenses whose point is within half a mile of the address, in a straight line.
- **Middle Seattle address:** the same 2,000 sampled addresses as the transit card. We count each kind, and all kinds together, near every one and take the middle value: 30 in all, and 12, 2, 1, 3 and 11 in the order above. Each middle can be a different address, so they do not add up.
- **Edge of the city:** few places outside Seattle hold a city license (40 of the 5,189), so counts near the city limits are low.
- **In a neighborhood:** licenses whose point is inside its outline, or outside every outline and nearest to it within 25 meters, the [same rule](#neighborhoods) as for permits. One on a shared border counts for the first name in the alphabet. On 2026-12-23 that placed 5,149 of the 5,189; the other 40 are more than 25 meters outside the city.
- **Per square mile:** the map colors all kinds together for each square mile, rounded to a whole number, because neighborhoods differ so much in size. The area includes any lake inside the outline. The middle neighborhood has 29 in all and 36 per square mile. Pike-Market, which is tiny, has the most: 2,938.
- **No past years:** the list shows licenses as they are now.

### Shops on the maps

Checked 2026-12-24. The dots under Shops, on the maps of a neighborhood and of an address, come from [OpenStreetMap](https://www.openstreetmap.org/copyright), not from the city's licenses. Zach chose this, because the dots show a name when pointed at, and licenses hold a business's legal name.

- **Source:** the `poi` layer of the [map background](#address-search), from OpenFreeMap, which the visitor's browser already uses. Choosing Shops asks it for a few more tiles of the place in view, up to nine in our checks, and sends nothing else. We store none of it. OpenStreetMap's data is under the Open Database License, and the map credits it.
- **They differ from the counts.** Volunteers keep OpenStreetMap, so it can miss a shop or still have a closed one. The map says that the dots come from there. No count uses them.
- **Kinds:** the same five as the counts, sorted by OpenStreetMap's own type. Services such as salons are left out, as are places with no name. The list is in `web/app/shop-dots.ts`.
- **Links:** the tiles hold no website, so a shop's card links to Google Maps and Apple Maps.
- **If the background fails,** there are no dots, and the counts still show.

## Address search

Checked 2026-12-23. Search runs on our own server, so a typed address is never sent to another service. It uses two City of Seattle datasets, both free and with no key.

- **[Active Addresses (MAF)](https://data.seattle.gov/d/e96i-whw5):** 291,583 addresses in Seattle and nearby cities, each with a point. `MAF_ID` is present and unique on every row, and no row lacks a point. We store the address, ZIP code and point. The description says "Data refreshed daily"; it was last edited 2026-12-22 at 5:51 AM Pacific.
- **[Seattle City Council Districts including Water](https://data-seattlecitygis.opendata.arcgis.com/datasets/d814188c70264f4a8359d9b28944eb33):** 7 areas that together cover the city. We keep only the 231,203 addresses inside them. The list's own `CITY` column is not enough: 11,625 rows say Seattle but are outside the city. The version without water leaves out piers and houseboats, and the "Seattle City Limits" file has only lines.
- **Accuracy:** of 600 random addresses with a permit issued since 2024, the list had 599. For permits issued since 2020 whose address is written the same way in both datasets, the median distance between the two points is 1.3 m, and 7 of 30,431 are over 100 m apart.
- **Terms:** both name "City of Seattle, Enterprise Data" as the source and say the city makes "no representation or warranty" on accuracy. **Gap:** unlike the datasets above, neither states a license. *Inference:* the Open Data Policy covers them. Confirm with the city before launch.
- **Limits:** a house number that is not in the list is not found, and street crossings are not supported. New addresses appear once the city adds them and we refresh.

**Map background:** [OpenFreeMap](https://openfreemap.org/tos/), free with no key. It comes "as-is" and may stop without notice. A visitor's browser contacts it directly, so OpenFreeMap can see their IP address and which part of the map they view, but not the address they typed. If it fails, the site still shows the card and the list. The map credits OpenFreeMap, OpenMapTiles and OpenStreetMap.

**Links to other maps:** the card of a shop, park or place can link to Google Maps and Apple Maps. Nothing is sent to either unless a visitor selects the link. The link then holds that place's name and point, never the address searched, and tells the other site nothing about the page it came from.

**What we keep about searches:** neither the address nor the result. The address is sent to us in the body of a request, not its URL, so server logs do not include it by default. **Before launch:** `/v1/building-permits`, `/v1/street-conditions`, `/v1/fire-calls`, `/v1/transit`, `/v1/changes`, `/v1/parks`, `/v1/attractions`, `/v1/businesses`, `/v1/home-sales`, `/v1/rents` and `/v1/homes-for-sale` take coordinates in their URLs. After a search those point to the address, and server logs record them beside the visitor's IP address by default. Turn off or trim those logs, and limit how often one visitor can search.

## How this was checked

- City datasets: read the live metadata and ran count queries through the portal's API. The Open Data Policy PDF was read from a stored copy, not the live file.
- Transit: downloaded and opened the consolidated file and, on 2026-12-23, the seven agency feeds. Read the live Sound Transit pages.
- To repeat a count, use for example: `https://data.seattle.gov/resource/kzjm-xkqj.json?$select=count(*),count(latitude)`
