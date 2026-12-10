import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

async function readSiteFile(relPath) {
  return readFile(new URL(relPath, import.meta.url), 'utf8');
}

test('ObserverSidebar, HomeSiteNav toggle, and ObserverPageBriefCard are integrated without edge-tab clutter', async () => {
  const [layout, article, homeNav, sidebar, briefCard] = await Promise.all([
    readSiteFile('../src/layouts/BaseLayout.astro'),
    readSiteFile('../src/components/EntityArticle.astro'),
    readSiteFile('../src/components/HomeSiteNav.astro'),
    readSiteFile('../src/components/ObserverSidebar.astro'),
    readSiteFile('../src/components/ObserverPageBriefCard.astro'),
  ]);

  assert.match(layout, /import ObserverSidebar from '\.\.\/components\/ObserverSidebar\.astro'/);
  assert.match(layout, /<ObserverSidebar lang=\{lang\} \/>/);
  assert.match(article, /import ObserverPageBriefCard from '\.\/ObserverPageBriefCard\.astro'/);
  assert.match(article, /<ObserverPageBriefCard locale=\{locale\} \/>/);
  assert.match(homeNav, /data-obs-rail-open/);
  assert.match(sidebar, /data-obs-rail/);
  assert.doesNotMatch(sidebar, /obs-rail__tab/);
  assert.doesNotMatch(briefCard, /OBSERVER BRIEF/);
  assert.match(briefCard, /data-obs-brief-card/);
  assert.match(briefCard, /data-obs-brief-open-rail/);
});

test('ObserverSidebar uses open-source eventsource-parser, DOMPurify, floatingPanels mutex, and zero-occlusion layout rules', async () => {
  const [sidebarJs, rendererJs, css] = await Promise.all([
    readSiteFile('../src/scripts/observerSidebar.js'),
    readSiteFile('../src/lib/aiMarkdownRenderer.mjs'),
    readSiteFile('../src/styles/observerSidebar.css'),
  ]);

  assert.match(sidebarJs, /from 'eventsource-parser'/);
  assert.match(sidebarJs, /claimFloatingPanel\('observer'\)/);
  assert.match(sidebarJs, /onFloatingPanelChange/);
  assert.match(sidebarJs, /lockModalScroll/);
  assert.match(sidebarJs, /\/api\/ai\/v2\/observer\/agent/);
  assert.match(sidebarJs, /\/api\/ai\/v2\/observer\/page-brief/);
  assert.match(sidebarJs, /type === 'tool_call'/);
  assert.match(sidebarJs, /type === 'tool_result'/);
  assert.match(sidebarJs, /type === 'recommendations'/);
  assert.match(sidebarJs, /wiki:open-observer/);
  assert.match(rendererJs, /import\('dompurify'\)/);
  assert.match(rendererJs, /DOMPurify\.sanitize/);
  assert.match(css, /data-observer-rail-open='true'/);
  assert.match(css, /html\[data-observer-rail-open='true'\] \.home-chrome/);
  assert.match(css, /@media \(min-width: 1680px\)/);
  assert.match(css, /var\(--theme-accent-color\)/);
  assert.match(css, /var\(--theme-panel-solid\)/);
  assert.match(sidebarJs, /from '\.\.\/lib\/observerStream\.mjs'/);
  assert.match(css, /\.obs-stream-caret/);
  assert.match(css, /\.obs-rail__mode-thumb/);
  assert.match(css, /\.obs-stop-glyph/);
  assert.match(css, /\.obs-rail__grabber/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('stabilizeStreamingMarkdown balances incomplete markdown tails cleanly', async () => {
  const { stabilizeStreamingMarkdown } = await import('../src/lib/observerStream.mjs');

  assert.equal(stabilizeStreamingMarkdown('这是 **花譜'), '这是 **花譜**');
  assert.equal(stabilizeStreamingMarkdown('查看 `kaf_track'), '查看 `kaf_track`');
  assert.equal(stabilizeStreamingMarkdown('```ts\nconst a = 1;'), '```ts\nconst a = 1;\n```');
  assert.equal(stabilizeStreamingMarkdown('点击 [花譜](/zh/artists/'), '点击 花譜');
  assert.equal(stabilizeStreamingMarkdown('根据档案记录[S1'), '根据档案记录');
  assert.equal(
    stabilizeStreamingMarkdown('完整内容 **花譜** [档案](https://example.com) [S1]。'),
    '完整内容 **花譜** [档案](https://example.com) [S1]。',
  );
});

test('createSmoothStreamBuffer paces chunks smoothly, honors abort, and respects reducedMotion', async () => {
  const { createSmoothStreamBuffer } = await import('../src/lib/observerStream.mjs');

  let frameQueue = [];
  let nextId = 1;
  let now = 0;
  const frames = [];
  let idleResult = null;

  const buffer = createSmoothStreamBuffer({
    raf(cb) {
      const id = nextId++;
      frameQueue.push({ id, cb });
      return id;
    },
    cancelRaf(id) {
      frameQueue = frameQueue.filter((item) => item.id !== id);
    },
    nowFn: () => now,
    onRender(text, meta) {
      frames.push({ text, streaming: meta.streaming });
    },
    onIdle(finalText) {
      idleResult = finalText;
    },
  });

  buffer.push('神椿观测助手流畅流式输出测试，包含Emoji🎵与多字文本');
  assert.equal(frames.length, 0);

  now = 16;
  frameQueue.shift().cb(now);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].streaming, true);
  assert.equal(frames[0].text.length < buffer.getTargetText().length, true);

  buffer.markUpstreamDone();
  let guard = 0;
  while (frameQueue.length > 0 && guard < 120) {
    now += 16;
    const job = frameQueue.shift();
    job.cb(now);
    guard += 1;
  }

  assert.equal(idleResult, '神椿观测助手流畅流式输出测试，包含Emoji🎵与多字文本');
  assert.equal(frames[frames.length - 1].streaming, false);
  assert.equal(frames[frames.length - 1].text, idleResult);

  // Abort preserves currently visible prefix
  let abortFrames = 0;
  const abortQueue = [];
  const abortBuf = createSmoothStreamBuffer({
    raf(cb) {
      const id = nextId++;
      abortQueue.push({ id, cb });
      return id;
    },
    cancelRaf(id) {
      const idx = abortQueue.findIndex((x) => x.id === id);
      if (idx !== -1) abortQueue.splice(idx, 1);
    },
    onRender() {
      abortFrames += 1;
    },
  });
  abortBuf.push('这是一段很长很长的流式文本测试用于验证停止截断行为');
  abortQueue.shift().cb(16);
  const frozen = abortBuf.abort();
  assert.equal(abortFrames, 1);
  assert.equal(frozen.length > 0 && frozen.length < abortBuf.getTargetText().length, true);
  assert.equal(abortBuf.isActive(), false);

  // reducedMotion renders immediately
  let reducedText = '';
  let reducedIdle = '';
  const reducedBuf = createSmoothStreamBuffer({
    reducedMotion: true,
    onRender(t) {
      reducedText = t;
    },
    onIdle(t) {
      reducedIdle = t;
    },
  });
  reducedBuf.push('无动画直出');
  assert.equal(reducedText, '无动画直出');
  reducedBuf.markUpstreamDone();
  assert.equal(reducedIdle, '无动画直出');
});

test('Full-screen Observer Research Studio route, 3-column CSS, and handoff links are integrated cleanly', async () => {
  const [studioPage, studioJs, studioCss, sidebarAstro, sidebarJs, siteFeatures, homeBar] = await Promise.all([
    readSiteFile('../src/pages/[locale]/observer/index.astro'),
    readSiteFile('../src/scripts/observerStudio.js'),
    readSiteFile('../src/styles/observerStudio.css'),
    readSiteFile('../src/components/ObserverSidebar.astro'),
    readSiteFile('../src/scripts/observerSidebar.js'),
    readSiteFile('../src/lib/siteFeatures.mjs'),
    readSiteFile('../src/components/HomeCommandBar.astro'),
  ]);

  assert.match(studioPage, /getStaticPaths/);
  assert.match(studioPage, /supportedLocales/);
  assert.match(studioPage, /data-obs-studio/);
  assert.match(studioPage, /data-studio-evidence-body/);
  assert.match(studioJs, /from '\.\.\/lib\/observerStream\.mjs'/);
  assert.match(studioJs, /from '\.\.\/lib\/aiMarkdownRenderer\.mjs'/);
  assert.match(studioJs, /\/api\/ai\/v2\/observer\/agent/);
  assert.match(studioJs, /\/api\/ai\/v2\/observer\/threads/);
  assert.match(studioCss, /body:has\(\.obs-studio\)/);
  assert.match(studioCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(sidebarAstro, /data-obs-rail-fullscreen/);
  assert.match(sidebarJs, /data-obs-rail-fullscreen/);
  assert.match(siteFeatures, /id:'observer'/);
  assert.match(homeBar, /home-command-bar__chip--studio/);
});

test('Observer visuals helper formats localized entity kinds, cleans snippets, and integrates living avatars', async () => {
  const visuals = await import('../src/lib/observerVisuals.mjs');
  const {
    formatEntityKindLabel,
    cleanArchiveSnippet,
  } = visuals;

  assert.equal(formatEntityKindLabel('unit', 'zh'), '团体');
  assert.equal(formatEntityKindLabel('virtual-avatar', 'ja'), 'バーチャルアーティスト');
  assert.equal(formatEntityKindLabel('work-track', 'en'), 'Track');

  for (const kind of ['live-event', 'project']) {
    for (const locale of ['zh', 'ja', 'en']) {
      const label = formatEntityKindLabel(kind, locale);
      assert.equal(typeof label, 'string');
      assert.ok(label.length > 0);
      assert.notEqual(label, kind);
    }
  }

  assert.equal(cleanArchiveSnippet('概述 神椿工作室创立于2019年'), '神椿工作室创立于2019年');
  assert.equal(cleanArchiveSnippet('简介 花譜是一位虚拟歌手'), '花譜是一位虚拟歌手');
  assert.equal(cleanArchiveSnippet('概要 テスト説明'), 'テスト説明');
  assert.equal(cleanArchiveSnippet('Overview KAMITSUBAKI STUDIO'), 'KAMITSUBAKI STUDIO');

  const [visualsSrc, sidebarCss, studioCss, studioPage, studioJs, sidebarAstro, sidebarJs] = await Promise.all([
    readSiteFile('../src/lib/observerVisuals.mjs'),
    readSiteFile('../src/styles/observerSidebar.css'),
    readSiteFile('../src/styles/observerStudio.css'),
    readSiteFile('../src/pages/[locale]/observer/index.astro'),
    readSiteFile('../src/scripts/observerStudio.js'),
    readSiteFile('../src/components/ObserverSidebar.astro'),
    readSiteFile('../src/scripts/observerSidebar.js'),
  ]);

  assert.match(visualsSrc, /createAgentAvatar/);
  assert.match(visualsSrc, /setAgentAvatarState/);
  assert.match(visualsSrc, /createUserAvatar/);
  assert.match(sidebarCss, /\.obs-avatar--agent/);
  assert.match(sidebarCss, /\.obs-avatar__orbit/);
  assert.match(sidebarCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(studioCss, /\.obs-studio__evidence-thumb/);
  assert.match(studioCss, /\.obs-studio__btn-text--evidence/);
  assert.match(studioCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(studioPage, /data-studio-hero-avatar/);
  assert.match(studioPage, /data-studio-user-avatar/);
  assert.match(studioPage, /data-studio-context-row/);
  assert.match(studioJs, /from '\.\.\/lib\/observerVisuals\.mjs'/);
  assert.match(sidebarAstro, /data-obs-rail-avatar/);
  assert.match(sidebarJs, /from '\.\.\/lib\/observerVisuals\.mjs'/);
});

test('Observer session continuity, view-transition helpers, and archive intel UI work cleanly', async () => {
  const [sessionMod, intelMod] = await Promise.all([
    import('../src/lib/observerSession.mjs'),
    import('../src/lib/observerIntelUi.mjs'),
  ]);

  const makeMockStorage = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    };
  };

  const store = makeMockStorage();
  const rootEl = { dataset: {} };

  // Draft-only session persists cleanly when turns are empty
  assert.equal(
    sessionMod.writeObserverSession(
      {
        locale: 'zh',
        turns: [],
        history: [],
        draft: '理芽什么时候出道？',
        retrievalMode: 'forced',
        returnUrl: '/zh/database/artists/solo/kaf/?section=bio',
        updatedAt: 1000,
      },
      store,
    ),
    true,
  );
  const restoredDraft = sessionMod.readObserverSession('zh', store, 2000);
  assert.equal(restoredDraft?.draft, '理芽什么时候出道？');
  assert.equal(restoredDraft?.retrievalMode, 'forced');
  assert.equal(
    sessionMod.resolveReturnTarget(restoredDraft, 'zh', 'https://kamitsubaki.wiki'),
    '/zh/database/artists/solo/kaf/?section=bio',
  );
  // Prevent self-loop / external origin hijacking in resolveReturnTarget
  assert.equal(
    sessionMod.resolveReturnTarget({ returnUrl: 'https://evil.example/phish' }, 'zh', 'https://kamitsubaki.wiki'),
    '/zh/',
  );
  assert.equal(
    sessionMod.resolveReturnTarget({ returnUrl: '/zh/observer/?thread=123' }, 'zh', 'https://kamitsubaki.wiki'),
    '/zh/',
  );
  // Expired session clears automatically
  assert.equal(
    sessionMod.readObserverSession('zh', store, 1000 + sessionMod.OBSERVER_SESSION_TTL_MS + 10),
    null,
  );

  // View transition marker & one-time consume
  assert.equal(sessionMod.markObserverTransition('rail-to-studio', {}, { storage: store, rootEl }), true);
  assert.equal(rootEl.dataset.observerTransition, 'rail-to-studio');
  const consumed = sessionMod.consumeObserverTransition(2500, store, Date.now());
  assert.equal(consumed?.kind, 'rail-to-studio');
  assert.equal(sessionMod.consumeObserverTransition(2500, store, Date.now()), null);

  // Archive grounding & path builders (deduplicates raw key vs localized label)
  const grounding = intelMod.computeArchiveGrounding(
    [
      { id: 'S1', title: '花譜', url: '/zh/database/artists/solo/kaf/', kind: 'virtual-avatar', sourceType: 'wiki' },
      { id: 'S2', title: '組曲', url: '/zh/database/music/kumikyoku/', kind: 'work-release', sourceType: 'wiki' },
      { id: 'S3', title: '花と心臓', url: '/zh/database/music/hana/', kind: '专辑 / 发行', sourceType: 'wiki' },
      { id: 'S4', title: 'Official Web', url: 'https://kamitsubaki.jp/', sourceType: 'web' },
    ],
    'zh',
  );
  assert.equal(grounding.total, 4);
  assert.equal(grounding.internalCount, 3);
  assert.equal(grounding.externalCount, 1);
  assert.equal(grounding.kinds.length, 3);
  assert.equal(grounding.kinds.find((k) => k.label === '专辑 / 发行')?.count, 2);

  // Chronicle mode sorts ascending when >= 3 dated internal entries exist
  const chroniclePath = intelMod.buildObservationPath(
    [
      { id: 'S1', title: '不可解参(狂)', url: '/zh/database/events/f3/', kind: 'live-event', year: '2023' },
      { id: 'S2', title: '不可解', url: '/zh/database/events/f1/', kind: 'live-event', year: '2019' },
      { id: 'S3', title: '不可解弐', url: '/zh/database/events/f2/', kind: 'live-event', year: '2021' },
    ],
    [],
    'zh',
  );
  assert.equal(chroniclePath?.mode, 'chronicle');
  assert.deepEqual(chroniclePath?.nodes.map((n) => n.badge), ['2019', '2021', '2023']);

  // Guide mode orders structural entry/unit/artist/track hierarchically
  const guidePath = intelMod.buildObservationPath(
    [
      { id: 'S1', title: '花譜', url: '/zh/database/artists/solo/kaf/', kind: 'virtual-avatar' },
      { id: 'S2', title: '神椿百科', url: '/zh/database/', kind: 'entry' },
      { id: 'S3', title: 'V.W.P', url: '/zh/database/artists/groups/vwp/', kind: 'unit' },
    ],
    [],
    'zh',
  );
  assert.equal(guidePath?.mode, 'guide');
  assert.deepEqual(guidePath?.nodes.map((n) => n.title), ['神椿百科', 'V.W.P', '花譜']);

  // < 3 valid internal entries returns null cleanly
  assert.equal(
    intelMod.buildObservationPath([{ id: 'S1', title: '花譜', url: '/zh/database/artists/solo/kaf/' }], [], 'zh'),
    null,
  );

  // Integration wiring verification
  const [baseLayout, navMotionCss, homeBar, homeBarJs, homeBarCss, studioPage, studioJs, sidebarJs] = await Promise.all([
    readSiteFile('../src/layouts/BaseLayout.astro'),
    readSiteFile('../src/styles/navigationMotion.css'),
    readSiteFile('../src/components/HomeCommandBar.astro'),
    readSiteFile('../src/scripts/homeCommandBar.js'),
    readSiteFile('../src/styles/homeCommandBar.css'),
    readSiteFile('../src/pages/[locale]/observer/index.astro'),
    readSiteFile('../src/scripts/observerStudio.js'),
    readSiteFile('../src/scripts/observerSidebar.js'),
  ]);

  assert.match(baseLayout, /kamitsubaki:observer-transition:v1/);
  assert.match(navMotionCss, /view-transition-name:\s*observer-canvas/);
  assert.match(navMotionCss, /observer-warp-arrive/);
  assert.match(homeBar, /data-command-studio-link/);
  assert.match(homeBar, /home-command-bar__orbit-svg/);
  assert.match(homeBarJs, /markObserverTransition/);
  assert.match(homeBarCss, /obsBarBeamSweep/);
  assert.match(studioPage, /data-studio-dock-sidebar/);
  assert.match(studioPage, /data-studio-telemetry/);
  assert.match(studioJs, /from '\.\.\/lib\/observerSession\.mjs'/);
  assert.match(studioJs, /from '\.\.\/lib\/observerIntelUi\.mjs'/);
  assert.match(sidebarJs, /from '\.\.\/lib\/observerSession\.mjs'/);
  assert.match(sidebarJs, /from '\.\.\/lib\/observerIntelUi\.mjs'/);
});

test('Auto-open atomic signal, telemetry tool metadata, inquiry term highlights, and gallery wiring are intact', async () => {
  const [sessionMod, intelMod, sidebarJs, studioJs, briefJs, homeBarAstro] = await Promise.all([
    import('../src/lib/observerSession.mjs'),
    import('../src/lib/observerIntelUi.mjs'),
    readSiteFile('../src/scripts/observerSidebar.js'),
    readSiteFile('../src/scripts/observerStudio.js'),
    readSiteFile('../src/scripts/observerPageBriefCard.js'),
    readSiteFile('../src/components/HomeCommandBar.astro'),
  ]);

  // Atomic auto-open signal is consumed once
  const memMap = new Map();
  const mockStorage = {
    getItem: (k) => (memMap.has(k) ? memMap.get(k) : null),
    setItem: (k, v) => {
      memMap.set(k, String(v));
    },
    removeItem: (k) => {
      memMap.delete(k);
    },
  };
  assert.equal(sessionMod.consumeObserverAutoOpen(10_000, mockStorage), false);
  sessionMod.markObserverAutoOpen(mockStorage);
  assert.equal(sessionMod.consumeObserverAutoOpen(10_000, mockStorage), true);
  assert.equal(sessionMod.consumeObserverAutoOpen(10_000, mockStorage), false);

  // Tool metadata, query extraction, and inquiry highlight tokenization
  const galMeta = intelMod.resolveToolMeta('search_wiki_gallery', '视觉档案', 'zh');
  assert.equal(galMeta.icon, 'images');
  assert.equal(galMeta.code, 'GALLERY');
  assert.equal(galMeta.kind, 'gallery');

  const navMeta = intelMod.resolveToolMeta('navigate_wiki_site', '站内检索', 'zh');
  assert.equal(navMeta.icon, 'list-tree');
  assert.equal(navMeta.code, 'ROUTE');

  assert.equal(intelMod.extractToolQueryTerm({ query: '花譜 不可解', limit: 4 }), '花譜 不可解');
  assert.equal(intelMod.extractToolQueryTerm({ topic: '神椿市建設中。' }), '神椿市建設中。');
  assert.equal(intelMod.extractToolQueryTerm({}), '');

  const segments = intelMod.splitHighlightedInquirySegments('请梳理「花譜」与「V.W.P」的关系');
  assert.deepEqual(segments, [
    { text: '请梳理', highlight: false },
    { text: '「花譜」', highlight: true },
    { text: '与', highlight: false },
    { text: '「V.W.P」', highlight: true },
    { text: '的关系', highlight: false },
  ]);

  // Integration assertions across all UI surfaces
  assert.match(sidebarJs, /querySelector\('\[data-obs-studio\]'\)/);
  assert.match(sidebarJs, /consumeObserverAutoOpen/);
  assert.match(sidebarJs, /renderVisualGalleryStrip/);
  assert.match(studioJs, /markObserverAutoOpen/);
  assert.match(studioJs, /renderVisualGalleryStrip/);
  assert.match(briefJs, /obs-quick-chip__index/);
  assert.match(homeBarAstro, /home-command-bar__chip-index/);
});
