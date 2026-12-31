CREATE TABLE IF NOT EXISTS club_presence (principal TEXT PRIMARY KEY, label TEXT NOT NULL, seen INTEGER NOT NULL, location TEXT NOT NULL DEFAULT '', dnd INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS club_invites (id TEXT PRIMARY KEY, sender TEXT NOT NULL, recipient TEXT NOT NULL, label TEXT NOT NULL, kind TEXT NOT NULL, game TEXT, room_id TEXT, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS club_invites_recipient ON club_invites(recipient, updated);
CREATE INDEX IF NOT EXISTS club_invites_sender ON club_invites(sender, updated);
