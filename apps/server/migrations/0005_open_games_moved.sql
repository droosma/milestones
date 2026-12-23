-- The last move of an open game, set for a game that runs for long, so that its
-- row counts as long as the room lives. NULL counts from `opened_at`.
ALTER TABLE open_games ADD COLUMN moved_at INTEGER;
