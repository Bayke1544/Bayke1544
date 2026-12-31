CREATE TABLE IF NOT EXISTS turkubox_tracks (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('link','upload')),
 title TEXT NOT NULL,
 search_key TEXT NOT NULL,
 url TEXT,
 content_type TEXT,
 bytes INTEGER NOT NULL DEFAULT 0,
 added_by TEXT NOT NULL,
 added_label TEXT NOT NULL,
 created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_turkubox_search ON turkubox_tracks(search_key,created);
CREATE INDEX IF NOT EXISTS idx_turkubox_owner ON turkubox_tracks(added_by);
CREATE UNIQUE INDEX IF NOT EXISTS idx_turkubox_url ON turkubox_tracks(url) WHERE url IS NOT NULL;
