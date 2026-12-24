-- The friend links, at most 5 per player, of which only the SHA-256 of the code
-- is kept, like a session token.
CREATE TABLE friend_links (
  code_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  ends_at INTEGER NOT NULL          -- epoch milliseconds
);
CREATE INDEX friend_links_player ON friend_links (player_id);
-- The wrong codes of a player in the current hour, so that guessing is limited.
CREATE TABLE friend_link_misses (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  misses INTEGER NOT NULL,
  since INTEGER NOT NULL            -- epoch milliseconds
);
