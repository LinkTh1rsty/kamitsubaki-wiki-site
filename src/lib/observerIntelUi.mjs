/**
 * KAMITSUBAKI Observatory — Intelligent Archive UI helpers.
 *
 * Shared across Full-Screen Research Studio and Observer Side Rail to turn
 * retrieved archive evidence & graph links into structured, verifiable visual routes:
 * - Archive grounding ratio & category taxonomy filter pills
 * - Automatic Chronicle Trajectory / Suggested Reading Route strip
 * - Interactive Entity Dossier cards with one-click deep-dive research prompt
 */

import { convertAiResponseText } from './aiResponseLocale.mjs';
import { createIcon } from './icons.mjs';
import { formatEntityKindLabel } from './observerVisuals.mjs';

function resolveLangBucket(locale = 'zh') {
  const lower = String(locale || 'zh').toLowerCase();
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('en')) return 'en';
  return 'zh';
}

const INTEL_COPY = {
  zh: {
    chronicleHeading: '编年观测轨迹',
    guideHeading: '推荐阅读路径',
    chronicleTag: 'OBS // CHRONICLE PATH',
    guideTag: 'OBS // READING ROUTE',
    dossiersHeading: '关联档案速览',
    openEntry: '前往词条',
    deepDive: '继续深挖',
    deepDivePrompt: '请结合站内档案深入考据「{title}」的背景脉络、关键节点与重要关联',
    internalEvidence: '站内百科实证 {n}',
    externalEvidence: '公开参考 {n}',
    filterAll: '全部',
    visualHeading: '视觉档案配图',
    galleryCta: '浏览图库',
    entryCta: '查看词条',
    defaultFollowupHeading: '继续追问',
    countHitUnit: ' 份',
    lightboxClose: '关闭预览',
    lightboxPrev: '上一张',
    lightboxNext: '下一张',
  },
  ja: {
    chronicleHeading: '年表タイムライン',
    guideHeading: 'おすすめ閲覧ルート',
    chronicleTag: 'OBS // CHRONICLE PATH',
    guideTag: 'OBS // READING ROUTE',
    dossiersHeading: '関連アーカイブ概要',
    openEntry: '記事へ移動',
    deepDive: '深掘り調査',
    deepDivePrompt: 'サイト内アーカイブをもとに「{title}」の背景・節目・関連要素を詳しく整理して',
    internalEvidence: 'サイト内実測 {n}',
    externalEvidence: '公開資料 {n}',
    filterAll: 'すべて',
    visualHeading: 'ビジュアル資料',
    galleryCta: 'アーカイブへ',
    entryCta: '記事へ',
    defaultFollowupHeading: '続けて調べる',
    countHitUnit: ' 件',
    lightboxClose: '閉じる',
    lightboxPrev: '前へ',
    lightboxNext: '次へ',
  },
  en: {
    chronicleHeading: 'Chronicle Trajectory',
    guideHeading: 'Suggested Reading Path',
    chronicleTag: 'OBS // CHRONICLE PATH',
    guideTag: 'OBS // READING ROUTE',
    dossiersHeading: 'Linked Entity Dossiers',
    openEntry: 'Open entry',
    deepDive: 'Deep dive',
    deepDivePrompt: 'Examine "{title}" in detail using archive records, key milestones, and connections',
    internalEvidence: 'Wiki records {n}',
    externalEvidence: 'Public refs {n}',
    filterAll: 'All',
    visualHeading: 'Visual Archive',
    galleryCta: 'Open Gallery',
    entryCta: 'View Entry',
    defaultFollowupHeading: 'Continue Exploring',
    countHitUnit: ' hits',
    lightboxClose: 'Close preview',
    lightboxPrev: 'Previous image',
    lightboxNext: 'Next image',
  },
};

function getIntelText(key, locale) {
  const bucket = resolveLangBucket(locale);
  const raw = INTEL_COPY[bucket]?.[key] || INTEL_COPY.zh[key] || '';
  return convertAiResponseText(raw, locale);
}

function toInternalCanonicalPath(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) {
    const clean = value.split('#')[0].split('?')[0].replace(/\/+$/u, '');
    return clean ? `${clean}/` : '/';
  }
  try {
    const baseOrigin = globalThis.window?.location?.origin || 'https://kamitsubaki.wiki';
    const parsed = new URL(value, baseOrigin);
    const sameOrigin = globalThis.window?.location?.origin
      ? parsed.origin === globalThis.window.location.origin
      : false;
    if (sameOrigin || parsed.hostname === 'kamitsubaki.wiki') {
      const clean = parsed.pathname.replace(/\/+$/u, '');
      return clean ? `${clean}/` : '/';
    }
  } catch {
    // Ignore invalid URL.
  }
  return '';
}

export function isInternalArchiveSource(src) {
  if (!src || typeof src !== 'object') return false;
  const sourceType = String(src.sourceType || '').trim().toLowerCase();
  if (sourceType === 'web' || sourceType === 'external') return false;
  return Boolean(toInternalCanonicalPath(src.url));
}

export function normalizeSourceKindKey(src, locale = 'zh') {
  if (!src || typeof src !== 'object') return formatEntityKindLabel('article', locale).toLowerCase();
  const rawKind = String(src.kind || '').trim();
  const baseKey = rawKind || (isInternalArchiveSource(src) ? 'article' : 'web');
  const localized = convertAiResponseText(formatEntityKindLabel(baseKey, locale), locale);
  return (localized || baseKey).trim().toLowerCase();
}

/**
 * Compute internal vs external grounding coverage and localized taxonomy counts.
 */
export function computeArchiveGrounding(sources = [], locale = 'zh') {
  const list = Array.isArray(sources) ? sources : [];
  let internalCount = 0;
  let externalCount = 0;
  const countsMap = new Map();

  for (const src of list) {
    if (!src) continue;
    const internal = isInternalArchiveSource(src);
    if (internal) internalCount += 1;
    else externalCount += 1;

    const rawKind = String(src.kind || '').trim();
    const baseKey = rawKind || (internal ? 'article' : 'web');
    const displayLabel = convertAiResponseText(formatEntityKindLabel(baseKey, locale) || baseKey, locale).trim();
    const key = displayLabel.toLowerCase();
    const prev = countsMap.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      countsMap.set(key, {
        key,
        label: displayLabel || baseKey,
        count: 1,
      });
    }
  }

  const total = internalCount + externalCount;
  const kinds = Array.from(countsMap.values()).sort((a, b) => b.count - a.count);
  return {
    total,
    internalCount,
    externalCount,
    internalRatio: total > 0 ? internalCount / total : 0,
    kinds,
  };
}

function extractValidYear(raw) {
  const match = String(raw || '').match(/\b(19\d{2}|20\d{2})\b/u);
  return match ? match[1] : '';
}

function guideOrderWeight(kind, url) {
  const lowerKind = String(kind || '').trim().toLowerCase();
  const lowerUrl = String(url || '').toLowerCase();
  if (
    lowerKind === 'entry' ||
    lowerKind === '站内入口' ||
    lowerKind === 'organization' ||
    lowerKind === 'project' ||
    /\/(database|chronicle|explore|gallery)\/?$/u.test(lowerUrl)
  ) {
    return 1;
  }
  if (lowerKind === 'unit') return 2;
  if (lowerKind === 'virtual-avatar' || lowerKind === 'person' || lowerKind === 'software-voice') return 3;
  if (lowerKind === 'work-release' || lowerKind === 'work-track') return 4;
  return 5;
}

/**
 * Build either a chronological milestone path (>=3 dated internal entries)
 * or a structured reading progression route (>=3 internal entries), else null.
 */
export function buildObservationPath(sources = [], recommendations = [], locale = 'zh') {
  const byPath = new Map();
  const pushCandidate = (raw, orderIdx) => {
    if (!raw || typeof raw !== 'object') return;
    const title = String(raw.title || '').trim();
    const internalPath = toInternalCanonicalPath(raw.url);
    if (!title || !internalPath) return;

    const candidate = {
      title,
      url: internalPath,
      kind: String(raw.kind || '').trim(),
      sourceId: String(raw.id || '').trim(),
      year: extractValidYear(raw.year || raw.subtitle || ''),
      image: typeof raw.image === 'string' ? raw.image.trim() : '',
      orderIdx,
    };

    const existing = byPath.get(internalPath);
    if (!existing) {
      byPath.set(internalPath, candidate);
      return;
    }
    if (!existing.sourceId && candidate.sourceId) existing.sourceId = candidate.sourceId;
    if (!existing.year && candidate.year) existing.year = candidate.year;
    if (!existing.kind && candidate.kind) existing.kind = candidate.kind;
    if (!existing.image && candidate.image) existing.image = candidate.image;
  };

  let cursor = 0;
  for (const src of Array.isArray(sources) ? sources : []) {
    pushCandidate(src, cursor++);
  }
  for (const rec of Array.isArray(recommendations) ? recommendations : []) {
    pushCandidate(rec, cursor++);
  }

  const candidates = Array.from(byPath.values());
  if (candidates.length < 3) return null;

  const dated = candidates.filter((item) => Boolean(item.year));
  if (dated.length >= 3) {
    const sorted = [...dated]
      .sort((a, b) => Number(a.year) - Number(b.year) || a.orderIdx - b.orderIdx)
      .slice(0, 5);
    return {
      mode: 'chronicle',
      heading: getIntelText('chronicleHeading', locale),
      tag: INTEL_COPY[resolveLangBucket(locale)].chronicleTag,
      nodes: sorted.map((item) => ({
        badge: item.year,
        title: convertAiResponseText(item.title, locale),
        url: item.url,
        kind: item.kind,
        kindLabel: item.kind ? convertAiResponseText(formatEntityKindLabel(item.kind, locale), locale) : '',
        sourceId: item.sourceId,
        year: item.year,
      })),
    };
  }

  const ordered = [...candidates]
    .sort(
      (a, b) =>
        guideOrderWeight(a.kind, a.url) - guideOrderWeight(b.kind, b.url) ||
        a.orderIdx - b.orderIdx,
    )
    .slice(0, 4);

  return {
    mode: 'guide',
    heading: getIntelText('guideHeading', locale),
    tag: INTEL_COPY[resolveLangBucket(locale)].guideTag,
    nodes: ordered.map((item, idx) => ({
      badge: String(idx + 1).padStart(2, '0'),
      title: convertAiResponseText(item.title, locale),
      url: item.url,
      kind: item.kind,
      kindLabel: item.kind ? convertAiResponseText(formatEntityKindLabel(item.kind, locale), locale) : '',
      sourceId: item.sourceId,
      year: item.year,
    })),
  };
}

/**
 * Render interactive Reading Route / Chronicle Trajectory strip inside an answer turn.
 */
export function renderObservationPathStrip(
  pathModel,
  { locale = 'zh', compact = false, onNodeClick = null, ownerDocument = document } = {},
) {
  if (!pathModel || !Array.isArray(pathModel.nodes) || !pathModel.nodes.length) return null;

  const section = ownerDocument.createElement('section');
  section.className = compact ? 'obs-intel-path obs-intel-path--compact' : 'obs-intel-path';
  section.dataset.mode = pathModel.mode || 'guide';

  const head = ownerDocument.createElement('div');
  head.className = 'obs-intel-path__head';

  const tagWrap = ownerDocument.createElement('span');
  tagWrap.className = 'obs-intel-path__tag';
  tagWrap.append(
    createIcon(pathModel.mode === 'chronicle' ? 'calendar-days' : 'network', { width: 12, height: 12 }, ownerDocument),
    ownerDocument.createTextNode(pathModel.tag || (pathModel.mode === 'chronicle' ? 'OBS // CHRONICLE PATH' : 'OBS // READING ROUTE')),
  );

  const heading = ownerDocument.createElement('span');
  heading.className = 'obs-intel-path__heading';
  heading.textContent = convertAiResponseText(pathModel.heading || '', locale);

  head.append(tagWrap, heading);

  const track = ownerDocument.createElement('div');
  track.className = 'obs-intel-path__track';

  pathModel.nodes.forEach((node, idx) => {
    if (idx > 0) {
      const connector = ownerDocument.createElement('span');
      connector.className = 'obs-intel-path__connector';
      connector.setAttribute('aria-hidden', 'true');
      connector.append(createIcon('arrow-right', { width: 11, height: 11 }, ownerDocument));
      track.append(connector);
    }

    const card = ownerDocument.createElement('a');
    card.className = 'obs-intel-path__node';
    card.href = node.url || '#';
    if (node.sourceId) card.dataset.sourceId = node.sourceId;

    const meta = ownerDocument.createElement('span');
    meta.className = 'obs-intel-path__node-meta';

    const badge = ownerDocument.createElement('span');
    badge.className = 'obs-intel-path__badge';
    badge.textContent = node.badge || String(idx + 1).padStart(2, '0');
    meta.append(badge);

    if (node.kindLabel) {
      const kindSpan = ownerDocument.createElement('span');
      kindSpan.className = 'obs-intel-path__kind';
      kindSpan.textContent = node.kindLabel;
      meta.append(kindSpan);
    }

    const titleEl = ownerDocument.createElement('strong');
    titleEl.className = 'obs-intel-path__node-title';
    titleEl.textContent = node.title;

    card.append(meta, titleEl);
    if (typeof onNodeClick === 'function') {
      card.addEventListener('click', (event) => onNodeClick(event, node));
    }
    track.append(card);
  });

  section.append(head, track);
  return section;
}

/**
 * Render Entity Dossier strip below Studio answers with direct link + one-click deep dive.
 */
export function renderEntityDossierStrip(
  recommendations = [],
  { locale = 'zh', createMediaSlot = null, onOpenLink = null, onDeepDive = null, ownerDocument = document } = {},
) {
  const items = Array.isArray(recommendations) ? recommendations.filter((r) => r?.url && r?.title).slice(0, 4) : [];
  if (!items.length) return null;

  const section = ownerDocument.createElement('section');
  section.className = 'obs-intel-dossiers';

  const label = ownerDocument.createElement('div');
  label.className = 'obs-section-label';
  label.textContent = getIntelText('dossiersHeading', locale);

  const grid = ownerDocument.createElement('div');
  grid.className = 'obs-intel-dossiers__grid';

  items.forEach((item, idx) => {
    const card = ownerDocument.createElement('article');
    card.className = 'obs-intel-dossier';
    card.style.setProperty('--obs-stagger', `${idx * 36}ms`);

    const mainLink = ownerDocument.createElement('a');
    mainLink.className = 'obs-intel-dossier__main';
    mainLink.href = item.url;
    if (typeof onOpenLink === 'function') {
      mainLink.addEventListener('click', (event) => onOpenLink(event, item.url));
    }

    const media = typeof createMediaSlot === 'function'
      ? createMediaSlot(item, 'obs-intel-dossier__media')
      : Object.assign(ownerDocument.createElement('span'), { className: 'obs-intel-dossier__media is-glyph' });

    const body = ownerDocument.createElement('div');
    body.className = 'obs-intel-dossier__body';

    const title = ownerDocument.createElement('strong');
    title.className = 'obs-intel-dossier__title';
    title.textContent = convertAiResponseText(item.title, locale);
    body.append(title);

    const metaParts = [];
    if (item.relationLabel) metaParts.push(convertAiResponseText(item.relationLabel, locale));
    if (item.year && !String(item.subtitle || '').includes(item.year)) metaParts.push(item.year);
    else if (item.subtitle) metaParts.push(convertAiResponseText(item.subtitle, locale));
    if (metaParts.length) {
      const meta = ownerDocument.createElement('div');
      meta.className = 'obs-intel-dossier__meta';
      meta.textContent = metaParts.join(' · ');
      body.append(meta);
    }

    if (item.reason) {
      const reason = ownerDocument.createElement('p');
      reason.className = 'obs-intel-dossier__reason';
      reason.textContent = convertAiResponseText(item.reason, locale);
      body.append(reason);
    }

    mainLink.append(media, body);

    const actions = ownerDocument.createElement('div');
    actions.className = 'obs-intel-dossier__actions';

    const openAnchor = ownerDocument.createElement('a');
    openAnchor.className = 'obs-intel-dossier__action obs-intel-dossier__action--open';
    openAnchor.href = item.url;
    openAnchor.append(
      ownerDocument.createTextNode(getIntelText('openEntry', locale)),
      createIcon('arrow-up-right', { width: 11, height: 11 }, ownerDocument),
    );
    if (typeof onOpenLink === 'function') {
      openAnchor.addEventListener('click', (event) => onOpenLink(event, item.url));
    }
    actions.append(openAnchor);

    if (typeof onDeepDive === 'function') {
      const diveBtn = ownerDocument.createElement('button');
      diveBtn.type = 'button';
      diveBtn.className = 'obs-intel-dossier__action obs-intel-dossier__action--dive';
      diveBtn.append(
        createIcon('sparkles', { width: 11, height: 11 }, ownerDocument),
        ownerDocument.createTextNode(getIntelText('deepDive', locale)),
      );
      diveBtn.addEventListener('click', () => {
        const prompt = getIntelText('deepDivePrompt', locale).replace(
          '{title}',
          convertAiResponseText(item.title, locale),
        );
        onDeepDive(item, prompt);
      });
      actions.append(diveBtn);
    }

    card.append(mainLink, actions);
    grid.append(card);
  });

  section.append(label, grid);
  return section;
}

/**
 * Render grounding meter + taxonomy filter chips at the top of the Studio Evidence Deck.
 */
export function renderEvidenceGroundingHeader(
  grounding,
  { activeKind = 'all', locale = 'zh', onSelectKind = null, ownerDocument = document } = {},
) {
  if (!grounding || grounding.total <= 0) return null;

  const wrap = ownerDocument.createElement('div');
  wrap.className = 'obs-intel-grounding';

  const stats = ownerDocument.createElement('div');
  stats.className = 'obs-intel-grounding__stats';

  const primaryStat = ownerDocument.createElement('span');
  primaryStat.className = 'obs-intel-grounding__stat obs-intel-grounding__stat--internal';
  const dot = ownerDocument.createElement('span');
  dot.className = 'obs-intel-grounding__dot';
  dot.setAttribute('aria-hidden', 'true');
  primaryStat.append(
    dot,
    ownerDocument.createTextNode(
      getIntelText('internalEvidence', locale).replace('{n}', String(grounding.internalCount)),
    ),
  );
  stats.append(primaryStat);

  if (grounding.externalCount > 0) {
    const extStat = ownerDocument.createElement('span');
    extStat.className = 'obs-intel-grounding__stat obs-intel-grounding__stat--external';
    extStat.textContent = getIntelText('externalEvidence', locale).replace(
      '{n}',
      String(grounding.externalCount),
    );
    stats.append(extStat);
  }

  const meter = ownerDocument.createElement('div');
  meter.className = 'obs-intel-meter';
  meter.setAttribute('aria-hidden', 'true');
  const fill = ownerDocument.createElement('div');
  fill.className = 'obs-intel-meter__fill';
  fill.style.width = `${Math.round(Math.max(0, Math.min(1, grounding.internalRatio)) * 100)}%`;
  meter.append(fill);

  wrap.append(stats, meter);

  if (Array.isArray(grounding.kinds) && grounding.kinds.length >= 2) {
    const filters = ownerDocument.createElement('div');
    filters.className = 'obs-intel-filters';

    const makeFilterBtn = (key, labelText) => {
      const btn = ownerDocument.createElement('button');
      btn.type = 'button';
      btn.className = 'obs-intel-filter';
      btn.dataset.kind = key;
      btn.dataset.active = String(activeKind === key);
      btn.textContent = labelText;
      if (typeof onSelectKind === 'function') {
        btn.addEventListener('click', () => onSelectKind(key));
      }
      return btn;
    };

    filters.append(makeFilterBtn('all', `${getIntelText('filterAll', locale)} (${grounding.total})`));
    for (const kindEntry of grounding.kinds) {
      filters.append(makeFilterBtn(kindEntry.key, `${kindEntry.label} (${kindEntry.count})`));
    }
    wrap.append(filters);
  }

  return wrap;
}

const TOOL_META_MAP = {
  search_wiki_archive: { icon: 'search', code: 'ARCHIVE', kind: 'archive' },
  get_current_page_outline: { icon: 'file-text', code: 'OUTLINE', kind: 'outline' },
  navigate_wiki_site: { icon: 'list-tree', code: 'ROUTE', kind: 'route' },
  recommend_related_entries: { icon: 'network', code: 'GRAPH', kind: 'graph' },
  search_wiki_gallery: { icon: 'images', code: 'GALLERY', kind: 'gallery' },
  search_public_web: { icon: 'globe', code: 'WEB', kind: 'web' },
  fetch_web_page: { icon: 'file-text', code: 'FETCH', kind: 'web' },
};

/**
 * Resolve semantic Lucide icon name, short mono telemetry code, and CSS kind token for a tool step.
 */
export function resolveToolMeta(toolName = '', fallbackLabel = '', _locale = 'zh') {
  const key = String(toolName || '').trim();
  if (key && TOOL_META_MAP[key]) {
    return TOOL_META_MAP[key];
  }
  const text = `${key} ${String(fallbackLabel || '')}`.trim();
  if (/结构|章节|大纲|構成|outline|section/iu.test(text)) return TOOL_META_MAP.get_current_page_outline;
  if (/导览|路径|導線|navigation|route/iu.test(text)) return TOOL_META_MAP.navigate_wiki_site;
  if (/图库|配图|视觉|画像|ビジュアル|gallery|visual/iu.test(text)) return TOOL_META_MAP.search_wiki_gallery;
  if (/精读|网页正文|读取网页|本文|fetch/iu.test(text)) return TOOL_META_MAP.fetch_web_page;
  if (/关联|筛选|抽出|recommend|linked/iu.test(text)) return TOOL_META_MAP.recommend_related_entries;
  if (/联网|公开|开放搜索|ウェブ|web/iu.test(text)) return TOOL_META_MAP.search_public_web;
  if (/检索|搜索|档案|アーカイブ|検索|archive|index/iu.test(text)) return TOOL_META_MAP.search_wiki_archive;
  return { icon: 'radio', code: 'INDEX', kind: 'archive' };
}

/**
 * Extract clean concise search/topic term from tool call input object.
 */
export function extractToolQueryTerm(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') return '';
  for (const field of ['query', 'topic', 'focus', 'category']) {
    const val = rawInput[field];
    if (typeof val === 'string' && val.trim()) {
      const cleaned = val
        .trim()
        .replace(/^[「『《]+|[」』》]+$/gu, '')
        .replace(/\s+/gu, ' ');
      return cleaned.length > 26 ? `${cleaned.slice(0, 25)}…` : cleaned;
    }
  }
  return '';
}

/**
 * Split inquiry text into safe segments, highlighting bracketed entity/work terms (`「...」` / `《...》`).
 */
export function splitHighlightedInquirySegments(text) {
  const raw = String(text || '');
  if (!raw) return [];
  const pattern = /(「[^」]{1,40}」|《[^》]{1,40}》)/gu;
  const segments = [];
  let lastIdx = 0;
  let match = pattern.exec(raw);
  while (match) {
    if (match.index > lastIdx) {
      segments.push({ text: raw.slice(lastIdx, match.index), highlight: false });
    }
    segments.push({ text: match[0], highlight: true });
    lastIdx = match.index + match[0].length;
    match = pattern.exec(raw);
  }
  if (lastIdx < raw.length) {
    segments.push({ text: raw.slice(lastIdx), highlight: false });
  }
  return segments;
}

/**
 * Create an observatory-style instrument trace step row with rail node, semantic icon,
 * query chip, hit count, latency readout, and relative duration bar.
 */
export function createTraceStepRow(
  {
    index = 1,
    toolName = '',
    label = '',
    query = '',
    state = 'running',
    count = null,
    durationMs = null,
    meta = '',
  } = {},
  { locale = 'zh', ownerDocument = globalThis.document } = {},
) {
  const toolMeta = resolveToolMeta(toolName, label, locale);
  const safeIndex = Math.max(1, Number(index) || 1);
  const li = ownerDocument.createElement('li');
  li.className = 'obs-trace__step';
  li.dataset.state = state;
  li.dataset.toolKind = toolMeta.kind;
  li.style.setProperty('--obs-stagger', `${(safeIndex - 1) * 45}ms`);

  const railNode = ownerDocument.createElement('span');
  railNode.className = 'obs-trace__node';
  railNode.setAttribute('aria-hidden', 'true');
  const dot = ownerDocument.createElement('span');
  dot.className = 'obs-trace__node-dot';
  railNode.append(dot);

  const indexEl = ownerDocument.createElement('span');
  indexEl.className = 'obs-trace__step-index';
  indexEl.setAttribute('aria-hidden', 'true');
  indexEl.textContent = String(safeIndex).padStart(2, '0');

  const mainEl = ownerDocument.createElement('div');
  mainEl.className = 'obs-trace__step-main';

  const iconEl = ownerDocument.createElement('span');
  iconEl.className = 'obs-trace__step-icon';
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.append(createIcon(toolMeta.icon, { width: 12.5, height: 12.5 }, ownerDocument));

  const nameEl = ownerDocument.createElement('span');
  nameEl.className = 'obs-trace__step-name';
  nameEl.textContent = convertAiResponseText(label || toolName || 'Archive', locale);

  mainEl.append(iconEl, nameEl);

  const cleanQuery = String(query || '').trim();
  if (cleanQuery) {
    const queryChip = ownerDocument.createElement('span');
    queryChip.className = 'obs-trace__step-query';
    queryChip.textContent = convertAiResponseText(cleanQuery, locale);
    mainEl.append(queryChip);
  }

  const codeEl = ownerDocument.createElement('span');
  codeEl.className = 'obs-trace__step-code';
  codeEl.setAttribute('aria-hidden', 'true');
  codeEl.textContent = toolMeta.code;
  mainEl.append(codeEl);

  const metricsEl = ownerDocument.createElement('div');
  metricsEl.className = 'obs-trace__step-metrics';

  const renderMetrics = ({
    count: nextCount = null,
    durationMs: nextDur = null,
    meta: nextMeta = '',
    state: nextState = 'done',
  }) => {
    li.dataset.state = nextState;
    metricsEl.replaceChildren();

    if (nextState === 'running') {
      const scanEl = ownerDocument.createElement('span');
      scanEl.className = 'obs-trace__metric-scanning';
      scanEl.textContent = 'SCANNING';
      metricsEl.append(scanEl);
      return;
    }

    const rowTop = ownerDocument.createElement('div');
    rowTop.className = 'obs-trace__metric-row';

    if (typeof nextCount === 'number' && Number.isFinite(nextCount)) {
      const countEl = ownerDocument.createElement('span');
      countEl.className = 'obs-trace__metric-count';
      countEl.textContent = `${nextCount}${getIntelText('countHitUnit', locale)}`;
      rowTop.append(countEl);
    }

    const durNum = typeof nextDur === 'number' && Number.isFinite(nextDur) && nextDur > 0 ? nextDur : 0;
    if (durNum > 0) {
      const timeEl = ownerDocument.createElement('span');
      timeEl.className = 'obs-trace__metric-time';
      timeEl.textContent = durNum >= 1000 ? `${(durNum / 1000).toFixed(1)}s` : `${Math.round(durNum)}ms`;
      rowTop.append(timeEl);
    } else if (typeof nextCount !== 'number' && nextMeta) {
      const metaEl = ownerDocument.createElement('span');
      metaEl.className = 'obs-trace__metric-time';
      metaEl.textContent = String(nextMeta);
      rowTop.append(metaEl);
    }

    if (!rowTop.children.length) {
      const okEl = ownerDocument.createElement('span');
      okEl.className = 'obs-trace__metric-time';
      okEl.textContent = '✓';
      rowTop.append(okEl);
    }

    metricsEl.append(rowTop);

    if (durNum > 0) {
      const bar = ownerDocument.createElement('span');
      bar.className = 'obs-trace__metric-bar';
      bar.setAttribute('aria-hidden', 'true');
      const fill = ownerDocument.createElement('span');
      fill.className = 'obs-trace__metric-bar-fill';
      const pct = Math.min(100, Math.max(18, Math.round(Math.log10(durNum + 10) * 28)));
      fill.style.width = `${pct}%`;
      bar.append(fill);
      metricsEl.append(bar);
    }
  };

  renderMetrics({ count, durationMs, meta, state });
  li.append(railNode, indexEl, mainEl, metricsEl);

  return {
    row: li,
    updateResult: (next = {}) => renderMetrics({ state: 'done', ...next }),
  };
}

/**
 * Create a refined live archive source chip with accent indicator bar, citation ID, kind, and title.
 */
export function createLiveSourceChip(srcObj, { locale = 'zh', ownerDocument = globalThis.document } = {}) {
  const chip = ownerDocument.createElement('span');
  chip.className = 'obs-trace__live-chip';

  const idTag = ownerDocument.createElement('span');
  idTag.className = 'obs-trace__live-chip-id';
  idTag.textContent = srcObj?.id ? `[${srcObj.id}]` : '·';
  chip.append(idTag);

  const kindLabel = srcObj?.kind ? formatEntityKindLabel(srcObj.kind, locale) : '';
  if (kindLabel) {
    const kindEl = ownerDocument.createElement('span');
    kindEl.className = 'obs-trace__live-chip-kind';
    kindEl.textContent = convertAiResponseText(kindLabel, locale);
    chip.append(kindEl);
  }

  const label = ownerDocument.createElement('span');
  label.className = 'obs-trace__live-chip-title';
  label.textContent = convertAiResponseText(srcObj?.title || '', locale);
  chip.append(label);

  return chip;
}

/**
 * Render editorial chronological-indexed inquiry directory (`01`, `02`, `03` with safe highlighted terms).
 */
export function renderFollowupInquiries(
  prompts = [],
  {
    heading = '',
    locale = 'zh',
    compact = false,
    showHeader = true,
    onSelect = null,
    ownerDocument = globalThis.document,
  } = {},
) {
  const cleanPrompts = (Array.isArray(prompts) ? prompts : [])
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .slice(0, 3);
  if (!cleanPrompts.length) return null;

  const wrap = ownerDocument.createElement('div');
  wrap.className = compact ? 'obs-inquiries-block obs-inquiries-block--compact' : 'obs-inquiries-block';

  if (showHeader) {
    const head = ownerDocument.createElement('div');
    head.className = 'obs-inquiries__head';

    const tag = ownerDocument.createElement('span');
    tag.className = 'obs-inquiries__tag';
    tag.textContent = 'INQUIRY //';

    const title = ownerDocument.createElement('span');
    title.className = 'obs-inquiries__title';
    title.textContent = convertAiResponseText(heading || getIntelText('defaultFollowupHeading', locale), locale);

    const rule = ownerDocument.createElement('span');
    rule.className = 'obs-inquiries__rule';
    rule.setAttribute('aria-hidden', 'true');

    const countEl = ownerDocument.createElement('span');
    countEl.className = 'obs-inquiries__count';
    countEl.textContent = String(cleanPrompts.length).padStart(2, '0');

    head.append(tag, title, rule, countEl);
    wrap.append(head);
  }

  const list = ownerDocument.createElement('div');
  list.className = compact ? 'obs-inquiries obs-inquiries--compact' : 'obs-inquiries';

  cleanPrompts.forEach((rawPrompt, idx) => {
    const localized = convertAiResponseText(rawPrompt, locale);
    const btn = ownerDocument.createElement('button');
    btn.type = 'button';
    btn.className = 'obs-inquiry-btn';
    btn.style.setProperty('--obs-stagger', `${idx * 45}ms`);

    const rail = ownerDocument.createElement('span');
    rail.className = 'obs-inquiry-btn__rail';
    rail.setAttribute('aria-hidden', 'true');

    const indexEl = ownerDocument.createElement('span');
    indexEl.className = 'obs-inquiry-btn__index';
    indexEl.setAttribute('aria-hidden', 'true');
    indexEl.textContent = String(idx + 1).padStart(2, '0');

    const textEl = ownerDocument.createElement('span');
    textEl.className = 'obs-inquiry-btn__text';
    for (const seg of splitHighlightedInquirySegments(localized)) {
      if (seg.highlight) {
        const mark = ownerDocument.createElement('span');
        mark.className = 'obs-inquiry-btn__term';
        mark.textContent = seg.text;
        textEl.append(mark);
      } else {
        textEl.append(ownerDocument.createTextNode(seg.text));
      }
    }

    const arrowWrap = ownerDocument.createElement('span');
    arrowWrap.className = 'obs-inquiry-btn__arrow-wrap';
    arrowWrap.setAttribute('aria-hidden', 'true');
    arrowWrap.append(createIcon('arrow-up-right', { width: 12, height: 12 }, ownerDocument));

    btn.append(rail, indexEl, textEl, arrowWrap);
    if (typeof onSelect === 'function') {
      btn.addEventListener('click', () => onSelect(localized, idx));
    }
    list.append(btn);
  });

  wrap.append(list);
  return wrap;
}

let activeLightboxCleanup = null;

/**
 * Open Kamitsubaki Darkroom Lightbox modal for inspecting verified gallery/entity artwork.
 */
export function openObserverLightbox(
  items = [],
  startIndex = 0,
  { locale = 'zh', onOpenLink = null, ownerDocument = globalThis.document } = {},
) {
  const validItems = (Array.isArray(items) ? items : []).filter((m) => m && m.src);
  if (!validItems.length || !ownerDocument?.body) return;

  if (typeof activeLightboxCleanup === 'function') {
    activeLightboxCleanup();
  }

  const returnFocusEl = ownerDocument.activeElement instanceof HTMLElement ? ownerDocument.activeElement : null;
  let index = Math.max(0, Math.min(validItems.length - 1, Number(startIndex) || 0));

  const overlay = ownerDocument.createElement('div');
  overlay.className = 'obs-lightbox';
  overlay.dataset.obsLightbox = 'true';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', getIntelText('visualHeading', locale));

  const shell = ownerDocument.createElement('div');
  shell.className = 'obs-lightbox__shell';

  const topbar = ownerDocument.createElement('div');
  topbar.className = 'obs-lightbox__top';

  const topLeft = ownerDocument.createElement('div');
  topLeft.className = 'obs-lightbox__top-meta';
  const counterEl = ownerDocument.createElement('span');
  counterEl.className = 'obs-lightbox__counter';
  const typePill = ownerDocument.createElement('span');
  typePill.className = 'obs-lightbox__kind';
  topLeft.append(counterEl, typePill);

  const closeBtn = ownerDocument.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'obs-lightbox__close';
  closeBtn.setAttribute('aria-label', getIntelText('lightboxClose', locale));
  closeBtn.append(createIcon('x', { width: 16, height: 16 }, ownerDocument));
  topbar.append(topLeft, closeBtn);

  const stage = ownerDocument.createElement('div');
  stage.className = 'obs-lightbox__stage';

  const prevBtn = ownerDocument.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'obs-lightbox__nav obs-lightbox__nav--prev';
  prevBtn.setAttribute('aria-label', getIntelText('lightboxPrev', locale));
  prevBtn.append(createIcon('chevron-left', { width: 18, height: 18 }, ownerDocument));

  const imgEl = ownerDocument.createElement('img');
  imgEl.className = 'obs-lightbox__img';
  imgEl.alt = '';

  const nextBtn = ownerDocument.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'obs-lightbox__nav obs-lightbox__nav--next';
  nextBtn.setAttribute('aria-label', getIntelText('lightboxNext', locale));
  nextBtn.append(createIcon('chevron-right', { width: 18, height: 18 }, ownerDocument));

  stage.append(prevBtn, imgEl, nextBtn);

  const footer = ownerDocument.createElement('div');
  footer.className = 'obs-lightbox__foot';
  const textCol = ownerDocument.createElement('div');
  textCol.className = 'obs-lightbox__info';
  const titleEl = ownerDocument.createElement('strong');
  titleEl.className = 'obs-lightbox__title';
  const subEl = ownerDocument.createElement('p');
  subEl.className = 'obs-lightbox__caption';
  textCol.append(titleEl, subEl);

  const linksCol = ownerDocument.createElement('div');
  linksCol.className = 'obs-lightbox__links';
  footer.append(textCol, linksCol);

  shell.append(topbar, stage, footer);
  overlay.append(shell);
  ownerDocument.body.append(overlay);

  const cleanup = () => {
    ownerDocument.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    activeLightboxCleanup = null;
    if (returnFocusEl?.isConnected) {
      returnFocusEl.focus({ preventScroll: true });
    }
  };
  activeLightboxCleanup = cleanup;

  const renderSlide = () => {
    const item = validItems[index];
    counterEl.textContent = `${String(index + 1).padStart(2, '0')} / ${String(validItems.length).padStart(2, '0')}`;
    const typeLabel = item.mediaTypeLabel || '';
    typePill.textContent = convertAiResponseText(typeLabel, locale);
    typePill.hidden = !typeLabel;

    imgEl.src = item.src;
    imgEl.alt = convertAiResponseText(item.title || '', locale);
    titleEl.textContent = convertAiResponseText(item.title || '', locale);

    const captionParts = [];
    if (item.author) captionParts.push(item.author);
    if (item.year) captionParts.push(item.year);
    if (item.caption) captionParts.push(convertAiResponseText(item.caption, locale));
    subEl.textContent = captionParts.join(' · ');
    subEl.hidden = !captionParts.length;

    prevBtn.hidden = validItems.length <= 1;
    nextBtn.hidden = validItems.length <= 1;

    linksCol.replaceChildren();
    if (item.entityUrl) {
      const entityLink = ownerDocument.createElement('a');
      entityLink.className = 'obs-lightbox__link';
      entityLink.href = item.entityUrl;
      entityLink.append(
        ownerDocument.createTextNode(getIntelText('entryCta', locale)),
        createIcon('arrow-up-right', { width: 12, height: 12 }, ownerDocument),
      );
      entityLink.addEventListener('click', (event) => {
        onOpenLink?.(event, item.entityUrl);
        cleanup();
      });
      linksCol.append(entityLink);
    }
    if (item.galleryUrl) {
      const galleryLink = ownerDocument.createElement('a');
      galleryLink.className = 'obs-lightbox__link obs-lightbox__link--gallery';
      galleryLink.href = item.galleryUrl;
      galleryLink.append(
        ownerDocument.createTextNode(getIntelText('galleryCta', locale)),
        createIcon('arrow-up-right', { width: 12, height: 12 }, ownerDocument),
      );
      galleryLink.addEventListener('click', (event) => {
        onOpenLink?.(event, item.galleryUrl);
        cleanup();
      });
      linksCol.append(galleryLink);
    }
  };

  const stepSlide = (delta) => {
    index = (index + delta + validItems.length) % validItems.length;
    renderSlide();
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cleanup();
    } else if (event.key === 'ArrowLeft' && validItems.length > 1) {
      event.preventDefault();
      stepSlide(-1);
    } else if (event.key === 'ArrowRight' && validItems.length > 1) {
      event.preventDefault();
      stepSlide(1);
    }
  };

  prevBtn.addEventListener('click', () => stepSlide(-1));
  nextBtn.addEventListener('click', () => stepSlide(1));
  closeBtn.addEventListener('click', cleanup);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) cleanup();
  });
  ownerDocument.addEventListener('keydown', onKeyDown);

  renderSlide();
  closeBtn.focus({ preventScroll: true });
}

/**
 * Render verified Visual Archive illustration gallery inside Studio / Side Rail turns.
 * Automatically removes individual broken images (`onerror`) so zero broken frames can appear.
 */
export function renderVisualGalleryStrip(
  mediaItems = [],
  { locale = 'zh', compact = false, onOpenLink = null, ownerDocument = globalThis.document } = {},
) {
  const validItems = (Array.isArray(mediaItems) ? mediaItems : [])
    .filter((m) => m && typeof m.src === 'string' && m.src.trim())
    .slice(0, 4);
  if (!validItems.length) return null;

  const section = ownerDocument.createElement('section');
  section.className = compact ? 'obs-intel-media obs-intel-media--compact' : 'obs-intel-media';

  const head = ownerDocument.createElement('div');
  head.className = 'obs-intel-media__head';

  const tagWrap = ownerDocument.createElement('span');
  tagWrap.className = 'obs-intel-media__tag';
  tagWrap.append(
    createIcon('images', { width: 12, height: 12 }, ownerDocument),
    ownerDocument.createTextNode('OBS // VISUAL ARCHIVE'),
  );

  const headRight = ownerDocument.createElement('div');
  headRight.className = 'obs-intel-media__head-right';

  const heading = ownerDocument.createElement('span');
  heading.className = 'obs-intel-media__heading';
  heading.textContent = getIntelText('visualHeading', locale);

  const langBucket = resolveLangBucket(locale);
  const safeLocalePrefix = String(locale || 'zh').startsWith('zh-') ? String(locale) : langBucket;
  const galleryHref = validItems.find((m) => m.galleryUrl)?.galleryUrl || `/${safeLocalePrefix}/gallery/`;
  const galleryMore = ownerDocument.createElement('a');
  galleryMore.className = 'obs-intel-media__more';
  galleryMore.href = galleryHref;
  galleryMore.append(
    ownerDocument.createTextNode(getIntelText('galleryCta', locale)),
    createIcon('arrow-up-right', { width: 11, height: 11 }, ownerDocument),
  );
  if (typeof onOpenLink === 'function') {
    galleryMore.addEventListener('click', (event) => onOpenLink(event, galleryHref));
  }

  headRight.append(heading, galleryMore);
  head.append(tagWrap, headRight);

  const grid = ownerDocument.createElement('div');
  grid.className = compact ? 'obs-intel-media__grid obs-intel-media__grid--compact' : 'obs-intel-media__grid';

  const activeItems = [...validItems];

  validItems.forEach((item, idx) => {
    const card = ownerDocument.createElement('button');
    card.type = 'button';
    card.className = 'obs-intel-media__card';
    card.style.setProperty('--obs-stagger', `${idx * 40}ms`);

    const frame = ownerDocument.createElement('div');
    frame.className = 'obs-intel-media__frame';

    const img = ownerDocument.createElement('img');
    img.className = 'obs-intel-media__img';
    img.src = item.thumb || item.src;
    img.alt = convertAiResponseText(item.title || '', locale);
    img.loading = 'lazy';
    img.decoding = 'async';

    img.addEventListener('error', () => {
      const dropIdx = activeItems.indexOf(item);
      if (dropIdx !== -1) activeItems.splice(dropIdx, 1);
      card.remove();
      if (!grid.children.length) section.remove();
    });

    frame.append(img);
    if (item.mediaTypeLabel) {
      const badge = ownerDocument.createElement('span');
      badge.className = 'obs-intel-media__type';
      badge.textContent = convertAiResponseText(item.mediaTypeLabel, locale);
      frame.append(badge);
    }

    const meta = ownerDocument.createElement('div');
    meta.className = 'obs-intel-media__meta';
    const titleEl = ownerDocument.createElement('strong');
    titleEl.className = 'obs-intel-media__title';
    titleEl.textContent = convertAiResponseText(item.title || '', locale);
    meta.append(titleEl);

    if (item.year || item.author) {
      const subEl = ownerDocument.createElement('span');
      subEl.className = 'obs-intel-media__sub';
      subEl.textContent = [item.author, item.year].filter(Boolean).join(' · ');
      meta.append(subEl);
    }

    card.append(frame, meta);
    card.addEventListener('click', () => {
      const currentIdx = Math.max(0, activeItems.indexOf(item));
      openObserverLightbox(activeItems, currentIdx, { locale, onOpenLink, ownerDocument });
    });
    grid.append(card);
  });

  section.append(head, grid);
  return section;
}
