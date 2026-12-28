import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  computeCompactDiff,
  listDocSnapshots,
  recordSnapshot,
  snapshotReasonLabel,
} from '../src/lib/draft-vault';
import {
  CloudConflictError,
  resolveEntryCloudDraftPath,
  syncEntryCloudDraft,
} from '../src/lib/cloud-sync';
import { filterSlashItems } from '../src/editor/slash-menu';
import { inferPlatformFromUrl } from '../src/components/brand-assets';
import { rubySugarAtCaret } from '../../../src/lib/editorRubyAssist.mjs';
import { entityCompleteness } from '../../../src/lib/entityCompleteness.mjs';

test('draft vault records time-machine snapshots, deduplicates identical edits, and computes compact diffs', async () => {
  const docKey = `test-doc-${crypto.randomUUID()}`;
  const v1 = '---\nschemaVersion: 2\nid: test\nlocale: zh\nentityType: project\nname: 测试\n---\n\n第一段文字。\n';
  const v2 = '---\nschemaVersion: 2\nid: test\nlocale: zh\nentityType: project\nname: 测试\n---\n\n第一段文字。\n\n第二段大幅新增内容。'.padEnd(280, '补');

  const s1 = await recordSnapshot({ docKey, title: '测试', source: v1, reason: 'manual', force: true });
  assert.ok(s1);
  // Concurrent / rapid duplicate triggers (e.g. React StrictMode double-invoke) deduplicate cleanly.
  const [dup1, dup2] = await Promise.all([
    recordSnapshot({ docKey, title: '测试', source: v1, reason: 'manual', force: true }),
    recordSnapshot({ docKey, title: '测试', source: v1, reason: 'auto' }),
  ]);
  assert.equal(dup1, null);
  assert.equal(dup2, null);

  // Major edit (>= 180 chars delta) automatically triggers snapshot even within 60s.
  const s2 = await recordSnapshot({ docKey, title: '测试', source: v2, reason: 'auto' });
  assert.ok(s2);
  assert.equal(s2.reason, 'major-edit');
  assert.equal(snapshotReasonLabel(s2.reason), '大幅改写快照');

  const list = await listDocSnapshots(docKey);
  assert.equal(list.length, 2);
  assert.equal(list[0].source, v2);
  assert.equal(list[1].source, v1);

  const diff = computeCompactDiff(v1, v2);
  assert.ok(diff.some((line) => line.type === 'added' && line.text.includes('第二段大幅新增内容')));
});

test('cloud sync resolves canonical entity paths and falls back to draft:<uuid> for ID-less new entries', () => {
  const uuid = crypto.randomUUID();
  assert.equal(
    resolveEntryCloudDraftPath({
      recordKey: uuid,
      recordPath: '',
      metadata: { schemaVersion: 2, entityType: 'project', locale: 'zh', name: '新企划' },
    }),
    `draft:${uuid}`,
  );
  assert.equal(
    resolveEntryCloudDraftPath({
      recordKey: uuid,
      recordPath: '',
      metadata: { schemaVersion: 2, entityType: 'project', locale: 'zh', id: 'new-proj', name: '新企划' },
    }),
    'src/content/projects/unlisted/new-proj/zh.md',
  );
  assert.equal(
    resolveEntryCloudDraftPath({
      recordKey: uuid,
      recordPath: '',
      metadata: { schemaVersion: 2, entityType: 'editorial-article', locale: 'zh', title: '文章' },
    }),
    null,
  );
});

test('cloud sync raises CloudConflictError on HTTP 409 and cleans up temporary draft:<uuid> upon canonical migration', async () => {
  const dom = new JSDOM('<!doctype html>', { url: 'https://kamitsubaki.wiki/zh/contribute/editor/' });
  const prevWindow = (globalThis as any).window;
  const prevFetch = globalThis.fetch;
  (globalThis as any).window = dom.window;
  dom.window.__WIKI_EDITOR_HOST__ = {
    locale: 'zh',
    contentLocale: 'zh',
    apiBase: 'https://api.kamitsubaki.wiki',
    mode: 'entry',
    transport: 'production',
    ownerId: 'alice',
    loginHref: '/auth/sign-in',
  };

  const calls: { url: string; method: string; body: any }[] = [];
  const tempPath = `draft:${crypto.randomUUID()}`;
  const canonicalPath = 'src/content/projects/unlisted/tobia/zh.md';

  try {
    // 1. Simulate HTTP 409 conflict
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input);
      if (init?.method === 'PUT') {
        return Response.json({ error: '草稿已在其他页面更新' }, { status: 409 });
      }
      return Response.json({
        path: canonicalPath,
        title: '远端版本',
        content: '---\nname: 远端\n---\n\n远端正文',
        version: 4,
        updated: Date.now(),
      });
    }) as any;

    await assert.rejects(
      () =>
        syncEntryCloudDraft({
          path: canonicalPath,
          content: '---\nname: 本地\n---\n\n本地正文',
          expectedVersion: 3,
        }),
      (err: any) => err instanceof CloudConflictError && err.serverDraft?.version === 4,
    );

    // 2. Simulate successful migration from draft:<uuid> to canonical path
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method || 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (init?.method === 'PUT') return Response.json({ version: 1, updated: 1700000000000 });
      if (init?.method === 'DELETE') return Response.json({ deleted: true });
      return Response.json(null);
    }) as any;

    const receipt = await syncEntryCloudDraft({
      path: canonicalPath,
      content: '---\nname: Tobia\n---\n\n正文',
      expectedVersion: 2,
      previousCloudPath: tempPath,
      previousCloudVersion: 2,
    });
    assert.equal(receipt.path, canonicalPath);
    assert.equal(receipt.version, 1);
    assert.equal(receipt.migratedFrom, tempPath);
    // Wait a tick for async background DELETE cleanup.
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.body?.path === tempPath && c.body?.version === 2));
  } finally {
    globalThis.fetch = prevFetch;
    (globalThis as any).window = prevWindow;
    dom.window.close();
  }
});

test('slash menu filters items accurately across Chinese titles, descriptions, and search terms', () => {
  const items = [
    { id: 'h2', title: '标题 2', description: '章节标题', searchTerms: ['h2', 'heading'], icon: null, command: () => {} },
    { id: 'ruby', title: '注音', description: '振假名与罗马字', searchTerms: ['ruby', 'furigana'], icon: null, command: () => {} },
    { id: 'grid', title: '多图并排画廊', description: '2~4 列并排', searchTerms: ['gallery', 'grid'], icon: null, command: () => {} },
  ];
  assert.equal(filterSlashItems(items, '').length, 3);
  assert.deepEqual(filterSlashItems(items, 'furigana').map((i) => i.id), ['ruby']);
  assert.deepEqual(filterSlashItems(items, '画廊').map((i) => i.id), ['grid']);
  assert.deepEqual(filterSlashItems(items, 'nonexistent'), []);
});

test('platform icon inference, ruby typing sugar, and entity completeness rules match site contract', () => {
  assert.equal(inferPlatformFromUrl('https://www.youtube.com/watch?v=abc'), 'youtube');
  assert.equal(inferPlatformFromUrl('https://www.bilibili.com/video/BV1xx'), 'bilibili');
  assert.equal(inferPlatformFromUrl('https://open.spotify.com/track/123'), 'spotify');
  assert.equal(inferPlatformFromUrl('https://music.163.com/#/song?id=1'), 'netease');
  assert.equal(inferPlatformFromUrl('https://x.com/virtual_kaf'), 'x');
  assert.equal(inferPlatformFromUrl('https://kamitsubaki.jp/', 'official-site'), 'official-site');

  const ruby = rubySugarAtCaret('虚拟歌手[花譜]{かふ}');
  assert.deepEqual(ruby, { start: 4, end: 12, text: '花譜', kana: 'かふ' });
  assert.equal(rubySugarAtCaret('普通文本'), null);

  const incomplete = entityCompleteness({ entityType: 'virtual-avatar', summary: '简介' });
  assert.ok(incomplete.score > 0 && incomplete.score < 100);
  assert.ok(incomplete.missing.some((m) => m.field === 'sources'));
  const complete = entityCompleteness({
    entityType: 'virtual-avatar',
    summary: '简介',
    sources: [{ title: '官网', url: 'https://kamitsubaki.jp' }],
    presentation: { image: '/images/kaf.webp' },
    roles: ['vocalist'],
    lifecycle: { startedAt: '2018-10-18' },
    officialLinks: [{ label: 'YouTube', url: 'https://youtube.com' }],
  });
  assert.equal(complete.score, 100);
  assert.equal(complete.tier, 'complete');
});
