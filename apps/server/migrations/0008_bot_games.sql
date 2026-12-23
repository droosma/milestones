-- Games against the bot. An open one lives longer without a move, and a finished
-- one stays out of the stats of games against people. The bot has no player row:
-- its seat in `game_players` has a NULL player.
ALTER TABLE open_games ADD COLUMN bot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE games ADD COLUMN bot INTEGER NOT NULL DEFAULT 0;
