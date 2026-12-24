-- The friend links: one per player, of which only the SHA-256 of the code is
-- kept, like a session token.
CREATE TABLE friend_links (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  code_hash TEXT NOT NULL UNIQUE,
  ends_at INTEGER NOT NULL          -- epoch milliseconds
);
-- The wrong codes of a player in the current hour, so that guessing is limited.
CREATE TABLE friend_link_misses (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  misses INTEGER NOT NULL,
  since INTEGER NOT NULL            -- epoch milliseconds
);
