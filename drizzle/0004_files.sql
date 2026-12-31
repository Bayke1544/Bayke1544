CREATE TABLE IF NOT EXISTS club_files (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL, sender TEXT NOT NULL, name TEXT NOT NULL,
 size INTEGER NOT NULL, readers TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL,
 ready INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS club_files_expires ON club_files(expires);
CREATE INDEX IF NOT EXISTS club_files_sender ON club_files(sender, created);
CREATE TABLE IF NOT EXISTS club_file_chunks (
 file_id TEXT NOT NULL, part INTEGER NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(file_id, part)
);
