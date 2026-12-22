CREATE TABLE games (
  id TEXT PRIMARY KEY,              -- the GameRoom id
  mode TEXT NOT NULL,
  started_at INTEGER NOT NULL,      -- epoch milliseconds
  ended_at INTEGER NOT NULL,
  starter INTEGER NOT NULL,         -- seat 0 or 1
  winner INTEGER NOT NULL,
  end_reason TEXT NOT NULL,
  hands INTEGER NOT NULL,
  seed TEXT NOT NULL,
  rematch_of TEXT,
  log BLOB NOT NULL                 -- gzip-compressed JSON of the event log
);
CREATE TABLE game_players (
  game_id TEXT NOT NULL REFERENCES games(id),
  seat INTEGER NOT NULL,
  player_id TEXT REFERENCES players(id), -- NULL: the account was deleted
  ended_at INTEGER NOT NULL,
  won INTEGER NOT NULL,
  summary TEXT NOT NULL,            -- JSON of SeatSummary
  PRIMARY KEY (game_id, seat)
);
CREATE INDEX game_players_player ON game_players(player_id, ended_at);
