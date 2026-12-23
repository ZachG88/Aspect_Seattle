-- Neighborhood figures for the main map. Each refresh of a dataset replaces its
-- figures, and a refresh of the outlines replaces everyone's.

CREATE TABLE neighborhood (
    name         text PRIMARY KEY,
    district     text NOT NULL,
    other_names  text[] NOT NULL,
    square_miles double precision NOT NULL CHECK (square_miles > 0),
    outline      geography (MultiPolygon, 4326) NOT NULL,
    map_outline  geography (MultiPolygon, 4326) NOT NULL
);
COMMENT ON TABLE neighborhood IS
    'Areas from the Seattle City Clerk''s Neighborhood Map Atlas, which the '
    'city says are not official.';
COMMENT ON COLUMN neighborhood.square_miles IS
    'The whole outline, including any lake inside it.';
COMMENT ON COLUMN neighborhood.outline IS
    'As published. Counting uses this one.';
COMMENT ON COLUMN neighborhood.map_outline IS
    'Fewer points, for drawing. Neighbors still share their borders exactly.';

CREATE TABLE neighborhood_count (
    dataset_key  text NOT NULL REFERENCES dataset (key),
    neighborhood text NOT NULL REFERENCES neighborhood (name) ON DELETE CASCADE,
    days         integer NOT NULL CHECK (days > 0),
    years_ago    integer NOT NULL CHECK (years_ago >= 0),
    kind         text NOT NULL,
    records      integer NOT NULL CHECK (records > 0),
    PRIMARY KEY (dataset_key, days, years_ago, neighborhood, kind)
);
COMMENT ON TABLE neighborhood_count IS
    'Records in each neighborhood over the last days the dataset covers, and '
    'the same dates in past years. No row means none.';
COMMENT ON COLUMN neighborhood_count.records IS
    'Exact, so the API must hide small totals of fire and medical calls.';

CREATE TABLE neighborhood_transit (
    neighborhood    text PRIMARY KEY REFERENCES neighborhood (name)
                    ON DELETE CASCADE,
    weekday         integer NOT NULL CHECK (weekday >= 0),
    weekday_evening integer NOT NULL CHECK (weekday_evening >= 0),
    weekend         double precision NOT NULL CHECK (weekend >= 0),
    frequent_routes integer NOT NULL CHECK (frequent_routes >= 0),
    addresses       integer NOT NULL CHECK (addresses > 0)
);
COMMENT ON TABLE neighborhood_transit IS
    'The middle value of each transit measure among a few fixed addresses in '
    'the neighborhood.';
