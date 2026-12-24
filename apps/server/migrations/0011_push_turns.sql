-- Whether a device also gets the notifications of a turn (DESIGN.md section 7).
-- The code before this migration leaves the column out: such a device gets them.
ALTER TABLE push_subscriptions ADD COLUMN turns INTEGER NOT NULL DEFAULT 1;
