-- One-time codes for Google sign-in in the iPhone app.
CREATE TABLE IF NOT EXISTS mobile_codes (
  code_hash TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  profile_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
