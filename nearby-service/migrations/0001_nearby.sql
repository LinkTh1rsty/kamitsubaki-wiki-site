-- Nearby sharing schema. Only blurred cells and derived cell centres are stored;
-- no raw browser coordinate column exists by design.
CREATE TABLE IF NOT EXISTS nearby_shares (
  user_id TEXT PRIMARY KEY,
  cell TEXT NOT NULL,
  prefix4 TEXT NOT NULL,
  prefix5 TEXT NOT NULL,
  prefix6 TEXT NOT NULL,
  center_lat REAL NOT NULL,
  center_lng REAL NOT NULL,
  accuracy_m INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('device', 'manual')),
  consent_version TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS nearby_shares_prefix4 ON nearby_shares (prefix4);
CREATE INDEX IF NOT EXISTS nearby_shares_prefix5 ON nearby_shares (prefix5);
CREATE INDEX IF NOT EXISTS nearby_shares_prefix6 ON nearby_shares (prefix6);
CREATE INDEX IF NOT EXISTS nearby_shares_updated ON nearby_shares (updated_at);

CREATE TABLE IF NOT EXISTS nearby_consents (
  user_id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  granted INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS nearby_presence (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS nearby_presence_user ON nearby_presence (user_id);
CREATE INDEX IF NOT EXISTS nearby_presence_seen ON nearby_presence (last_seen_at);

CREATE TABLE IF NOT EXISTS nearby_rate_limits (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
