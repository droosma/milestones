CREATE TABLE rematch_invites (
  game_id TEXT PRIMARY KEY,         -- the finished game, the id of its GameRoom
  asker_id TEXT NOT NULL REFERENCES players(id),
  asked_id TEXT NOT NULL REFERENCES players(id),
  mode TEXT NOT NULL,
  asked_at INTEGER NOT NULL         -- epoch milliseconds
);
CREATE INDEX rematch_invites_asked ON rematch_invites(asked_id);
CREATE INDEX rematch_invites_asker ON rematch_invites(asker_id);
