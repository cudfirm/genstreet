-- Signature features. Nothing here duplicates media: collections only point at content rows.
ALTER TABLE content ADD COLUMN category TEXT NOT NULL DEFAULT '';   -- '' or 'sounds' (Street Sounds)
CREATE INDEX IF NOT EXISTS idx_content_category ON content(category, status, publish_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_creator ON content(creator);

-- kind: mixtape (audio), radio (curated station), mic (one question, many answers), collection (any types)
CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('mixtape','radio','mic','collection')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  curator TEXT NOT NULL DEFAULT '',
  cover_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  publish_at INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collections_kind ON collections(kind, status, publish_at DESC);
CREATE TABLE IF NOT EXISTS collection_items (
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  content_id INTEGER NOT NULL REFERENCES content(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (collection_id, content_id)
);
CREATE INDEX IF NOT EXISTS idx_ci_content ON collection_items(content_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
