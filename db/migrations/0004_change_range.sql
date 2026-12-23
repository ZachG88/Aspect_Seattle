-- How far counts moved across Seattle, for judging whether one address is
-- unusual. Each refresh of a dataset replaces its rows.

CREATE TABLE change_range (
    dataset_key text NOT NULL REFERENCES dataset (key),
    days        integer NOT NULL CHECK (days > 0),
    low         double precision NOT NULL,
    middle      double precision NOT NULL,
    high        double precision NOT NULL,
    addresses   integer NOT NULL CHECK (addresses > 0),
    PRIMARY KEY (dataset_key, days),
    CHECK (low <= middle AND middle <= high)
);
COMMENT ON TABLE change_range IS
    'The change in a dataset''s count near a sample of Seattle addresses, from '
    'the average of the same dates in past years: -0.5 means half as many.';
COMMENT ON COLUMN change_range.low IS
    'One address in ten changed by this or less.';
COMMENT ON COLUMN change_range.high IS
    'One address in ten changed by this or more.';
COMMENT ON COLUMN change_range.addresses IS
    'Sampled addresses with a usual count large enough to compare.';
