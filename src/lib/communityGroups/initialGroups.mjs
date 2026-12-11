import { validateCommunityGroup } from '../communityGroupsSchema.mjs';

export const INITIAL_COMMUNITY_GROUPS = [{
  id: 'kamitsubaki-wiki-qq-main',
  status: 'published',
  sourceLocale: 'zh',
  name: '神椿观测站wiki交流群',
  summary: '非官方 KAMITSUBAKI 中文粉丝社群。讨论花谱、V.W.P、明透、琶舞、少女革命计划、神椿市、音乐同位体及相关音乐与演出，欢迎新人入坑、日常交流、资料纠错和 Wiki 共建。',
  joinPrompt: '',
  platform: 'qq',
  groupCode: '1056086519',
  inviteUrl: 'https://qm.qq.com/q/5xdXjKAUyQ',
  joinMode: 'approval',
  scope: 'country',
  locationPrecision: 'catalog',
  country: 'CN',
  subdivisionCode: '',
  subdivision: '',
  cityId: '',
  city: '',
  avatarUrl: 'https://p.qlogo.cn/gh/1056086519/1056086519/',
  tags: ['general', 'live', 'isotopes', 'lore'],
  relatedEntities: [],
  sizeTier: 'm',
  translations: {
    'zh-tw': {
      name: '神椿觀測站wiki交流群',
      summary: '非官方 KAMITSUBAKI 中文粉絲社群。討論花譜、V.W.P、明透、琶舞、少女革命計畫、神椿市、音樂同位體及相關音樂與演出，歡迎新人入坑、日常交流、資料糾錯和 Wiki 共建。',
    },
    'zh-hk': {
      name: '神椿觀測站wiki交流群',
      summary: '非官方 KAMITSUBAKI 中文粉絲社群。討論花譜、V.W.P、明透、琶舞、少女革命計劃、神椿市、音樂同位體及相關音樂與演出，歡迎新人入坑、日常交流、資料糾錯和 Wiki 共建。',
    },
    ja: {
      name: '神椿観測站 Wiki 交流グループ',
      summary: '非公式の KAMITSUBAKI 中国語ファンコミュニティ。花譜、V.W.P、明透、琶舞、少女革命計画、神椿市、音楽的同位体などの音楽・ライブ交流や Wiki 共同編集を歓迎しています。',
    },
    en: {
      name: 'Kamitsubaki Wiki Chinese Fan Group',
      summary: 'Unofficial KAMITSUBAKI Chinese fan community for KAF, V.W.P, ASU, PAM, Girls Revolution Project, Kamitsubaki City, Isotopes & Wiki edits.',
    },
  },
}];

export async function seedInitialCommunityGroups(db) {
  for (const initial of INITIAL_COMMUNITY_GROUPS) {
    const group = validateCommunityGroup(initial);
    await db.run(`INSERT INTO community_groups (
      id, status, source_locale, name, summary, translations_json, platform, group_code, invite_url,
      join_mode, join_prompt, scope, location_precision, country, subdivision_code, subdivision,
      city_id, city, avatar_url, tags_json, related_entities_json, size_tier, verified_at, updated_at
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      unixepoch() * 1000, unixepoch() * 1000
    WHERE NOT EXISTS (
      SELECT 1 FROM community_groups WHERE platform = ? AND group_code = ? AND status <> 'archived'
    )
    ON CONFLICT(id) DO NOTHING`, [
      initial.id, initial.status, group.sourceLocale, group.name, group.summary, JSON.stringify(group.translations),
      group.platform, group.groupCode, group.inviteUrl, group.joinMode, group.joinPrompt, group.scope,
      group.locationPrecision, group.country, group.subdivisionCode, group.subdivision, group.cityId, group.city,
      group.avatarUrl, JSON.stringify(group.tags), JSON.stringify(group.relatedEntities), group.sizeTier,
      group.platform, group.groupCode,
    ]);
  }
}
