import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteAdapter, applySchema } from '../src/lib/nearby/db.mjs';
import { createCommunityGroupsHttpHandler } from '../src/lib/communityGroups/http.mjs';
import { addDays } from '../src/lib/activityCenterState.mjs';
import { groupSubdivisionCode } from '../src/lib/communityGroupsSchema.mjs';

const areas = {
  CN: [['CN-GD', '广东省', 'Guangdong'], ['CN-SH', '上海市', 'Shanghai'], ['CN-BJ', '北京市', 'Beijing']],
  JP: [['JP-13', '東京都', 'Tokyo'], ['JP-27', '大阪府', 'Osaka']],
  TW: [['TW-TPE', '臺北市', 'Taipei'], ['TW-KHH', '高雄市', 'Kaohsiung']],
  HK: [], MO: [], US: [['US-CA', 'California', 'California']],
};
const cities = [
  ['CN-GD', 'demo-guangzhou', '广州'], ['CN-GD', 'demo-shenzhen', '深圳'], ['CN-SH', 'demo-shanghai', '上海'],
  ['CN-BJ', 'demo-beijing', '北京'], ['JP-13', 'demo-tokyo', '東京'], ['JP-27', 'demo-osaka', '大阪'],
  ['TW-TPE', 'demo-taipei', '臺北'], ['US-CA', 'demo-la', 'Los Angeles'],
];
const groups = [
  ['demo-guangzhou', '广州观测者茶会', 'zh', 'qq', '518760001', '', 'CN-GD', 'demo-guangzhou', '广州'],
  ['demo-shenzhen', '深圳同位体创作组', 'zh', 'qq', '518760002', '', 'CN-GD', 'demo-shenzhen', '深圳'],
  ['demo-shanghai', '上海观测者交流', 'zh', 'kook', '', 'https://kook.top/demo-shanghai', 'CN-SH', 'demo-shanghai', '上海'],
  ['demo-beijing', '北京观测手记', 'zh', 'other', '', 'https://example.org/demo-beijing', 'CN-BJ', 'demo-beijing', '北京'],
  ['demo-tokyo', '東京観測者会', 'ja', 'discord', '', 'https://discord.gg/demo-tokyo', 'JP-13', 'demo-tokyo', '東京'],
  ['demo-osaka', '大阪ライブ交流', 'ja', 'line', '', 'https://line.me/ti/g2/demo-osaka', 'JP-27', 'demo-osaka', '大阪'],
  ['demo-hong-kong', '香港觀測集會', 'zh-hk', 'qq', '518760003', '', 'HK', '', ''],
  ['demo-macao', '澳門觀測集會', 'zh-hk', 'qq', '518760004', '', 'MO', '', ''],
  ['demo-taipei', '臺北觀測集會', 'zh-tw', 'telegram', '@demo_taipei', 'https://t.me/demo_taipei', 'TW-TPE', 'demo-taipei', '臺北'],
  ['demo-online', 'Observer Listening Club', 'en', 'discord', '', 'https://discord.gg/demo-online', '', '', ''],
];

export async function seedCommunityGroups(db) {
  const sql = await readFile(new URL('../src/lib/communityGroups/schema.sql', import.meta.url), 'utf8');
  await applySchema(db, sql);
  const now = Date.now();
  for (const [id, name, locale, platform, code, invite, area, cityId, city] of groups) {
    const country = area.slice(0, 2);
    const subdivisionCode = area.includes('-') ? area : '';
    const summary = locale === 'en' ? 'Sample discussion and listening group.' : locale === 'ja' ? '開発用サンプルの交流グループ。'
      : locale === 'zh-tw' ? '本機開發用的同好交流示例。' : '本地开发用的同好交流示例。';
    const subdivision = areas[country]?.find(([key]) => key === area)?.[1] || '';
    await db.run(`INSERT INTO community_groups (id, status, source_locale, name, summary, platform, group_code, invite_url,
      join_mode, scope, location_precision, country, subdivision_code, subdivision, city_id, city, tags_json, verified_at, updated_at)
      VALUES (?, 'published', ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, '["general","live"]', ?, ?)
      ON CONFLICT(id) DO NOTHING`, [id, locale, name, summary, platform, code, invite, cityId ? 'city' : country ? 'country' : 'online',
      country ? 'catalog' : 'online', country, subdivisionCode, subdivision, cityId, city, now, now]);
  }
}

export async function createDevCommunityGroupsHandler() {
  const db = createSqliteAdapter(new DatabaseSync(':memory:'));
  await seedCommunityGroups(db);
  return createCommunityGroupsHttpHandler({db});
}

export function devCommunityGroupActivities(path, params) {
  const country = params.get('country');
  const subdivisionCode = groupSubdivisionCode(country, params.get('subdivisionCode'));
  if (path === '/api/community-activities/locations') {
    const subdivisions = (areas[country] || []).map(([code, native, en]) => ({code: code.slice(3), name: native, native, translations: {en}}));
    const q = (params.get('q') || '').toLowerCase();
    return {countries: Object.keys(areas).map(code => ({code, name: code})), subdivisions, hasMore: false,
      cities: cities.filter(([area, id, name]) => area.startsWith(country + '-') && (!subdivisionCode || subdivisionCode === area)
        && (!q || name.toLowerCase().includes(q)) && (!params.has('cityId') || params.get('cityId') === id))
        .map(([area, id, name]) => ({id, name, subdivisionCode: area.slice(3), timeZone: country === 'JP' ? 'Asia/Tokyo' : country === 'TW' ? 'Asia/Taipei' : 'Asia/Shanghai'}))};
  }
  if (path === '/api/activity-center/metrics') return {};
  if (path !== '/api/activity-center') return null;
  const date = addDays(new Date().toISOString().slice(0, 10), 8);
  const mode = country === 'JP' ? 'hybrid' : 'offline';
  const places = country === 'HK' || country === 'MO'
    ? [[country, '', country === 'HK' ? 'Hong Kong' : 'Macao']] : areas[country] || [];
  const items = places.filter(([code]) => !subdivisionCode || code === subdivisionCode).slice(0, 2)
    .map(([code, name, en]) => ({
      id: 'demo-event-' + code, source: 'community', mode, sourceLocale: 'en', country,
      subdivisionCode: code.slice(3), subdivision: name, locationPrecision: 'catalog', status: 'scheduled',
      title: `Sample fan meetup · ${en}`, summary: 'Local development sample.',
      schedule: {kind: 'allDay', startDate: date, endDate: date, timeZone: 'Asia/Tokyo'},
    }));
  return {items};
}
