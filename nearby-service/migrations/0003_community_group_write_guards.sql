-- Apply to existing databases after reconciling any duplicate active platform codes.
CREATE UNIQUE INDEX IF NOT EXISTS community_groups_platform_code
  ON community_groups(platform, group_code) WHERE status <> 'archived' AND group_code <> '';
CREATE TABLE IF NOT EXISTS community_group_write_limits (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS community_group_write_limits_window ON community_group_write_limits(window_start);
