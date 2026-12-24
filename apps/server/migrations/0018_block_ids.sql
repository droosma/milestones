-- Each block gets an id of its own, which names it without the blocked player.
-- A new table, so that the id has a default: the server from before this
-- migration still adds blocks without one while a deploy runs.
CREATE TABLE blocks_next (
  id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  blocker_id TEXT NOT NULL REFERENCES players(id),
  blocked_id TEXT NOT NULL REFERENCES players(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
INSERT INTO blocks_next (blocker_id, blocked_id, created_at)
SELECT blocker_id, blocked_id, created_at FROM blocks;
DROP TABLE blocks;
ALTER TABLE blocks_next RENAME TO blocks;
CREATE INDEX blocks_blocked ON blocks(blocked_id);
