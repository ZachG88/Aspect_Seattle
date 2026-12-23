"""The transit measures, shared by ingestion and the API so they always agree."""

METERS = 804.672  # Half a mile, in a straight line.
EVENING = 19 * 3600
# A frequent route averages a departure every 15 minutes or better from 6 AM to
# 7 PM on a weekday, at one nearby stop and in one direction.
FREQUENT_FROM, FREQUENT_TO = 6 * 3600, 19 * 3600
FREQUENT_DEPARTURES = (FREQUENT_TO - FREQUENT_FROM) // (15 * 60)

_FREQUENT = f"""
        WHERE day_type = 'weekday'
          AND departs_at >= {FREQUENT_FROM} AND departs_at < {FREQUENT_TO}
        GROUP BY feed, route_id, direction, stop_id
        HAVING count(*) >= {FREQUENT_DEPARTURES}
"""

# What can be boarded near the point %(longitude)s, %(latitude)s, and which of
# those routes are frequent. Every query on nearby service starts with these.
NEARBY_SQL = f"""
    nearby AS MATERIALIZED (
        SELECT d.stop_id, d.departs_at, t.day_type, t.feed, t.route_id,
               t.direction, t.vehicle_trip
        FROM transit_stop AS s
        JOIN transit_departure AS d ON d.stop_id = s.id
        JOIN transit_trip AS t ON t.id = d.trip_id
        WHERE ST_DWithin(
            s.location,
            ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326)::geography,
            {METERS}
        )
    ), frequent AS (
        SELECT DISTINCT feed, route_id
        FROM nearby
        {_FREQUENT}
    )
"""

# One row of measures. A vehicle trip counts once, however many nearby stops it
# makes.
MEASURES_SQL = f"""
    WITH {NEARBY_SQL}, trips AS (
        SELECT day_type, feed, vehicle_trip, max(departs_at) AS last_departure
        FROM nearby
        GROUP BY day_type, feed, vehicle_trip
    )
    SELECT
        count(*) FILTER (WHERE day_type = 'weekday') AS weekday,
        count(*) FILTER (
            WHERE day_type = 'weekday' AND last_departure >= {EVENING}
        ) AS weekday_evening,
        count(*) FILTER (WHERE day_type = 'saturday') AS saturday,
        count(*) FILTER (WHERE day_type = 'sunday') AS sunday,
        (SELECT count(*) FROM frequent) AS frequent_routes
    FROM trips
"""

# The routes that are frequent at any stop near a Seattle address.
FREQUENT_ROUTES_SQL = f"""
    SELECT DISTINCT feed, route_id
    FROM transit_departure AS d JOIN transit_trip AS t ON t.id = d.trip_id
    {_FREQUENT}
"""
