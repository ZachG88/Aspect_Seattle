-- Transit schedules repeat, unlike the dated events in source_record, so they
-- have their own tables. Every refresh replaces everything in them.

CREATE TABLE transit_stop (
    id        integer PRIMARY KEY,
    feed      text NOT NULL,
    source_id text NOT NULL,
    name      text NOT NULL,
    location  geography (Point, 4326) NOT NULL,
    UNIQUE (feed, source_id)
);
CREATE INDEX ON transit_stop USING gist (location);
COMMENT ON TABLE transit_stop IS
    'Stops within reach of a Seattle address where someone can board.';
COMMENT ON COLUMN transit_stop.source_id IS
    'The agency''s own identifier. Agencies reuse each other''s, so it only '
    'means something together with the feed.';

CREATE TABLE transit_trip (
    id           integer PRIMARY KEY,
    feed         text NOT NULL,
    source_id    text NOT NULL,
    day_type     text NOT NULL
                 CHECK (day_type IN ('weekday', 'saturday', 'sunday')),
    service_date date NOT NULL,
    vehicle_trip text NOT NULL,
    agency       text NOT NULL,
    route_id     text NOT NULL,
    route_name   text NOT NULL,
    mode         text NOT NULL,
    direction    text NOT NULL,
    UNIQUE (feed, source_id, day_type)
);
COMMENT ON TABLE transit_trip IS
    'Scheduled trips on one typical weekday, Saturday and Sunday.';
COMMENT ON COLUMN transit_trip.service_date IS
    'The date chosen to stand for this type of day.';
COMMENT ON COLUMN transit_trip.vehicle_trip IS
    'Count distinct values of this, not trips. It differs from the trip only '
    'where a feed lists one ferry sailing once per destination.';

CREATE TABLE transit_departure (
    stop_id       integer NOT NULL REFERENCES transit_stop (id),
    trip_id       integer NOT NULL REFERENCES transit_trip (id),
    stop_sequence integer NOT NULL,
    departs_at    integer NOT NULL CHECK (departs_at >= 0),
    PRIMARY KEY (stop_id, trip_id, stop_sequence)
);
-- Without this, a refresh reads every departure for each old trip it deletes.
CREATE INDEX ON transit_departure (trip_id);
COMMENT ON TABLE transit_departure IS
    'Departures someone can board. The last stop of a trip is not one.';
COMMENT ON COLUMN transit_departure.departs_at IS
    'Seconds after midnight on the service date. Above 86400 for trips that '
    'run past midnight.';

CREATE TABLE transit_sample (
    address_id      text PRIMARY KEY,
    weekday         integer NOT NULL CHECK (weekday >= 0),
    weekday_evening integer NOT NULL CHECK (weekday_evening >= 0),
    saturday        integer NOT NULL CHECK (saturday >= 0),
    sunday          integer NOT NULL CHECK (sunday >= 0),
    frequent_routes integer NOT NULL CHECK (frequent_routes >= 0)
);
COMMENT ON TABLE transit_sample IS
    'The transit measures at a fixed sample of Seattle addresses, for '
    'comparing one address with the city. address_id is the source_id in the '
    'addresses dataset.';
