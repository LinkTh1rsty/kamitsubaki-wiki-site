import { createParser } from 'eventsource-parser';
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
  markObserverAutoOpen,
  markObserverTransition,
  readObserverSession,
  resolveReturnTarget,
  writeObserverSession,
} from '../lib/observerSession.mjs';
import {
  buildObservationPath,
  computeArchiveGrounding,
  createLiveSourceChip,
  createTraceStepRow,
  extractToolQueryTerm,
  normalizeSourceKindKey,
  renderEntityDossierStrip,
  renderEvidenceGroundingHeader,
  renderFollowupInquiries,
  renderObservationPathStrip,
  renderVisualGalleryStrip,
} from '../lib/observerIntelUi.mjs';
import {
  createEntityMediaSlot,
  isSamePageUrl,
  jumpToArticleAnchor,
  normalizeLocalPath,
} from './observerSidebar.js';

const DEV_API_STORAGE_KEY = 'kamitsubaki:observer-dev-api:v1';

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

function parseThreadTimestamp(isoText) {
  if (!isoText) return 0;
  const parsed = Date.parse(String(isoText).replace(' ', 'T') + (String(isoText).endsWith('Z') ? '' : 'Z'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatRelativeThreadTime(isoText, locale) {
  const parsed = parseThreadTimestamp(isoText);
  if (!parsed) return '';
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

function initObserverStudio(root) {
  if (!(root instanceof HTMLElement) || root.dataset.studioInitialized === 'true') return;
  root.dataset.studioInitialized = 'true';

  const copy = JSON.parse(root.dataset.copy || '{}');
  const locale = root.dataset.locale || document.documentElement.lang || 'zh';
  const apiBase = root.dataset.apiBase || 'https://api.kamitsubaki.wiki';
  const localeRequest = buildAiLocaleRequest(locale);

  // Elements
  const backdrop = root.querySelector('[data-studio-backdrop]');
  const newBtn = root.querySelector('[data-studio-new]');
  const filterInput = root.querySelector('[data-studio-filter]');
  const threadsContainer = root.querySelector('[data-studio-threads]');
  const clearAllBtn = root.querySelector('[data-studio-clear]');
  const userAvatarSlot = root.querySelector('[data-studio-user-avatar]');
  const quotaText = root.querySelector('[data-studio-quota-text]');
  const quotaBarEl = root.querySelector('[data-studio-quota-bar]');
  const loginLink = root.querySelector('[data-studio-login]');

  const heroAvatarRoot = root.querySelector('[data-studio-hero-avatar] .obs-avatar');
  const contextRow = root.querySelector('[data-studio-context-row]');
  const contextLabel = root.querySelector('[data-studio-context-label]');
  const contextClearBtn = root.querySelector('[data-studio-context-clear]');

  const devToggleBtn = root.querySelector('[data-studio-dev-toggle]');
  const devLabel = root.querySelector('[data-studio-dev-label]');
  const devPanel = root.querySelector('[data-studio-dev-panel]');
  const devUrlInput = root.querySelector('[data-studio-dev-url]');
  const devModelInput = root.querySelector('[data-studio-dev-model]');
  const devKeyInput = root.querySelector('[data-studio-dev-key]');
  const devSaveBtn = root.querySelector('[data-studio-dev-save]');
  const devClearBtn = root.querySelector('[data-studio-dev-clear]');

  const leftToggleBtn = root.querySelector('[data-studio-left-toggle]');
  const dockSidebarBtn = root.querySelector('[data-studio-dock-sidebar]');
  const activeTitleEl = root.querySelector('[data-studio-active-title]');
  const evidenceToggleBtn = root.querySelector('[data-studio-evidence-toggle]');
  const evidenceBadgeEl = root.querySelector('[data-studio-evidence-count]');
  const noticeBar = root.querySelector('[data-studio-notice]');

  const streamShell = root.querySelector('[data-studio-stream-shell]');
  const streamEl = root.querySelector('[data-studio-stream]');
  const streamInner = root.querySelector('[data-studio-stream-inner]');
  const emptyStage = root.querySelector('[data-studio-empty]');
  const scrollLatestBtn = root.querySelector('[data-studio-scroll-latest]');
  const scrollLatestLabel = root.querySelector('[data-studio-scroll-latest-label]');
  const citePopover = root.querySelector('[data-studio-cite-popover]');

  const form = root.querySelector('[data-studio-form]');
  const input = root.querySelector('[data-studio-input]');
  const modeGroup = root.querySelector('[data-studio-mode]');
  const sendBtn = root.querySelector('[data-studio-send]');
  const stopBtn = root.querySelector('[data-studio-stop]');
  const charCountEl = root.querySelector('[data-studio-char-count]');

  const evidenceCloseBtn = root.querySelector('[data-studio-evidence-close]');
  const evidenceTabsEl = root.querySelector('[data-studio-evidence-tabs]');
  const evidenceTabSources = root.querySelector('[data-studio-evidence-tab="sources"]');
  const evidenceTabEntities = root.querySelector('[data-studio-evidence-tab="entities"]');
  const evidenceBody = root.querySelector('[data-studio-evidence-body]');

  // State
  let conversationId = '';
  let activeController = null;
  let activeStreamBuffer = null;
  let autoFollowScroll = true;
  let isComposing = false;
  let historyDirty = false;
  let filterTerm = '';
  let activeEvidenceTab = 'sources';
  let activeEvidenceKind = 'all';
  let userClosedEvidence = false;
  let activeEvidenceTurnKey = '';
  let editingThreadId = '';
  let boundPageContext = null;
  let returnContext = { url: '', title: '' };
  let keepRailOnUnload = false;
  let popoverHideTimer = 0;
  let isPopoverActive = false;

  const history = [];
  const persistedTurns = [];
  const turnEvidenceRegistry = new Map();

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

  const setActiveHeaderTitle = (rawTitle) => {
    if (!(activeTitleEl instanceof HTMLElement)) return;
    const text = String(rawTitle || '').trim() || copy.newTitle || '神椿观测研究台';
    activeTitleEl.textContent = convertAiResponseText(text, localeRequest.locale);
  };

  const syncThreadUrlParam = (id) => {
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('from');
      nextUrl.searchParams.delete('q');
      nextUrl.searchParams.delete('new');
      if (id) nextUrl.searchParams.set('thread', id);
      else nextUrl.searchParams.delete('thread');
      window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}`);
    } catch {
      // Ignore history errors.
    }
  };

  const syncDockButtonMeta = () => {
    if (!(dockSidebarBtn instanceof HTMLElement)) return;
    if (returnContext.title) {
      const tpl = String(copy.dockSidebarTargetPrefix || '返回「{title}」伴读侧栏');
      const tip = convertAiResponseText(tpl.replace('{title}', returnContext.title), localeRequest.locale);
      dockSidebarBtn.title = tip;
      dockSidebarBtn.setAttribute('aria-label', tip);
    } else {
      const baseTip = convertAiResponseText(
        copy.dockSidebarTitle || '返回原词条并切回伴读侧栏继续当前对话',
        localeRequest.locale,
      );
      dockSidebarBtn.title = baseTip;
      dockSidebarBtn.setAttribute('aria-label', baseTip);
    }
  };

  const setEvidenceOpen = (open, { byUser = false } = {}) => {
    const next = Boolean(open);
    if (byUser && !next) userClosedEvidence = true;
    if (byUser && next) userClosedEvidence = false;
    root.dataset.evidenceOpen = String(next);
    evidenceToggleBtn?.setAttribute('aria-expanded', String(next));
    syncBackdrop();
  };

  const syncBackdrop = () => {
    const mobileLeft = root.dataset.mobileLeftOpen === 'true';
    const mobileEvidence = window.innerWidth <= 1023 && root.dataset.evidenceOpen === 'true';
    if (backdrop instanceof HTMLElement) {
      backdrop.dataset.open = String(mobileLeft || mobileEvidence);
    }
  };

  const persistCrossPageSession = ({ keepOpenOnNav = false } = {}) => {
    const draftText = input instanceof HTMLTextAreaElement ? input.value : '';
    const modeValue = modeGroup?.dataset.value === 'forced' ? 'forced' : 'site';
    writeObserverSession({
      locale,
      conversationId,
      history: history.slice(-10),
      turns: persistedTurns.slice(-8),
      lastPath: normalizeLocalPath(window.location.href),
      lastTitle: activeTitleEl?.textContent || '',
      keepOpenOnNav: Boolean(keepOpenOnNav),
      draft: draftText,
      retrievalMode: modeValue,
      returnUrl: returnContext.url || '',
      returnTitle: returnContext.title || '',
      boundPageContext,
      updatedAt: Date.now(),
    });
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
    if (parsed.origin !== window.location.origin) return;
    const samePage = normalizeLocalPath(parsed.href) === normalizeLocalPath(window.location.href);
    if (samePage && parsed.hash) {
      event.preventDefault();
      if (!jumpToArticleAnchor(parsed.hash)) window.location.hash = parsed.hash;
      return;
    }
    if (samePage) {
      event.preventDefault();
      return;
    }
    keepRailOnUnload = window.innerWidth >= 1024;
    if (keepRailOnUnload) markObserverAutoOpen();
    persistCrossPageSession({ keepOpenOnNav: keepRailOnUnload });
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

  const resizeInput = () => {
    if (!(input instanceof HTMLTextAreaElement)) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(168, Math.max(26, input.scrollHeight))}px`;
  };

  const setBusy = (busy) => {
    if (sendBtn instanceof HTMLElement) sendBtn.hidden = busy;
    if (stopBtn instanceof HTMLElement) stopBtn.hidden = !busy;
  };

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
    if (!(streamEl instanceof HTMLElement)) return;
    const distance = streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight;
    autoFollowScroll = distance <= 56;
    if (streamShell instanceof HTMLElement) {
      streamShell.dataset.scrollTop = String(streamEl.scrollTop > 12);
      streamShell.dataset.scrollBottom = String(distance > 16);
    }
    const shouldShowBtn = !autoFollowScroll && streamEl.scrollHeight > streamEl.clientHeight + 120;
    setScrollLatestVisible(shouldShowBtn, {
      hasNew: Boolean(scrollLatestBtn instanceof HTMLElement && scrollLatestBtn.dataset.hasNew === 'true' && shouldShowBtn),
    });
  };

  const scrollStreamBottom = ({ force = false, notifyIfDetached = false } = {}) => {
    if (!(streamEl instanceof HTMLElement)) return;
    const distance = streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight;
    if (streamShell instanceof HTMLElement) {
      streamShell.dataset.scrollTop = String(streamEl.scrollTop > 12);
      streamShell.dataset.scrollBottom = String(force ? false : distance > 16);
    }
    if (!force && !autoFollowScroll) {
      if (notifyIfDetached) setScrollLatestVisible(true, { hasNew: true });
      return;
    }
    streamEl.scrollTop = streamEl.scrollHeight;
    setScrollLatestVisible(false);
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
  };

  const scheduleHideCitePopover = () => {
    if (popoverHideTimer) window.clearTimeout(popoverHideTimer);
    popoverHideTimer = window.setTimeout(hideCitePopover, 130);
  };

  const showCitePopover = (badgeEl, src, turnKey) => {
    if (!(citePopover instanceof HTMLElement) || !(badgeEl instanceof HTMLElement)) return;
    if (popoverHideTimer) {
      window.clearTimeout(popoverHideTimer);
      popoverHideTimer = 0;
    }
    const wasActive = isPopoverActive && !citePopover.hidden;
    isPopoverActive = true;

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

    const foot = document.createElement('div');
    foot.className = 'obs-cite-popover__foot obs-studio__cite-foot';
    const locateBtn = document.createElement('button');
    locateBtn.type = 'button';
    locateBtn.className = 'obs-studio__cite-action';
    locateBtn.textContent = convertAiResponseText(copy.viewEvidence || '定位证据', localeRequest.locale);
    locateBtn.addEventListener('click', (event) => {
      event.preventDefault();
      hideCitePopover();
      focusEvidenceForTurn(turnKey, {
        tab: 'sources',
        focusSourceId: src.id,
        openPanel: true,
      });
    });

    const openLink = document.createElement('a');
    openLink.className = 'obs-studio__cite-action';
    openLink.href = src.url || '#';
    const isExternal = /^https?:/iu.test(src.url || '') && !normalizeLocalPath(src.url);
    if (isExternal) {
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
    }
    openLink.textContent = isExternal ? '↗' : `${convertAiResponseText('直达词条', localeRequest.locale)} ↗`;
    openLink.addEventListener('click', (event) => handleSmartLinkClick(event, src.url));
    foot.append(locateBtn, openLink);
    citePopover.append(foot);

    if (wasActive) {
      citePopover.dataset.instant = 'true';
    } else {
      delete citePopover.dataset.instant;
    }
    citePopover.hidden = false;
    if (!(streamShell instanceof HTMLElement)) return;
    const shellRect = streamShell.getBoundingClientRect();
    const badgeRect = badgeEl.getBoundingClientRect();
    const popRect = citePopover.getBoundingClientRect();

    const padding = 14;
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

  citePopover?.addEventListener('mouseenter', () => {
    if (popoverHideTimer) {
      window.clearTimeout(popoverHideTimer);
      popoverHideTimer = 0;
    }
  });
  citePopover?.addEventListener('mouseleave', scheduleHideCitePopover);

  streamEl?.addEventListener('scroll', () => {
    updateScrollState();
    hideCitePopover();
  }, { passive: true });
  scrollLatestBtn?.addEventListener('click', () => {
    if (!(streamEl instanceof HTMLElement)) return;
    autoFollowScroll = true;
    setScrollLatestVisible(false);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    streamEl.scrollTo({ top: streamEl.scrollHeight, behavior: reduced ? 'auto' : 'smooth' });
  });

  // Right Evidence Panel Rendering & Citation Focus
  const renderEvidencePanel = ({ focusSourceId = '' } = {}) => {
    if (!(evidenceBody instanceof HTMLElement)) return;
    const evidence = turnEvidenceRegistry.get(activeEvidenceTurnKey) || {
      sources: [],
      recommendations: [],
    };
    const sources = Array.isArray(evidence.sources) ? evidence.sources : [];
    const recs = Array.isArray(evidence.recommendations) ? evidence.recommendations : [];
    const total = sources.length + recs.length;

    if (evidenceBadgeEl instanceof HTMLElement) {
      evidenceBadgeEl.textContent = String(total);
      evidenceBadgeEl.hidden = total <= 0;
    }

    if (evidenceTabsEl instanceof HTMLElement) {
      evidenceTabsEl.dataset.value = activeEvidenceTab;
    }
    if (evidenceTabSources instanceof HTMLElement) {
      evidenceTabSources.textContent = `${convertAiResponseText(copy.sourcesTab || '参考来源', localeRequest.locale)} (${sources.length})`;
      evidenceTabSources.setAttribute('aria-selected', String(activeEvidenceTab === 'sources'));
    }
    if (evidenceTabEntities instanceof HTMLElement) {
      evidenceTabEntities.textContent = `${convertAiResponseText(copy.entitiesTab || '延伸词条', localeRequest.locale)} (${recs.length})`;
      evidenceTabEntities.setAttribute('aria-selected', String(activeEvidenceTab === 'entities'));
    }

    // Highlight turn evidence buttons
    streamInner?.querySelectorAll('[data-turn-evidence-key]').forEach((btn) => {
      if (btn instanceof HTMLElement) {
        btn.dataset.active = String(btn.dataset.turnEvidenceKey === activeEvidenceTurnKey);
      }
    });

    evidenceBody.replaceChildren();

    if (activeEvidenceTab === 'sources') {
      if (!sources.length) {
        const empty = document.createElement('p');
        empty.className = 'obs-studio__evidence-empty';
        empty.textContent = convertAiResponseText(
          copy.sourcesEmpty || '当前对话暂未触发外部或站内条目引用。发起一次档案提问后，完整摘录与来源链接会在此铺开。',
          localeRequest.locale,
        );
        evidenceBody.append(empty);
        return;
      }

      const grounding = computeArchiveGrounding(sources, localeRequest.locale);
      if (focusSourceId && activeEvidenceKind !== 'all') {
        const targetMatch = sources.find((s) => s.id === focusSourceId);
        if (targetMatch && normalizeSourceKindKey(targetMatch, localeRequest.locale) !== activeEvidenceKind) {
          activeEvidenceKind = 'all';
        }
      }
      if (
        activeEvidenceKind !== 'all' &&
        !sources.some((s) => normalizeSourceKindKey(s, localeRequest.locale) === activeEvidenceKind)
      ) {
        activeEvidenceKind = 'all';
      }

      const groundingHeader = renderEvidenceGroundingHeader(grounding, {
        activeKind: activeEvidenceKind,
        locale: localeRequest.locale,
        onSelectKind: (kindKey) => {
          activeEvidenceKind = kindKey;
          renderEvidencePanel();
        },
        ownerDocument: document,
      });
      if (groundingHeader) evidenceBody.append(groundingHeader);

      const visibleSources =
        activeEvidenceKind === 'all'
          ? sources
          : sources.filter((src) => normalizeSourceKindKey(src, localeRequest.locale) === activeEvidenceKind);

      let targetCard = null;
      for (const src of visibleSources) {
        const card = document.createElement('a');
        card.className = 'obs-studio__source-card';
        card.href = src.url || '#';
        if (src.id) card.dataset.studioSourceId = src.id;
        const isExternal = /^https?:/iu.test(src.url || '') && !normalizeLocalPath(src.url);
        if (isExternal) {
          card.target = '_blank';
          card.rel = 'noopener noreferrer';
        }
        card.addEventListener('click', (event) => handleSmartLinkClick(event, src.url));

        const head = document.createElement('div');
        head.className = 'obs-studio__source-head';
        const idEl = document.createElement('span');
        idEl.className = 'obs-studio__source-id';
        idEl.textContent = src.id ? `[${src.id}]` : '·';
        const titleEl = document.createElement('strong');
        titleEl.className = 'obs-studio__source-title';
        titleEl.textContent = convertAiResponseText(src.title || '', localeRequest.locale);
        const arrow = createIcon(isExternal ? 'arrow-up-right' : 'arrow-right', { width: 12, height: 12 }, document);
        head.append(idEl, titleEl, arrow);
        card.append(head);

        const kindLabel = formatEntityKindLabel(src.kind, localeRequest.locale);
        if (kindLabel || src.year) {
          const meta = document.createElement('div');
          meta.className = 'obs-studio__source-meta';
          if (kindLabel) {
            const pill = document.createElement('span');
            pill.className = 'obs-studio__source-kind';
            pill.textContent = convertAiResponseText(kindLabel, localeRequest.locale);
            meta.append(pill);
          }
          if (src.year) {
            const yearSpan = document.createElement('span');
            yearSpan.textContent = String(src.year);
            meta.append(yearSpan);
          }
          card.append(meta);
        }

        const cleanedSnippet = cleanArchiveSnippet(src.snippet);
        if (cleanedSnippet) {
          const snippet = document.createElement('p');
          snippet.className = 'obs-studio__source-snippet';
          snippet.textContent = convertAiResponseText(cleanedSnippet, localeRequest.locale);
          card.append(snippet);
        }

        if (focusSourceId && src.id === focusSourceId) {
          card.classList.add('is-focused');
          targetCard = card;
        }
        evidenceBody.append(card);
      }

      if (targetCard) {
        window.requestAnimationFrame(() => {
          targetCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          window.setTimeout(() => targetCard.classList.remove('is-focused'), 1800);
        });
      }
      return;
    }

    if (!recs.length) {
      const empty = document.createElement('p');
      empty.className = 'obs-studio__evidence-empty';
      empty.textContent = convertAiResponseText(
        copy.entitiesEmpty || '当提问涉及人物、歌曲、专辑或企划关联时，带封面图的直达词条卡片会显示在此处。',
        localeRequest.locale,
      );
      evidenceBody.append(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'obs-entity-cards';
    recs.forEach((item, idx) => {
      if (!item?.url || !item?.title) return;
      const card = document.createElement('a');
      card.className = 'obs-entity-card';
      card.style.setProperty('--obs-stagger', `${idx * 32}ms`);
      card.href = item.url;
      card.addEventListener('click', (event) => handleSmartLinkClick(event, item.url));

      const media = createEntityMediaSlot(item, 'obs-entity-card__media');
      const body = document.createElement('div');
      body.className = 'obs-entity-card__body';

      const head = document.createElement('div');
      head.className = 'obs-entity-card__head';
      const title = document.createElement('strong');
      title.className = 'obs-entity-card__title';
      title.textContent = convertAiResponseText(item.title, localeRequest.locale);
      const arrow = document.createElement('span');
      arrow.className = 'obs-entity-card__arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      head.append(title, arrow);
      body.append(head);

      const metaParts = [];
      if (item.relationLabel) metaParts.push(convertAiResponseText(item.relationLabel, localeRequest.locale));
      if (item.year && !String(item.subtitle || '').includes(item.year)) metaParts.push(item.year);
      else if (item.subtitle) metaParts.push(convertAiResponseText(item.subtitle, localeRequest.locale));
      if (metaParts.length) {
        const meta = document.createElement('div');
        meta.className = 'obs-entity-card__meta';
        meta.textContent = metaParts.join(' · ');
        body.append(meta);
      }

      if (item.reason) {
        const reason = document.createElement('p');
        reason.className = 'obs-entity-card__reason';
        reason.textContent = convertAiResponseText(item.reason, localeRequest.locale);
        body.append(reason);
      }

      card.append(media, body);
      list.append(card);
    });
    evidenceBody.append(list);
  };

  const focusEvidenceForTurn = (turnKey, { tab = '', focusSourceId = '', openPanel = true } = {}) => {
    if (turnKey && turnKey !== activeEvidenceTurnKey) {
      activeEvidenceTurnKey = turnKey;
      activeEvidenceKind = 'all';
    } else if (turnKey) {
      activeEvidenceTurnKey = turnKey;
    }
    if (tab === 'sources' || tab === 'entities') activeEvidenceTab = tab;
    if (openPanel) setEvidenceOpen(true, { byUser: true });
    renderEvidencePanel({ focusSourceId });
  };

  dockSidebarBtn?.addEventListener('click', () => {
    keepRailOnUnload = true;
    markObserverAutoOpen();
    persistCrossPageSession({ keepOpenOnNav: true });
    markObserverTransition('studio-to-rail');
    const target = resolveReturnTarget(
      { returnUrl: returnContext.url || boundPageContext?.url || '' },
      locale,
    );
    window.location.assign(target);
  });

  root.querySelectorAll('.obs-studio__quick-route').forEach((link) => {
    link.addEventListener('click', () => {
      keepRailOnUnload = false;
      persistCrossPageSession({ keepOpenOnNav: false });
    });
  });

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest('.home-chrome a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1) return;
      if (normalizeLocalPath(anchor.href)) {
        keepRailOnUnload = false;
        persistCrossPageSession({ keepOpenOnNav: false });
      }
    },
    true,
  );

  window.addEventListener('pagehide', () => {
    persistCrossPageSession({ keepOpenOnNav: keepRailOnUnload });
  });

  evidenceTabSources?.addEventListener('click', () => {
    activeEvidenceTab = 'sources';
    renderEvidencePanel();
  });
  evidenceTabEntities?.addEventListener('click', () => {
    activeEvidenceTab = 'entities';
    renderEvidencePanel();
  });
  evidenceToggleBtn?.addEventListener('click', () => {
    const next = root.dataset.evidenceOpen !== 'true';
    setEvidenceOpen(next, { byUser: true });
    if (next) renderEvidencePanel();
  });
  evidenceCloseBtn?.addEventListener('click', () => {
    setEvidenceOpen(false, { byUser: true });
  });

  leftToggleBtn?.addEventListener('click', () => {
    if (window.innerWidth <= 1023) {
      const next = root.dataset.mobileLeftOpen !== 'true';
      root.dataset.mobileLeftOpen = String(next);
      leftToggleBtn.setAttribute('aria-expanded', String(next));
      syncBackdrop();
      return;
    }
    const collapsed = root.dataset.leftCollapsed === 'true';
    root.dataset.leftCollapsed = String(!collapsed);
    leftToggleBtn.setAttribute('aria-expanded', String(collapsed));
  });

  backdrop?.addEventListener('click', () => {
    root.dataset.mobileLeftOpen = 'false';
    if (window.innerWidth <= 1023) {
      setEvidenceOpen(false, { byUser: true });
    }
    syncBackdrop();
  });

  // Server Capabilities & Account Bar Sync
  const applyServerCapabilities = () => {
    const caps = bootstrapState.capabilities || {};
    const paused = caps.observerEnabled === false && !readDevModelConfig();
    const maxLen = Number(bootstrapState.quota?.messageMaxLength || 0);
    if (input instanceof HTMLTextAreaElement && maxLen >= 200 && maxLen <= 4000) {
      input.maxLength = maxLen;
    }

    const webBtn = modeGroup?.querySelector('[data-studio-mode-opt="forced"]');
    const siteBtn = modeGroup?.querySelector('[data-studio-mode-opt="site"]');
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

    const noticeText = paused
      ? '观测助手当前处于后台维护暂停状态，暂不接收实时提问；你仍可直接浏览历史与档案。'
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
    if (input instanceof HTMLTextAreaElement) input.disabled = paused;
    syncComposerState();
  };

  const syncBoundEntryChip = (entryObj) => {
    boundPageContext = entryObj && entryObj.title ? entryObj : null;
    if (!(contextRow instanceof HTMLElement) || !(contextLabel instanceof HTMLElement)) return;
    if (boundPageContext) {
      contextLabel.textContent = convertAiResponseText(
        `关联词条 · ${boundPageContext.title}`,
        localeRequest.locale,
      );
      contextRow.hidden = false;
    } else {
      contextRow.hidden = true;
    }
  };

  contextClearBtn?.addEventListener('click', () => {
    syncBoundEntryChip(null);
  });

  const renderAccountQuotaBar = () => {
    if (userAvatarSlot instanceof HTMLElement) {
      userAvatarSlot.replaceChildren(createUserAvatar(bootstrapState.viewer, { size: 'sm', ownerDocument: document }));
    }
    if (!(quotaText instanceof HTMLElement)) return;
    const quota = bootstrapState.quota;
    const isLoggedIn = Boolean(bootstrapState.isLoggedIn);
    if (!quota) {
      quotaText.textContent = isLoggedIn
        ? String(bootstrapState.viewer?.displayName || 'Observer')
        : convertAiResponseText(copy.guestLabel || '游客会话', localeRequest.locale);
      if (quotaBarEl instanceof HTMLElement) quotaBarEl.style.transform = 'scaleX(1)';
      if (loginLink instanceof HTMLElement) loginLink.hidden = isLoggedIn;
      return;
    }
    const rem = Math.max(0, Number(quota.remaining ?? 0));
    const lim = Math.max(1, Number(quota.limit ?? (isLoggedIn ? 120 : 5)));
    if (quotaBarEl instanceof HTMLElement) {
      const ratio = Math.max(0.04, Math.min(1, rem / lim));
      quotaBarEl.style.transform = `scaleX(${ratio.toFixed(3)})`;
    }
    if (isLoggedIn) {
      const displayName = String(bootstrapState.viewer?.displayName || 'Observer').slice(0, 14);
      const tpl = String(copy.accountUserQuota || '{name} · 今日余 {rem}/{limit}');
      quotaText.textContent = convertAiResponseText(
        tpl
          .replace('{name}', displayName)
          .replace('{rem}', String(rem))
          .replace('{limit}', String(lim)),
        localeRequest.locale,
      );
      if (loginLink instanceof HTMLElement) loginLink.hidden = true;
    } else {
      const tpl = String(copy.accountGuestQuota || '游客 · 免费余 {rem}/{limit}');
      quotaText.textContent = convertAiResponseText(
        tpl
          .replace('{rem}', String(rem))
          .replace('{limit}', String(lim)),
        localeRequest.locale,
      );
      if (loginLink instanceof HTMLElement) loginLink.hidden = false;
    }
  };

  // Left Cloud History Directory Rendering
  const renderThreadList = (threads) => {
    if (!(threadsContainer instanceof HTMLElement)) return;
    threadsContainer.replaceChildren();
    const list = Array.isArray(threads) ? threads : [];
    if (clearAllBtn instanceof HTMLElement) {
      clearAllBtn.hidden = list.length === 0;
    }
    const needle = filterTerm.trim().toLowerCase();
    const filtered = needle
      ? list.filter(
          (item) =>
            String(item.title || '').toLowerCase().includes(needle) ||
            String(item.lastPageTitle || '').toLowerCase().includes(needle),
        )
      : list;

    if (!filtered.length) {
      const empty = document.createElement('p');
      empty.className = 'obs-studio__threads-empty';
      empty.textContent = convertAiResponseText(
        needle
          ? copy.filterEmpty || '未找到匹配的观测历史。'
          : copy.historyEmpty || '暂无云端记录，发起一次研究后会自动归档。',
        localeRequest.locale,
      );
      threadsContainer.append(empty);
      return;
    }

    const nowMs = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayCutoff = startOfToday.getTime();
    const sevenDayCutoff = nowMs - 7 * 86400 * 1000;

    const groups = [
      { key: 'today', label: copy.groupToday || '今天', items: [] },
      { key: 'week', label: copy.groupWeek || '最近 7 天', items: [] },
      { key: 'older', label: copy.groupOlder || '更早', items: [] },
    ];

    for (const thread of filtered) {
      const ts = parseThreadTimestamp(thread.updatedAt || thread.createdAt);
      if (ts >= todayCutoff) groups[0].items.push(thread);
      else if (ts >= sevenDayCutoff) groups[1].items.push(thread);
      else groups[2].items.push(thread);
    }

    for (const group of groups) {
      if (!group.items.length) continue;
      const section = document.createElement('div');
      section.className = 'obs-studio__thread-group';
      const labelEl = document.createElement('div');
      labelEl.className = 'obs-studio__group-label';
      labelEl.textContent = convertAiResponseText(group.label, localeRequest.locale);
      section.append(labelEl);

      for (const thread of group.items) {
        const row = document.createElement('div');
        row.className = 'obs-studio__thread-item';
        if (thread.id && thread.id === conversationId) {
          row.dataset.active = 'true';
        }

        if (editingThreadId === thread.id) {
          const renameInput = document.createElement('input');
          renameInput.type = 'text';
          renameInput.className = 'obs-studio__thread-rename-input';
          renameInput.maxLength = 120;
          renameInput.value = String(thread.title || '');
          let settled = false;
          const commitRename = async (save) => {
            if (settled) return;
            settled = true;
            const nextTitle = renameInput.value.trim();
            editingThreadId = '';
            if (save && nextTitle && nextTitle !== String(thread.title || '')) {
              try {
                const res = await fetch(`${apiBase}/api/ai/v2/observer/threads/${encodeURIComponent(thread.id)}`, {
                  method: 'PATCH',
                  credentials: 'include',
                  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                  body: JSON.stringify({ title: nextTitle }),
                });
                if (res.ok) {
                  thread.title = nextTitle;
                  if (conversationId === thread.id) setActiveHeaderTitle(nextTitle);
                }
              } catch {
                // Ignore rename error.
              }
            }
            renderThreadList(bootstrapState.recentThreads);
          };
          renameInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void commitRename(true);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              void commitRename(false);
            }
          });
          renameInput.addEventListener('blur', () => {
            void commitRename(true);
          });
          row.append(renameInput);
          section.append(row);
          window.requestAnimationFrame(() => {
            renameInput.focus();
            renameInput.select();
          });
          continue;
        }

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'obs-studio__thread-open';
        const titleEl = document.createElement('strong');
        titleEl.className = 'obs-studio__thread-title';
        titleEl.textContent = convertAiResponseText(thread.title || '观测记录', localeRequest.locale);

        const metaParts = [];
        if (thread.lastPageTitle) metaParts.push(convertAiResponseText(thread.lastPageTitle, localeRequest.locale));
        const rel = formatRelativeThreadTime(thread.updatedAt, localeRequest.locale);
        if (rel) metaParts.push(rel);
        const metaEl = document.createElement('span');
        metaEl.className = 'obs-studio__thread-meta';
        metaEl.textContent = metaParts.join(' · ');

        openBtn.append(titleEl, metaEl);
        openBtn.addEventListener('click', () => {
          void openSavedThread(thread.id);
          if (window.innerWidth <= 1023) {
            root.dataset.mobileLeftOpen = 'false';
            syncBackdrop();
          }
        });

        const actions = document.createElement('div');
        actions.className = 'obs-studio__thread-actions';

        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'obs-studio__thread-action';
        renameBtn.title = convertAiResponseText(copy.renameThread || '重命名', localeRequest.locale);
        renameBtn.setAttribute('aria-label', renameBtn.title);
        renameBtn.append(createIcon('square-pen', { width: 12, height: 12 }, document));
        renameBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          editingThreadId = thread.id;
          renderThreadList(bootstrapState.recentThreads);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'obs-studio__thread-action';
        delBtn.title = convertAiResponseText(copy.deleteThread || '删除记录', localeRequest.locale);
        delBtn.setAttribute('aria-label', delBtn.title);
        delBtn.append(createIcon('trash-2', { width: 12, height: 12 }, document));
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
              renderThreadList(bootstrapState.recentThreads);
              if (conversationId === thread.id) {
                startNewConversation();
              }
            } else {
              row.classList.remove('is-removing');
            }
          } catch {
            row.classList.remove('is-removing');
          }
        });

        actions.append(renameBtn, delBtn);
        row.append(openBtn, actions);
        section.append(row);
      }

      threadsContainer.append(section);
    }
  };

  const refreshThreadList = async () => {
    try {
      const res = await fetch(`${apiBase}/api/ai/v2/observer/threads?limit=40`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(12_000) : undefined,
      });
      if (!res.ok) return;
      const data = await res.json();
      bootstrapState.recentThreads = Array.isArray(data?.threads) ? data.threads : [];
      bootstrapState.isLoggedIn = Boolean(data?.isLoggedIn);
      historyDirty = false;
      renderThreadList(bootstrapState.recentThreads);
    } catch {
      // Offline fallback.
    }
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
      renderThreadList(bootstrapState.recentThreads);
    } catch {
      // Graceful fallback.
    }
    return bootstrapState;
  };

  // Markdown Enhancement (code blocks + tables + interactive citation badges)
  const enhanceRenderedMarkdown = (fragment, { sourcesById, turnKey }) => {
    fragment.querySelectorAll('table').forEach((table) => {
      if (table.parentElement?.classList.contains('obs-table-scroll')) return;
      const scroller = document.createElement('div');
      scroller.className = 'obs-table-scroll';
      table.replaceWith(scroller);
      scroller.append(table);
    });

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
        try {
          await navigator.clipboard.writeText((codeEl?.textContent ?? pre.textContent ?? '').trimEnd());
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
      anchor.addEventListener('click', (event) => handleSmartLinkClick(event, href));
    });

    if (sourcesById && sourcesById.size > 0) {
      const citePattern = /\[S(\d+)(?:\s*[,，、]\s*S?(\d+))*\]/gu;
      const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
      const textNodes = [];
      let current = walker.nextNode();
      while (current) {
        const parent = current.parentElement;
        if (parent && !parent.closest('a, code, pre') && current.nodeValue?.includes('[S')) {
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
              badge.href = src.url || '#';
              badge.dataset.citeId = src.id;
              badge.textContent = num;
              badge.setAttribute(
                'aria-label',
                `[${src.id}] ${convertAiResponseText(src.title || '', localeRequest.locale)}`,
              );
              badge.addEventListener('mouseenter', () => showCitePopover(badge, src, turnKey));
              badge.addEventListener('focus', () => showCitePopover(badge, src, turnKey));
              badge.addEventListener('mouseleave', scheduleHideCitePopover);
              badge.addEventListener('blur', scheduleHideCitePopover);
              badge.addEventListener('click', (event) => {
                event.preventDefault();
                hideCitePopover();
                focusEvidenceForTurn(turnKey, {
                  tab: 'sources',
                  focusSourceId: src.id,
                  openPanel: true,
                });
              });
              replacement.append(badge);
            });
            lastIndex = match.index + match[0].length;
          }
          match = citePattern.exec(raw);
        }

        if (matchedAny) {
          if (lastIndex < raw.length) replacement.append(document.createTextNode(raw.slice(lastIndex)));
          node.replaceWith(replacement);
        }
      }
    }
  };

  const createSkeletonProse = () => {
    const wrap = document.createElement('div');
    wrap.className = 'obs-skeleton';
    wrap.setAttribute('aria-hidden', 'true');
    for (const width of ['82%', '100%', '58%']) {
      const line = document.createElement('span');
      line.className = 'obs-skeleton__line';
      line.style.width = width;
      wrap.append(line);
    }
    return wrap;
  };

  const renderTurnFollowups = (followupsWrap, items) => {
    if (!(followupsWrap instanceof HTMLElement)) return;
    const node = renderFollowupInquiries(items, {
      heading: copy.followupsSection || '继续追问',
      locale: localeRequest.locale,
      compact: false,
      showHeader: true,
      onSelect: (localized) => {
        void submitPrompt(localized);
      },
      ownerDocument: document,
    });
    if (!node) {
      followupsWrap.replaceChildren();
      followupsWrap.hidden = true;
      return;
    }
    followupsWrap.replaceChildren(node);
    followupsWrap.hidden = false;
  };

  const createTurnSection = (promptText, turnKey, { showSkeleton = true, restored = false } = {}) => {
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

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'obs-turn__query-tool';
    editBtn.title = convertAiResponseText(copy.editPrompt || '编辑提问', localeRequest.locale);
    editBtn.setAttribute('aria-label', editBtn.title);
    editBtn.append(createIcon('square-pen', { width: 12.5, height: 12.5 }, document));
    editBtn.addEventListener('click', () => {
      if (!(input instanceof HTMLTextAreaElement) || input.disabled) return;
      input.value = promptText;
      resizeInput();
      syncComposerState();
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    });

    const copyQBtn = document.createElement('button');
    copyQBtn.type = 'button';
    copyQBtn.className = 'obs-turn__query-tool';
    copyQBtn.title = convertAiResponseText(copy.copy || '复制', localeRequest.locale);
    copyQBtn.setAttribute('aria-label', copyQBtn.title);
    copyQBtn.append(createIcon('copy', { width: 12.5, height: 12.5 }, document));
    copyQBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(promptText);
        copyQBtn.replaceChildren(createIcon('check', { width: 12.5, height: 12.5 }, document));
        window.setTimeout(() => {
          copyQBtn.replaceChildren(createIcon('copy', { width: 12.5, height: 12.5 }, document));
        }, 1200);
      } catch {
        // Clipboard unavailable.
      }
    });

    queryTools.append(editBtn, copyQBtn);
    queryCard.append(userAvatar, queryEl, queryTools);

    const assistantHead = document.createElement('div');
    assistantHead.className = 'obs-turn__assistant-head';

    const agentAvatar = createAgentAvatar({
      size: 'md',
      state: showSkeleton ? 'thinking' : 'idle',
      ownerDocument: document,
    });

    const traceDetails = document.createElement('details');
    traceDetails.className = 'obs-trace';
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
    statusText.textContent = copy.thinking || '正在检索站内档案…';
    statusWrap.append(indicator, statusText);

    const summaryRight = document.createElement('span');
    summaryRight.className = 'obs-trace__summary-right';
    const latencyEl = document.createElement('span');
    latencyEl.className = 'obs-trace__latency';
    latencyEl.hidden = true;
    const chevron = document.createElement('span');
    chevron.className = 'obs-trace__chevron-icon';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.append(createIcon('chevron-right', { width: 12, height: 12 }, document));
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
    tracePanelCountEl.textContent = '';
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
    if (showSkeleton) bodyEl.append(createSkeletonProse());

    const intelPathEl = document.createElement('div');
    intelPathEl.className = 'obs-turn__intel-path';
    intelPathEl.hidden = true;

    const mediaEl = document.createElement('div');
    mediaEl.className = 'obs-turn__media';
    mediaEl.hidden = true;

    const dossiersEl = document.createElement('div');
    dossiersEl.className = 'obs-turn__dossiers';
    dossiersEl.hidden = true;

    const followupsEl = document.createElement('div');
    followupsEl.className = 'obs-turn__followups';
    followupsEl.hidden = true;

    const actionsEl = document.createElement('div');
    actionsEl.className = 'obs-turn__actions';
    actionsEl.hidden = true;

    turn.append(queryCard, assistantHead, liveChipsEl, bodyEl, intelPathEl, mediaEl, dossiersEl, followupsEl, actionsEl);
    const report = {
      turnKey,
      turn,
      agentAvatar,
      traceDetails,
      statusText,
      latencyEl,
      tracePanelCountEl,
      liveChipsEl,
      traceList,
      bodyEl,
      intelPathEl,
      mediaEl,
      dossiersEl,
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
    if (report.liveChipsEl.children.length >= 4) return;
    report.liveChipsEl.append(createLiveSourceChip(srcObj, { locale: localeRequest.locale, ownerDocument: document }));
    report.liveChipsEl.hidden = false;
  };

  const renderTurnMedia = (report, mediaItems) => {
    if (!(report?.mediaEl instanceof HTMLElement)) return;
    const strip = renderVisualGalleryStrip(mediaItems, {
      locale: localeRequest.locale,
      compact: false,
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

  const renderTurnIntelUi = (report, { sources = [], recommendations = [], turnKey = '' } = {}) => {
    if (report?.intelPathEl instanceof HTMLElement) {
      const pathModel = buildObservationPath(sources, recommendations, localeRequest.locale);
      let lastFocusedSource = '';
      const strip = renderObservationPathStrip(pathModel, {
        locale: localeRequest.locale,
        compact: false,
        onNodeClick: (event, node) => {
          if (node.sourceId && lastFocusedSource !== node.sourceId) {
            event.preventDefault();
            lastFocusedSource = node.sourceId;
            focusEvidenceForTurn(turnKey, {
              tab: 'sources',
              focusSourceId: node.sourceId,
              openPanel: true,
            });
            return;
          }
          handleSmartLinkClick(event, node.url);
        },
        ownerDocument: document,
      });
      if (strip) {
        report.intelPathEl.replaceChildren(strip);
        report.intelPathEl.hidden = false;
      } else {
        report.intelPathEl.replaceChildren();
        report.intelPathEl.hidden = true;
      }
    }

    if (report?.dossiersEl instanceof HTMLElement) {
      const dossiers = renderEntityDossierStrip(recommendations, {
        locale: localeRequest.locale,
        createMediaSlot: createEntityMediaSlot,
        onOpenLink: handleSmartLinkClick,
        onDeepDive: (_item, divePrompt) => {
          if (divePrompt) void submitPrompt(divePrompt);
        },
        ownerDocument: document,
      });
      if (dossiers) {
        report.dossiersEl.replaceChildren(dossiers);
        report.dossiersEl.hidden = false;
      } else {
        report.dossiersEl.replaceChildren();
        report.dossiersEl.hidden = true;
      }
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
        span.textContent = convertAiResponseText(copied ? copy.copied || '已复制' : copy.copy || '复制', localeRequest.locale);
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
    retryBtn.append(
      createIcon('refresh-cw', { width: 12.5, height: 12.5 }, document),
      Object.assign(document.createElement('span'), {
        textContent: convertAiResponseText(copy.retry || '重新生成', localeRequest.locale),
      }),
    );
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
      persistCrossPageSession({ keepOpenOnNav: false });
      report.turn.remove();
      void submitPrompt(promptText);
    });
    btnGroup.append(retryBtn);

    const evidenceData = turnEvidenceRegistry.get(report.turnKey);
    const evCount = (evidenceData?.sources?.length || 0) + (evidenceData?.recommendations?.length || 0);
    if (evCount > 0) {
      const evBtn = document.createElement('button');
      evBtn.type = 'button';
      evBtn.className = 'obs-studio__turn-evidence-btn';
      evBtn.dataset.turnEvidenceKey = report.turnKey;
      evBtn.dataset.active = String(activeEvidenceTurnKey === report.turnKey);
      evBtn.append(
        createIcon('list-tree', { width: 12, height: 12 }, document),
        Object.assign(document.createElement('span'), {
          textContent: `${convertAiResponseText(copy.viewEvidence || '查看证据', localeRequest.locale)} (${evCount})`,
        }),
      );
      evBtn.addEventListener('click', () => {
        focusEvidenceForTurn(report.turnKey, {
          tab: evidenceData?.sources?.length ? 'sources' : 'entities',
          openPanel: true,
        });
      });
      btnGroup.append(evBtn);
    }

    report.actionsEl.append(btnGroup);
    if (latencyMs > 0) {
      const meta = document.createElement('span');
      meta.className = 'obs-turn__meta';
      meta.textContent = latencyMs >= 1000 ? `${(latencyMs / 1000).toFixed(1)}s` : `${Math.round(latencyMs)}ms`;
      report.actionsEl.append(meta);
    }
    report.actionsEl.hidden = false;
  };

  const renderGuardNotice = (report, { kind, message, siteKey = '', retryPrompt = '' }) => {
    report.traceDetails.dataset.running = 'false';
    report.statusText.textContent =
      kind === 'login'
        ? convertAiResponseText(copy.loginPromptTitle || '需要登录继续', localeRequest.locale)
        : kind === 'challenge'
          ? convertAiResponseText(copy.challengeTitle || '请完成安全验证后继续', localeRequest.locale)
          : copy.errorFallback || '观测检索线路暂时繁忙，请稍后重试。';

    const card = document.createElement('div');
    card.className = 'obs-guard-card';
    const textP = document.createElement('p');
    textP.className = 'obs-guard-card__text';
    textP.textContent = convertAiResponseText(message || copy.errorFallback || '', localeRequest.locale);
    card.append(textP);

    if (kind === 'login') {
      const link = document.createElement('a');
      link.className = 'obs-guard-card__btn';
      link.href = copy.accountUrl || `/${locale}/account/`;
      link.textContent = convertAiResponseText(copy.loginPromptAction || '前往登录账号 ↗', localeRequest.locale);
      card.append(link);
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
          copy.challengeFallback || '当前环境未启用验证组件，请稍后重试。',
          localeRequest.locale,
        );
      }
    }

    report.bodyEl.replaceChildren(card);
    scrollStreamBottom({ force: true });
  };

  const renderRestoredTurns = async (stored) => {
    if (!(streamInner instanceof HTMLElement) || !Array.isArray(stored.turns) || !stored.turns.length) {
      return;
    }
    if (emptyStage instanceof HTMLElement) emptyStage.hidden = true;

    if (isTraditionalAiResponseLocale(localeRequest.locale)) {
      await loadTraditionalConverters().catch(() => {});
    }
    const renderer = await loadAiMarkdownRenderer();

    conversationId = String(stored.conversationId || '');
    if (stored.lastTitle) setActiveHeaderTitle(stored.lastTitle);
    else setActiveHeaderTitle(stored.turns[0]?.prompt || copy.newTitle);

    if (Array.isArray(stored.history)) {
      history.push(...stored.history.slice(-10));
    }

    let lastTurnKey = '';
    stored.turns.forEach((savedTurn, idx) => {
      if (!savedTurn?.prompt || !savedTurn?.answer) return;
      persistedTurns.push(savedTurn);
      const turnKey = `restored-${Date.now()}-${idx}`;
      lastTurnKey = turnKey;

      const sourcesList = Array.isArray(savedTurn.sources) ? savedTurn.sources : [];
      const recsList = Array.isArray(savedTurn.recommendations) ? savedTurn.recommendations : [];
      turnEvidenceRegistry.set(turnKey, { sources: sourcesList, recommendations: recsList });

      const report = createTurnSection(savedTurn.prompt, turnKey, { showSkeleton: false, restored: true });
      const steps = Array.isArray(savedTurn.steps) ? savedTurn.steps : [];
      if (steps.length > 0 && sourcesList.length > 0) {
        report.statusText.textContent = String(copy.doneEvidenceTemplate || '已查阅 {steps} 步 · 实证 {sources} 份档案')
          .replace('{steps}', String(steps.length))
          .replace('{sources}', String(sourcesList.length));
      } else {
        report.statusText.textContent =
          steps.length > 0
            ? String(copy.doneStepsTemplate || '已查阅 {n} 步站内档案').replace('{n}', String(steps.length))
            : copy.fallbackSteps || '已对照站内档案';
      }
      if (report.tracePanelCountEl instanceof HTMLElement && steps.length > 0) {
        report.tracePanelCountEl.textContent = `${String(steps.length).padStart(2, '0')} STEPS`;
      }

      steps.forEach((step, stepIdx) => {
        const { row } = createTraceStepRow(
          {
            index: stepIdx + 1,
            toolName: step.toolName || '',
            label: step.label || step.toolName || 'Archive',
            query: step.query || '',
            state: 'done',
            count: typeof step.count === 'number' ? step.count : null,
            durationMs: typeof step.durationMs === 'number' ? step.durationMs : null,
            meta: step.meta || '',
          },
          { locale: localeRequest.locale, ownerDocument: document },
        );
        report.traceList.append(row);
      });

      const sourcesById = new Map(sourcesList.filter((s) => s?.id).map((s) => [s.id, s]));
      const localized = convertAiResponseText(savedTurn.answer, localeRequest.locale);
      const fragment = renderer.render(localized);
      enhanceRenderedMarkdown(fragment, { sourcesById, turnKey });
      report.bodyEl.replaceChildren(fragment);

      renderTurnIntelUi(report, { sources: sourcesList, recommendations: recsList, turnKey });
      if (Array.isArray(savedTurn.media) && savedTurn.media.length) {
        renderTurnMedia(report, savedTurn.media);
      }

      if (Array.isArray(savedTurn.followups) && savedTurn.followups.length) {
        renderTurnFollowups(report.followupsEl, savedTurn.followups);
      }

      attachTurnActions(report, savedTurn.prompt, savedTurn.answer, savedTurn);
      streamInner.append(report.turn);
    });

    if (lastTurnKey) {
      const ev = turnEvidenceRegistry.get(lastTurnKey);
      activeEvidenceTurnKey = lastTurnKey;
      activeEvidenceKind = 'all';
      const hasEv = (ev?.sources?.length || 0) + (ev?.recommendations?.length || 0) > 0;
      if (hasEv && window.innerWidth >= 1280 && !userClosedEvidence) {
        setEvidenceOpen(true);
      }
      renderEvidencePanel();
    }
    scrollStreamBottom({ force: true });
  };

  const startNewConversation = () => {
    activeStreamBuffer?.abort();
    activeController?.abort();
    hideCitePopover();
    conversationId = '';
    history.length = 0;
    persistedTurns.length = 0;
    turnEvidenceRegistry.clear();
    activeEvidenceTurnKey = '';
    activeEvidenceKind = 'all';
    clearObserverSession();
    syncThreadUrlParam('');
    setActiveHeaderTitle(copy.newTitle || '神椿观测研究台');
    streamInner?.querySelectorAll('.obs-turn').forEach((n) => n.remove());
    if (emptyStage instanceof HTMLElement) emptyStage.hidden = false;
    setScrollLatestVisible(false);
    setEvidenceOpen(false);
    renderEvidencePanel();
    renderThreadList(bootstrapState.recentThreads);
    input?.focus({ preventScroll: true });
  };

  const openSavedThread = async (threadId) => {
    if (!threadId || !(streamInner instanceof HTMLElement)) return false;
    try {
      const res = await fetch(`${apiBase}/api/ai/v2/observer/threads/${encodeURIComponent(threadId)}`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return false;
      const data = await res.json();
      const rawMessages = Array.isArray(data?.messages) ? data.messages : [];
      if (!rawMessages.length) return false;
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
                    query: t.query || '',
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
              media: Array.isArray(next.media) ? next.media : [],
              followups: Array.isArray(next.followups) ? next.followups : [],
            });
            i += 1;
          }
        }
      }

      activeStreamBuffer?.abort();
      activeController?.abort();
      history.length = 0;
      persistedTurns.length = 0;
      turnEvidenceRegistry.clear();
      streamInner.querySelectorAll('.obs-turn').forEach((n) => n.remove());

      const targetId = String(data?.thread?.id || threadId);
      syncThreadUrlParam(targetId);
      await renderRestoredTurns({
        conversationId: targetId,
        lastTitle: data?.thread?.title || '',
        history: pairedHistory,
        turns: pairedTurns,
      });
      persistCrossPageSession({ keepOpenOnNav: false });
      renderThreadList(bootstrapState.recentThreads);
      return true;
    } catch {
      // Ignore fetch failure.
      return false;
    }
  };

  const submitPrompt = async (rawPrompt, { turnstileToken = '' } = {}) => {
    const prompt = String(rawPrompt || '').trim();
    if (!prompt || !(streamInner instanceof HTMLElement)) return;

    if (emptyStage instanceof HTMLElement) emptyStage.hidden = true;
    if (!persistedTurns.length) setActiveHeaderTitle(prompt.slice(0, 48));

    streamInner.querySelectorAll('.obs-turn__followups').forEach((el) => {
      if (el instanceof HTMLElement) el.hidden = true;
    });

    activeStreamBuffer?.abort();
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    setBusy(true);
    autoFollowScroll = true;

    const turnKey = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const evidenceBag = { sources: [], recommendations: [], media: [] };
    turnEvidenceRegistry.set(turnKey, evidenceBag);
    activeEvidenceTurnKey = turnKey;
    activeEvidenceKind = 'all';
    renderEvidencePanel();

    const report = createTurnSection(prompt, turnKey, { showSkeleton: true });
    streamInner.append(report.turn);
    scrollStreamBottom({ force: true });
    setAgentAvatarState(report.agentAvatar, 'thinking');
    setAgentAvatarState(heroAvatarRoot, 'thinking');

    const retrievalMode = modeGroup?.dataset.value === 'forced' ? 'forced' : 'site';
    const stepRows = new Map();
    const stepsRecord = [];
    const seenSources = new Set();
    const sourcesById = new Map();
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
        enhanceRenderedMarkdown(fragment, { sourcesById, turnKey });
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
            setAgentAvatarState(heroAvatarRoot, 'streaming');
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
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          message: prompt,
          locale: localeRequest.locale,
          conversationId: conversationId || undefined,
          retrievalMode,
          ...(turnstileToken ? { turnstileToken } : {}),
          history: history.slice(-8),
          ...(devModelConfig ? { devModelConfig } : {}),
          pageContext: boundPageContext
            ? {
                url: boundPageContext.url || `/${locale}/observer/`,
                kind: 'entity',
                title: boundPageContext.title,
              }
            : {
                url: `/${locale}/observer/`,
                kind: 'home',
                title: copy.heroTitle || '神椿观测研究台',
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

      if (!response.body) throw new Error(`HTTP ${response.status}`);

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

          if ((type === 'thread' || type === 'status' || type === 'done') && (data.conversationId || data.threadId)) {
            conversationId = String(data.conversationId || data.threadId);
            syncThreadUrlParam(conversationId);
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
            if (data.persisted) historyDirty = true;
          }

          if (type === 'tool_call') {
            stepCount += 1;
            const baseLabel = convertAiResponseText(data.label || data.toolName || 'Archive', localeRequest.locale);
            const queryTerm = extractToolQueryTerm(data.input);
            report.statusText.textContent = `${baseLabel}…`;
            if (report.tracePanelCountEl instanceof HTMLElement) {
              report.tracePanelCountEl.textContent = `${String(stepCount).padStart(2, '0')} STEPS`;
            }
            if (!firstTokenSeen && !report.userToggledTrace && report.traceDetails instanceof HTMLDetailsElement) {
              report.traceDetails.open = true;
            }
            const stepHandle = createTraceStepRow(
              {
                index: stepCount,
                toolName: data.toolName || '',
                label: baseLabel,
                query: queryTerm,
                state: 'running',
              },
              { locale: localeRequest.locale, ownerDocument: document },
            );
            report.traceList.append(stepHandle.row);
            const recordObj = {
              toolName: data.toolName || '',
              label: baseLabel,
              query: queryTerm,
              count: null,
              durationMs: null,
              meta: '…',
            };
            stepsRecord.push(recordObj);
            if (data.toolCallId) stepRows.set(data.toolCallId, { stepHandle, record: recordObj });
          }

          if (type === 'tool_result') {
            const entry = data.toolCallId ? stepRows.get(data.toolCallId) : null;
            const countVal = typeof data.count === 'number' ? data.count : null;
            const durVal = typeof data.durationMs === 'number' && data.durationMs > 0 ? data.durationMs : null;
            const parts = [];
            if (countVal !== null) parts.push(`${countVal}`);
            if (durVal !== null) parts.push(`${durVal}ms`);
            const metaText = parts.length ? parts.join(' · ') : '✓';
            if (entry) {
              entry.stepHandle.updateResult({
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
            const seenSrc = new Set(evidenceBag.media.map((m) => m.src));
            for (const item of data.items) {
              if (item?.src && !seenSrc.has(item.src) && evidenceBag.media.length < 6) {
                seenSrc.add(item.src);
                evidenceBag.media.push(item);
              }
            }
            renderTurnMedia(report, evidenceBag.media);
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
            evidenceBag.sources.push(srcObj);
            if (srcObj.id) sourcesById.set(srcObj.id, srcObj);
            appendLiveSourceChip(report, srcObj);
            if (window.innerWidth >= 1280 && !userClosedEvidence && root.dataset.evidenceOpen !== 'true') {
              setEvidenceOpen(true);
            }
            renderEvidencePanel();
          }

          if (type === 'recommendations' && Array.isArray(data.items) && data.items.length) {
            evidenceBag.recommendations = data.items;
            if (window.innerWidth >= 1280 && !userClosedEvidence && root.dataset.evidenceOpen !== 'true') {
              setEvidenceOpen(true);
            }
            renderEvidencePanel();
          }

          if (type === 'followups' && Array.isArray(data.items) && data.items.length) {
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

      if (controller.signal.aborted) return;

      const fullAnswer = streamBuffer.getTargetText();
      const totalLatencyMs =
        Number(doneMeta?.latencyMs || 0) ||
        Math.max(1, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - turnStartedAt);
      const secLabel = totalLatencyMs >= 1000 ? `${(totalLatencyMs / 1000).toFixed(1)}s` : `${Math.round(totalLatencyMs)}ms`;

      report.traceDetails.dataset.running = 'false';
      if (report.liveChipsEl instanceof HTMLElement) {
        report.liveChipsEl.hidden = true;
      }
      setAgentAvatarState(report.agentAvatar, 'done');
      setAgentAvatarState(heroAvatarRoot, 'idle');
      let baseSummary = copy.fallbackSteps || '已对照站内档案';
      if (stepCount > 0 && evidenceBag.sources.length > 0) {
        baseSummary = String(copy.doneEvidenceTemplate || '已查阅 {steps} 步 · 实证 {sources} 份档案')
          .replace('{steps}', String(stepCount))
          .replace('{sources}', String(evidenceBag.sources.length));
      } else if (stepCount > 0) {
        baseSummary = String(copy.doneStepsTemplate || '已查阅 {n} 步站内档案').replace('{n}', String(stepCount));
      }
      report.statusText.textContent = baseSummary;
      if (report.latencyEl instanceof HTMLElement) {
        report.latencyEl.textContent = secLabel;
        report.latencyEl.hidden = false;
      }

      renderTurnIntelUi(report, {
        sources: evidenceBag.sources,
        recommendations: evidenceBag.recommendations,
        turnKey,
      });

      if (evidenceBag.media.length) {
        renderTurnMedia(report, evidenceBag.media);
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
          sources: evidenceBag.sources,
          recommendations: evidenceBag.recommendations,
          media: evidenceBag.media,
          followups: pendingFollowups,
        };
        persistedTurns.push(savedTurnEntry);
        persistCrossPageSession({ keepOpenOnNav: false });
        attachTurnActions(report, prompt, fullAnswer, savedTurnEntry, { latencyMs: totalLatencyMs });
        if (historyDirty) void refreshThreadList();
      }
      scrollStreamBottom({ notifyIfDetached: false });
    } catch (error) {
      const frozenText = streamBuffer ? streamBuffer.abort() : '';
      report.traceDetails.dataset.running = 'false';
      setAgentAvatarState(report.agentAvatar, 'stopped');
      setAgentAvatarState(heroAvatarRoot, 'idle');
      if (error?.name === 'AbortError') {
        report.statusText.textContent = convertAiResponseText(copy.stopped || '已停止生成', localeRequest.locale);
        if (frozenText.trim()) {
          try {
            const renderer = await loadAiMarkdownRenderer();
            const localized = convertAiResponseText(frozenText, localeRequest.locale);
            const fragment = renderer.render(localized);
            enhanceRenderedMarkdown(fragment, { sourcesById, turnKey });
            reconcileStreamingBlocks(report.bodyEl, fragment, { streaming: false, animateNew: false });
          } catch {
            report.bodyEl.textContent = frozenText;
          }
          attachTurnActions(report, prompt, frozenText, null);
        } else {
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
        report.statusText.textContent = copy.errorFallback || '观测检索线路暂时繁忙';
        report.bodyEl.textContent = copy.errorFallback || '观测检索线路暂时繁忙，请稍后重试。';
      }
    } finally {
      if (activeStreamBuffer === streamBuffer) activeStreamBuffer = null;
      if (activeController === controller) {
        activeController = null;
        setBusy(false);
      }
      scrollStreamBottom();
    }
  };

  // Local-only Dev API Configuration Panel (shares key with sidebar)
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
      if (devUrlInput instanceof HTMLInputElement && !devUrlInput.value) devUrlInput.value = DEV_PRESETS.deepseek.baseUrl;
      if (devModelInput instanceof HTMLInputElement && !devModelInput.value) devModelInput.value = DEV_PRESETS.deepseek.model;
    }
  };
  syncDevApiUi();

  devToggleBtn?.addEventListener('click', () => {
    if (!(devPanel instanceof HTMLElement)) return;
    const nextOpen = devPanel.hidden;
    devPanel.hidden = !nextOpen;
    devToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    if (nextOpen && devKeyInput instanceof HTMLInputElement) devKeyInput.focus();
  });

  root.querySelectorAll('[data-studio-preset]').forEach((presetBtn) => {
    presetBtn.addEventListener('click', () => {
      const key = presetBtn.getAttribute('data-studio-preset') || 'deepseek';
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
    const model = devModelInput instanceof HTMLInputElement ? devModelInput.value.trim() || 'deepseek-chat' : 'deepseek-chat';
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

  // Event wiring
  newBtn?.addEventListener('click', () => {
    startNewConversation();
    if (window.innerWidth <= 1023) {
      root.dataset.mobileLeftOpen = 'false';
      syncBackdrop();
    }
  });

  filterInput?.addEventListener('input', () => {
    if (filterInput instanceof HTMLInputElement) {
      filterTerm = filterInput.value;
      renderThreadList(bootstrapState.recentThreads);
    }
  });

  clearAllBtn?.addEventListener('click', async () => {
    try {
      const res = await fetch(`${apiBase}/api/ai/v2/observer/threads`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        bootstrapState.recentThreads = [];
        startNewConversation();
      }
    } catch {
      // Ignore error.
    }
  });

  modeGroup?.querySelectorAll('[data-studio-mode-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.getAttribute('data-studio-mode-opt') || 'site';
      modeGroup.dataset.value = value;
      modeGroup.querySelectorAll('[data-studio-mode-opt]').forEach((opt) => {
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
    if (event.key === 'ArrowUp' && input instanceof HTMLTextAreaElement && !input.value && persistedTurns.length > 0) {
      const lastPrompt = persistedTurns[persistedTurns.length - 1]?.prompt;
      if (lastPrompt) {
        event.preventDefault();
        input.value = lastPrompt;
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

  root.querySelectorAll('[data-studio-topic-prompt]').forEach((card) => {
    card.addEventListener('click', () => {
      const promptText = card.getAttribute('data-studio-topic-prompt') || '';
      if (promptText) void submitPrompt(promptText);
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape' && activeController) {
      event.preventDefault();
      activeController.abort();
      setBusy(false);
    }
  });

  // Boot sequence: hydrate bootstrap + seamless bi-directional continuity
  const bootStudio = async () => {
    setActiveHeaderTitle(copy.newTitle || '神椿观测研究台');
    syncComposerState();
    const stored = readObserverSession(locale);

    const params = new URLSearchParams(window.location.search);
    const threadParam = params.get('thread') || '';
    const queryParam = params.get('q') || '';
    const isExplicitNew = params.get('new') === '1';
    const entryParam = params.get('entry') || '';
    const entryUrlParam = params.get('entryUrl') || '';

    if (stored?.returnUrl) {
      returnContext = {
        url: String(stored.returnUrl),
        title: String(stored.returnTitle || ''),
      };
    } else if (entryUrlParam.trim()) {
      returnContext = {
        url: resolveReturnTarget({ returnUrl: entryUrlParam.trim() }, locale),
        title: entryParam.trim(),
      };
    }
    syncDockButtonMeta();

    if (stored?.retrievalMode && modeGroup instanceof HTMLElement) {
      const targetMode = stored.retrievalMode === 'forced' ? 'forced' : 'site';
      modeGroup.dataset.value = targetMode;
      modeGroup.querySelectorAll('[data-studio-mode-opt]').forEach((opt) => {
        opt.setAttribute('aria-checked', String(opt.getAttribute('data-studio-mode-opt') === targetMode));
      });
    }

    if (typeof stored?.draft === 'string' && stored.draft && input instanceof HTMLTextAreaElement && !input.value) {
      input.value = stored.draft;
      resizeInput();
      syncComposerState();
    }

    if (entryParam.trim()) {
      syncBoundEntryChip({
        title: entryParam.trim(),
        url: entryUrlParam.trim() || `/${locale}/observer/`,
      });
    } else if (stored?.boundPageContext?.title) {
      syncBoundEntryChip(stored.boundPageContext);
    }

    await hydrateBootstrap({ force: true });

    if (threadParam) {
      const hasLocalSnapshot =
        stored?.conversationId === threadParam && Array.isArray(stored.turns) && stored.turns.length > 0;
      if (hasLocalSnapshot) {
        syncThreadUrlParam(threadParam);
        await renderRestoredTurns(stored);
      } else {
        const openedRemote = await openSavedThread(threadParam);
        if (!openedRemote && Array.isArray(stored?.turns) && stored.turns.length > 0) {
          await renderRestoredTurns(stored);
        }
      }
    } else if (queryParam.trim()) {
      syncThreadUrlParam('');
      await submitPrompt(queryParam.trim());
    } else if (!isExplicitNew && Array.isArray(stored?.turns) && stored.turns.length > 0) {
      syncThreadUrlParam(stored.conversationId || '');
      await renderRestoredTurns(stored);
    }

    if (window.innerWidth >= 768 && input instanceof HTMLTextAreaElement) {
      input.focus({ preventScroll: true });
    }
  };

  const syncStudioAuthChange = () => {
    bootstrapLoadedAt = 0;
    historyDirty = true;
    bootstrapState.recentThreads = [];
    renderThreadList([]);
    void hydrateBootstrap({ force: true });
  };
  if (typeof window.__obsStudioAuthCleanup === 'function') {
    window.__obsStudioAuthCleanup();
  }
  const onStudioAccountState = (event) => {
    const nextSignedIn = Boolean(event?.detail?.viewer);
    if (nextSignedIn !== bootstrapState.isLoggedIn) syncStudioAuthChange();
  };
  window.addEventListener('kamitsubaki-auth-changed', syncStudioAuthChange);
  window.addEventListener('kamitsubaki-account-state', onStudioAccountState);
  window.__obsStudioAuthCleanup = () => {
    window.removeEventListener('kamitsubaki-auth-changed', syncStudioAuthChange);
    window.removeEventListener('kamitsubaki-account-state', onStudioAccountState);
  };

  void bootStudio();
}

function bootObserverStudio() {
  const studio = document.querySelector('[data-obs-studio]');
  if (studio) initObserverStudio(studio);
}

bootObserverStudio();
document.addEventListener('astro:page-load', bootObserverStudio);
