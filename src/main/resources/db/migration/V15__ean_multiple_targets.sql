-- E11-S5: one EAN code may now target several editions (and separately, several flavours).
-- SQLite cannot drop a primary key in place, so eans is rebuilt: the old PRIMARY KEY on code
-- becomes an internal surrogate id (TEXT PRIMARY KEY), and uniqueness moves to two partial
-- unique indexes:
--   * idx_eans_code_flavour  ON eans(code, flavour_id) WHERE flavour_id IS NOT NULL
--   * idx_eans_code_edition  ON eans(code, edition_id) WHERE edition_id IS NOT NULL
-- The WHERE clauses matter because SQLite treats NULLs as distinct in unique indexes: without
-- them a row with a NULL target column would never collide, and duplicates on the non-NULL side
-- could slip through. With the partial indexes, (code, flavour_id) and (code, edition_id) are
-- each unique while a code may still have one flavour target AND one edition target, or several
-- rows with the same code pointing at different editions/flavours. The XOR CHECK keeps exactly
-- one of the two target columns set per row, so the two indexes never overlap.
--
-- Every existing row is copied losslessly: all columns (code, flavour_id, edition_id, source,
-- created_by, created_at) are preserved verbatim; only a fresh random surrogate id is added.
-- The application never exposes or relies on eans.id: lookups go by code (idx_eans_code), and
-- the surrogate exists solely to give the rebuilt table a primary key.

CREATE TABLE eans_new (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL CHECK (
    (length(code) = 8 AND code GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]')
    OR (length(code) = 12 AND code GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]')
    OR (length(code) = 13 AND code GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]')
  ),
  flavour_id TEXT REFERENCES flavours(id),
  edition_id TEXT REFERENCES editions(id),
  source TEXT NOT NULL DEFAULT 'OURS' CHECK (source IN ('OURS', 'OPEN_FOOD_FACTS')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  CHECK ((flavour_id IS NULL) <> (edition_id IS NULL))
);

INSERT INTO eans_new (id, code, flavour_id, edition_id, source, created_by, created_at)
SELECT lower(hex(randomblob(16))), code, flavour_id, edition_id, source, created_by, created_at
FROM eans;

DROP TABLE eans;
ALTER TABLE eans_new RENAME TO eans;

CREATE INDEX idx_eans_code ON eans(code);
CREATE INDEX idx_eans_flavour_id ON eans(flavour_id);
CREATE INDEX idx_eans_edition_id ON eans(edition_id);
CREATE UNIQUE INDEX idx_eans_code_flavour ON eans(code, flavour_id) WHERE flavour_id IS NOT NULL;
CREATE UNIQUE INDEX idx_eans_code_edition ON eans(code, edition_id) WHERE edition_id IS NOT NULL;
