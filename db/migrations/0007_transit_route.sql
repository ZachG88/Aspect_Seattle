-- Where each route runs, for the map. Every transit refresh replaces it.

CREATE TABLE transit_route (
    feed       text NOT NULL,
    route_id   text NOT NULL,
    route_name text NOT NULL,
    agency     text NOT NULL,
    mode       text NOT NULL,
    frequent   boolean NOT NULL,
    line       geography (MultiLineString, 4326) NOT NULL,
    PRIMARY KEY (feed, route_id)
);
COMMENT ON TABLE transit_route IS
    'The lines of routes someone can board near a Seattle address. A route '
    'whose schedule file gives no line is left out.';
COMMENT ON COLUMN transit_route.frequent IS
    'Whether any stop near a Seattle address has frequent service on the '
    'route. A given address may be near only its less frequent stops.';
COMMENT ON COLUMN transit_route.line IS
    'Every path its typical-day trips take, with fewer points than published. '
    'Parts shared by several paths are stored once.';
