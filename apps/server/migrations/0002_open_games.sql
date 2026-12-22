CREATE TABLE open_games (
  game_id TEXT NOT NULL,            -- the id of the GameRoom
  player_id TEXT NOT NULL REFERENCES players(id),
  mode TEXT NOT NULL,
  opened_at INTEGER NOT NULL,       -- epoch milliseconds
  PRIMARY KEY (game_id, player_id)
);
CREATE INDEX open_games_player ON open_games(player_id);
