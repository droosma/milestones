-- Games of up to 6 players (DESIGN.md section 7). A group has one invite and
-- one rematch request for each player who is asked, so their rows are keyed by
-- the game and that player. The code before this migration works with both.
CREATE TABLE game_invites_new (
  game_id TEXT NOT NULL,            -- the waiting game, the id of its GameRoom
  asker_id TEXT NOT NULL REFERENCES players(id),
  asked_id TEXT NOT NULL REFERENCES players(id),
  mode TEXT NOT NULL,
  asked_at INTEGER NOT NULL,        -- epoch milliseconds
  relaxed INTEGER NOT NULL DEFAULT 0,
  race INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game_id, asked_id)
);
INSERT INTO game_invites_new
  SELECT game_id, asker_id, asked_id, mode, asked_at, relaxed, race FROM game_invites;
DROP TABLE game_invites;
ALTER TABLE game_invites_new RENAME TO game_invites;
-- One open invite per pair of players, whoever asked.
CREATE UNIQUE INDEX game_invites_pair ON game_invites(min(asker_id, asked_id), max(asker_id, asked_id));
CREATE INDEX game_invites_asked ON game_invites(asked_id);
CREATE INDEX game_invites_asker ON game_invites(asker_id);

CREATE TABLE rematch_invites_new (
  game_id TEXT NOT NULL,            -- the finished game, the id of its GameRoom
  asker_id TEXT NOT NULL REFERENCES players(id),
  asked_id TEXT NOT NULL REFERENCES players(id),
  mode TEXT NOT NULL,
  asked_at INTEGER NOT NULL,        -- epoch milliseconds
  race INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game_id, asked_id)
);
INSERT INTO rematch_invites_new
  SELECT game_id, asker_id, asked_id, mode, asked_at, race FROM rematch_invites;
DROP TABLE rematch_invites;
ALTER TABLE rematch_invites_new RENAME TO rematch_invites;
CREATE INDEX rematch_invites_asked ON rematch_invites(asked_id);
CREATE INDEX rematch_invites_asker ON rematch_invites(asker_id);

-- How many seats the game was dealt to. Stats count three and more apart.
ALTER TABLE games ADD COLUMN players INTEGER NOT NULL DEFAULT 2;
