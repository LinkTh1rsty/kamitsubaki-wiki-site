import { createParser } from 'eventsource-parser';
import { extractWikiPageContext } from '../lib/aiPageContext.mjs';
import { loadAiMarkdownRenderer } from '../lib/aiMarkdownRenderer.mjs';
import {
  buildAiLocaleRequest,
  convertAiResponseText,
  isTraditionalAiResponseLocale,
  loadTraditionalConverters,
} from '../lib/aiResponseLocale.mjs';
import { createIcon } from '../lib/icons.mjs';
import {
  cleanArchiveSnippet,
  createAgentAvatar,
  createUserAvatar,
  formatEntityKindLabel,
  setAgentAvatarState,
} from '../lib/observerVisuals.mjs';
import {
  createSmoothStreamBuffer,
  reconcileStreamingBlocks,
  stabilizeStreamingMarkdown,
} from '../lib/observerStream.mjs';
import {
  clearObserverSession,
  consumeObserverAutoOpen,
  markObserverTransition,
  readObserverSession,
  writeObserverSession,
} from '../lib/observerSession.mjs';
import {
  buildObservationPath,
  createLiveSourceChip,
  createTraceStepRow,
  extractToolQueryTerm,
  renderFollowupInquiries,
  renderObservationPathStrip,
  renderVisualGalleryStrip,
} from '../lib/observerIntelUi.mjs';
import { claimFloatingPanel, onFloatingPanelChange } from '../lib/floatingPanels.js';
import { lockModalScroll } from '../lib/modalScroll.mjs';

const BRIEF_CACHE_KEY = '__kamitsubakiObserverBriefCacheV3';
const DEV_API_STORAGE_KEY = 'kamitsubaki:observer-dev-api:v1';
const VISIBLE_SOURCES_COLLAPSED = 4;
const SVG_NS = 'http://www.w3.org/2000/svg';

const DEV_PRESETS = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-chat' },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
  },
  siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
};

const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let turnstileScriptPromise = null;

function loadTurnstileApi() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.turnstile && typeof window.turnstile.render === 'function') {
    return Promise.resolve(window.turnstile);
  }
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve) => {
      const existing = document.querySelector('script[data-obs-turnstile-script]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.turnstile || null), { once: true });
        existing.addEventListener('error', () => resolve(null), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = TURNSTILE_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.dataset.obsTurnstileScript = 'true';
      script.addEventListener('load', () => resolve(window.turnstile || null), { once: true });
      script.addEventListener('error', () => resolve(null), { once: true });
      document.head.append(script);
    });
  }
  return turnstileScriptPromise;
}

function formatRelativeThreadTime(isoText, locale) {
  if (!isoText) return '';
  const parsed = Date.parse(String(isoText).replace(' ', 'T') + (String(isoText).endsWith('Z') ? '' : 'Z'));
  if (!Number.isFinite(parsed)) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - parsed) / 60000));
  const lang = String(locale || 'zh').toLowerCase();
  if (diffMin < 1) return lang.startsWith('en') ? 'just now' : lang.startsWith('ja') ? 'たった今' : '刚刚';
  if (diffMin < 60) return lang.startsWith('en') ? `${diffMin}m` : lang.startsWith('ja') ? `${diffMin}分前` : `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return lang.startsWith('en') ? `${diffHour}h` : lang.startsWith('ja') ? `${diffHour}時間前` : `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return lang.startsWith('en') ? `${diffDay}d` : lang.startsWith('ja') ? `${diffDay}日前` : `${diffDay}天前`;
  return new Date(parsed).toISOString().slice(0, 10);
}

function isLocalDevHost() {
  const host = window.location.hostname;
  return host === '127.0.0.1' || host === 'localhost';
}

function readDevModelConfig() {
  if (!isLocalDevHost()) return null;
  try {
    const raw = window.localStorage.getItem(DEV_API_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.baseUrl && parsed?.apiKey) {
      return {
        baseUrl: String(parsed.baseUrl).trim(),
        apiKey: String(parsed.apiKey).trim(),
        model: String(parsed.model || 'deepseek-chat').trim(),
      };
    }
  } catch {
    // Ignore storage parse failure.
  }
  return null;
}

export function normalizeLocalPath(rawHref) {
  if (!rawHref) return '';
  try {
    const parsed = new URL(rawHref, window.location.origin);
    if (parsed.origin !== window.location.origin) return '';
    const cleaned = parsed.pathname.replace(/\/+$/u, '');
    return cleaned ? `${cleaned}/` : '/';
  } catch {
    return '';
  }
}

export function isSamePageUrl(rawHref) {
  const targetPath = normalizeLocalPath(rawHref);
  if (!targetPath) return false;
  return targetPath === normalizeLocalPath(window.location.href);
}

/**
 * Pure-DOM refined monoline glyph fallback for entity cards when no artwork image is available.
 */
export function createKindGlyph(kind) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.45');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('obs-kind-glyph');

  const addPath = (d) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  };
  const addCircle = (cx, cy, r) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', String(cx));
    c.setAttribute('cy', String(cy));
    c.setAttribute('r', String(r));
    svg.append(c);
  };

  if (kind === 'work-track' || kind === 'work-release') {
    addCircle(10, 10, 6.2);
    addCircle(10, 10, 1.8);
    addPath('M10 3.8v1.2');
  } else if (kind === 'live-event') {
    addPath('M10 3.2l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z');
  } else if (kind === 'virtual-avatar' || kind === 'person' || kind === 'unit' || kind === 'software-voice') {
    addCircle(10, 7.2, 2.8);
    addPath('M4.8 16c.8-2.6 2.9-4 5.2-4s4.4 1.4 5.2 4');
  } else if (kind === 'project' || kind === 'lore-concept' || kind === 'organization') {
    addPath('M10 3.4L16.2 7v6L10 16.6 3.8 13V7z');
    addPath('M10 3.4v13.2M3.8 7l6.2 3.5L16.2 7');
  } else {
    addPath('M5 4.2h7.5L15 6.7v9.1H5z');
    addPath('M7.5 9.5h5M7.5 12.5h3.5');
  }
  return svg;
}

export function createEntityMediaSlot(item, className = 'obs-entity-card__media') {
  const slot = document.createElement('span');
  slot.className = className;
  slot.setAttribute('aria-hidden', 'true');

  const rawImage = typeof item?.image === 'string' ? item.image.trim() : '';
  if (rawImage && (/^\/[^/]/u.test(rawImage) || /^https?:\/\//iu.test(rawImage))) {
    const img = document.createElement('img');
    img.src = rawImage;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => {
      slot.replaceChildren(createKindGlyph(item?.kind));
      slot.classList.add('is-glyph');
    });
    slot.append(img);
  } else {
    slot.classList.add('is-glyph');
    slot.append(createKindGlyph(item?.kind));
  }
  return slot;
}

function getPageBriefCache() {
  if (!window[BRIEF_CACHE_KEY]) {
    window[BRIEF_CACHE_KEY] = new Map();
  }
  return window[BRIEF_CACHE_KEY];
}

export async function fetchObserverPageBrief(apiBase, locale, pageContext) {
  const key = `${locale}::${pageContext.url}::${pageContext.contentHash}`;
  const cache = getPageBriefCache();
  if (cache.has(key)) return cache.get(key);

  const pending = fetch(`${apiBase}/api/ai/v2/observer/page-brief`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      ...pageContext,
      locale,
      text: String(pageContext.text || '').slice(0, 4500),
    }),
  })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);

  cache.set(key, pending);
  return pending;
}

export function jumpToArticleAnchor(anchor) {
  if (!anchor) return false;
  const cleanId = String(anchor).replace(/^#/, '');
  const decodedId = (() => {
    try {
      return decodeURIComponent(cleanId);
    } catch {
      return cleanId;
    }
  })();
  const target = document.getElementById(decodedId) || document.getElementById(cleanId);
  if (!target) return false;

  // If the anchor is a collapsed ReaderDisclosure <details> or inside one, open it first.
  const parentDetails =
    target instanceof HTMLDetailsElement ? target : target.closest('details.reader-disclosure');
  if (parentDetails instanceof HTMLDetailsElement && !parentDetails.open) {
    parentDetails.open = true;
    parentDetails.dataset.expanded = 'true';
  }

  // On mobile/tablet overlay viewports, close the drawer first so the target section is visible.
  if (window.innerWidth < 1024 && document.documentElement.dataset.observerRailOpen === 'true') {
    window.dispatchEvent(new CustomEvent('wiki:close-observer', { detail: { restoreFocus: false } }));
  }

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const rect = target.getBoundingClientRect();
  const topOffset = 88;
  const destinationY = Math.max(0, window.scrollY + rect.top - topOffset);

  window.scrollTo({
    top: destinationY,
    behavior: reduced ? 'auto' : 'smooth',
  });

  target.classList.remove('obs-anchor-flash');
  void target.offsetWidth;
  target.classList.add('obs-anchor-flash');
  window.setTimeout(() => target.classList.remove('obs-anchor-flash'), 1800);
  return true;
}

function createArchiveRecordList(
  items,
  locale,
  { headingText = '', currentPageBadge = '当前页面', onLinkClick = null } = {},
) {
  const wrap = document.createElement('div');
  wrap.className = 'obs-records-wrap';

  if (headingText) {
    const label = document.createElement('div');
    label.className = 'obs-section-label';
    label.textContent = headingText;
    wrap.append(label);
  }

  const list = document.createElement('div');
  list.className = 'obs-entity-cards';

  items.slice(0, 4).forEach((item, idx) => {
    if (!item?.url || !item?.title) return;
    const isCurrent = isSamePageUrl(item.url);
    const card = document.createElement('a');
    card.className = 'obs-entity-card';
    card.style.setProperty('--obs-stagger', `${idx * 36}ms`);
    card.href = item.url;
    if (isCurrent) {
      card.dataset.currentPage = 'true';
      card.setAttribute('aria-current', 'page');
    }

    const media = createEntityMediaSlot(item, 'obs-entity-card__media');
    const body = document.createElement('div');
    body.className = 'obs-entity-card__body';

    const head = document.createElement('div');
    head.className = 'obs-entity-card__head';

    const title = document.createElement('strong');
    title.className = 'obs-entity-card__title';
    title.textContent = convertAiResponseText(item.title, locale);
    head.append(title);

    if (isCurrent) {
      const badge = document.createElement('span');
      badge.className = 'obs-entity-card__current';
      badge.textContent = convertAiResponseText(currentPageBadge, locale);
      head.append(badge);
    } else {
      const arrow = document.createElement('span');
      arrow.className = 'obs-entity-card__arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      head.append(arrow);
    }

    body.append(head);

    const metaParts = [];
    if (item.relationLabel) metaParts.push(convertAiResponseText(item.relationLabel, locale));
    if (item.year && !String(item.subtitle || '').includes(item.year)) metaParts.push(item.year);
    else if (item.subtitle) metaParts.push(convertAiResponseText(item.subtitle, locale));

    if (metaParts.length) {
      const meta = document.createElement('div');
      meta.className = 'obs-entity-card__meta';
      meta.textContent = metaParts.join(' · ');
      body.append(meta);
    }

    if (item.reason) {
      const reason = document.createElement('p');
      reason.className = 'obs-entity-card__reason';
      reason.textContent = convertAiResponseText(item.reason, locale);
      body.append(reason);
    }

    card.append(media, body);
    if (typeof onLinkClick === 'function') {
      card.addEventListener('click', (event) => onLinkClick(event, item.url));
    }
    list.append(card);
  });

  wrap.append(list);
  return wrap;
}

function createSkeletonProse() {
  const wrap = document.createElement('div');
  wrap.className = 'obs-skeleton';
  wrap.setAttribute('aria-hidden', 'true');
  for (const width of ['86%', '100%', '64%']) {
    const line = document.createElement('span');
    line.className = 'obs-skeleton__line';
    line.style.width = width;
    wrap.append(line);
  }
  return wrap;
}

function enhanceRenderedMarkdown(
  fragment,
  { sourcesById, locale, copy = {}, onCiteEnter, onCiteLeave, onSmartLinkClick },
) {
  // 1. Wrap markdown tables inside horizontal scroll containers so 3-4 col tables never overflow.
  fragment.querySelectorAll('table').forEach((table) => {
    if (table.parentElement?.classList.contains('obs-table-scroll')) return;
    const scroller = document.createElement('div');
    scroller.className = 'obs-table-scroll';
    table.replaceWith(scroller);
    scroller.append(table);
  });

  // 1b. Enhance fenced code blocks with language badge and copy button.
  fragment.querySelectorAll('pre').forEach((pre) => {
    if (pre.parentElement?.classList.contains('obs-code-block')) return;
    const codeEl = pre.querySelector('code');
    const langMatch = codeEl?.className?.match(/language-([a-z0-9_-]+)/iu);
    const langLabel = langMatch ? langMatch[1].toLowerCase() : 'code';

    const wrap = document.createElement('div');
    wrap.className = 'obs-code-block';

    const head = document.createElement('div');
    head.className = 'obs-code-block__head';

    const langSpan = document.createElement('span');
    langSpan.className = 'obs-code-block__lang';
    langSpan.textContent = langLabel;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'obs-code-block__copy';
    const setCopyButtonContent = (isDone) => {
      const icon = createIcon(isDone ? 'check' : 'copy', { width: 12, height: 12 }, document);
      const label = document.createElement('span');
      label.textContent = isDone ? copy.codeCopied || '已复制' : copy.copyCode || '复制代码';
      copyBtn.replaceChildren(icon, label);
      copyBtn.classList.toggle('is-copied', isDone);
    };
    setCopyButtonContent(false);
    copyBtn.addEventListener('click', async () => {
      const rawCode = codeEl?.textContent ?? pre.textContent ?? '';
      try {
        await navigator.clipboard.writeText(rawCode.trimEnd());
        setCopyButtonContent(true);
        window.setTimeout(() => setCopyButtonContent(false), 1500);
      } catch {
        // Clipboard unavailable.
      }
    });

    head.append(langSpan, copyBtn);
    pre.replaceWith(wrap);
    wrap.append(head, pre);
  });

  // 2. Enhance inline markdown links (internal wiki links, in-page anchors, external links).
  fragment.querySelectorAll('a[href]').forEach((anchor) => {
    const href = anchor.getAttribute('href') || '';
    if (!href) return;
    anchor.classList.add('obs-inline-link');
    const isExternal = /^https?:/iu.test(href) && !normalizeLocalPath(href);
    if (isExternal) {
      anchor.dataset.external = 'true';
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    } else if (href.startsWith('#') || (isSamePageUrl(href) && href.includes('#'))) {
      anchor.dataset.inPageAnchor = 'true';
    }
    anchor.addEventListener('click', (event) => onSmartLinkClick(event, href));
  });

  // 3. Upgrade inline [S1] / [S1, S2] text references into interactive Perplexity-style citation badges.
  if (sourcesById && sourcesById.size > 0) {
    const citePattern = /\[S(\d+)(?:\s*[,，、]\s*S?(\d+))*\]/gu;
    const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let current = walker.nextNode();
    while (current) {
      const parent = current.parentElement;
      if (
        parent &&
        !parent.closest('a, code, pre') &&
        current.nodeValue &&
        current.nodeValue.includes('[S')
      ) {
        textNodes.push(current);
      }
      current = walker.nextNode();
    }

    for (const node of textNodes) {
      const raw = node.nodeValue || '';
      citePattern.lastIndex = 0;
      let lastIndex = 0;
      let matchedAny = false;
      const replacement = document.createDocumentFragment();
      let match = citePattern.exec(raw);

      while (match) {
        const nums = [...match[0].matchAll(/\d+/gu)].map((m) => m[0]);
        const validSources = nums
          .map((num) => ({ num, src: sourcesById.get(`S${num}`) }))
          .filter((entry) => Boolean(entry.src));

        if (validSources.length > 0) {
          matchedAny = true;
          if (match.index > lastIndex) {
            replacement.append(document.createTextNode(raw.slice(lastIndex, match.index)));
          }
          validSources.forEach(({ num, src }) => {
            const badge = document.createElement('a');
            badge.className = 'obs-cite';
            badge.href = src.url;
            badge.dataset.citeId = src.id;
            badge.textContent = num;
            badge.setAttribute(
              'aria-label',
              `[${src.id}] ${convertAiResponseText(src.title, locale)}`,
            );
            const isExternal = /^https?:/iu.test(src.url) && !normalizeLocalPath(src.url);
            if (isExternal) {
              badge.target = '_blank';
              badge.rel = 'noopener noreferrer';
            }
            badge.addEventListener('mouseenter', () => onCiteEnter?.(badge, src));
            badge.addEventListener('focus', () => onCiteEnter?.(badge, src));
            badge.addEventListener('mouseleave', () => onCiteLeave?.());
            badge.addEventListener('blur', () => onCiteLeave?.());
            badge.addEventListener('click', (event) => onSmartLinkClick(event, src.url));
            replacement.append(badge);
          });
          lastIndex = match.index + match[0].length;
        }
        match = citePattern.exec(raw);
      }

      if (matchedAny) {
        if (lastIndex < raw.length) {
          replacement.append(document.createTextNode(raw.slice(lastIndex)));
        }
        node.replaceWith(replacement);
      }
    }
  }
}

function initObserverSidebar(rail) {
  if (!(rail instanceof HTMLElement) || rail.dataset.initialized === 'true') return;
  rail.dataset.initialized = 'true';

  const copy = JSON.parse(rail.dataset.copy || '{}');
  const locale = rail.dataset.locale || document.documentElement.lang || 'zh';
  const apiBase = rail.dataset.apiBase || 'https://api.kamitsubaki.wiki';
  const scrim = document.querySelector('[data-obs-rail-scrim]');
  const grabber = rail.querySelector('[data-obs-rail-grabber]');
  const railHeader = rail.querySelector('.obs-rail__header');
  const railHeadAvatar = rail.querySelector('[data-obs-rail-avatar]');
  const closeBtn = rail.querySelector('[data-obs-rail-close]');
  const fullscreenLink = rail.querySelector('[data-obs-rail-fullscreen]');
  const newBtn = rail.querySelector('[data-obs-rail-new]');
  const historyToggleBtn = rail.querySelector('[data-obs-history-toggle]');
  const historyCountBadge = rail.querySelector('[data-obs-history-count]');
  const historyPanel = rail.querySelector('[data-obs-history-panel]');
  const historyListEl = rail.querySelector('[data-obs-history-list]');
  const historyClearBtn = rail.querySelector('[data-obs-history-clear]');
  const historyGuestHint = rail.querySelector('[data-obs-history-guest-hint]');
  const accountBar = rail.querySelector('[data-obs-account-bar]');
  const accountDot = rail.querySelector('[data-obs-account-dot]');
  const accountText = rail.querySelector('[data-obs-account-text]');
  const accountLoginLink = rail.querySelector('[data-obs-account-login]');
  const noticeBar = rail.querySelector('[data-obs-notice]');
  const contextLabel = rail.querySelector('[data-obs-rail-context]');
  const streamShell = rail.querySelector('.obs-rail__stream-shell');
  const streamWrap = rail.querySelector('[data-obs-rail-stream]');
  const scrollLatestBtn = rail.querySelector('[data-obs-scroll-latest]');
  const scrollLatestLabel = rail.querySelector('[data-obs-scroll-latest-label]');
  const citePopover = rail.querySelector('[data-obs-cite-popover]');
  const archiveBox = rail.querySelector('[data-obs-rail-archive]');
  const archiveBody = rail.querySelector('[data-obs-rail-archive-body]');
  const welcomeBox = rail.querySelector('[data-obs-rail-welcome]');
  const followupsRoot = rail.querySelector('[data-obs-rail-followups]');
  const modeGroup = rail.querySelector('[data-obs-rail-mode]');
  const devToggleBtn = rail.querySelector('[data-obs-dev-toggle]');
  const devLabel = rail.querySelector('[data-obs-dev-label]');
  const devPanel = rail.querySelector('[data-obs-dev-panel]');
  const devUrlInput = rail.querySelector('[data-obs-dev-url]');
  const devModelInput = rail.querySelector('[data-obs-dev-model]');
  const devKeyInput = rail.querySelector('[data-obs-dev-key]');
  const devSaveBtn = rail.querySelector('[data-obs-dev-save]');
  const devClearBtn = rail.querySelector('[data-obs-dev-clear]');
  const form = rail.querySelector('[data-obs-rail-form]');
  const input = rail.querySelector('[data-obs-rail-input]');
  const sendBtn = rail.querySelector('[data-obs-rail-send]');
  const stopBtn = rail.querySelector('[data-obs-rail-stop]');
  const charCountEl = rail.querySelector('[data-obs-char-count]');

  let isOpen = false;
  let isComposing = false;
  let activeController = null;
  let activeStreamBuffer = null;
  let conversationId = '';
  let briefLoadedKey = '';
  let releaseScroll = null;
  let lastTrigger = null;
  let autoFollowScroll = true;
  let popoverHideTimer = 0;
  let isPopoverActive = false;
  let highlightedSourceChip = null;
  let bootstrapLoadedAt = 0;
  let bootstrapState = {
    isLoggedIn: false,
    viewer: { kind: 'anonymous' },
    quota: null,
    turnstile: { siteKey: '', enforced: false, requiredForAnonymous: false },
    capabilities: {
      observerEnabled: true,
      pageBriefEnabled: true,
      webSearchAllowedByAdmin: true,
      webSearchEnabled: true,
    },
    notice: '',
    recentThreads: [],
  };
  let historyDirty = true;

  const history = [];
  const persistedTurns = [];

  const localeRequest = buildAiLocaleRequest(locale);

  const applyServerCapabilities = () => {
    const caps = bootstrapState.capabilities || {};
    const hasLocalDevOverride = Boolean(readDevModelConfig());
    const paused = caps.observerEnabled === false && !hasLocalDevOverride;

    // Sync textarea maxLength dynamically with admin policy
    const maxLen = Number(bootstrapState.quota?.messageMaxLength || 0);
    if (input instanceof HTMLTextAreaElement && maxLen >= 200 && maxLen <= 4000) {
      input.maxLength = maxLen;
    }

    // Sync web search mode button with admin policy
    const webBtn = modeGroup?.querySelector('[data-obs-mode-opt="forced"]');
    const siteBtn = modeGroup?.querySelector('[data-obs-mode-opt="site"]');
    if (webBtn instanceof HTMLButtonElement) {
      const allowWeb = caps.webSearchAllowedByAdmin !== false;
      webBtn.disabled = !allowWeb;
      webBtn.title = allowWeb ? '' : '后台暂未开放联网模式';
      if (!allowWeb && modeGroup?.dataset.value === 'forced') {
        modeGroup.dataset.value = 'site';
        webBtn.setAttribute('aria-checked', 'false');
        siteBtn?.setAttribute('aria-checked', 'true');
      }
    }

    // Sync maintenance / announcement banner & composer availability
    const noticeText = paused
      ? '观测助手当前处于后台维护暂停状态，暂不接收实时提问；你仍可直接浏览全站词条与历史记录。'
      : String(bootstrapState.notice || '').trim();
    if (noticeBar instanceof HTMLElement) {
      if (noticeText) {
        noticeBar.textContent = convertAiResponseText(noticeText, localeRequest.locale);
        noticeBar.dataset.kind = paused ? 'maintenance' : 'info';
        noticeBar.hidden = false;
      } else {
        noticeBar.hidden = true;
      }
    }
    if (input instanceof HTMLTextAreaElement) {
      input.disabled = paused;
    }
    syncComposerState();
  };

  const syncComposerState = () => {
    if (!(input instanceof HTMLTextAreaElement)) return;
    const len = input.value.length;
    const maxLen = input.maxLength > 0 ? input.maxLength : 2000;
    const paused = Boolean(input.disabled);
    if (sendBtn instanceof HTMLButtonElement) {
      sendBtn.disabled = paused || !input.value.trim();
    }
    if (charCountEl instanceof HTMLElement) {
      if (len >= Math.floor(maxLen * 0.7)) {
        charCountEl.textContent = `${len}/${maxLen}`;
        charCountEl.dataset.warn = String(len >= Math.floor(maxLen * 0.9));
        charCountEl.hidden = false;
      } else {
        charCountEl.hidden = true;
      }
    }
  };

  const renderAccountQuotaBar = () => {
    if (!(accountBar instanceof HTMLElement) || !(accountText instanceof HTMLElement)) return;
    const quota = bootstrapState.quota;
    if (!quota) {
      accountBar.hidden = true;
      return;
    }
    const isLoggedIn = Boolean(bootstrapState.isLoggedIn);
    if (accountDot instanceof HTMLElement) {
      accountDot.dataset.loggedIn = String(isLoggedIn);
    }
    if (isLoggedIn) {
      const displayName = String(bootstrapState.viewer?.displayName || 'Observer').slice(0, 16);
      const tpl = String(copy.accountUserQuota || '{name} · 今日余 {rem}/{limit}');
      accountText.textContent = convertAiResponseText(
        tpl
          .replace('{name}', displayName)
          .replace('{rem}', String(quota.remaining ?? 0))
          .replace('{limit}', String(quota.limit ?? 120)),
        localeRequest.locale,
      );
      if (accountLoginLink instanceof HTMLElement) accountLoginLink.hidden = true;
    } else {
      const tpl = String(copy.accountGuestQuota || '游客 · 免费余 {rem}/{limit}');
      accountText.textContent = convertAiResponseText(
        tpl
          .replace('{rem}', String(quota.remaining ?? 0))
          .replace('{limit}', String(quota.limit ?? 5)),
        localeRequest.locale,
      );
      if (accountLoginLink instanceof HTMLElement) accountLoginLink.hidden = false;
    }
    accountBar.hidden = false;
  };

  const updateHistoryBadge = (threads) => {
    if (!(historyCountBadge instanceof HTMLElement)) return;
    const count = Array.isArray(threads) ? threads.length : 0;
    historyCountBadge.textContent = String(count);
    historyCountBadge.hidden = count <= 0;
  };

  const hydrateBootstrap = async ({ force = false } = {}) => {
    const stale = Date.now() - bootstrapLoadedAt > 30_000;
    if (bootstrapLoadedAt > 0 && !force && !stale) return bootstrapState;
    try {
      const res = await fetch(`${apiBase}/api/ai/v2/observer/bootstrap`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(12_000) : undefined,
      });
      if (!res.ok) return bootstrapState;
      const data = await res.json();
      bootstrapState = {
        isLoggedIn: Boolean(data?.isLoggedIn),
        viewer: data?.viewer || { kind: 'anonymous' },
        quota: data?.quota || null,
        turnstile: data?.turnstile || { siteKey: '', enforced: false, requiredForAnonymous: false },
        capabilities: data?.capabilities || bootstrapState.capabilities,
        notice: String(data?.notice || ''),
        recentThreads: Array.isArray(data?.recentThreads) ? data.recentThreads : [],
      };
      bootstrapLoadedAt = Date.now();
      historyDirty = false;
      renderAccountQuotaBar();
      applyServerCapabilities();
      updateHistoryBadge(bootstrapState.recentThreads);
      if (historyGuestHint instanceof HTMLElement) {
        historyGuestHint.hidden = bootstrapState.isLoggedIn;
      }
      if (historyPanel instanceof HTMLElement && !historyPanel.hidden) {
        renderHistoryList(bootstrapState.recentThreads);
      }
    } catch {
      // Keep graceful offline/dev fallback.
    }
    return bootstrapState;
  };

  const renderHistoryList = (threads) => {
    if (!(historyListEl instanceof HTMLElement)) return;
    historyListEl.replaceChildren();
    const list = Array.isArray(threads) ? threads : [];
    updateHistoryBadge(list);
    if (historyClearBtn instanceof HTMLElement) {
      historyClearBtn.hidden = list.length === 0;
    }
    if (!list.length) {
      const empty = document.createElement('p');
      empty.className = 'obs-history-panel__empty';
      empty.textContent = convertAiResponseText(
        copy.historyEmpty || '暂无历史记录，发起一次提问后会自动归档。',
        localeRequest.locale,
      );
      historyListEl.append(empty);
      return;
    }

    for (const thread of list) {
      const row = document.createElement('div');
      row.className = 'obs-history-item';
      if (thread.id && thread.id === conversationId) {
        row.dataset.active = 'true';
      }

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'obs-history-item__open';

      const titleEl = document.createElement('strong');
      titleEl.className = 'obs-history-item__title';
      titleEl.textContent = convertAiResponseText(thread.title || '观测记录', localeRequest.locale);

      const metaParts = [];
      if (thread.lastPageTitle) metaParts.push(convertAiResponseText(thread.lastPageTitle, localeRequest.locale));
      const relTime = formatRelativeThreadTime(thread.updatedAt, localeRequest.locale);
      if (relTime) metaParts.push(relTime);
      const metaEl = document.createElement('span');
      metaEl.className = 'obs-history-item__meta';
      metaEl.textContent = metaParts.join(' · ');

      openBtn.append(titleEl, metaEl);
      openBtn.addEventListener('click', () => {
        void openSavedThread(thread.id);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'obs-history-item__del';
      delBtn.ariaLabel = copy.deleteThread || '删除记录';
      delBtn.title = copy.deleteThread || '删除记录';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', async (event) => {
        event.stopPropagation();
        row.classList.add('is-removing');
        try {
          const [res] = await Promise.all([
            fetch(`${apiBase}/api/ai/v2/observer/threads/${encodeURIComponent(thread.id)}`, {
              method: 'DELETE',
              credentials: 'include',
            }),
            new Promise((resolve) => window.setTimeout(resolve, 150)),
          ]);
          if (res.ok) {
            bootstrapState.recentThreads = bootstrapState.recentThreads.filter((item) => item.id !== thread.id);
            renderHistoryList(bootstrapState.recentThreads);
            if (conversationId === thread.id) {
              newBtn?.click();
            }
          } else {
            row.classList.remove('is-removing');
          }
        } catch {
          row.classList.remove('is-removing');
        }
      });

      row.append(openBtn, delBtn);
      historyListEl.append(row);
    }
  };

  const refreshHistoryList = async () => {
    try {
      const res = await fetch(`${apiBase}/api/ai/v2/observer/threads?limit=25`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const data = await res.json();
      bootstrapState.recentThreads = Array.isArray(data?.threads) ? data.threads : [];
      bootstrapState.isLoggedIn = Boolean(data?.isLoggedIn);
      historyDirty = false;
      if (historyGuestHint instanceof HTMLElement) {
        historyGuestHint.hidden = bootstrapState.isLoggedIn;
      }
      renderHistoryList(bootstrapState.recentThreads);
    } catch {
      // Offline fallback.
    }
  };

  const openSavedThread = async (threadId) => {
    if (!threadId || !(streamWrap instanceof HTMLElement)) return;
    try {
      const res = await fetch(`${apiBase}/api/ai/v2/observer/threads/${encodeURIComponent(threadId)}`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const rawMessages = Array.isArray(data?.messages) ? data.messages : [];
      const pairedTurns = [];
      const pairedHistory = [];
      for (let i = 0; i < rawMessages.length; i += 1) {
        const msg = rawMessages[i];
        if (msg.role === 'user') {
          pairedHistory.push({ role: 'user', content: msg.content });
          const next = rawMessages[i + 1];
          if (next && next.role === 'assistant') {
            pairedHistory.push({ role: 'assistant', content: String(next.content || '').slice(0, 3000) });
            pairedTurns.push({
              prompt: msg.content,
              answer: next.content,
              steps: Array.isArray(next.toolTrace)
                ? next.toolTrace.map((t) => ({
                    toolName: t.toolName || '',
                    label: t.label || t.toolName || 'Archive',
                    query: typeof t.query === 'string' ? t.query : '',
                    count: typeof t.count === 'number' ? t.count : null,
                    durationMs: typeof t.durationMs === 'number' ? t.durationMs : null,
                    meta:
                      typeof t.durationMs === 'number' && t.durationMs > 0
                        ? `${typeof t.count === 'number' ? `${t.count} · ` : ''}${t.durationMs}ms`
                        : '✓',
                  }))
                : [],
              sources: Array.isArray(next.sources) ? next.sources : [],
              recommendations: Array.isArray(next.recommendations) ? next.recommendations : [],
              followups: Array.isArray(next.followups) ? next.followups : [],
              media: Array.isArray(next.media) ? next.media : [],
            });
            i += 1;
          }
        }
      }

      activeController?.abort();
      hideCitePopover();
      history.length = 0;
      persistedTurns.length = 0;
      streamWrap.querySelectorAll('.obs-turn, .obs-nav-divider').forEach((n) => n.remove());

      if (historyPanel instanceof HTMLElement) historyPanel.hidden = true;
      historyToggleBtn?.setAttribute('aria-expanded', 'false');

      await renderRestoredTurns({
        conversationId: String(data?.thread?.id || threadId),
        history: pairedHistory,
        turns: pairedTurns,
        lastPath: normalizeLocalPath(window.location.href),
        keepOpenOnNav: false,
      });
      persistSession({ keepOpenOnNav: false });
      renderHistoryList(bootstrapState.recentThreads);
    } catch {
      // Ignore transient failure.
    }
  };

  const getOpenButtons = () => Array.from(document.querySelectorAll('[data-obs-rail-open]'));

  const persistSession = ({ keepOpenOnNav = false } = {}) => {
    const ctx = extractWikiPageContext(rail);
    const cleanTitle = String(ctx.title || document.title || '')
      .replace(/\s*·\s*Kamitsubaki.*$/iu, '')
      .trim();
    const draftText = input instanceof HTMLTextAreaElement ? input.value : '';
    const retrievalMode = modeGroup?.dataset.value === 'forced' ? 'forced' : 'site';
    const currentReturnUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const boundCtx = ctx.kind !== 'home' && cleanTitle
      ? { title: cleanTitle, url: ctx.url || window.location.pathname }
      : null;

    writeObserverSession({
      locale,
      conversationId,
      history: history.slice(-10),
      turns: persistedTurns.slice(-8),
      lastPath: normalizeLocalPath(window.location.href),
      lastTitle: cleanTitle,
      keepOpenOnNav: Boolean(keepOpenOnNav),
      draft: draftText,
      retrievalMode,
      returnUrl: currentReturnUrl,
      returnTitle: cleanTitle,
      boundPageContext: boundCtx,
      updatedAt: Date.now(),
    });
  };

  const hideCitePopover = () => {
    if (popoverHideTimer) {
      window.clearTimeout(popoverHideTimer);
      popoverHideTimer = 0;
    }
    isPopoverActive = false;
    if (citePopover instanceof HTMLElement) {
      citePopover.hidden = true;
      delete citePopover.dataset.instant;
    }
    if (highlightedSourceChip instanceof HTMLElement) {
      highlightedSourceChip.classList.remove('is-highlighted');
      highlightedSourceChip = null;
    }
  };

  const showCitePopover = (badgeEl, src, turnEl) => {
    if (!(citePopover instanceof HTMLElement) || !(badgeEl instanceof HTMLElement)) return;
    if (popoverHideTimer) {
      window.clearTimeout(popoverHideTimer);
      popoverHideTimer = 0;
    }
    const wasActive = isPopoverActive && !citePopover.hidden;
    isPopoverActive = true;

    // Highlight matching source reference chip inside this turn.
    if (highlightedSourceChip instanceof HTMLElement) {
      highlightedSourceChip.classList.remove('is-highlighted');
      highlightedSourceChip = null;
    }
    if (turnEl instanceof HTMLElement && src.id) {
      const chip = turnEl.querySelector(`[data-source-ref-id="${CSS.escape(src.id)}"]`);
      if (chip instanceof HTMLElement) {
        chip.classList.add('is-highlighted');
        highlightedSourceChip = chip;
      }
    }

    citePopover.replaceChildren();
    const head = document.createElement('div');
    head.className = 'obs-cite-popover__head';
    const idTag = document.createElement('span');
    idTag.className = 'obs-cite-popover__id';
    idTag.textContent = `[${src.id}]`;
    const titleEl = document.createElement('strong');
    titleEl.className = 'obs-cite-popover__title';
    titleEl.textContent = convertAiResponseText(src.title || '', localeRequest.locale);
    head.append(idTag, titleEl);
    citePopover.append(head);

    const localizedKind = formatEntityKindLabel(src.kind, localeRequest.locale);
    if (localizedKind || src.year) {
      const meta = document.createElement('div');
      meta.className = 'obs-cite-popover__meta';
      meta.textContent = [localizedKind, src.year]
        .filter(Boolean)
        .map((v) => convertAiResponseText(v, localeRequest.locale))
        .join(' · ');
      citePopover.append(meta);
    }

    const cleanedSnippet = cleanArchiveSnippet(src.snippet);
    if (cleanedSnippet) {
      const snippetEl = document.createElement('p');
      snippetEl.className = 'obs-cite-popover__snippet';
      snippetEl.textContent = convertAiResponseText(cleanedSnippet, localeRequest.locale);
      citePopover.append(snippetEl);
    }

    const isExternal = /^https?:/iu.test(src.url || '') && !normalizeLocalPath(src.url);
    const foot = document.createElement('div');
    foot.className = 'obs-cite-popover__foot';
    foot.textContent = isExternal
      ? copy.citeExternalHint || '打开外部参考 ↗'
      : copy.citeOpenHint || '点击前往词条 ↗';
    citePopover.append(foot);

    if (wasActive) {
      citePopover.dataset.instant = 'true';
    } else {
      delete citePopover.dataset.instant;
    }
    citePopover.hidden = false;
    const shell = citePopover.parentElement;
    if (!(shell instanceof HTMLElement)) return;
    const shellRect = shell.getBoundingClientRect();
    const badgeRect = badgeEl.getBoundingClientRect();
    const popRect = citePopover.getBoundingClientRect();

    const padding = 12;
    let left = badgeRect.left - shellRect.left + badgeRect.width / 2 - popRect.width / 2;
    left = Math.max(padding, Math.min(left, shellRect.width - popRect.width - padding));

    let placement = 'top';
    let top = badgeRect.top - shellRect.top - popRect.height - 8;
    if (top < padding) {
      placement = 'bottom';
      top = badgeRect.bottom - shellRect.top + 8;
    }

    citePopover.dataset.placement = placement;
    citePopover.style.left = `${Math.round(left)}px`;
    citePopover.style.top = `${Math.round(top)}px`;
  };

  const scheduleHideCitePopover = () => {
    if (popoverHideTimer) window.clearTimeout(popoverHideTimer);
    popoverHideTimer = window.setTimeout(hideCitePopover, 120);
  };

  const handleSmartLinkClick = (event, rawHref) => {
    if (!rawHref) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1) {
      return;
    }

    let parsed;
    try {
      parsed = new URL(rawHref, window.location.href);
    } catch {
      return;
    }

    // External origin: let native target="_blank" handle it.
    if (parsed.origin !== window.location.origin) {
      return;
    }

    const samePage =
      normalizeLocalPath(parsed.href) === normalizeLocalPath(window.location.href);

    // Same page with #anchor -> smooth in-page anchor jump with auto-expanded disclosure & highlight.
    if (samePage && parsed.hash) {
      event.preventDefault();
      hideCitePopover();
      if (!jumpToArticleAnchor(parsed.hash)) {
        window.location.hash = parsed.hash;
      }
      return;
    }

    // Same page without #anchor -> smooth scroll to top instead of pointless reload.
    if (samePage) {
      event.preventDefault();
      hideCitePopover();
      if (window.innerWidth < 1024 && isOpen) {
        setOpen(false, { focus: false, restoreFocus: false });
      }
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      return;
    }

    // Cross-page internal wiki navigation -> persist conversation and keep desktop rail open seamlessly!
    hideCitePopover();
    persistSession({ keepOpenOnNav: window.innerWidth >= 1024 });
  };

  const syncScrollLock = () => {
    const needsLock = isOpen && window.innerWidth < 1024;
    if (needsLock && !releaseScroll) {
      releaseScroll = lockModalScroll();
    } else if (!needsLock && releaseScroll) {
      releaseScroll();
      releaseScroll = null;
    }
  };

  const syncContextDisplay = () => {
    const ctx = extractWikiPageContext(rail);
    if (contextLabel) {
      const cleanTitle = String(ctx.title || document.title || '')
        .replace(/\s*·\s*Kamitsubaki.*$/iu, '')
        .trim();
      contextLabel.textContent =
        ctx.kind === 'home'
          ? copy.contextHome || 'Full archive'
          : `${copy.contextPrefix || ''}${cleanTitle}`;
    }
    return ctx;
  };

  const renderFollowupButtons = (container, prompts, { compact = true } = {}) => {
    if (!(container instanceof HTMLElement)) return;
    const block = renderFollowupInquiries(prompts, {
      locale: localeRequest.locale,
      compact,
      showHeader: false,
      onSelect: (localized) => {
        void submitPrompt(localized);
      },
      ownerDocument: document,
    });
    if (block) {
      container.replaceChildren(block);
    } else {
      container.replaceChildren();
    }
  };

  // Seed default inquiries for home / non-article routes before page brief loads.
  if (Array.isArray(copy.defaultPrompts) && copy.defaultPrompts.length && followupsRoot) {
    renderFollowupButtons(followupsRoot, copy.defaultPrompts);
  }

  // Local-only live LLM API configuration drawer (strictly enabled on 127.0.0.1 / localhost).
  const syncDevApiUi = () => {
    if (!isLocalDevHost() || !(devToggleBtn instanceof HTMLElement)) return;
    devToggleBtn.hidden = false;
    const saved = readDevModelConfig();
    const active = Boolean(saved?.apiKey && saved?.baseUrl);
    devToggleBtn.dataset.active = String(active);
    if (devLabel) {
      devLabel.textContent = active ? `API · ${saved.model.split('/').pop().slice(0, 12)}` : 'API 调试';
    }
    if (saved) {
      if (devUrlInput instanceof HTMLInputElement && !devUrlInput.value) devUrlInput.value = saved.baseUrl;
      if (devModelInput instanceof HTMLInputElement && !devModelInput.value) devModelInput.value = saved.model;
      if (devKeyInput instanceof HTMLInputElement && !devKeyInput.value) devKeyInput.value = saved.apiKey;
    } else {
      if (devUrlInput instanceof HTMLInputElement && !devUrlInput.value) {
        devUrlInput.value = DEV_PRESETS.deepseek.baseUrl;
      }
      if (devModelInput instanceof HTMLInputElement && !devModelInput.value) {
        devModelInput.value = DEV_PRESETS.deepseek.model;
      }
    }
  };
  syncDevApiUi();

  devToggleBtn?.addEventListener('click', () => {
    if (!(devPanel instanceof HTMLElement)) return;
    const nextOpen = devPanel.hidden;
    devPanel.hidden = !nextOpen;
    devToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    if (nextOpen && devKeyInput instanceof HTMLInputElement) {
      devKeyInput.focus();
    }
  });

  rail.querySelectorAll('[data-obs-preset]').forEach((presetBtn) => {
    presetBtn.addEventListener('click', () => {
      const key = presetBtn.getAttribute('data-obs-preset') || 'deepseek';
      const preset = DEV_PRESETS[key];
      if (!preset) return;
      if (devUrlInput instanceof HTMLInputElement) devUrlInput.value = preset.baseUrl;
      if (devModelInput instanceof HTMLInputElement) devModelInput.value = preset.model;
      if (key === 'ollama' && devKeyInput instanceof HTMLInputElement && !devKeyInput.value) {
        devKeyInput.value = 'ollama';
      }
      devKeyInput?.focus();
    });
  });

  devSaveBtn?.addEventListener('click', () => {
    const baseUrl = devUrlInput instanceof HTMLInputElement ? devUrlInput.value.trim() : '';
    const model =
      devModelInput instanceof HTMLInputElement ? devModelInput.value.trim() || 'deepseek-chat' : 'deepseek-chat';
    const apiKey = devKeyInput instanceof HTMLInputElement ? devKeyInput.value.trim() : '';
    if (!baseUrl || !apiKey) {
      devKeyInput?.focus();
      return;
    }
    try {
      window.localStorage.setItem(DEV_API_STORAGE_KEY, JSON.stringify({ baseUrl, model, apiKey }));
    } catch {
      // Storage unavailable.
    }
    syncDevApiUi();
    if (devPanel instanceof HTMLElement) devPanel.hidden = true;
    devToggleBtn?.setAttribute('aria-expanded', 'false');
    input?.focus({ preventScroll: true });
  });

  devClearBtn?.addEventListener('click', () => {
    try {
      window.localStorage.removeItem(DEV_API_STORAGE_KEY);
    } catch {
      // Storage unavailable.
    }
    if (devKeyInput instanceof HTMLInputElement) devKeyInput.value = '';
    syncDevApiUi();
    if (devPanel instanceof HTMLElement) devPanel.hidden = true;
    devToggleBtn?.setAttribute('aria-expanded', 'false');
  });

  const closeOpenMenus = () => {
    document
      .querySelectorAll('details.home-chrome__menu[open], details.wiki-article-language-menu[open]')
      .forEach((menu) => {
        if (menu instanceof HTMLDetailsElement) menu.open = false;
      });
  };

  const setOpen = (nextOpen, { focus = true, restoreFocus = true, trigger = null, instant = false } = {}) => {
    const targetState = Boolean(nextOpen);
    if (targetState === isOpen) return;

    if (instant) {
      rail.dataset.instant = 'true';
    } else {
      delete rail.dataset.instant;
    }

    if (targetState) {
      lastTrigger =
        trigger instanceof HTMLElement
          ? trigger
          : document.activeElement instanceof HTMLElement && !rail.contains(document.activeElement)
            ? document.activeElement
            : getOpenButtons()[0] || null;
      closeOpenMenus();
      claimFloatingPanel('observer');
    } else {
      hideCitePopover();
    }

    isOpen = targetState;
    rail.classList.remove('is-dragging');
    rail.style.removeProperty('transform');
    if (isOpen && !instant) {
      rail.classList.add('is-entering');
      window.setTimeout(() => rail.classList.remove('is-entering'), 380);
    } else {
      rail.classList.remove('is-entering');
    }
    rail.classList.toggle('is-open', isOpen);
    rail.setAttribute('aria-hidden', String(!isOpen));
    rail.inert = !isOpen;
    scrim?.classList.toggle('is-open', isOpen);
    getOpenButtons().forEach((btn) => btn.setAttribute('aria-expanded', String(isOpen)));
    if (isOpen) {
      document.documentElement.dataset.observerRailOpen = 'true';
    } else {
      delete document.documentElement.dataset.observerRailOpen;
    }

    if (instant) {
      window.requestAnimationFrame(() => {
        delete rail.dataset.instant;
      });
    }

    syncScrollLock();

    if (isOpen) {
      syncContextDisplay();
      syncComposerState();
      void hydrateArchiveCard();
      void hydrateBootstrap();
      if (focus && input instanceof HTMLTextAreaElement && window.innerWidth >= 768) {
        window.requestAnimationFrame(() => input.focus({ preventScroll: true }));
      }
    } else if (restoreFocus) {
      const fallbackBtn = getOpenButtons().find((b) => b.getClientRects().length > 0);
      const target =
        lastTrigger?.isConnected && lastTrigger.getClientRects().length > 0
          ? lastTrigger
          : fallbackBtn;
      target?.focus?.({ preventScroll: true });
    }
  };

  // Close drawer cleanly when any other floating panel (Dashboard, Support, Search, etc.) claims focus.
  onFloatingPanelChange((id) => {
    if (id !== 'observer' && isOpen) {
      setOpen(false, { focus: false, restoreFocus: false });
    }
  });

  document.addEventListener(
    'click',
    (event) => {
      const el = event.target instanceof Element ? event.target : null;
      if (!el) return;
      const openTrigger = el.closest('[data-obs-rail-open]');
      if (openTrigger instanceof HTMLElement) {
        event.preventDefault();
        setOpen(!isOpen, { trigger: openTrigger });
        return;
      }
      if (isOpen && el.closest('[data-search-open]')) {
        setOpen(false, { focus: false, restoreFocus: false });
      }
    },
    true,
  );

  window.addEventListener('resize', syncScrollLock, { passive: true });
  window.addEventListener('pagehide', () => {
    releaseScroll?.();
    releaseScroll = null;
  });

  // Smart sticky scroll + edge fade shadows: respect manual scroll-up while streaming!
  const setScrollLatestVisible = (visible, { hasNew = false } = {}) => {
    if (!(scrollLatestBtn instanceof HTMLElement)) return;
    scrollLatestBtn.dataset.visible = visible ? 'true' : 'false';
    scrollLatestBtn.setAttribute('aria-hidden', String(!visible));
    scrollLatestBtn.tabIndex = visible ? 0 : -1;
    if (!visible) {
      delete scrollLatestBtn.dataset.hasNew;
      if (scrollLatestLabel) {
        scrollLatestLabel.textContent = convertAiResponseText(copy.scrollToBottom || '回到最新', localeRequest.locale);
      }
    } else if (hasNew) {
      scrollLatestBtn.dataset.hasNew = 'true';
      if (scrollLatestLabel) {
        scrollLatestLabel.textContent = convertAiResponseText(copy.newContentBelow || '有新内容', localeRequest.locale);
      }
    }
  };

  const updateScrollState = () => {
    if (!(streamWrap instanceof HTMLElement)) return;
    const distance = streamWrap.scrollHeight - streamWrap.scrollTop - streamWrap.clientHeight;
    autoFollowScroll = distance <= 56;
    if (streamShell instanceof HTMLElement) {
      streamShell.dataset.scrollTop = String(streamWrap.scrollTop > 12);
      streamShell.dataset.scrollBottom = String(distance > 16);
    }
    const shouldShowBtn = !autoFollowScroll && streamWrap.scrollHeight > streamWrap.clientHeight + 120;
    setScrollLatestVisible(shouldShowBtn, {
      hasNew: Boolean(scrollLatestBtn instanceof HTMLElement && scrollLatestBtn.dataset.hasNew === 'true' && shouldShowBtn),
    });
    hideCitePopover();
  };

  streamWrap?.addEventListener('scroll', updateScrollState, { passive: true });

  scrollLatestBtn?.addEventListener('click', () => {
    if (!(streamWrap instanceof HTMLElement)) return;
    autoFollowScroll = true;
    setScrollLatestVisible(false);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    streamWrap.scrollTo({
      top: streamWrap.scrollHeight,
      behavior: reduced ? 'auto' : 'smooth',
    });
  });

  const scrollStreamBottom = ({ force = false, notifyIfDetached = false } = {}) => {
    if (!(streamWrap instanceof HTMLElement)) return;
    const distance = streamWrap.scrollHeight - streamWrap.scrollTop - streamWrap.clientHeight;
    if (streamShell instanceof HTMLElement) {
      streamShell.dataset.scrollTop = String(streamWrap.scrollTop > 12);
      streamShell.dataset.scrollBottom = String(force ? false : distance > 16);
    }
    if (!force && !autoFollowScroll) {
      if (notifyIfDetached) {
        setScrollLatestVisible(true, { hasNew: true });
      }
      return;
    }
    streamWrap.scrollTop = streamWrap.scrollHeight;
    setScrollLatestVisible(false);
  };

  const resizeInput = () => {
    if (!(input instanceof HTMLTextAreaElement)) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(120, Math.max(24, input.scrollHeight))}px`;
  };

  const setBusy = (busy) => {
    if (sendBtn instanceof HTMLElement) sendBtn.hidden = busy;
    if (stopBtn instanceof HTMLElement) stopBtn.hidden = !busy;
  };

  const renderSourceDeck = (sourcesWrap, sourcesList) => {
    if (!(sourcesWrap instanceof HTMLElement)) return;
    if (!sourcesList.length) {
      sourcesWrap.hidden = true;
      return;
    }

    const isExpanded = sourcesWrap.dataset.expanded === 'true';
    sourcesWrap.replaceChildren();

    const header = document.createElement('div');
    header.className = 'obs-sources-head';
    const title = document.createElement('span');
    title.className = 'obs-section-label';
    title.textContent = `${convertAiResponseText(copy.sourcesSection || '参考条目', localeRequest.locale)} (${sourcesList.length})`;
    header.append(title);
    sourcesWrap.append(header);

    const listEl = document.createElement('div');
    listEl.className = 'obs-sources-list';

    const visibleItems = isExpanded ? sourcesList : sourcesList.slice(0, VISIBLE_SOURCES_COLLAPSED);
    for (const src of visibleItems) {
      const chip = document.createElement('a');
      chip.className = 'obs-source-ref';
      chip.href = src.url;
      if (src.id) chip.dataset.sourceRefId = src.id;
      const isExternal = /^https?:/iu.test(src.url) && !normalizeLocalPath(src.url);
      if (isExternal) {
        chip.target = '_blank';
        chip.rel = 'noopener noreferrer';
      }
      const cite = document.createElement('span');
      cite.className = 'obs-source-ref__id';
      cite.textContent = src.id ? `[${src.id}]` : '·';
      const name = document.createElement('span');
      name.className = 'obs-source-ref__title';
      name.textContent = convertAiResponseText(src.title, localeRequest.locale);
      chip.append(cite, name);
      if (isExternal) {
        const ext = document.createElement('span');
        ext.className = 'obs-source-ref__ext';
        ext.setAttribute('aria-hidden', 'true');
        ext.textContent = '↗';
        chip.append(ext);
      }
      chip.addEventListener('click', (event) => handleSmartLinkClick(event, src.url));
      listEl.append(chip);
    }

    sourcesWrap.append(listEl);

    const remaining = sourcesList.length - VISIBLE_SOURCES_COLLAPSED;
    if (remaining > 0) {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'obs-sources-toggle';
      toggleBtn.textContent = isExpanded
        ? convertAiResponseText(copy.collapseSources || '收起来源', localeRequest.locale)
        : convertAiResponseText(
            String(copy.moreSourcesTemplate || '+ 展开其余 {n} 条来源').replace('{n}', String(remaining)),
            localeRequest.locale,
          );
      toggleBtn.addEventListener('click', () => {
        sourcesWrap.dataset.expanded = isExpanded ? 'false' : 'true';
        renderSourceDeck(sourcesWrap, sourcesList);
      });
      sourcesWrap.append(toggleBtn);
    }

    sourcesWrap.hidden = false;
  };

  const renderTurnFollowups = (followupsWrap, items) => {
    if (!(followupsWrap instanceof HTMLElement)) return;
    if (!Array.isArray(items) || !items.length) {
      followupsWrap.replaceChildren();
      followupsWrap.hidden = true;
      return;
    }
    const block = renderFollowupInquiries(items, {
      heading: copy.followupsSection || '继续追问',
      locale: localeRequest.locale,
      compact: true,
      showHeader: true,
      onSelect: (localized) => {
        void submitPrompt(localized);
      },
      ownerDocument: document,
    });
    if (block) {
      followupsWrap.replaceChildren(block);
      followupsWrap.hidden = false;
    } else {
      followupsWrap.replaceChildren();
      followupsWrap.hidden = true;
    }
  };

  const hydrateArchiveCard = async () => {
    const pageContext = syncContextDisplay();
    const currentKey = `${pageContext.url}::${pageContext.contentHash}`;
    if (briefLoadedKey === currentKey) return;

    if (pageContext.kind === 'home') {
      if (archiveBox instanceof HTMLElement) archiveBox.hidden = true;
      if (Array.isArray(copy.defaultPrompts) && followupsRoot) {
        renderFollowupButtons(followupsRoot, copy.defaultPrompts);
      }
      briefLoadedKey = currentKey;
      return;
    }

    briefLoadedKey = currentKey;
    if (isTraditionalAiResponseLocale(localeRequest.locale)) {
      await loadTraditionalConverters().catch(() => {});
    }

    const brief = await fetchObserverPageBrief(apiBase, localeRequest.locale, pageContext);
    if (!brief || !(archiveBox instanceof HTMLElement) || !(archiveBody instanceof HTMLElement)) {
      return;
    }

    const highlights = Array.isArray(brief.highlights) ? brief.highlights : [];
    const recommendations = Array.isArray(brief.recommendations) ? brief.recommendations : [];
    const followups = Array.isArray(brief.followups) ? brief.followups : [];

    if (!highlights.length && !recommendations.length) {
      archiveBox.hidden = true;
      return;
    }

    archiveBody.replaceChildren();
    if (highlights.length) {
      const ol = document.createElement('ol');
      ol.className = 'obs-notes obs-notes--compact';
      highlights.slice(0, 3).forEach((item, idx) => {
        const li = document.createElement('li');
        li.className = 'obs-notes__item';

        const num = document.createElement('span');
        num.className = 'obs-notes__index';
        num.textContent = String(idx + 1).padStart(2, '0');

        const content = document.createElement('div');
        content.className = 'obs-notes__content';

        const hasValidAnchor = Boolean(item.anchor && document.getElementById(item.anchor));
        if (item.sectionTitle) {
          if (hasValidAnchor) {
            const secBtn = document.createElement('button');
            secBtn.type = 'button';
            secBtn.className = 'obs-notes__section obs-notes__section--jump';
            const secSpan = document.createElement('span');
            secSpan.textContent = convertAiResponseText(item.sectionTitle, localeRequest.locale);
            const glyph = document.createElement('span');
            glyph.className = 'obs-notes__jump-glyph';
            glyph.textContent = '↓';
            secBtn.append(secSpan, glyph);
            secBtn.addEventListener('click', () => jumpToArticleAnchor(item.anchor));
            content.append(secBtn);
          } else {
            const secStrong = document.createElement('strong');
            secStrong.className = 'obs-notes__section';
            secStrong.textContent = convertAiResponseText(item.sectionTitle, localeRequest.locale);
            content.append(secStrong);
          }
        }

        const p = document.createElement('p');
        p.className = 'obs-notes__text';
        p.textContent = convertAiResponseText(item.text || '', localeRequest.locale);
        content.append(p);

        li.append(num, content);
        ol.append(li);
      });
      archiveBody.append(ol);
    }

    if (recommendations.length) {
      archiveBody.append(
        createArchiveRecordList(recommendations, localeRequest.locale, {
          headingText: convertAiResponseText(copy.relatedSection || '延伸档案', localeRequest.locale),
          currentPageBadge: copy.currentPageBadge || '当前页面',
          onLinkClick: handleSmartLinkClick,
        }),
      );
    }

    if (followups.length && followupsRoot instanceof HTMLElement) {
      renderFollowupButtons(followupsRoot, followups);
    }

    archiveBox.hidden = false;
    if (persistedTurns.length > 0 && archiveBox instanceof HTMLDetailsElement) {
      archiveBox.open = false;
    }
  };

  const createTurnSection = (promptText, { showSkeleton = true, restored = false } = {}) => {
    const turn = document.createElement('article');
    turn.className = restored ? 'obs-turn is-restored' : 'obs-turn';

    const queryCard = document.createElement('div');
    queryCard.className = 'obs-turn__query-card';

    const userAvatar = createUserAvatar(bootstrapState.viewer, { size: 'sm', ownerDocument: document });

    const queryEl = document.createElement('h3');
    queryEl.className = 'obs-turn__query';
    queryEl.textContent = promptText;

    const queryTools = document.createElement('div');
    queryTools.className = 'obs-turn__query-tools';

    const editPromptBtn = document.createElement('button');
    editPromptBtn.type = 'button';
    editPromptBtn.className = 'obs-turn__query-tool';
    editPromptBtn.title = convertAiResponseText(copy.editPrompt || '编辑提问', localeRequest.locale);
    editPromptBtn.setAttribute('aria-label', editPromptBtn.title);
    editPromptBtn.append(createIcon('square-pen', { width: 12.5, height: 12.5 }, document));
    editPromptBtn.addEventListener('click', () => {
      if (!(input instanceof HTMLTextAreaElement) || input.disabled) return;
      input.value = promptText;
      resizeInput();
      syncComposerState();
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    });

    const copyPromptBtn = document.createElement('button');
    copyPromptBtn.type = 'button';
    copyPromptBtn.className = 'obs-turn__query-tool';
    copyPromptBtn.title = convertAiResponseText(copy.copy || '复制', localeRequest.locale);
    copyPromptBtn.setAttribute('aria-label', copyPromptBtn.title);
    copyPromptBtn.append(createIcon('copy', { width: 12.5, height: 12.5 }, document));
    copyPromptBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(promptText);
        copyPromptBtn.replaceChildren(createIcon('check', { width: 12.5, height: 12.5 }, document));
        window.setTimeout(() => {
          copyPromptBtn.replaceChildren(createIcon('copy', { width: 12.5, height: 12.5 }, document));
        }, 1200);
      } catch {
        // Clipboard unavailable.
      }
    });

    queryTools.append(editPromptBtn, copyPromptBtn);
    queryCard.append(userAvatar, queryEl, queryTools);

    const assistantHead = document.createElement('div');
    assistantHead.className = 'obs-turn__assistant-head';

    const agentAvatar = createAgentAvatar({
      size: 'sm',
      state: showSkeleton ? 'thinking' : 'idle',
      ownerDocument: document,
    });

    const traceDetails = document.createElement('details');
    traceDetails.className = 'obs-trace obs-trace--compact';
    traceDetails.dataset.running = showSkeleton ? 'true' : 'false';
    const traceSummary = document.createElement('summary');
    traceSummary.className = 'obs-trace__summary';
    const statusWrap = document.createElement('span');
    statusWrap.className = 'obs-trace__status';
    const indicator = document.createElement('span');
    indicator.className = 'obs-trace__indicator';
    indicator.setAttribute('aria-hidden', 'true');
    const statusText = document.createElement('span');
    statusText.className = 'obs-trace__status-text';
    statusText.textContent = copy.thinking || 'Consulting archive…';
    statusWrap.append(indicator, statusText);

    const summaryRight = document.createElement('span');
    summaryRight.className = 'obs-trace__summary-right';
    const latencyEl = document.createElement('span');
    latencyEl.className = 'obs-trace__latency';
    latencyEl.hidden = true;
    const chevron = document.createElement('span');
    chevron.className = 'obs-trace__chevron-icon';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.append(createIcon('chevron-right', { width: 11.5, height: 11.5 }, document));
    summaryRight.append(latencyEl, chevron);
    traceSummary.append(statusWrap, summaryRight);

    const tracePanel = document.createElement('div');
    tracePanel.className = 'obs-trace__panel';
    const panelHead = document.createElement('div');
    panelHead.className = 'obs-trace__panel-head';
    const panelTag = document.createElement('span');
    panelTag.className = 'obs-trace__panel-tag';
    panelTag.textContent = 'TELEMETRY // ARCHIVE PIPELINE';
    const tracePanelCountEl = document.createElement('span');
    tracePanelCountEl.className = 'obs-trace__panel-count';
    panelHead.append(panelTag, tracePanelCountEl);

    const traceList = document.createElement('ul');
    traceList.className = 'obs-trace__steps';
    tracePanel.append(panelHead, traceList);
    traceDetails.append(traceSummary, tracePanel);
    assistantHead.append(agentAvatar, traceDetails);

    const liveChipsEl = document.createElement('div');
    liveChipsEl.className = 'obs-trace__live-chips';
    liveChipsEl.hidden = true;

    const bodyEl = document.createElement('div');
    bodyEl.className = 'obs-turn__body';
    if (showSkeleton) {
      bodyEl.append(createSkeletonProse());
    }

    const intelPathEl = document.createElement('div');
    intelPathEl.className = 'obs-turn__intel-path';
    intelPathEl.hidden = true;

    const mediaEl = document.createElement('div');
    mediaEl.className = 'obs-turn__media';
    mediaEl.hidden = true;

    const sourcesEl = document.createElement('div');
    sourcesEl.className = 'obs-turn__sources';
    sourcesEl.hidden = true;

    const recsEl = document.createElement('div');
    recsEl.className = 'obs-turn__recs';
    recsEl.hidden = true;

    const followupsEl = document.createElement('div');
    followupsEl.className = 'obs-turn__followups';
    followupsEl.hidden = true;

    const actionsEl = document.createElement('div');
    actionsEl.className = 'obs-turn__actions';
    actionsEl.hidden = true;

    turn.append(
      queryCard,
      assistantHead,
      liveChipsEl,
      bodyEl,
      intelPathEl,
      mediaEl,
      sourcesEl,
      recsEl,
      followupsEl,
      actionsEl,
    );
    const report = {
      turn,
      agentAvatar,
      traceDetails,
      traceSummary,
      statusText,
      latencyEl,
      tracePanelCountEl,
      liveChipsEl,
      traceList,
      bodyEl,
      intelPathEl,
      mediaEl,
      recsEl,
      sourcesEl,
      followupsEl,
      actionsEl,
      userToggledTrace: false,
    };
    traceSummary.addEventListener('click', () => {
      report.userToggledTrace = true;
    });
    return report;
  };

  const appendLiveSourceChip = (report, srcObj) => {
    if (!(report?.liveChipsEl instanceof HTMLElement)) return;
    if (report.liveChipsEl.children.length >= 3) return;
    report.liveChipsEl.append(
      createLiveSourceChip(srcObj, { locale: localeRequest.locale, ownerDocument: document }),
    );
    report.liveChipsEl.hidden = false;
  };

  const renderTurnMedia = (report, mediaItems) => {
    if (!(report?.mediaEl instanceof HTMLElement)) return;
    const strip = renderVisualGalleryStrip(mediaItems, {
      locale: localeRequest.locale,
      compact: true,
      onOpenLink: handleSmartLinkClick,
      ownerDocument: document,
    });
    if (strip) {
      report.mediaEl.replaceChildren(strip);
      report.mediaEl.hidden = false;
    } else {
      report.mediaEl.replaceChildren();
      report.mediaEl.hidden = true;
    }
  };

  const renderTurnCompactPath = (report, sourcesList, recsList) => {
    if (!(report?.intelPathEl instanceof HTMLElement)) return;
    const pathModel = buildObservationPath(sourcesList, recsList, localeRequest.locale);
    const strip = renderObservationPathStrip(pathModel, {
      locale: localeRequest.locale,
      compact: true,
      onNodeClick: (event, node) => handleSmartLinkClick(event, node.url),
      ownerDocument: document,
    });
    if (strip) {
      report.intelPathEl.replaceChildren(strip);
      report.intelPathEl.hidden = false;
    } else {
      report.intelPathEl.replaceChildren();
      report.intelPathEl.hidden = true;
    }
  };

  const attachTurnActions = (report, promptText, answerText, turnEntry = null, { latencyMs = 0 } = {}) => {
    report.actionsEl.replaceChildren();
    const btnGroup = document.createElement('div');
    btnGroup.className = 'obs-turn__action-btns';

    if (String(answerText || '').trim()) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'obs-turn__action-btn';
      const setCopyState = (copied) => {
        const icon = createIcon(copied ? 'check' : 'copy', { width: 12.5, height: 12.5 }, document);
        const span = document.createElement('span');
        span.textContent = convertAiResponseText(
          copied ? copy.copied || '已复制' : copy.copy || '复制',
          localeRequest.locale,
        );
        copyBtn.replaceChildren(icon, span);
        copyBtn.classList.toggle('is-copied', copied);
      };
      setCopyState(false);
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(answerText.trim());
          setCopyState(true);
          window.setTimeout(() => setCopyState(false), 1500);
        } catch {
          // Clipboard unavailable.
        }
      });
      btnGroup.append(copyBtn);
    }

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'obs-turn__action-btn';
    const retryIcon = createIcon('refresh-cw', { width: 12.5, height: 12.5 }, document);
    const retrySpan = document.createElement('span');
    retrySpan.textContent = convertAiResponseText(copy.retry || '重新生成', localeRequest.locale);
    retryBtn.append(retryIcon, retrySpan);
    retryBtn.addEventListener('click', () => {
      if (turnEntry) {
        const idx = persistedTurns.indexOf(turnEntry);
        if (idx !== -1) persistedTurns.splice(idx, 1);
      }
      if (
        history.length >= 2 &&
        history[history.length - 2]?.role === 'user' &&
        history[history.length - 2]?.content === promptText
      ) {
        history.splice(history.length - 2, 2);
      }
      persistSession({ keepOpenOnNav: false });
      report.turn.remove();
      void submitPrompt(promptText);
    });
    btnGroup.append(retryBtn);

    report.actionsEl.append(btnGroup);
    if (latencyMs > 0) {
      const meta = document.createElement('span');
      meta.className = 'obs-turn__meta';
      meta.textContent = latencyMs >= 1000 ? `${(latencyMs / 1000).toFixed(1)}s` : `${Math.round(latencyMs)}ms`;
      report.actionsEl.append(meta);
    }
    report.actionsEl.hidden = false;
  };

  const appendNavigationDivider = (pageContext) => {
    if (!(streamWrap instanceof HTMLElement)) return;
    const cleanTitle = String(pageContext.title || document.title || '')
      .replace(/\s*·\s*Kamitsubaki.*$/iu, '')
      .trim();
    const divider = document.createElement('div');
    divider.className = 'obs-nav-divider';
    const text = document.createElement('span');
    text.textContent =
      pageContext.kind === 'home'
        ? copy.navSwitchedHome || '已返回首页 · 全站档案'
        : `${copy.navSwitchedPrefix || '已切换至词条 · '}${cleanTitle}`;
    divider.append(text);
    streamWrap.append(divider);
  };

  const renderRestoredTurns = async (stored) => {
    if (!(streamWrap instanceof HTMLElement) || !Array.isArray(stored.turns) || !stored.turns.length) {
      return;
    }
    if (welcomeBox instanceof HTMLElement) welcomeBox.hidden = true;
    if (archiveBox instanceof HTMLDetailsElement) archiveBox.open = false;

    if (isTraditionalAiResponseLocale(localeRequest.locale)) {
      await loadTraditionalConverters().catch(() => {});
    }
    const renderer = await loadAiMarkdownRenderer();

    conversationId = String(stored.conversationId || '');
    if (Array.isArray(stored.history)) {
      history.push(...stored.history.slice(-10));
    }

    for (const savedTurn of stored.turns) {
      if (!savedTurn?.prompt || !savedTurn?.answer) continue;
      persistedTurns.push(savedTurn);
      const report = createTurnSection(savedTurn.prompt, { showSkeleton: false, restored: true });

      const steps = Array.isArray(savedTurn.steps) ? savedTurn.steps : [];
      report.statusText.textContent =
        steps.length > 0
          ? String(copy.doneStepsTemplate || '已查阅 {n} 步站内档案').replace('{n}', String(steps.length))
          : copy.fallbackSteps || '已对照站内档案';
      if (report.tracePanelCountEl instanceof HTMLElement && steps.length > 0) {
        report.tracePanelCountEl.textContent = `${String(steps.length).padStart(2, '0')} OPS`;
      }
      steps.forEach((step, idx) => {
        const handle = createTraceStepRow(
          {
            index: idx + 1,
            toolName: step.toolName || '',
            label: step.label || '',
            query: step.query || '',
            state: 'done',
            count: typeof step.count === 'number' ? step.count : null,
            durationMs: typeof step.durationMs === 'number' ? step.durationMs : null,
            meta: step.meta || '✓',
          },
          { locale: localeRequest.locale, ownerDocument: document },
        );
        report.traceList.append(handle.row);
      });

      const sourcesList = Array.isArray(savedTurn.sources) ? savedTurn.sources : [];
      const sourcesById = new Map(sourcesList.filter((s) => s?.id).map((s) => [s.id, s]));

      const localized = convertAiResponseText(savedTurn.answer, localeRequest.locale);
      const fragment = renderer.render(localized);
      enhanceRenderedMarkdown(fragment, {
        sourcesById,
        locale: localeRequest.locale,
        copy,
        onCiteEnter: (badge, src) => showCitePopover(badge, src, report.turn),
        onCiteLeave: scheduleHideCitePopover,
        onSmartLinkClick: handleSmartLinkClick,
      });
      report.bodyEl.replaceChildren(fragment);

      renderTurnCompactPath(report, sourcesList, savedTurn.recommendations || []);
      renderTurnMedia(report, savedTurn.media || []);
      renderSourceDeck(report.sourcesEl, sourcesList);

      if (Array.isArray(savedTurn.recommendations) && savedTurn.recommendations.length) {
        report.recsEl.replaceChildren(
          createArchiveRecordList(savedTurn.recommendations, localeRequest.locale, {
            headingText: convertAiResponseText(copy.relatedSection || '延伸档案', localeRequest.locale),
            currentPageBadge: copy.currentPageBadge || '当前页面',
            onLinkClick: handleSmartLinkClick,
          }),
        );
        report.recsEl.hidden = false;
      }

      if (Array.isArray(savedTurn.followups) && savedTurn.followups.length) {
        renderTurnFollowups(report.followupsEl, savedTurn.followups);
      }

      attachTurnActions(report, savedTurn.prompt, savedTurn.answer, savedTurn);
      streamWrap.append(report.turn);
    }

    const currentPath = normalizeLocalPath(window.location.href);
    if (stored.lastPath && currentPath && stored.lastPath !== currentPath) {
      appendNavigationDivider(syncContextDisplay());
    }

    window.dispatchEvent(
      new CustomEvent('wiki:observer-history-state', { detail: { hasHistory: true } }),
    );
    scrollStreamBottom({ force: true });

    const isReturningFromStudio =
      document.documentElement.dataset.observerTransition === 'studio-to-rail' ||
      document.documentElement.dataset.observerEnter === 'studio-to-rail';
    if (stored.keepOpenOnNav && (window.innerWidth >= 1024 || isReturningFromStudio)) {
      setOpen(true, {
        focus: false,
        restoreFocus: false,
        instant: isReturningFromStudio,
      });
      persistSession({ keepOpenOnNav: false });
    }
  };

  const renderGuardNotice = (report, { kind, message, siteKey = '', retryPrompt = '' }) => {
    report.traceDetails.dataset.running = 'false';
    report.statusText.textContent =
      kind === 'login'
        ? convertAiResponseText(copy.loginPromptTitle || '需要登录继续', localeRequest.locale)
        : kind === 'challenge'
          ? convertAiResponseText(copy.challengeTitle || '安全验证', localeRequest.locale)
          : copy.errorFallback || '请求受限';

    const card = document.createElement('div');
    card.className = 'obs-guard-card';
    const textP = document.createElement('p');
    textP.className = 'obs-guard-card__text';
    textP.textContent = convertAiResponseText(message || copy.errorFallback || '', localeRequest.locale);
    card.append(textP);

    if (kind === 'login') {
      const loginLink = document.createElement('a');
      loginLink.className = 'obs-guard-card__btn';
      loginLink.href = copy.accountUrl || `/${locale}/account/`;
      loginLink.textContent = convertAiResponseText(
        copy.loginPromptAction || '前往登录账号 ↗',
        localeRequest.locale,
      );
      card.append(loginLink);
    } else if (kind === 'challenge') {
      const mount = document.createElement('div');
      mount.className = 'obs-challenge-tray';
      card.append(mount);
      const effectiveSiteKey = siteKey || bootstrapState.turnstile?.siteKey || '';
      if (effectiveSiteKey) {
        void loadTurnstileApi().then((turnstile) => {
          if (!turnstile || typeof turnstile.render !== 'function') {
            mount.textContent = convertAiResponseText(
              copy.challengeFallback || '安全验证组件暂不可用，请稍后重试。',
              localeRequest.locale,
            );
            return;
          }
          const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
          turnstile.render(mount, {
            sitekey: effectiveSiteKey,
            action: 'ai_chat',
            theme,
            callback: (token) => {
              if (!token || !retryPrompt) return;
              report.turn.remove();
              void submitPrompt(retryPrompt, { turnstileToken: token });
            },
          });
        });
      } else {
        mount.textContent = convertAiResponseText(
          copy.challengeFallback || '当前环境未配置安全验证站点密钥，请稍后重试或登录账号。',
          localeRequest.locale,
        );
      }
    }

    report.bodyEl.replaceChildren(card);
    scrollStreamBottom({ force: true });
  };

  const submitPrompt = async (rawPrompt, { turnstileToken = '' } = {}) => {
    const prompt = String(rawPrompt || '').trim();
    if (!prompt || !(streamWrap instanceof HTMLElement)) return;

    if (welcomeBox instanceof HTMLElement) welcomeBox.hidden = true;
    if (archiveBox instanceof HTMLDetailsElement) archiveBox.open = false;
    if (historyPanel instanceof HTMLElement) historyPanel.hidden = true;
    historyToggleBtn?.setAttribute('aria-expanded', 'false');
    hideCitePopover();

    // Collapse followups on previous turns so the active turn stays clean and scannable.
    streamWrap.querySelectorAll('.obs-turn__followups').forEach((el) => {
      if (el instanceof HTMLElement) el.hidden = true;
    });

    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    setBusy(true);
    autoFollowScroll = true;

    const report = createTurnSection(prompt, { showSkeleton: true });
    streamWrap.append(report.turn);
    scrollStreamBottom({ force: true });
    setAgentAvatarState(report.agentAvatar, 'thinking');
    setAgentAvatarState(railHeadAvatar, 'thinking');

    const retrievalMode = modeGroup?.dataset.value === 'forced' ? 'forced' : 'site';
    const pageContext = syncContextDisplay();
    const stepRows = new Map();
    const stepsRecord = [];
    const seenSources = new Set();
    const sourcesList = [];
    const sourcesById = new Map();
    let latestRecommendations = [];
    let latestMedia = [];
    let latestFollowups = [];
    let pendingFollowups = [];
    let stepCount = 0;
    let handledGuardEvent = false;
    let firstTokenSeen = false;
    let doneMeta = null;
    const turnStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

    let streamBuffer = null;

    try {
      if (isTraditionalAiResponseLocale(localeRequest.locale)) {
        await loadTraditionalConverters().catch(() => {});
      }
      const renderer = await loadAiMarkdownRenderer();

      const renderAnswerMarkdown = (rawVisible, { streaming = false } = {}) => {
        if (!rawVisible) return;
        const prepared = streaming ? stabilizeStreamingMarkdown(rawVisible) : rawVisible;
        const localized = convertAiResponseText(prepared, localeRequest.locale);
        const fragment = renderer.render(localized);
        enhanceRenderedMarkdown(fragment, {
          sourcesById,
          locale: localeRequest.locale,
          copy,
          onCiteEnter: (badge, src) => showCitePopover(badge, src, report.turn),
          onCiteLeave: scheduleHideCitePopover,
          onSmartLinkClick: handleSmartLinkClick,
        });
        reconcileStreamingBlocks(report.bodyEl, fragment, {
          streaming,
          animateNew: !reducedMotion,
        });
        scrollStreamBottom({ notifyIfDetached: streaming });
      };

      let resolveDrain = null;
      const drainPromise = new Promise((resolve) => {
        resolveDrain = resolve;
      });

      streamBuffer = createSmoothStreamBuffer({
        reducedMotion,
        onRender(visibleText, { streaming }) {
          if (!firstTokenSeen) {
            firstTokenSeen = true;
            setAgentAvatarState(report.agentAvatar, 'streaming');
            setAgentAvatarState(railHeadAvatar, 'streaming');
            if (!report.userToggledTrace && report.traceDetails instanceof HTMLDetailsElement) {
              report.traceDetails.open = false;
            }
          }
          renderAnswerMarkdown(visibleText, { streaming });
        },
        onIdle() {
          resolveDrain?.();
        },
      });
      activeStreamBuffer = streamBuffer;

      const devModelConfig = readDevModelConfig();
      const response = await fetch(`${apiBase}/api/ai/v2/observer/agent`, {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          message: prompt,
          locale: localeRequest.locale,
          conversationId: conversationId || undefined,
          retrievalMode,
          ...(turnstileToken ? { turnstileToken } : {}),
          history: history.slice(-8),
          ...(devModelConfig ? { devModelConfig } : {}),
          pageContext: {
            ...pageContext,
            text: String(pageContext.text || '').slice(0, 4500),
          },
        }),
      });

      const contentType = String(response.headers.get('Content-Type') || '').toLowerCase();
      if (!response.ok && !contentType.includes('text/event-stream')) {
        let errPayload = {};
        try {
          errPayload = await response.json();
        } catch {
          errPayload = {};
        }
        const errCode = String(errPayload?.error?.code || '');
        const errMsg = String(errPayload?.error?.message || copy.errorFallback || `HTTP ${response.status}`);
        if (errCode === 'anonymous_login_required' || errCode === 'login_required') {
          handledGuardEvent = true;
          streamBuffer.abort();
          renderGuardNotice(report, { kind: 'login', message: errMsg });
          return;
        }
        if (errCode === 'turnstile_required' || errCode === 'user_rate_limit' || errCode === 'anonymous_rate_limit') {
          handledGuardEvent = true;
          streamBuffer.abort();
          renderGuardNotice(report, {
            kind: 'challenge',
            message: errMsg,
            siteKey: String(errPayload?.error?.turnstileSiteKey || ''),
            retryPrompt: prompt,
          });
          return;
        }
        handledGuardEvent = true;
        streamBuffer.abort();
        renderGuardNotice(report, { kind: 'error', message: errMsg });
        return;
      }

      if (!response.body) {
        throw new Error(`HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = createParser({
        onEvent(event) {
          let data = {};
          try {
            data = JSON.parse(event.data || '{}');
          } catch {
            return;
          }
          const type = event.event || 'message';

          if (
            (type === 'thread' || type === 'status' || type === 'done') &&
            (data.conversationId || data.threadId)
          ) {
            conversationId = String(data.conversationId || data.threadId);
          }

          if (type === 'login_required') {
            handledGuardEvent = true;
            streamBuffer?.abort();
            if (data.quota) {
              bootstrapState.quota = data.quota;
              renderAccountQuotaBar();
            }
            renderGuardNotice(report, {
              kind: 'login',
              message: String(data.message || copy.loginPromptTitle || '请登录继续。'),
            });
            return;
          }

          if (type === 'challenge_required') {
            handledGuardEvent = true;
            streamBuffer?.abort();
            if (data.quota) {
              bootstrapState.quota = data.quota;
              renderAccountQuotaBar();
            }
            renderGuardNotice(report, {
              kind: 'challenge',
              message: String(data.message || copy.challengeTitle || '请完成安全验证。'),
              siteKey: String(data.turnstileSiteKey || ''),
              retryPrompt: prompt,
            });
            return;
          }

          if (type === 'done') {
            doneMeta = data;
            if (data.quota) {
              bootstrapState.quota = data.quota;
              renderAccountQuotaBar();
            }
            if (data.persisted) {
              historyDirty = true;
            }
          }

          if (type === 'tool_call') {
            stepCount += 1;
            const baseLabel = convertAiResponseText(
              data.label || data.toolName || 'Archive',
              localeRequest.locale,
            );
            const queryTerm = extractToolQueryTerm(data.input);
            report.statusText.textContent = `${baseLabel}…`;
            if (report.tracePanelCountEl instanceof HTMLElement) {
              report.tracePanelCountEl.textContent = `${String(stepCount).padStart(2, '0')} OPS`;
            }
            if (
              !firstTokenSeen &&
              !report.userToggledTrace &&
              report.traceDetails instanceof HTMLDetailsElement
            ) {
              report.traceDetails.open = true;
            }
            const handle = createTraceStepRow(
              {
                index: stepCount,
                toolName: data.toolName || '',
                label: baseLabel,
                query: queryTerm,
                state: 'running',
              },
              { locale: localeRequest.locale, ownerDocument: document },
            );
            report.traceList.append(handle.row);
            const recordObj = {
              toolName: data.toolName || '',
              label: baseLabel,
              query: queryTerm,
              count: null,
              durationMs: null,
              meta: '…',
            };
            stepsRecord.push(recordObj);
            if (data.toolCallId) {
              stepRows.set(data.toolCallId, { handle, record: recordObj });
            }
          }

          if (type === 'tool_result') {
            const entry = data.toolCallId ? stepRows.get(data.toolCallId) : null;
            const countVal = typeof data.count === 'number' ? data.count : null;
            const durVal =
              typeof data.durationMs === 'number' && data.durationMs > 0 ? data.durationMs : null;
            const parts = [];
            if (countVal !== null) parts.push(`${countVal}`);
            if (durVal !== null) parts.push(`${durVal}ms`);
            const metaText = parts.length ? parts.join(' · ') : '✓';
            if (entry) {
              entry.handle.updateResult({
                count: countVal,
                durationMs: durVal,
                meta: metaText,
                state: 'done',
              });
              entry.record.count = countVal;
              entry.record.durationMs = durVal;
              entry.record.meta = metaText;
            }
          }

          if (type === 'media' && Array.isArray(data.items) && data.items.length) {
            latestMedia = data.items;
            renderTurnMedia(report, latestMedia);
          }

          if (type === 'recommendations' && Array.isArray(data.items) && data.items.length) {
            latestRecommendations = data.items;
          }

          if (type === 'source' && data.url && data.title && !seenSources.has(data.url)) {
            seenSources.add(data.url);
            const srcObj = {
              id: data.id || '',
              title: data.title,
              url: data.url,
              snippet: data.snippet || '',
              kind: data.kind || '',
              year: data.year || '',
            };
            sourcesList.push(srcObj);
            if (srcObj.id) sourcesById.set(srcObj.id, srcObj);
            appendLiveSourceChip(report, srcObj);
            renderSourceDeck(report.sourcesEl, sourcesList);
          }

          if (type === 'followups' && Array.isArray(data.items) && data.items.length) {
            latestFollowups = data.items;
            pendingFollowups = data.items;
          }

          if (type === 'delta' && typeof data.text === 'string') {
            streamBuffer?.push(data.text);
          }

          if (type === 'error') {
            handledGuardEvent = true;
            streamBuffer?.abort();
            if (data.quota) {
              bootstrapState.quota = data.quota;
              renderAccountQuotaBar();
            }
            renderGuardNotice(report, {
              kind: 'error',
              message: String(data.message || copy.errorFallback || 'Error'),
            });
          }
        },
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.feed(decoder.decode(value, { stream: true }));
      }
      parser.feed(decoder.decode());

      if (handledGuardEvent) {
        resolveDrain?.();
        return;
      }

      streamBuffer.markUpstreamDone();
      await drainPromise;

      if (controller.signal.aborted) {
        return;
      }

      const fullAnswer = streamBuffer.getTargetText();
      const totalLatencyMs = Number(doneMeta?.latencyMs || 0) || Math.max(1, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - turnStartedAt);
      const secLabel = totalLatencyMs >= 1000 ? `${(totalLatencyMs / 1000).toFixed(1)}s` : `${Math.round(totalLatencyMs)}ms`;

      report.traceDetails.dataset.running = 'false';
      if (report.liveChipsEl instanceof HTMLElement) {
        report.liveChipsEl.hidden = true;
      }
      setAgentAvatarState(report.agentAvatar, 'done');
      setAgentAvatarState(railHeadAvatar, 'idle');
      const baseSummary =
        stepCount > 0
          ? String(copy.doneStepsTemplate || 'Consulted {n} archive steps').replace('{n}', String(stepCount))
          : copy.fallbackSteps || 'Ready';
      report.statusText.textContent = baseSummary;
      if (report.latencyEl instanceof HTMLElement) {
        report.latencyEl.textContent = secLabel;
        report.latencyEl.hidden = false;
      }
      renderTurnCompactPath(report, sourcesList, latestRecommendations);
      if (latestMedia.length) {
        renderTurnMedia(report, latestMedia);
      }

      if (latestRecommendations.length) {
        report.recsEl.replaceChildren(
          createArchiveRecordList(latestRecommendations, localeRequest.locale, {
            headingText: convertAiResponseText(copy.relatedSection || '延伸档案', localeRequest.locale),
            currentPageBadge: copy.currentPageBadge || '当前页面',
            onLinkClick: handleSmartLinkClick,
          }),
        );
        report.recsEl.hidden = false;
      }

      if (pendingFollowups.length) {
        renderTurnFollowups(report.followupsEl, pendingFollowups);
      }

      if (fullAnswer.trim()) {
        history.push({ role: 'user', content: prompt });
        history.push({ role: 'assistant', content: fullAnswer.trim().slice(0, 3000) });
        const savedTurnEntry = {
          prompt,
          answer: fullAnswer.trim(),
          steps: stepsRecord,
          sources: sourcesList,
          media: latestMedia,
          recommendations: latestRecommendations,
          followups: latestFollowups,
        };
        persistedTurns.push(savedTurnEntry);
        persistSession({ keepOpenOnNav: false });

        window.dispatchEvent(
          new CustomEvent('wiki:observer-history-state', { detail: { hasHistory: true } }),
        );
        attachTurnActions(report, prompt, fullAnswer, savedTurnEntry, { latencyMs: totalLatencyMs });
        if (historyDirty) {
          void refreshHistoryList();
        }
      }
      scrollStreamBottom({ notifyIfDetached: false });
    } catch (error) {
      const frozenText = streamBuffer ? streamBuffer.abort() : '';
      report.traceDetails.dataset.running = 'false';
      setAgentAvatarState(report.agentAvatar, 'stopped');
      setAgentAvatarState(railHeadAvatar, 'idle');
      if (error?.name === 'AbortError') {
        if (frozenText.trim()) {
          report.statusText.textContent = convertAiResponseText(
            copy.stopped || '已停止生成',
            localeRequest.locale,
          );
          try {
            const renderer = await loadAiMarkdownRenderer();
            const localized = convertAiResponseText(frozenText, localeRequest.locale);
            const fragment = renderer.render(localized);
            enhanceRenderedMarkdown(fragment, {
              sourcesById,
              locale: localeRequest.locale,
              copy,
              onCiteEnter: (badge, src) => showCitePopover(badge, src, report.turn),
              onCiteLeave: scheduleHideCitePopover,
              onSmartLinkClick: handleSmartLinkClick,
            });
            reconcileStreamingBlocks(report.bodyEl, fragment, {
              streaming: false,
              animateNew: false,
            });
          } catch {
            report.bodyEl.textContent = frozenText;
          }
          attachTurnActions(report, prompt, frozenText, null);
        } else {
          report.statusText.textContent = convertAiResponseText(
            copy.stopped || '已停止生成',
            localeRequest.locale,
          );
          const emptyNote = document.createElement('p');
          emptyNote.className = 'obs-turn__stopped-note';
          emptyNote.textContent = convertAiResponseText(
            copy.cancelledEmpty || '已取消本次观测检索。',
            localeRequest.locale,
          );
          report.bodyEl.replaceChildren(emptyNote);
          attachTurnActions(report, prompt, '', null);
        }
      } else {
        report.statusText.textContent = copy.errorFallback || 'Unavailable';
        report.bodyEl.textContent = copy.errorFallback || 'Observer channel unavailable.';
      }
    } finally {
      if (activeStreamBuffer === streamBuffer) {
        activeStreamBuffer = null;
      }
      if (activeController === controller) {
        activeController = null;
        setBusy(false);
      }
      scrollStreamBottom();
    }
  };

  historyToggleBtn?.addEventListener('click', () => {
    if (!(historyPanel instanceof HTMLElement)) return;
    const nextOpen = historyPanel.hidden;
    historyPanel.hidden = !nextOpen;
    historyToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    if (nextOpen) {
      if (devPanel instanceof HTMLElement) {
        devPanel.hidden = true;
        devToggleBtn?.setAttribute('aria-expanded', 'false');
      }
      renderHistoryList(bootstrapState.recentThreads);
      void refreshHistoryList();
    }
  });

  historyClearBtn?.addEventListener('click', async () => {
    try {
      const res = await fetch(`${apiBase}/api/ai/v2/observer/threads`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        bootstrapState.recentThreads = [];
        renderHistoryList([]);
        newBtn?.click();
      }
    } catch {
      // Ignore transient failure.
    }
  });

  closeBtn?.addEventListener('click', () => setOpen(false, { restoreFocus: true }));
  fullscreenLink?.addEventListener('click', () => {
    persistSession({ keepOpenOnNav: false });
    markObserverTransition('rail-to-studio');
    if (fullscreenLink instanceof HTMLAnchorElement) {
      const targetUrl = new URL(`/${locale}/observer/`, window.location.origin);
      targetUrl.searchParams.set('from', 'rail');
      if (conversationId) {
        targetUrl.searchParams.set('thread', conversationId);
      }
      if (!persistedTurns.length) {
        const ctx = extractWikiPageContext(rail);
        if (ctx.kind !== 'home' && ctx.title) {
          const cleanTitle = String(ctx.title)
            .replace(/\s*·\s*Kamitsubaki.*$/iu, '')
            .trim();
          if (cleanTitle) {
            targetUrl.searchParams.set('entry', cleanTitle);
            if (ctx.url) targetUrl.searchParams.set('entryUrl', ctx.url);
          }
        }
      }
      fullscreenLink.href = `${targetUrl.pathname}${targetUrl.search}`;
    }
  });
  scrim?.addEventListener('click', () => setOpen(false, { restoreFocus: false }));

  newBtn?.addEventListener('click', () => {
    activeStreamBuffer?.abort();
    activeController?.abort();
    hideCitePopover();
    conversationId = '';
    history.length = 0;
    persistedTurns.length = 0;
    clearObserverSession();
    window.dispatchEvent(
      new CustomEvent('wiki:observer-history-state', { detail: { hasHistory: false } }),
    );
    streamWrap?.querySelectorAll('.obs-turn, .obs-nav-divider').forEach((n) => n.remove());
    if (welcomeBox instanceof HTMLElement) welcomeBox.hidden = false;
    if (archiveBox instanceof HTMLDetailsElement && !archiveBox.hidden) archiveBox.open = true;
    setScrollLatestVisible(false);
    updateScrollState();
    input?.focus({ preventScroll: true });
  });

  modeGroup?.querySelectorAll('[data-obs-mode-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.getAttribute('data-obs-mode-opt') || 'auto';
      modeGroup.dataset.value = value;
      modeGroup.querySelectorAll('[data-obs-mode-opt]').forEach((opt) => {
        opt.setAttribute('aria-checked', String(opt === btn));
      });
    });
  });

  stopBtn?.addEventListener('click', () => {
    activeController?.abort();
    setBusy(false);
  });

  input?.addEventListener('compositionstart', () => {
    isComposing = true;
  });
  input?.addEventListener('compositionend', () => {
    isComposing = false;
    syncComposerState();
  });
  input?.addEventListener('input', () => {
    resizeInput();
    syncComposerState();
  });
  input?.addEventListener('keydown', (event) => {
    if (isComposing || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form?.requestSubmit();
      return;
    }
    if (
      event.key === 'ArrowUp' &&
      input instanceof HTMLTextAreaElement &&
      !input.value &&
      persistedTurns.length > 0
    ) {
      const lastUserPrompt = persistedTurns[persistedTurns.length - 1]?.prompt;
      if (lastUserPrompt) {
        event.preventDefault();
        input.value = lastUserPrompt;
        resizeInput();
        syncComposerState();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  });

  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!(input instanceof HTMLTextAreaElement)) return;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    resizeInput();
    syncComposerState();
    void submitPrompt(text);
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && isOpen) {
      setOpen(false, { focus: false, restoreFocus: false, instant: true });
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'i') {
      event.preventDefault();
      setOpen(!isOpen, { instant: true });
      return;
    }
    if (event.key === 'Escape' && isOpen) {
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      if (activeController) {
        activeController.abort();
        setBusy(false);
        return;
      }
      if (historyPanel instanceof HTMLElement && !historyPanel.hidden) {
        historyPanel.hidden = true;
        historyToggleBtn?.setAttribute('aria-expanded', 'false');
        return;
      }
      if (devPanel instanceof HTMLElement && !devPanel.hidden) {
        devPanel.hidden = true;
        devToggleBtn?.setAttribute('aria-expanded', 'false');
        return;
      }
      setOpen(false, { restoreFocus: true });
    }
  });

  // Mobile bottom-sheet momentum drag-to-dismiss gesture (<= 640px).
  const dragHandles = [grabber, railHeader].filter((el) => el instanceof HTMLElement);
  let dragPointerId = null;
  let dragStartY = 0;
  let dragDeltaY = 0;
  let dragStartAt = 0;

  const resetSheetDrag = () => {
    dragPointerId = null;
    dragDeltaY = 0;
    rail.classList.remove('is-dragging');
    rail.style.removeProperty('transform');
  };

  for (const handle of dragHandles) {
    handle.addEventListener('pointerdown', (event) => {
      if (window.innerWidth > 640 || !isOpen) return;
      if (dragPointerId !== null) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('button, a, input, textarea')) return;
      dragPointerId = event.pointerId;
      dragStartY = event.clientY;
      dragDeltaY = 0;
      dragStartAt = Date.now();
      rail.classList.add('is-dragging');
      handle.setPointerCapture?.(event.pointerId);
    });

    handle.addEventListener('pointermove', (event) => {
      if (event.pointerId !== dragPointerId) return;
      const rawDy = event.clientY - dragStartY;
      dragDeltaY = rawDy < 0 ? rawDy * 0.18 : rawDy;
      rail.style.transform = `translate3d(0, ${Math.round(dragDeltaY)}px, 0)`;
    });

    const onDragEnd = (event) => {
      if (event.pointerId !== dragPointerId) return;
      const elapsed = Math.max(1, Date.now() - dragStartAt);
      const velocity = Math.max(0, dragDeltaY) / elapsed;
      const shouldDismiss = dragDeltaY >= 96 || velocity > 0.11;
      resetSheetDrag();
      if (shouldDismiss) {
        setOpen(false, { restoreFocus: false });
      }
    };

    handle.addEventListener('pointerup', onDragEnd);
    handle.addEventListener('pointercancel', onDragEnd);
  }

  syncComposerState();

  window.addEventListener('wiki:open-observer', (event) => {
    const detail = event instanceof CustomEvent ? event.detail : null;
    setOpen(true, {
      focus: !detail?.prompt,
      trigger: detail?.trigger || null,
    });
    if (detail?.prompt) {
      void submitPrompt(detail.prompt);
    }
  });

  window.addEventListener('wiki:close-observer', (event) => {
    const detail = event instanceof CustomEvent ? event.detail : null;
    setOpen(false, {
      focus: false,
      restoreFocus: detail?.restoreFocus !== false,
    });
  });

  syncContextDisplay();

  // Restore cross-page session continuity (draft, mode, turns & returning side rail dock).
  const storedSession = readObserverSession(locale);
  const isReturningFromStudio =
    document.documentElement.dataset.observerTransition === 'studio-to-rail' ||
    document.documentElement.dataset.observerEnter === 'studio-to-rail';
  const autoOpenSignal = consumeObserverAutoOpen();
  const shouldAutoOpenNow = Boolean(
    autoOpenSignal ||
      isReturningFromStudio ||
      (storedSession?.keepOpenOnNav && window.innerWidth >= 1024),
  );

  if (shouldAutoOpenNow) {
    setOpen(true, {
      focus: false,
      restoreFocus: false,
      instant: isReturningFromStudio || autoOpenSignal,
    });
  }

  if (storedSession) {
    if (storedSession.retrievalMode && modeGroup instanceof HTMLElement) {
      const targetMode = storedSession.retrievalMode === 'forced' ? 'forced' : 'site';
      modeGroup.dataset.value = targetMode;
      modeGroup.querySelectorAll('[data-obs-mode-opt]').forEach((opt) => {
        opt.setAttribute('aria-checked', String(opt.getAttribute('data-obs-mode-opt') === targetMode));
      });
    }
    if (typeof storedSession.draft === 'string' && storedSession.draft && input instanceof HTMLTextAreaElement && !input.value) {
      input.value = storedSession.draft;
      resizeInput();
      syncComposerState();
    }
    if (Array.isArray(storedSession.turns) && storedSession.turns.length > 0) {
      void renderRestoredTurns({ ...storedSession, keepOpenOnNav: false }).then(() => {
        if (shouldAutoOpenNow) persistSession({ keepOpenOnNav: false });
      });
    } else if (shouldAutoOpenNow) {
      persistSession({ keepOpenOnNav: false });
    }
  }
  const syncAuthChange = () => {
    bootstrapLoadedAt = 0;
    historyDirty = true;
    bootstrapState.recentThreads = [];
    updateHistoryBadge([]);
    if (historyPanel instanceof HTMLElement && !historyPanel.hidden) {
      renderHistoryList([]);
    }
    void hydrateBootstrap({ force: true });
  };
  if (typeof window.__obsSidebarAuthCleanup === 'function') {
    window.__obsSidebarAuthCleanup();
  }
  const onAccountState = (event) => {
    const nextSignedIn = Boolean(event?.detail?.viewer);
    if (nextSignedIn !== bootstrapState.isLoggedIn) syncAuthChange();
  };
  window.addEventListener('kamitsubaki-auth-changed', syncAuthChange);
  window.addEventListener('kamitsubaki-account-state', onAccountState);
  window.__obsSidebarAuthCleanup = () => {
    window.removeEventListener('kamitsubaki-auth-changed', syncAuthChange);
    window.removeEventListener('kamitsubaki-account-state', onAccountState);
  };
}

function bootObserverSidebar() {
  if (document.querySelector('[data-obs-studio]')) return;
  const rail = document.querySelector('[data-obs-rail]');
  if (rail) initObserverSidebar(rail);
}

bootObserverSidebar();
document.addEventListener('astro:page-load', bootObserverSidebar);
