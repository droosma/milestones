-- The bots of a group of people, which have no row of their own, as the list of
-- games names them; NULL without one. The code before this migration ignores it.
ALTER TABLE open_games ADD COLUMN bots TEXT;
