import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { featuresFor, siteFeatures } from '../src/lib/siteFeatures.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readmePath = resolve(root, 'docs/nearby/README.md');
const locales = ['zh', 'zh-tw', 'zh-hk', 'ja', 'en'];

async function readRepositoryFile(relativePath) {
  return readFile(resolve(root, relativePath), 'utf8');
}

test('LABs exposes the nearby entry with locale-scoped hrefs', () => {
  const nearby = siteFeatures.find((item) => item.id === 'nearby');
  assert.ok(nearby, 'siteFeatures must include a nearby entry');
  assert.equal(nearby.group, 'labs');
  assert.equal(nearby.path, '/nearby/');
  assert.equal(nearby.beta, true);

  // 既有 labs 条目与顺序不能被新增入口破坏。
  assert.deepEqual(
    siteFeatures.filter((item) => item.group === 'labs').map((item) => item.id),
    ['game', 'chat', 'nearby'],
  );

  for (const locale of locales) {
    const item = featuresFor(locale, 'labs').find((feature) => feature.id === 'nearby');
    assert.equal(item.href, `/${locale}/nearby/`);
    assert.ok(item.title.trim().length > 0);
    assert.ok(item.summary.trim().length > 0);
  }

  const zh = featuresFor('zh', 'labs').find((item) => item.id === 'nearby');
  assert.equal(zh.title, '附近的用户');
  assert.match(zh.summary, /附近/);
  const en = featuresFor('en', 'labs').find((item) => item.id === 'nearby');
  assert.equal(en.title, 'Nearby users');
  const ja = featuresFor('ja', 'labs').find((item) => item.id === 'nearby');
  assert.equal(ja.title, '近くのユーザー');
  // 繁体由现有生成器转换，必须仍是中文且包含“附近”。
  for (const locale of ['zh-tw', 'zh-hk']) {
    const item = featuresFor(locale, 'labs').find((feature) => feature.id === 'nearby');
    assert.match(item.title, /^附近/);
  }
});

test('.env.example documents nearby variables without real secrets', async () => {
  const env = await readRepositoryFile('.env.example');
  const names = [
    'PUBLIC_NEARBY_API_BASE',
    'PUBLIC_TIANDITU_KEY',
    'PUBLIC_GOOGLE_MAPS_KEY',
    'NEARBY_ACCOUNT_API_BASE',
    'NEARBY_DEV_AUTH',
    'NEARBY_DB',
    'NEARBY_ALLOWED_ORIGIN',
  ];
  for (const name of names) assert.ok(env.includes(name), `.env.example must mention ${name}`);
  assert.match(env, /生产[^\n]*false|false[^\n]*生产/);

  // 疑似真实密钥：Google API key、天地图 tk、GitHub/Slack 风格 token、私钥。
  assert.doesNotMatch(env, /AIza[0-9A-Za-z_-]{20,}/, 'no Google API key may be committed');
  assert.doesNotMatch(env, /TIANDITU[^\r\n]*[0-9a-f]{32}/i, 'no Tianditu tk may be committed');
  assert.doesNotMatch(env, /\b(?:sk|ghp|gho|xox[baprs])_[A-Za-z0-9]{20,}/);
  assert.doesNotMatch(env, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/);
  // 浏览器可见的地图 key 在示例里只能是注释或空值，不能带真实令牌。
  assert.doesNotMatch(env, /^PUBLIC_TIANDITU_KEY=\S+/m);
  assert.doesNotMatch(env, /^PUBLIC_GOOGLE_MAPS_KEY=\S+/m);
});

test('nearby README exists and documents the required topics', async () => {
  const readme = await readFile(readmePath, 'utf8');
  const topics = [
    '功能范围',
    '地图服务选择',
    '自动回退与状态保留',
    '坐标基准与 100m 级模糊化',
    '隐私边界',
    '在线状态与人数口径',
    '页面行为',
    'D1 表结构与迁移',
    'Cloudflare Pages 环境变量与账号 API 边界',
    '地图 Key 申请与配置',
    '本地开发与演示数据',
    '验证清单',
    '未验证项与已知限制',
    'English summary',
  ];
  for (const topic of topics) assert.ok(readme.includes(topic), `README must have a section about ${topic}`);

  for (const phrase of [
    'geohash',
    '153',
    '108',
    '天地图',
    'Google',
    'MapKit',
    'NEARBY_DB',
    'npx wrangler d1 migrations apply',
    'NEARBY_DEV_AUTH',
    '30 秒',
    '90 秒',
    'raw_coordinates_rejected',
  ]) {
    assert.ok(readme.includes(phrase), `README must mention ${phrase}`);
  }

  // 明确写出“不实现 MapKit”，避免文档被误读为已支持。
  assert.match(readme, /不实现[^\n]*MapKit|MapKit[^\n]*不实现/);
  // 不得包含真实密钥样式的字符串。
  assert.doesNotMatch(readme, /AIza[0-9A-Za-z_-]{20,}/);
});

test('nearby README relative links resolve', async () => {
  const readme = await readFile(readmePath, 'utf8');
  const links = [...readme.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]);
  assert.ok(links.length > 0, 'README should link to related documentation');

  for (const raw of links) {
    let target = raw.trim().replace(/^<|>$/g, '').split(/\s+["']/)[0];
    if (!target || target.startsWith('#') || target.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    target = target.split('#')[0].split('?')[0];
    if (!target) continue;
    try {
      await access(resolve(dirname(readmePath), decodeURIComponent(target)));
    } catch {
      assert.fail(`broken relative link in docs/nearby/README.md: ${raw}`);
    }
  }
});

test('the feature maintenance chapter links to this README', async () => {
  const chapterPath = resolve(root, 'docs/manuals/develop/features/zh.md');
  const chapter = await readFile(chapterPath, 'utf8');
  const links = [...chapter.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]);
  const targets = links
    .filter((target) => !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('#') && !target.startsWith('/'))
    .map((target) => resolve(dirname(chapterPath), target.split('#')[0].split('?')[0]));
  assert.ok(targets.includes(readmePath), 'features/zh.md must link to docs/nearby/README.md');
});
