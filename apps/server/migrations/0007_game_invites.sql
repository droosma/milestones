CREATE TABLE game_invites (
  game_id TEXT PRIMARY KEY,         -- the waiting game, the id of its GameRoom
  asker_id TEXT NOT NULL REFERENCES players(id),
  asked_id TEXT NOT NULL REFERENCES players(id),
  mode TEXT NOT NULL,
  asked_at INTEGER NOT NULL         -- epoch milliseconds
);
-- One open invite per pair of players, whoever asked.
CREATE UNIQUE INDEX game_invites_pair ON game_invites(min(asker_id, asked_id), max(asker_id, asked_id));
CREATE INDEX game_invites_asked ON game_invites(asked_id);
CREATE INDEX game_invites_asker ON game_invites(asker_id);
