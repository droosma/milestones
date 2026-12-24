-- The devices that get notifications (Web Push).
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,        -- the address of the push service, one per device
  player_id TEXT NOT NULL REFERENCES players(id),
  p256dh TEXT NOT NULL,             -- public key of the browser, base64url
  auth TEXT NOT NULL,               -- authentication secret, base64url
  session TEXT,                     -- sessions.token_hash that turned it on, for sign out
  created_at INTEGER NOT NULL       -- epoch milliseconds
);
CREATE INDEX push_subscriptions_player ON push_subscriptions(player_id);
CREATE INDEX push_subscriptions_session ON push_subscriptions(session);
