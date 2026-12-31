-- General points are independent of game-specific table scores. Historical results do not retroactively debit accounts.
ALTER TABLE player_game_results ADD COLUMN gp_delta INTEGER NOT NULL DEFAULT 0;
