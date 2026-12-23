-- Tables shared by every dataset. Nothing here assumes a column of any
-- particular source.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE dataset (
    key         text PRIMARY KEY,
    name        text NOT NULL,
    publisher   text NOT NULL,
    source_url  text NOT NULL,
    attribution text
);
COMMENT ON TABLE dataset IS
    'One row per public dataset: the source shown next to every number.';
COMMENT ON COLUMN dataset.attribution IS
    'Credit line the publisher requires, if any.';

CREATE TABLE ingest_run (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dataset_key       text NOT NULL REFERENCES dataset (key),
    status            text NOT NULL DEFAULT 'running'
                      CHECK (status IN ('running', 'succeeded', 'failed')),
    started_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
    finished_at       timestamptz,
    source_updated_at timestamptz,
    covers_from       timestamptz,
    covers_to         timestamptz,
    records_saved     integer NOT NULL DEFAULT 0 CHECK (records_saved >= 0),
    error             text,
    CHECK ((status = 'running') = (finished_at IS NULL)),
    CHECK ((status = 'failed') = (error IS NOT NULL)),
    CHECK (covers_from <= covers_to),
    CHECK (status <> 'succeeded'
           OR (covers_from IS NOT NULL AND covers_to IS NOT NULL))
);
CREATE INDEX ON ingest_run (dataset_key, id DESC);
COMMENT ON TABLE ingest_run IS
    'One row per refresh attempt, including failures.';
COMMENT ON COLUMN ingest_run.source_updated_at IS
    'When the publisher says it last updated the data, if it says.';
COMMENT ON COLUMN ingest_run.covers_from IS
    'Start of the period for which stored data is complete after this run. '
    'A time window reaching outside covers_from..covers_to must not be '
    'reported as a full count.';

CREATE TABLE source_record (
    dataset_key       text NOT NULL REFERENCES dataset (key),
    source_id         text NOT NULL,
    occurred_at       timestamptz,
    location          geography (Point, 4326),
    attributes        jsonb NOT NULL DEFAULT '{}'
                      CHECK (jsonb_typeof(attributes) = 'object'),
    first_seen_run_id bigint NOT NULL REFERENCES ingest_run (id),
    last_seen_run_id  bigint NOT NULL REFERENCES ingest_run (id),
    PRIMARY KEY (dataset_key, source_id)
);
CREATE INDEX ON source_record (dataset_key, occurred_at);
CREATE INDEX ON source_record USING gist (location);
COMMENT ON TABLE source_record IS
    'One row per record in a source. The primary key is what stops a repeated '
    'refresh from creating duplicates.';
COMMENT ON COLUMN source_record.source_id IS
    'The publisher''s own identifier for the record.';
COMMENT ON COLUMN source_record.occurred_at IS
    'Date used for time windows. Null when the source gives none, so the gap '
    'can be counted and disclosed.';
COMMENT ON COLUMN source_record.location IS
    'Null when the source gives none, so the gap can be counted and disclosed.';
COMMENT ON COLUMN source_record.attributes IS
    'Other source fields, once confirmed in docs/data-sources.md. Never store '
    'names or other personal details here.';

CREATE VIEW dataset_status AS
SELECT
    d.key,
    d.name,
    d.publisher,
    d.source_url,
    d.attribution,
    good.finished_at AS last_updated,
    good.source_updated_at,
    good.covers_from,
    good.covers_to,
    latest.started_at AS last_attempt_at,
    latest.status AS last_attempt_status
FROM dataset AS d
LEFT JOIN LATERAL (
    SELECT * FROM ingest_run
    WHERE dataset_key = d.key AND status = 'succeeded'
    ORDER BY id DESC LIMIT 1
) AS good ON true
LEFT JOIN LATERAL (
    SELECT * FROM ingest_run
    WHERE dataset_key = d.key
    ORDER BY id DESC LIMIT 1
) AS latest ON true;
COMMENT ON VIEW dataset_status IS
    'Source, coverage and age of the data held for each dataset. last_updated '
    'comes from the last successful refresh, so a failure never makes old data '
    'look new.';
