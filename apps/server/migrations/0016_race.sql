-- A race: the first through all milestones wins, without penalty points
-- (DESIGN.md section 4). 0 in the rows written before.
ALTER TABLE open_games ADD COLUMN race INTEGER NOT NULL DEFAULT 0;
ALTER TABLE games ADD COLUMN race INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_invites ADD COLUMN race INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rematch_invites ADD COLUMN race INTEGER NOT NULL DEFAULT 0;
