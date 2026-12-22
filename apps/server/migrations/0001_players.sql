CREATE TABLE players (
  id TEXT PRIMARY KEY,              -- crypto.randomUUID()
  name TEXT NOT NULL,               -- 1 to 20 characters
  name_chosen INTEGER NOT NULL DEFAULT 0, -- 1 once the player confirmed the name
  created_at INTEGER NOT NULL       -- epoch milliseconds
);
CREATE TABLE identities (
  provider TEXT NOT NULL,           -- 'google' or 'dev'
  subject TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_player ON identities(player_id);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,      -- hex SHA-256 of the cookie value
  player_id TEXT NOT NULL REFERENCES players(id),
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);
CREATE INDEX sessions_player ON sessions(player_id);
