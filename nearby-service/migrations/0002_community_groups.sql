CREATE TABLE IF NOT EXISTS community_groups (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK(status IN ('published', 'stale', 'archived')),
  source_locale TEXT NOT NULL,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  translations_json TEXT NOT NULL DEFAULT '{}',
  platform TEXT NOT NULL,
  group_code TEXT NOT NULL DEFAULT '',
  invite_url TEXT NOT NULL DEFAULT '',
  join_mode TEXT NOT NULL,
  join_prompt TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL,
  location_precision TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  subdivision_code TEXT NOT NULL DEFAULT '',
  subdivision TEXT NOT NULL DEFAULT '',
  city_id TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  related_entities_json TEXT NOT NULL DEFAULT '[]',
  size_tier TEXT,
  stale_reports_count INTEGER NOT NULL DEFAULT 0,
  verified_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS community_groups_location ON community_groups(status, country, subdivision_code, city_id);
CREATE UNIQUE INDEX IF NOT EXISTS community_groups_credentials
  ON community_groups(platform, COALESCE(group_code, ''), COALESCE(invite_url, '')) WHERE status <> 'archived';

CREATE UNIQUE INDEX IF NOT EXISTS community_groups_platform_code
  ON community_groups(platform, group_code) WHERE status <> 'archived' AND group_code <> '';
CREATE TABLE IF NOT EXISTS community_group_write_limits (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS community_group_write_limits_window ON community_group_write_limits(window_start);

CREATE TABLE IF NOT EXISTS community_group_revisions (
  id TEXT PRIMARY KEY,
  group_id TEXT REFERENCES community_groups(id),
  author_user_id TEXT NOT NULL,
  submission_kind TEXT NOT NULL CHECK(submission_kind IN ('create', 'update', 'archive')),
  payload_json TEXT NOT NULL,
  review_contact TEXT NOT NULL DEFAULT '',
  ownership_proof TEXT NOT NULL DEFAULT '',
  consent_confirmed INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK(status IN ('draft', 'submitted', 'changes', 'approved', 'rejected', 'withdrawn')),
  base_group_updated_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  submitted_at INTEGER,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS community_group_revisions_owner ON community_group_revisions(author_user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS community_group_revisions_queue ON community_group_revisions(status, submitted_at);

CREATE TABLE IF NOT EXISTS community_group_review_versions (
  revision_id TEXT NOT NULL REFERENCES community_group_revisions(id),
  version INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (revision_id, version)
);
CREATE TABLE IF NOT EXISTS community_group_review_events (
  revision_id TEXT NOT NULL REFERENCES community_group_revisions(id),
  version INTEGER NOT NULL,
  note TEXT NOT NULL,
  PRIMARY KEY (revision_id, version)
);
CREATE TABLE IF NOT EXISTS community_group_review_messages (
  revision_id TEXT NOT NULL REFERENCES community_group_revisions(id),
  operation_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (revision_id, operation_id)
);

CREATE TABLE IF NOT EXISTS community_group_reports (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES community_groups(id),
  client_hash TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('invalid_code', 'expired_link', 'full', 'inactive')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS community_group_reports_limit ON community_group_reports(client_hash, created_at);
CREATE INDEX IF NOT EXISTS community_group_reports_window ON community_group_reports(group_id, created_at, client_hash);

-- Initial public community group. Preserve records edited or archived through review.
INSERT INTO community_groups (
  id, status, source_locale, name, summary, translations_json, platform, group_code, invite_url,
  join_mode, join_prompt, scope, location_precision, country, subdivision_code, subdivision,
  city_id, city, avatar_url, tags_json, related_entities_json, size_tier, verified_at, updated_at
)
SELECT
  'kamitsubaki-wiki-qq-main', 'published', 'zh',
  '神椿观测站wiki交流群',
  '非官方 KAMITSUBAKI 中文粉丝社群。讨论花谱、V.W.P、明透、琶舞、少女革命计划、神椿市、音乐同位体及相关音乐与演出，欢迎新人入坑、日常交流、资料纠错和 Wiki 共建。',
  '{
  "zh-tw": {
    "name": "神椿觀測站wiki交流群",
    "summary": "非官方 KAMITSUBAKI 中文粉絲社群。討論花譜、V.W.P、明透、琶舞、少女革命計畫、神椿市、音樂同位體及相關音樂與演出，歡迎新人入坑、日常交流、資料糾錯和 Wiki 共建。"
  },
  "zh-hk": {
    "name": "神椿觀測站wiki交流群",
    "summary": "非官方 KAMITSUBAKI 中文粉絲社群。討論花譜、V.W.P、明透、琶舞、少女革命計劃、神椿市、音樂同位體及相關音樂與演出，歡迎新人入坑、日常交流、資料糾錯和 Wiki 共建。"
  },
  "ja": {
    "name": "神椿観測站 Wiki 交流グループ",
    "summary": "非公式の KAMITSUBAKI 中国語ファンコミュニティ。花譜、V.W.P、明透、琶舞、少女革命計画、神椿市、音楽的同位体などの音楽・ライブ交流や Wiki 共同編集を歓迎しています。"
  },
  "en": {
    "name": "Kamitsubaki Wiki Chinese Fan Group",
    "summary": "Unofficial KAMITSUBAKI Chinese fan community for KAF, V.W.P, ASU, PAM, Girls Revolution Project, Kamitsubaki City, Isotopes & Wiki edits."
  }
}',
  'qq', '1056086519', 'https://qm.qq.com/q/5xdXjKAUyQ',
  'approval', '', 'country', 'catalog', 'CN',
  '', '', '', '', 'https://p.qlogo.cn/gh/1056086519/1056086519/',
  '["general","live","isotopes","lore"]', '[]', 'm',
  unixepoch() * 1000, unixepoch() * 1000
WHERE NOT EXISTS (
  SELECT 1 FROM community_groups WHERE platform = 'qq' AND group_code = '1056086519' AND status <> 'archived'
)
ON CONFLICT(id) DO NOTHING;
