-- Apartment rents and vacancy, which the city gives for each census tract and
-- year. Every refresh replaces everything in these tables.

CREATE TABLE census_tract (
    geoid   text PRIMARY KEY,
    name    text NOT NULL,
    outline geometry (MultiPolygon, 4326) NOT NULL
);
CREATE INDEX ON census_tract USING gist (outline);
COMMENT ON TABLE census_tract IS
    'Areas the U.S. Census Bureau draws to hold about 4,000 people each.';

CREATE TABLE apartment_rent (
    geoid                text NOT NULL REFERENCES census_tract (geoid)
                         ON DELETE CASCADE,
    year                 integer NOT NULL,
    rent                 integer NOT NULL CHECK (rent > 0),
    rent_per_square_foot double precision NOT NULL
                         CHECK (rent_per_square_foot > 0),
    vacancy              double precision NOT NULL
                         CHECK (vacancy BETWEEN 0 AND 1),
    apartments           integer NOT NULL CHECK (apartments > 0),
    buildings            integer NOT NULL CHECK (buildings > 0),
    PRIMARY KEY (geoid, year)
);
COMMENT ON TABLE apartment_rent IS
    'Apartments in buildings of 5 or more. No row means the city gives no '
    'figures for that tract and year, which it writes as zeros.';
COMMENT ON COLUMN apartment_rent.rent IS
    'The tract''s monthly rent for one apartment, in dollars, not adjusted for inflation.';
COMMENT ON COLUMN apartment_rent.vacancy IS
    'The share of apartments that are empty, from 0 to 1.';
