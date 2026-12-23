CREATE TABLE friendships (
  id TEXT PRIMARY KEY,              -- crypto.randomUUID()
  asker_id TEXT NOT NULL REFERENCES players(id),
  asked_id TEXT NOT NULL REFERENCES players(id),
  asked_at INTEGER NOT NULL,        -- epoch milliseconds
  state TEXT NOT NULL CHECK (state IN ('asked', 'friends', 'declined'))
);
-- One row per pair of players, whoever asked.
CREATE UNIQUE INDEX friendships_pair ON friendships(min(asker_id, asked_id), max(asker_id, asked_id));
CREATE INDEX friendships_asker ON friendships(asker_id);
CREATE INDEX friendships_asked ON friendships(asked_id);
