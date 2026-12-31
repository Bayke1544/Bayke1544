CREATE TABLE IF NOT EXISTS club_reports (
 id TEXT PRIMARY KEY, reporter TEXT NOT NULL, reporter_label TEXT NOT NULL,
 target TEXT NOT NULL, target_label TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL,
 created INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', resolved INTEGER
);
CREATE INDEX IF NOT EXISTS club_reports_status ON club_reports(status, created);
CREATE INDEX IF NOT EXISTS club_reports_reporter ON club_reports(reporter,created);
CREATE TABLE IF NOT EXISTS club_announcements (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS club_announcements_created ON club_announcements(pinned,created);
