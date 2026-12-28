import test from 'node:test';
import assert from 'node:assert/strict';
import { foldCjkSearchText, foldCjkChar } from '../src/lib/cjkSearch.mjs';
import {
  buildIdentityIndexPayload,
  hydrateIdentityIndex,
  searchIdentityIndex,
} from '../src/lib/searchIdentity.mjs';
import { searchPagefind } from '../src/lib/pagefindSearch.mjs';
import { classifyWikiRouteKind } from '../src/lib/aiPageContext.mjs';

test('CJK folding keeps simplified Chinese intact while unifying traditional and Japanese shinjitai', () => {
  // Previously corrupted 64 chars under OpenCC jp->t->cn
  assert.equal(foldCjkSearchText('概述 研究 翻译 萌芽 赋予 欠缺'), '概述 研究 翻译 萌芽 赋予 欠缺');
  // Previously split 5 pairs (especially ヰ世界情緒)
  assert.equal(foldCjkSearchText('情绪'), foldCjkSearchText('情緒'));
  assert.equal(foldCjkSearchText('情绪'), foldCjkSearchText('情緖'));
  assert.equal(foldCjkSearchText('ヰ世界情绪'), foldCjkSearchText('ヰ世界情緒'));
  assert.equal(foldCjkSearchText('并'), foldCjkSearchText('並'));
  assert.equal(foldCjkSearchText('叙'), foldCjkSearchText('敘'));
  assert.equal(foldCjkSearchText('卫'), foldCjkSearchText('衛'));
  assert.equal(foldCjkSearchText('戏'), foldCjkSearchText('戯'));
  assert.equal(foldCjkSearchText('户'), foldCjkSearchText('戸'));
  // Japanese shinjitai & katakana
  assert.equal(foldCjkSearchText('観測 芸術 カミツバキ 花譜'), '观测 艺术 かみつばき 花谱');
  assert.equal(foldCjkChar('譜'), '谱');
  assert.equal(foldCjkChar('カ'), 'か');
});

test('dual-engine search never triggers engine.search(null) and nails V3 aliases, multi-token, typos, and zero-noise empty hits', async () => {
  const sampleEntries = [
    {
      id: 'entity:kaf',
      path: '/zh/database/artists/kaf/',
      title: '花譜',
      kind: 'virtual-avatar',
      subtitle: '2018',
      description: 'KAMITSUBAKI STUDIO 虚拟歌手',
      identityAliases: ['花譜', '花谱', 'KAF', 'かふ'],
      aliases: ['花譜', 'KAF', 'V.W.P'],
    },
    {
      id: 'entity:asu',
      path: '/zh/database/artists/asu/',
      title: '明透 / ASU',
      kind: 'virtual-avatar',
      subtitle: 'Albemuth',
      description: 'SINSEKAI RECORD 虚拟歌手',
      identityAliases: ['明透 / ASU', '明透', 'ASU'],
      aliases: ['明透', 'ASU', 'Albemuth'],
    },
    {
      id: 'entity:isekaijoucho',
      path: '/zh/database/artists/isekaijoucho/',
      title: 'ヰ世界情緒',
      kind: 'virtual-avatar',
      subtitle: 'V.W.P',
      description: '以透明歌声表现想象世界的虚拟歌手',
      identityAliases: ['ヰ世界情緒', 'ヰ世界情绪', '异世界情绪', 'ISEKAIJOUCHO'],
      aliases: ['ヰ世界情緒', '异世界情绪', 'V.W.P'],
    },
    {
      id: 'entity:fukakai',
      path: '/zh/database/events/fukakai/',
      title: '不可解',
      kind: 'live-event',
      subtitle: '花譜 · 2019',
      description: '花谱 1st ONE-MAN LIVE',
      identityAliases: ['不可解', 'FUKAKAI'],
      aliases: ['不可解', '花譜', '花谱', 'KAF', '2019'],
    },
    {
      id: 'entity:kcuc',
      path: '/zh/database/projects/kamitsubaki-city-under-construction/',
      title: '神椿市建设中。',
      kind: 'project',
      subtitle: '2019',
      description: '神椿原创跨媒体企划',
      identityAliases: ['神椿市建设中。', '神椿市建設中。', 'KCUC'],
      aliases: ['神椿市建设中。', '神椿市建設中。'],
    },
  ];

  const payload = buildIdentityIndexPayload(sampleEntries, 'zh');
  const identityIndex = hydrateIdentityIndex(payload);

  let nullSearchCalls = 0;
  const mockEngine = {
    async search(query) {
      if (query === null) nullSearchCalls += 1;
      return { results: [] };
    },
    async filters() {
      return { kind: { 'virtual-avatar': 3, 'live-event': 1, project: 1 } };
    },
  };

  const topId = async (q, kinds) => {
    const hits = await searchPagefind(mockEngine, foldCjkSearchText(q), kinds, 'zh', {
      identityIndex,
    });
    if (!hits.length) return null;
    return (await hits[0].data()).meta.id;
  };

  assert.equal(await topId('明透'), 'entity:asu');
  assert.equal(await topId('花谱 不可解'), 'entity:fukakai');
  assert.equal(await topId('异世界情绪'), 'entity:isekaijoucho');
  assert.equal(await topId('神椿市建设中'), 'entity:kcuc');
  // Typo tolerance works directly without being masked by Pagefind CJK noise
  assert.equal(await topId('花普'), 'entity:kaf');
  assert.equal(await topId('kaff'), 'entity:kaf');
  // Non-existent query returns exact 0 results
  assert.equal(await topId('完全不存在的词条测试xyz'), null);
  // Zero engine.search(null) invocations — CJK 100-shard blast is permanently eliminated
  assert.equal(nullSearchCalls, 0);

  // Kind filter works on identity index
  const liveOnly = await searchIdentityIndex(identityIndex, foldCjkSearchText('花谱'), ['live-event']);
  assert.equal(liveOnly.length, 0);
  const fukakaiLive = await searchIdentityIndex(identityIndex, foldCjkSearchText('花谱 不可解'), ['live-event']);
  assert.equal(fukakaiLive[0]?.id, 'entity:fukakai');
});

test('aiPageContext classifies V3 database, articles, and all 5 locale home routes accurately', () => {
  assert.equal(classifyWikiRouteKind('/'), 'home');
  assert.equal(classifyWikiRouteKind('/zh/'), 'home');
  assert.equal(classifyWikiRouteKind('/zh-tw/'), 'home');
  assert.equal(classifyWikiRouteKind('/zh-hk/'), 'home');
  assert.equal(classifyWikiRouteKind('/ja/'), 'home');
  assert.equal(classifyWikiRouteKind('/en/'), 'home');
  assert.equal(classifyWikiRouteKind('/zh/database/artists/kaf/'), 'article');
  assert.equal(classifyWikiRouteKind('/ja/database/music/songs/fukakai/'), 'article');
  assert.equal(classifyWikiRouteKind('/zh/articles/read/demo-post/'), 'article');
  assert.equal(classifyWikiRouteKind('/zh/database/'), 'page');
});
