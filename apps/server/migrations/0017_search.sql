-- The searches for an opponent of an Anytime game, and the blocked players
-- (DESIGN.md sections 7 and 8).
CREATE TABLE searches (
  player_id TEXT NOT NULL REFERENCES players(id),
  mode TEXT NOT NULL,
  race INTEGER NOT NULL,
  asked_at INTEGER NOT NULL,        -- epoch milliseconds
  struck INTEGER NOT NULL,          -- 3 strikes or more when the search started
  game_id TEXT,                     -- set only inside the transaction that matches
  PRIMARY KEY (player_id, mode, race)
);
CREATE INDEX searches_waiting ON searches(mode, race, asked_at);

CREATE TABLE blocks (
  id TEXT NOT NULL UNIQUE,          -- names the block without the blocked player
  blocker_id TEXT NOT NULL REFERENCES players(id),
  blocked_id TEXT NOT NULL REFERENCES players(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX blocks_blocked ON blocks(blocked_id);

-- The stranger of the last game that a search made. No foreign key: the account
-- of that player clears it when it is deleted.
ALTER TABLE players ADD COLUMN last_stranger_id TEXT;
