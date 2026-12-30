-- E11-S3: Standard edition type. Editions get a built-in type distinction: STANDARD (the
-- flavour's default first edition, name not typed by the user) vs SPECIAL (named editions such
-- as "Summer Edition"). Existing rows are converted from their free-text name: every edition
-- whose name is exactly "Standard" (any case, surrounding whitespace ignored) becomes STANDARD;
-- everything else stays SPECIAL. Legacy duplicates inside one flavour (more than one matching
-- row, including soft-deleted and merged ones) are preserved and reported, never auto-merged.

ALTER TABLE editions ADD COLUMN edition_type TEXT NOT NULL DEFAULT 'SPECIAL' CHECK (edition_type IN ('SPECIAL', 'STANDARD'));

CREATE INDEX idx_editions_flavour_type ON editions(flavour_id, edition_type);

-- Report table: one row per flavour that has more than one "Standard"-named edition before the
-- conversion. Keeps the facts an admin needs to resolve the duplicates by hand (no auto-merge).
CREATE TABLE edition_standard_migration_report (
  flavour_id TEXT NOT NULL PRIMARY KEY,
  brand_id TEXT,
  brand_name TEXT,
  flavour_name TEXT,
  edition_ids TEXT NOT NULL,
  edition_names TEXT NOT NULL,
  edition_count INTEGER NOT NULL,
  active_count INTEGER NOT NULL,
  reported_at TEXT NOT NULL
);

-- Snapshot the duplicate-standard flavours BEFORE converting (the report query still sees the
-- original names). Soft-deleted and merged rows are included on purpose: they must stay visible
-- so nothing is silently lost.
INSERT INTO edition_standard_migration_report (
    flavour_id, brand_id, brand_name, flavour_name, edition_ids, edition_names,
    edition_count, active_count, reported_at)
SELECT e.flavour_id,
       br.id,
       br.name,
       fl.name,
       group_concat(e.id),
       group_concat(e.name),
       COUNT(*),
       SUM(CASE WHEN e.deleted_at IS NULL THEN 1 ELSE 0 END),
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM editions e
JOIN flavours fl ON fl.id = e.flavour_id
JOIN brands br ON br.id = fl.brand_id
WHERE e.normalized_name = 'standard' OR lower(trim(e.name)) = 'standard'
GROUP BY e.flavour_id, br.id, br.name, fl.name
HAVING COUNT(*) > 1;

-- Convert every matching row (any case/whitespace, including soft-deleted and merged ones) to
-- STANDARD. Only edition_type changes: names, finds, photos, EANs, merges and bonuses are kept.
UPDATE editions
SET edition_type = 'STANDARD'
WHERE normalized_name = 'standard' OR lower(trim(name)) = 'standard';

-- Delta rows so clients receive the new editionType on their next sync pull (V8 schema). One row
-- per converted edition; strftime('now') is constant within one SQLite statement, so all rows of
-- this migration share a single changed_at.
INSERT INTO sync_changes (entity_type, entity_id, changed_at)
SELECT 'EDITION', e.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM editions e
WHERE e.edition_type = 'STANDARD';

-- No unique index on STANDARD: legacy duplicates must be preserved and reported (see the report
-- table above). The existing partial unique index idx_editions_flavour_normalized_name_active
-- stays as it is.
