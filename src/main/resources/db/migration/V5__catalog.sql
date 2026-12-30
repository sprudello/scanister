CREATE TABLE brands (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'OURS' CHECK (source IN ('OURS', 'OPEN_FOOD_FACTS')),
  created_by TEXT NOT NULL REFERENCES users(id),
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_brands_normalized_name_active
  ON brands(normalized_name) WHERE deleted_at IS NULL;
CREATE INDEX idx_brands_created_by ON brands(created_by);

CREATE TABLE flavours (
  id TEXT PRIMARY KEY NOT NULL,
  brand_id TEXT NOT NULL REFERENCES brands(id),
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'OURS' CHECK (source IN ('OURS', 'OPEN_FOOD_FACTS')),
  created_by TEXT NOT NULL REFERENCES users(id),
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_flavours_brand_normalized_name_active
  ON flavours(brand_id, normalized_name) WHERE deleted_at IS NULL;
CREATE INDEX idx_flavours_brand_id ON flavours(brand_id);
CREATE INDEX idx_flavours_created_by ON flavours(created_by);

CREATE TABLE editions (
  id TEXT PRIMARY KEY NOT NULL,
  flavour_id TEXT NOT NULL REFERENCES flavours(id),
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  merged_into_id TEXT REFERENCES editions(id) CHECK (merged_into_id IS NULL OR merged_into_id <> id),
  source TEXT NOT NULL DEFAULT 'OURS' CHECK (source IN ('OURS', 'OPEN_FOOD_FACTS')),
  created_by TEXT NOT NULL REFERENCES users(id),
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_editions_flavour_normalized_name_active
  ON editions(flavour_id, normalized_name) WHERE deleted_at IS NULL;
CREATE INDEX idx_editions_flavour_id ON editions(flavour_id);
CREATE INDEX idx_editions_merged_into_id ON editions(merged_into_id);
CREATE INDEX idx_editions_created_by ON editions(created_by);

CREATE TABLE eans (
  code TEXT PRIMARY KEY NOT NULL CHECK (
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

CREATE INDEX idx_eans_flavour_id ON eans(flavour_id);
CREATE INDEX idx_eans_edition_id ON eans(edition_id);