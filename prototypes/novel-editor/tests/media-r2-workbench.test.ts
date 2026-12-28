import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import { previewAssetUrl } from '../src/lib/editor-host';
import { entitySourcePath } from '../../../src/lib/contentLayout.mjs';
import { createWikiExtensions } from '../src/editor/extensions';
import { exportWikiDocument, loadWikiDocument } from '../src/lib/wiki-document';
import { LocalReviewService, reviewSnapshot, type ReviewSnapshot } from '../src/lib/review-service';
import { reviewAttachments } from '../src/lib/review-attachments';
import { articleSnapshot } from '../src/lib/article-document';
import { LocalArticleService, type ArticleRevision } from '../src/lib/article-service';

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

function wrapDoc(body: string) {
  return `---\nschemaVersion: 2\nid: media-test\nlocale: zh\nentityType: editorial-article\ntitle: 媒体测试\narticleCategory: archival\nrelatedEntities: []\n---\n\n${body}`;
}

function createHeadlessEditor() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  (globalThis as any).window = dom.window;
  (globalThis as any).document = dom.window.document;
  const editor = new Editor({
    element: dom.window.document.getElementById('root')!,
    extensions: createWikiExtensions(undefined, false, false),
  });
  return {
    editor,
    cleanup() {
      editor.destroy();
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
    },
  };
}

test('previewAssetUrl routes /_private/entry-assets/ for author and admin hosts', () => {
  const prevWindow = globalThis.window;
  try {
    (globalThis as any).window = {
      __WIKI_EDITOR_HOST__: { locale: 'zh', apiBase: 'https://api.example', transport: 'production', admin: false },
    };
    assert.equal(
      previewAssetUrl(`/_private/entry-assets/${HASH_A}`),
      `https://api.example/api/editor/media/${HASH_A}/image`,
    );
    (globalThis as any).window.__WIKI_EDITOR_HOST__.admin = true;
    assert.equal(
      previewAssetUrl(`/_private/entry-assets/${HASH_A}`),
      `https://api.example/api/admin/v1/editor/entry-media/${HASH_A}`,
    );
  } finally {
    (globalThis as any).window = prevWindow;
  }
});

test('entry R2 staged media & public gallery reuse submit via mediaRefs without hitting legacy /api/editor/assets', async () => {
  const entryPath = entitySourcePath({ schemaVersion: 2, id: 'demo', locale: 'zh', entityType: 'project' });
  const writes: { path: string; method: string; body: any }[] = [];
  let draftVersion = 0;
  const request: typeof fetch = async (url, options = {}) => {
    const path = String(url).split('?')[0];
    const method = options.method || 'GET';
    if (path === '/api/editor/session') {
      return Response.json({ account: { id: 'alice', name: 'Alice' }, mode: 'local' });
    }
    if (method === 'GET') {
      if (path === '/api/editor/source') return Response.json({ path: entryPath, content: '原内容', sha: 'sha-1' });
      if (path === '/api/editor/draft') return Response.json(null);
      if (path === '/api/editor/submissions') return Response.json({ submissions: [], nextBefore: null, nextId: null });
    }
    const body = options.body ? JSON.parse(String(options.body)) : undefined;
    writes.push({ path, method, body });
    if (path === '/api/editor/draft') return Response.json({ version: ++draftVersion });
    if (path === '/api/editor/submissions') {
      return Response.json({
        ...body,
        id: body.operation,
        status: 'open',
        sync: 'pending',
        version: 1,
        revision: 1,
        pendingMediaCount: (body.mediaRefs || []).filter((r: any) => r.assetId && !r.src).length,
      });
    }
    throw new Error('Unexpected endpoint: ' + path);
  };

  const r2Url = `/_private/entry-assets/${HASH_A}`;
  const galleryUrl = `https://images.kamitsubaki.wiki/gallery/official/${HASH_B}.jpg`;
  const content = [
    '---',
    'schemaVersion: 2',
    'id: demo',
    'locale: zh',
    'entityType: project',
    'title: 测试企划',
    'status: active',
    'relations: []',
    'presentation: {}',
    '---',
    '',
    `![现场照片](${r2Url})`,
    '',
    `![官图复用](${galleryUrl})`,
    '',
  ].join('\n');

  const ledger = [
    {
      url: r2Url,
      alt: '现场照片',
      source: '本人摄影',
      staged: {
        purpose: 'entry' as const,
        storage: 'r2' as const,
        id: HASH_A,
        ownerId: 'alice',
        size: 123456,
        mime: 'image/jpeg',
        width: 1920,
        height: 1080,
        image: {
          assetId: HASH_A,
          alt: '现场照片',
          caption: '演出现场',
          author: 'Alice',
          sourceTitle: '本人拍摄',
          sourceUrl: '',
          rightsBasis: 'original',
          rightsEvidence: '',
          syncToGallery: false,
          width: 1920,
          height: 1080,
        },
      },
    },
    {
      url: galleryUrl,
      alt: '官图复用',
      source: 'https://kamitsubaki.jp',
      gallery: {
        galleryId: 'gal-item-1',
        src: galleryUrl,
        title: '官方主视觉',
        author: 'KAMITSUBAKI STUDIO',
        sourceTitle: '官方宣传图',
        sourceUrl: 'https://kamitsubaki.jp',
        rightsBasis: 'official',
      },
    },
  ];

  const snap = reviewSnapshot(entryPath, content, '原内容', ledger);
  assert.equal(snap.mediaRefs?.length, 2);
  assert.equal(snap.attachments?.length, 2);

  // Uploading placeholder must block snapshot before submission
  assert.throws(
    () => reviewSnapshot(entryPath, content + '\n![上传中](/_uploading/abc)\n', '原内容', ledger),
    /正在上传/,
  );

  const service = new LocalReviewService(request, new MemoryStorage());
  const state = await service.load(snap);

  // Server draft save succeeds with R2 entry mediaRefs
  const saved = await service.saveDraft(state);
  assert.equal(saved.version, 1);
  const draftCall = writes.find((w) => w.path === '/api/editor/draft');
  assert.equal(draftCall?.body.mediaRefs?.length, 2);

  // Submitting passes mediaRefs with empty assetIds and NEVER calls /api/editor/assets
  const submitted = await service.submit(state, '补充演出现场与官图', '');
  assert.equal(writes.some((w) => w.path === '/api/editor/assets'), false, 'must not upload new entry media to legacy /api/editor/assets');
  const subCall = writes.find((w) => w.path === '/api/editor/submissions')!;
  assert.deepEqual(subCall.body.assetIds, []);
  assert.equal(subCall.body.mediaRefs.length, 2);
  assert.equal(subCall.body.mediaRefs[0].assetId, HASH_A);
  assert.equal(subCall.body.mediaRefs[0].syncToGallery, false);
  assert.equal(subCall.body.mediaRefs[0].width, 1920);
  assert.equal(subCall.body.mediaRefs[1].galleryId, 'gal-item-1');
  assert.equal(submitted.pendingMediaCount, 1);
});

test('single image layout/credit metadata and multi-image image-grid round-trip losslessly in Tiptap', () => {
  const { editor, cleanup } = createHeadlessEditor();
  try {
    const richSource = wrapDoc([
      `![宽幅舞台照](/_private/entry-assets/${HASH_A})`,
      '',
      '<!-- wiki-editor:image {"size":"wide","credit":"© KAMITSUBAKI STUDIO","creditUrl":"https://kamitsubaki.jp","hasCaption":true} -->',
      '',
      '4th ONE-MAN LIVE 舞台全景',
      '',
      '{{image-grid::3::多视角剧照合集}}',
      '',
      `![视角一](/_private/entry-assets/${HASH_B})`,
      '',
      '<!-- wiki-editor:image-caption -->',
      '',
      '正面机位',
      '',
      `![视角二](/_private/entry-assets/${HASH_C})`,
      '',
      '{{/image-grid}}',
      '',
    ].join('\n'));

    const loaded = loadWikiDocument(editor, richSource);
    let imageNode: any = null;
    let gridNode: any = null;
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'image') imageNode = node.attrs;
      if (node.type.name === 'imageGrid') gridNode = node.attrs;
    });

    assert.ok(imageNode, 'single image node parsed');
    assert.equal(imageNode.size, 'wide');
    assert.equal(imageNode.credit, '© KAMITSUBAKI STUDIO');
    assert.equal(imageNode.creditUrl, 'https://kamitsubaki.jp/');
    assert.equal(imageNode.caption, '4th ONE-MAN LIVE 舞台全景');

    assert.ok(gridNode, 'imageGrid node parsed');
    assert.equal(gridNode.cols, 3);
    assert.equal(gridNode.caption, '多视角剧照合集');
    assert.equal(gridNode.items.length, 2);
    assert.equal(gridNode.items[0].caption, '正面机位');

    // Mutate grid columns & single image size and verify canonical Markdown serialization
    editor.commands.command(({ tr }) => {
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'image') {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, size: 'float-right', credit: '摄影：Alice' });
        }
        if (node.type.name === 'imageGrid') {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, cols: 2 });
        }
      });
      return true;
    });

    const exported = exportWikiDocument(editor, loaded.context, loaded.metadata);
    assert.match(exported, /<!-- wiki-editor:image \{"size":"float-right","credit":"摄影：Alice","creditUrl":"https:\/\/kamitsubaki\.jp\/","hasCaption":true\} -->/);
    assert.match(exported, /\{\{image-grid::2::多视角剧照合集\}\}/);
    assert.match(exported, /\{\{\/image-grid\}\}/);

    // reviewAttachments detects all R2 assets including those inside image-grid
    const detected = reviewAttachments(exported, [], []);
    assert.equal(detected.length, 3);
    assert.ok(detected.every((a) => a.staged?.storage === 'r2'));
  } finally {
    cleanup();
  }
});

test('article snapshot and service forward syncToGallery, dimensions and image-grid refs', async () => {
  const url = `/_private/article-assets/${HASH_A}`;
  const source = wrapDoc([
    '{{image-grid::2::合集}}',
    '',
    `![高清官图](${url})`,
    '',
    '{{/image-grid}}',
    '',
  ].join('\n'));
  const img = {
    assetId: HASH_A,
    alt: '高清官图',
    caption: '主视觉',
    author: 'KAMITSUBAKI STUDIO',
    sourceTitle: '官网发布',
    sourceUrl: 'https://kamitsubaki.jp',
    rightsBasis: 'official',
    rightsEvidence: '',
    syncToGallery: true,
    width: 2048,
    height: 1152,
  };
  const ledger = [
    {
      url,
      alt: img.alt,
      source: img.sourceUrl,
      staged: { purpose: 'article' as const, storage: 'r2' as const, id: HASH_A, ownerId: 'alice', size: 50000, mime: 'image/png', width: 2048, height: 1152, image: img },
    },
  ];
  const snap = articleSnapshot('doc-grid', source, ledger);
  assert.equal(snap.content.mediaRefs?.length, 1);
  assert.equal(snap.content.mediaRefs?.[0].syncToGallery, true);
  assert.equal(snap.content.mediaRefs?.[0].width, 2048);

  let savedBody: any = null;
  const revisions = new Map<string, ArticleRevision>();
  const request: typeof fetch = async (reqUrl, options = {}) => {
    const p = String(reqUrl);
    if (p === '/api/editor/session') return Response.json({ account: { id: 'alice', name: 'Alice' }, mode: 'local' });
    if (p === '/api/articles/mine') return Response.json({ revisions: [], nextOffset: null });
    if (p.startsWith('/api/articles/drafts')) {
      savedBody = JSON.parse(String(options.body));
      const rev: ArticleRevision = {
        id: 'rev-1',
        article_id: 'art-1',
        locale: 'zh',
        base_version: 0,
        content: savedBody.content,
        fingerprint: 'fp-1',
        draft_version: 1,
        status: 'draft',
        updated_at: '2026-12-24T00:00:00Z',
        author_id: 'alice',
        author_name: 'Alice',
      };
      revisions.set(rev.id, rev);
      return Response.json({ revisionId: rev.id, fingerprint: rev.fingerprint, draftVersion: 1, content: rev.content });
    }
    if (p.startsWith('/api/articles/revisions/')) {
      return Response.json({ revision: revisions.get('rev-1') });
    }
    throw new Error('Unexpected ' + p);
  };
  const service = new LocalArticleService(request, new MemoryStorage());
  const loaded = await service.load(snap);
  const receipt = await service.saveDraft(snap, loaded.account, { [url]: { ...img, syncToGallery: true } });
  assert.equal(savedBody.content.mediaRefs[0].syncToGallery, true);
  assert.equal(savedBody.content.mediaRefs[0].width, 2048);
  assert.equal(savedBody.content.mediaRefs[0].height, 1152);
  assert.equal(receipt.content.mediaRefs?.[0].syncToGallery, true);
});
