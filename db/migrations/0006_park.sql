-- Parks are areas, unlike the points in source_record. Every refresh replaces
-- everything in this table.

CREATE TABLE park (
    name     text PRIMARY KEY,
    acres    double precision NOT NULL CHECK (acres > 0),
    features text[],
    outline  geometry (MultiPolygon, 32610) NOT NULL
);
CREATE INDEX ON park USING gist (outline);
COMMENT ON TABLE park IS
    'Parks and green spaces in Seattle. Pieces with the same name are one park.';
COMMENT ON COLUMN park.acres IS
    'The whole outline, which can include water beside a shore park.';
COMMENT ON COLUMN park.features IS
    'What the city says is there. Null when its lists do not cover the park, '
    'and empty when they do but name nothing we show.';
COMMENT ON COLUMN park.outline IS
    'In UTM zone 10 north, whose units are meters. Distances in Seattle are '
    'within 0.05% of those on the ground, and much faster than geography.';
