-- The level of the bot of a game against it. NULL in a game against a person,
-- and in a bot game from before the levels, which was Normal.
ALTER TABLE open_games ADD COLUMN level TEXT;
ALTER TABLE games ADD COLUMN level TEXT;
