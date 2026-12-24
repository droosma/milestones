-- Relaxed games between two friends. `relaxed` marks their open rows, invites
-- and finished games; a game against the bot has its `bot` mark. `turn` says
-- whether it is the turn of the player of the row, and `ends_at` until when:
-- the end of the turn, or of the invite before the deal. The room keeps both.
ALTER TABLE open_games ADD COLUMN relaxed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE open_games ADD COLUMN turn INTEGER;
ALTER TABLE open_games ADD COLUMN ends_at INTEGER;
ALTER TABLE game_invites ADD COLUMN relaxed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE games ADD COLUMN relaxed INTEGER NOT NULL DEFAULT 0;
