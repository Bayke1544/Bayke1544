CREATE TABLE IF NOT EXISTS player_game_results (
 room_id TEXT NOT NULL,
 hand_id TEXT NOT NULL,
 principal TEXT NOT NULL,
 label TEXT NOT NULL,
 game_type TEXT NOT NULL,
 points INTEGER NOT NULL,
 outcome TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(room_id, hand_id, principal)
);
CREATE INDEX IF NOT EXISTS idx_player_game_results_principal ON player_game_results(principal);
