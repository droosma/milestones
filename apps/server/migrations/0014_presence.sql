-- Who is online (DESIGN.md section 7). No index: a sign of life writes one row.
ALTER TABLE players ADD COLUMN show_online INTEGER NOT NULL DEFAULT 1;
-- Epoch milliseconds of the last sign of life; NULL without one, and while the
-- player does not show friends when they are online.
ALTER TABLE players ADD COLUMN seen_at INTEGER;
