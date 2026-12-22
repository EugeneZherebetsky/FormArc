-- Training programs and body data (weight, measurements, walking), one row per item and account.
-- value_json is 'null' for a deleted item, so the deletion reaches the user's other devices.
-- (The worker also creates this table on first request.)
CREATE TABLE IF NOT EXISTS user_items (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, id)
);
