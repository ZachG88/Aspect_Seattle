# Data sources

Checked: **2026-12-22, about 4 PM Pacific** (2026-12-23 UTC). Counts are from that moment and will drift.

This records what each version 1 source contains and allows. "Last 12 months" means records dated 2025-12-22 or later. Items marked **Gap** could not be confirmed. Items marked *Inference* are our reading, not a statement by the publisher.

## Summary

| Source | Columns | Location | Refresh | Commercial use | Attribution |
|---|---|---|---|---|---|
| [Building Permits](#building-permits) | 41, confirmed | Street address and point | Daily | Allowed (public domain) | Not required by the dataset; credit City of Seattle |
| [Customer Service Requests](#customer-service-requests) | 16, confirmed | Street address and point | Daily | Allowed (public domain) | Same |
| [Real Time Fire 911 Calls](#real-time-fire-911-calls) | 7, confirmed | Street address or intersection, and point | Every 5 minutes | Allowed (public domain) | Same |
| [Consolidated GTFS](#puget-sound-consolidated-gtfs-schedule) | 13 files, confirmed | Stop coordinates | **Retires at the end of 2026** | Not excluded, but conditions apply | None required; agency names and marks restricted |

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

**Location accuracy:** full street addresses, with coordinates for "validated locations only". The guide mentions no blurring. It says names, contact details, photos and free text are left out. Coordinates are missing on 78,516 rows (3.0%), and on 3,780 of 325,671 (1.2%) in the last 12 months.

**Refresh:** daily, "current through the previous calendar day", per the guide. Last refreshed 2026-12-22 at 8:14 AM Pacific.

<a id="service-request-caveats"></a>**Caveats**

- The guide says types are launched, discontinued and resumed. Examples from the data: "Unauthorized Encampment" first appears in June 2022 and is now 25% of requests; "Abandoned Vehicle" was replaced by a renamed type in autumn 2021; "Street Sign and Traffic Signal Maintenance" was split in May 2023.
- The guide says one request can be copied to a second type. In the last 12 months, 9,236 requests (2.8%) also have a duplicate status.
- Some requests come from city staff, and some departments record phone and email requests elsewhere.
- Some locations fall outside Seattle.
- Some addresses may be defaults. 534 general inquiries in the last 12 months share the address 1900 2nd Ave. *Inference:* these are not about that spot, so consider leaving "General Inquiry" types out of the street conditions card.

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
- The way calls are typed changes. "Nurseline/AMR" and "Triaged Incident", 49,125 calls since December 2020, both stop on 2025-05-31. *Inference:* similar calls now get another type or no fire dispatch, so a fall after that date may not mean fewer emergencies.

**What we store:** only totals. While reading, `ingest/fire_calls.py` adds calls up by neighborhood, week and group, then drops them. It never asks for `address`, `report_location` or `incident_number`, and never stores a point, a time or an exact type. It keeps 312 weeks: the last 52 and the same weeks in the five years before.

- **Weeks** run Monday to Sunday, Seattle time. The week in progress is left out.
- **Medical:** types that name aid, medics, patients, a nurse line or an ambulance company ("AMR"), plus poison control, the crisis center and "Triaged Incident" (*inference*).
- **Fires and fire alarms:** types that name a fire, burning or a fire alarm, including false alarms.
- **Everything else:** crashes, rescues, violence, gas, power, water, hazardous materials, carbon monoxide alarms, help sent to other cities, and codes the city does not explain, such as "1RED 1 Unit". A type we have not seen before also lands here, and the refresh prints its name.
- **Left out:** the two test types.
- **Neighborhoods** are described [below](#neighborhoods). Calls with no point, or a point outside the city, are kept in a citywide-only total.

**Why not a circle around the address:** we compared the 30 days to 2026-12-22 at 399 random spots in the city. At 23% of them, moving a half-mile circle 30 meters (about 100 feet) changed which calls were inside by exactly one, which singles out that call. Fixed neighborhoods and whole weeks give the same answer wherever in the neighborhood you search.

## Neighborhoods

[Community Reporting Areas](https://data-seattlecitygis.opendata.arcgis.com/datasets/23e2cd44d0b248c5ba6115eaee6df9cf) · published by the Office of Planning and Community Development · checked 2026-12-23

- **What they are:** 53 areas made for reporting city data, following 2020 census tracts. The city says they have "no overlapping areas" and "complete coverage of the city", and that they do not claim to be the boundaries neighborhoods draw for themselves. Their land area ranges from 0.3 to 3.7 square miles, with a median of 1.5.
- **Columns used:** `GEN_ALIAS` (the name) and the shape. Most areas have separate shapes for land and water, which we join.
- **Refresh:** no schedule is stated. The data was last edited 2023-09-18.
- **Terms:** PDDL, a public domain license, with "no representation or warranty" on accuracy. The credit line is "City of Seattle, Office of Planning and Community Development".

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
- **Gap:** the terms do not say whether computing measures from the data counts as changing it. Ask open_transit_data@soundtransit.org before launch.
- **Gap:** Kitsap Transit and the monorail are not named in the terms. Their own terms were not checked.

### Replacement feeds

Which agencies serve Seattle was worked out from the 2026-12-11 consolidated file, using a rough rectangle around the city. Feed contents are from Sound Transit's [migration guide](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/consolidated-schedule-decommissioning).

| Feed | Why it matters in Seattle |
|---|---|
| [King County Metro](https://www.soundtransit.org/GTFS-KCM/google_transit.zip) | Most service: Metro buses, Seattle Streetcar, Water Taxi, and some ST Express |
| [Sound Transit](https://www.soundtransit.org/GTFS-rail/40_gtfs.zip) | Link light rail and Sounder |
| [Community Transit](https://www.soundtransit.org/GTFS-CT/current.zip) and [Pierce Transit](https://www.soundtransit.org/GTFS-PT/gtfs.zip) | Only for the ST Express routes they operate |
| [Washington State Ferries](https://business.wsdot.wa.gov/Transit/csv_files/wsf/google_transit.zip) | Two Seattle terminals |
| [Seattle Center Monorail](https://raw.githubusercontent.com/Seattle-Monorail-Services/gtfs/main/96_gtfs.zip) | Two stations |
| [Kitsap Transit](https://pride.kitsaptransit.com/gtfs/google_transit.zip) | One Seattle stop |

Everett Transit and Intercity Transit had no stops in Seattle.

**What merging needs:** the guide warns that agencies reuse the same stop and trip IDs, so prefix every ID by feed. The same station also appears once per feed, so nearby stops must be matched to avoid double counting.

**Gap:** the agency feeds were not opened. The King County Metro and Sound Transit links redirect to `metro.kingcounty.gov` and `feeds.soundtransit.org`, which were blocked from the environment used for this check.

## Address search

Checked 2026-12-23. Search runs on our own server, so a typed address is never sent to another service. It uses two City of Seattle datasets, both free and with no key.

- **[Active Addresses (MAF)](https://data.seattle.gov/d/e96i-whw5):** 291,583 addresses in Seattle and nearby cities, each with a point. `MAF_ID` is present and unique on every row, and no row lacks a point. We store the address, ZIP code and point. The description says "Data refreshed daily"; it was last edited 2026-12-22 at 5:51 AM Pacific.
- **[Seattle City Council Districts including Water](https://data-seattlecitygis.opendata.arcgis.com/datasets/d814188c70264f4a8359d9b28944eb33):** 7 areas that together cover the city. We keep only the 231,203 addresses inside them. The list's own `CITY` column is not enough: 11,625 rows say Seattle but are outside the city. The version without water leaves out piers and houseboats, and the "Seattle City Limits" file has only lines.
- **Accuracy:** of 600 random addresses with a permit issued since 2024, the list had 599. For permits issued since 2020 whose address is written the same way in both datasets, the median distance between the two points is 1.3 m, and 7 of 30,431 are over 100 m apart.
- **Terms:** both name "City of Seattle, Enterprise Data" as the source and say the city makes "no representation or warranty" on accuracy. **Gap:** unlike the datasets above, neither states a license. *Inference:* the Open Data Policy covers them. Confirm with the city before launch.
- **Limits:** a house number that is not in the list is not found, and street crossings are not supported. New addresses appear once the city adds them and we refresh.

**Map background:** [OpenFreeMap](https://openfreemap.org/tos/), free with no key. It comes "as-is" and may stop without notice. A visitor's browser contacts it directly, so OpenFreeMap can see their IP address and which part of the map they view, but not the address they typed. If it fails, the site still shows the card and the list. The map credits OpenFreeMap, OpenMapTiles and OpenStreetMap.

**What we keep about searches:** neither the address nor the result. The address is sent to us in the body of a request, not its URL, so server logs do not include it by default. **Before launch:** `/v1/building-permits` takes coordinates in its URL. After a search those point to the address, and server logs record them beside the visitor's IP address by default. Turn off or trim those logs, and limit how often one visitor can search.

## How this was checked

- City datasets: read the live metadata and ran count queries through the portal's API. The Open Data Policy PDF was read from a stored copy, not the live file.
- Transit: downloaded and opened the consolidated file, and read the live Sound Transit pages.
- To repeat a count, use for example: `https://data.seattle.gov/resource/kzjm-xkqj.json?$select=count(*),count(latitude)`
