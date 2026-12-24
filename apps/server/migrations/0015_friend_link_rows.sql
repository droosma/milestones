-- Each friend link gets an id of its own (not the code, so it cannot open the
-- link), a name that only its owner sees, the time it was made and the number
-- of friends who joined through it. A new table, so that the id has a default.
CREATE TABLE friend_links_next (
  code_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  ends_at INTEGER NOT NULL,         -- epoch milliseconds
  id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  name TEXT,
  made_at INTEGER NOT NULL,         -- epoch milliseconds
  joins INTEGER NOT NULL DEFAULT 0
);
-- A link from before lasted 7 days from when it was made.
INSERT INTO friend_links_next (code_hash, player_id, ends_at, made_at)
SELECT code_hash, player_id, ends_at, ends_at - 604800000 FROM friend_links ORDER BY rowid;
DROP TABLE friend_links;
ALTER TABLE friend_links_next RENAME TO friend_links;
CREATE INDEX friend_links_player ON friend_links (player_id);
