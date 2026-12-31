ALTER TABLE turkubox_tracks ADD COLUMN category TEXT NOT NULL DEFAULT 'mixed';
CREATE INDEX IF NOT EXISTS idx_turkubox_category ON turkubox_tracks(category,created);
CREATE TABLE IF NOT EXISTS personal_effects (
 principal TEXT NOT NULL,
 slot TEXT NOT NULL,
 label TEXT NOT NULL,
 file_key TEXT NOT NULL,
 content_type TEXT NOT NULL,
 bytes INTEGER NOT NULL,
 PRIMARY KEY(principal,slot)
);
