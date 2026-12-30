// Main interactive controller for the Evergreen Customizable 3D Observer Passport (/[locale]/passport/).
// Coordinates:
// - Splatoon-3-Locker-style free-placement sticker editing directly on 3D book pages (drag, rotate, scale, layer, 6 merch frames)
// - 114+ real site visual assets (portraits, album covers, promo/live posters) + 24 curated Kamitsubaki art stickers
// - 3 studio desk surfaces + live 4-tab Studio Inspector Drawer with smooth 3D book shift/reflow
// - Strict dual-key localStorage persistence (100% compatible with classic /labs/passport/ v3 schema)
// - Dual-track Link Sharing: /{locale}/passport/{canonicalIdentifier}/ permanent profile link + #s={token} compressed snapshot link
// - Safe Read-Only Friend Viewer Mode + 16:9 PNG & lossless full-passport ZIP export

import { renderQrToCanvas } from '../../lib/qrMatrix.mjs';
import {
  PASSPORT_KEY,
  PASSPORT_LIMITS,
  PASSPORT_MAX_OSHI,
  PASSPORT_MAX_SONGS,
  emptyPassport,
  isPassportDate,
  validatePassport,
} from '../../lib/observerPassport.mjs';
import {
  DESK_THEME_KEYS,
  PASSPORT_3D_DESIGN_KEY,
  buildDemoDraft,
  canPlaceStickerOnSurface,
  composePassportModel,
  defaultDesignConfig,
  hasLocalCardContent,
  lookupCyberEventStampByCode,
  normalizeDesignConfig,
} from '../../lib/observerPassport3dData.mjs';
import {
  decodePassportShareToken,
  encodePassportShareToken,
  extractShareTokenFromHash,
} from '../../lib/observerPassport3dShare.mjs';
import { createZipBlob } from '../../lib/simpleZip.mjs';
import { api, apiBase, refreshAuth, state as accountState } from '../accountStore.js';
import { mountPassportBackdrop } from './backdrop.js';
import { mountPassportBookScene } from './bookScene.js';
import { mountPassportCustomizer } from './customizer.js';
import { preloadPassportImages } from './pageRenderer.js';

const BRAND_URLS = [
  '/brand/main-logo-dark.svg',
  '/brand/main-logo-light.svg',
  '/brand/kamitsubakiwiki-long-dark.svg',
  '/brand/kamitsubakiwiki-long-light.svg',
];

const DESK_BREAKPOINT_PX = 960;
const DRAWER_DESKTOP_INSET = 392;

const DEFAULT_RUNTIME_POLICY = Object.freeze({
  enabled: true,
  anonymousEditingEnabled: true,
  anonymousSnapshotShareEnabled: true,
  anonymousStickerLimit: 16,
});

function trackPassportEvent(eventName, detail = {}) {
  try {
    if (typeof window.__KAMITSUBAKI_TRACK_EVENT__ === 'function') {
      window.__KAMITSUBAKI_TRACK_EVENT__(eventName, detail);
    }
  } catch {}
}

function fmt(template, vars = {}) {
  return String(template || '').replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

function cleanText(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').slice(0, limit);
}

function readLocalClassicCard() {
  try {
    const raw = localStorage.getItem(PASSPORT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function readLocalDesignConfig() {
  try {
    const raw = localStorage.getItem(PASSPORT_3D_DESIGN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? normalizeDesignConfig(parsed) : null;
  } catch {
    return null;
  }
}

function sanitizeClassicCard(draft, baseClassic, catalog) {
  const base = emptyPassport();
  let preserved = base;
  if (baseClassic && typeof baseClassic === 'object') {
    try {
      preserved = validatePassport(baseClassic, undefined);
    } catch {
      preserved = base;
    }
  }

  const artistIds = new Set((catalog?.artists || []).map((a) => a.id));
  const releaseIds = new Set((catalog?.releases || []).map((r) => r.id));
  const liveIds = new Set((catalog?.lives || []).map((l) => l.id));
  const songIds = new Set((catalog?.songs || []).map((s) => s.id));

  const nextOshiIds = [
    ...new Set((draft.oshiIds || []).filter((id) => typeof id === 'string' && (!artistIds.size || artistIds.has(id)))),
  ].slice(0, PASSPORT_MAX_OSHI);
  const nextReleases = [
    ...new Set((draft.checkedReleases || []).filter((id) => typeof id === 'string' && (!releaseIds.size || releaseIds.has(id)))),
  ].slice(0, 2000);

  const nextLives = {};
  for (const [id, mode] of Object.entries(draft.attendedLives || {})) {
    if ((!liveIds.size || liveIds.has(id)) && (mode === 'onsite' || mode === 'online')) {
      nextLives[id] = mode;
    }
  }

  const nextSongs = [];
  const seenSongIds = new Set();
  for (const item of draft.signatureSongs || []) {
    if (nextSongs.length >= PASSPORT_MAX_SONGS) break;
    const title = cleanText(String(item?.title || ''), 120).trim();
    if (!title) continue;
    let songId = typeof item?.songId === 'string' && item.songId ? item.songId : null;
    if (songId && ((songIds.size && !songIds.has(songId)) || seenSongIds.has(songId))) {
      songId = null;
    }
    if (songId) seenSongIds.add(songId);
    nextSongs.push({
      songId,
      title,
      artist: cleanText(String(item?.artist || ''), 120).trim(),
    });
  }

  const rawDate = String(draft.sinceDate || '').trim();
  const safeDate = isPassportDate(rawDate) ? rawDate : '';

  const candidate = {
    ...preserved,
    version: 3,
    nickname: cleanText(draft.nickname ?? preserved.nickname, PASSPORT_LIMITS.nickname),
    sinceDate: safeDate,
    region: cleanText(draft.region ?? preserved.region, PASSPORT_LIMITS.region),
    faction: cleanText(draft.faction ?? preserved.faction, PASSPORT_LIMITS.faction),
    favoriteProject: cleanText(draft.favoriteProject ?? preserved.favoriteProject, PASSPORT_LIMITS.favoriteProject),
    originStory: cleanText(draft.originStory ?? preserved.originStory, PASSPORT_LIMITS.originStory),
    note: cleanText(draft.note ?? preserved.note, PASSPORT_LIMITS.note),
    oshiIds: nextOshiIds,
    signatureSongs: nextSongs,
    checkedReleases: nextReleases,
    attendedLives: nextLives,
  };

  return validatePassport(candidate, undefined);
}

function extractPassportPathIdentifier(pathname) {
  const match = String(pathname || '').match(
    /^(?:\/(?:zh|zh-tw|zh-hk|ja|en))?\/passport\/([^/?#]+)\/?$/i,
  );
  if (!match || !match[1] || match[1].includes('.')) return '';
  try {
    const cleaned = decodeURIComponent(match[1]).trim().replace(/^@+/, '');
    return /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(cleaned) ? cleaned : '';
  } catch {
    return '';
  }
}

function readSsrPassportProfile(root) {
  const node = root?.querySelector?.('[data-ssr-passport-profile]');
  if (!node || !node.textContent?.trim()) return null;
  try {
    const parsed = JSON.parse(node.textContent);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function readInitialUrlParams(root) {
  const params = new URLSearchParams(window.location.search);
  const rawPage = Number.parseInt(params.get('page') || '0', 10);
  const page = Number.isInteger(rawPage) && rawPage >= 0 ? rawPage : 0;

  const rawDesk = params.get('desk') || params.get('theme') || '';
  const desk = DESK_THEME_KEYS.includes(rawDesk) ? rawDesk : '';
  const edit = params.get('edit') === '1' || params.get('studio') === '1';

  const ssrUser = (root?.dataset?.passportIdentifier || '').trim().replace(/^@+/, '');
  const pathUser = extractPassportPathIdentifier(window.location.pathname);
  const queryUser = (params.get('u') || '').trim().replace(/^@+/, '');
  const rawUser = ssrUser || pathUser || queryUser;
  const shareUser = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(rawUser) ? rawUser : '';
  const shareToken = extractShareTokenFromHash(window.location.hash);
  const stampCode = (params.get('stamp') || '').trim().slice(0, 40);

  return { page, desk, edit, shareUser, shareToken, stampCode };
}

function syncUrlParams({ locale = 'zh', page, desk, keepShareHash = false, shareUser = '' }) {
  try {
    const url = new URL(window.location.href);
    url.pathname = shareUser
      ? `/${locale}/passport/${encodeURIComponent(shareUser)}/`
      : `/${locale}/passport/`;
    if (page > 0) url.searchParams.set('page', String(page));
    else url.searchParams.delete('page');
    if (desk && DESK_THEME_KEYS.includes(desk)) url.searchParams.set('desk', desk);
    url.searchParams.delete('u');
    url.searchParams.delete('theme');
    url.searchParams.delete('year');
    url.searchParams.delete('stamp');
    const hash = keepShareHash ? url.hash : '';
    window.history.replaceState(null, '', `${url.pathname}${url.search}${hash}`);
  } catch {}
}

async function copyTextToClipboard(text, fallbackInput) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  if (fallbackInput instanceof HTMLInputElement) {
    try {
      fallbackInput.focus();
      fallbackInput.select();
      return document.execCommand('copy');
    } catch {}
  }
  return false;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 40_000);
  }
}

function defaultSurfaceForPage(spreads, pageIdx) {
  const sp = spreads?.[pageIdx];
  if (!sp || sp.kind === 'cover') return 'cover';
  if (sp.kind === 'back') return 'back';
  return `${sp.id}:R`;
}

function pageIndexForSurface(spreads, surface) {
  if (surface === 'cover') return 0;
  if (surface === 'back') return Math.max(0, (spreads?.length || 6) - 1);
  const spreadId = surface.split(':')[0];
  const idx = (spreads || []).findIndex((s) => s.id === spreadId);
  return idx >= 0 ? idx : 0;
}

async function initPassport3D() {
  const root = document.querySelector('[data-passport3d-root]');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  const locale = root.dataset.locale || 'zh';
  const catalogUrl = root.dataset.catalog || `/${locale}/labs/passport-catalog.json`;
  const mediaMapUrl = '/passport-media-map.json';
  const copy = JSON.parse(root.dataset.copy || '{}');

  const backdropUnder = root.querySelector('[data-p3d-backdrop-under]');
  const backdropOver = root.querySelector('[data-p3d-backdrop-over]');
  const sceneHost = root.querySelector('[data-p3d-scene]');
  const loadingOverlay = root.querySelector('[data-p3d-loading]');
  const prevBtn = root.querySelector('[data-p3d-prev]');
  const nextBtn = root.querySelector('[data-p3d-next]');
  const deskBtns = [...root.querySelectorAll('[data-p3d-desk-btn]')];
  const pageJumpBtns = [...root.querySelectorAll('[data-p3d-page-jump]')];
  const customizeBtn = root.querySelector('[data-p3d-customize-toggle]');
  const customizeLabel = root.querySelector('[data-p3d-customize-label]');
  const makeMineBtn = root.querySelector('[data-p3d-make-mine]');
  const drawerHost = root.querySelector('[data-p3d-drawer]');
  const statusChip = root.querySelector('[data-p3d-status-chip]');
  const sourceBadge = root.querySelector('[data-p3d-source-badge]');
  const signInBtn = root.querySelector('[data-p3d-signin]');
  const hoverTooltip = root.querySelector('[data-p3d-hover-tip]');
  const fallbackNotice = root.querySelector('[data-p3d-fallback-notice]');
  const backCoverCard = root.querySelector('[data-p3d-back-card]');
  const backProfileLink = root.querySelector('[data-p3d-back-profile]');
  const backCustomizeBtn = root.querySelector('[data-p3d-back-customize]');
  const backMakeMineBtn = root.querySelector('[data-p3d-back-make-mine]');
  const backShareBtn = root.querySelector('[data-p3d-back-share]');
  const replayBtn = root.querySelector('[data-p3d-replay]');
  const backExportBtn = root.querySelector('[data-p3d-back-export]');

  const exportTrigger = root.querySelector('[data-p3d-export-open]');
  const exportModal = root.querySelector('[data-p3d-export-modal]');
  const exportCloseBtns = [...root.querySelectorAll('[data-p3d-export-close]')];
  const exportCurrentBtn = root.querySelector('[data-p3d-export-current]');
  const exportAllBtn = root.querySelector('[data-p3d-export-all]');
  const exportAllSub = root.querySelector('[data-p3d-export-all-sub]');
  const exportStatus = root.querySelector('[data-p3d-export-status]');
  const exportProgressWrap = root.querySelector('[data-p3d-export-progress]');
  const exportProgressBar = root.querySelector('[data-p3d-export-bar]');

  const shareTrigger = root.querySelector('[data-p3d-share-open]');
  const shareModal = root.querySelector('[data-p3d-share-modal]');
  const shareCloseBtns = [...root.querySelectorAll('[data-p3d-share-close]')];
  const shareProfileSec = root.querySelector('[data-p3d-share-profile-section]');
  const shareProfileInput = root.querySelector('[data-p3d-share-profile-input]');
  const shareProfileCopyBtn = root.querySelector('[data-p3d-share-profile-copy]');
  const shareProfilePreviewLink = root.querySelector('[data-p3d-share-profile-preview]');
  const shareSnapshotInput = root.querySelector('[data-p3d-share-snapshot-input]');
  const shareSnapshotCopyBtn = root.querySelector('[data-p3d-share-snapshot-copy]');
  const sharePreviewLink = root.querySelector('[data-p3d-share-preview-link]');
  const shareAvatarNote = root.querySelector('[data-p3d-share-avatar-note]');
  const shareStatus = root.querySelector('[data-p3d-share-status]');

  let currentPage = 0;
  let drawerOpen = false;
  let selectedStickerId = null;
  let targetSurface = 'cover';
  let catalog = null;
  let mediaMap = null;
  let accountProfile = null;
  let savedLocalCard = null;
  let editableCard = emptyPassport();
  let designConfig = defaultDesignConfig();
  let activeDesk = 'mat';
  let sharedView = null;
  let shareLoadWarning = '';
  let model = null;
  let loadedImages = new Map();
  let backdrop = null;
  let stage = null;
  let customizer = null;
  let isExporting = false;
  let cloudSyncedOnce = false;
  let autoSyncTimer = 0;
  let customizeTracked = false;
  let runtimePolicy = { ...DEFAULT_RUNTIME_POLICY };

  function isEditingLockedByPolicy() {
    if (!runtimePolicy.enabled) return true;
    if (!accountState.viewer?.userId && !runtimePolicy.anonymousEditingEnabled) return true;
    return false;
  }

  async function fetchPassportRuntimePolicy() {
    try {
      const res = await fetch(`${apiBase}/api/public/v1/site-config?locale=${encodeURIComponent(locale)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return { ...DEFAULT_RUNTIME_POLICY };
      const json = await res.json();
      const raw = json?.data?.platform?.passport3d || json?.platform?.passport3d;
      if (!raw || typeof raw !== 'object') return { ...DEFAULT_RUNTIME_POLICY };
      const limit = Number(raw.anonymousStickerLimit);
      return {
        enabled: raw.enabled !== false,
        anonymousEditingEnabled: raw.anonymousEditingEnabled !== false,
        anonymousSnapshotShareEnabled: raw.anonymousSnapshotShareEnabled !== false,
        anonymousStickerLimit: Number.isInteger(limit) ? Math.max(0, Math.min(100, limit)) : 16,
      };
    } catch {
      return { ...DEFAULT_RUNTIME_POLICY };
    }
  }

  function triggerAccountSignIn() {
    const chromeTrigger = document.querySelector('[data-account-open-signin], [data-account-login]');
    if (chromeTrigger instanceof HTMLElement) chromeTrigger.click();
    else window.location.href = `/${locale}/account/`;
  }

  function isShowcasePinned() {
    const list = accountProfile?.showcases;
    return Array.isArray(list) && list.some((m) => m.moduleType === 'passport3d' && m.enabled !== false);
  }

  function scheduleAutoCloudSync() {
    if (!accountState.viewer?.userId || sharedView) return;
    clearTimeout(autoSyncTimer);
    autoSyncTimer = window.setTimeout(async () => {
      autoSyncTimer = 0;
      if (!accountState.viewer?.userId || sharedView) return;
      customizer?.setStatus(copy.fields?.syncingCloud || '同步中…', 'neutral');
      try {
        const ok = await handleSyncCloud();
        if (ok) customizer?.setStatus(copy.fields?.syncCloudDone || '', 'ok');
      } catch {}
    }, 1400);
  }

  function updateDeskChrome() {
    const desk = activeDesk || 'mat';
    root.dataset.desk = desk;
    for (const btn of deskBtns) {
      const active = btn.dataset.p3dDeskBtn === desk;
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function applyDrawerLayout() {
    const locked = isEditingLockedByPolicy();
    const effectiveOpen = !sharedView && !locked && drawerOpen;
    root.classList.toggle('is-drawer-open', effectiveOpen);
    if (drawerHost) {
      drawerHost.hidden = !effectiveOpen;
      drawerHost.setAttribute('aria-hidden', String(!effectiveOpen));
    }
    if (customizeBtn) {
      customizeBtn.hidden = Boolean(sharedView);
      customizeBtn.setAttribute('aria-expanded', String(effectiveOpen));
    }
    if (exportTrigger) {
      exportTrigger.disabled = Boolean(!sharedView && locked);
    }
    if (makeMineBtn) makeMineBtn.hidden = !sharedView;
    if (backCustomizeBtn) backCustomizeBtn.hidden = Boolean(sharedView);
    if (backMakeMineBtn) backMakeMineBtn.hidden = !sharedView;
    if (customizeLabel) {
      customizeLabel.textContent = locked
        ? !runtimePolicy.enabled
          ? '护照维护中'
          : '登录开启编辑'
        : effectiveOpen
          ? copy.closeDrawer
          : copy.customizeBtn;
    }
    stage?.setEditMode(effectiveOpen);
    const isDesktop = window.innerWidth >= DESK_BREAKPOINT_PX;
    stage?.setDrawerInset(effectiveOpen && isDesktop ? DRAWER_DESKTOP_INSET : 0);
  }

  function setDrawerOpen(next) {
    if (sharedView) return;
    if (next && isEditingLockedByPolicy()) {
      if (!runtimePolicy.enabled) {
        if (sourceBadge) sourceBadge.textContent = '3D 护照工坊维护中（仅浏览）';
        return;
      }
      triggerAccountSignIn();
      return;
    }
    drawerOpen = Boolean(next);
    if (!drawerOpen) {
      selectedStickerId = null;
      stage?.setSelectedSticker(null);
    }
    applyDrawerLayout();
    if (drawerOpen) customizer?.refresh();
  }

  function updateNavState(pageIdx) {
    if (!model) return;
    currentPage = pageIdx;
    const total = model.spreads.length;
    const isCover = pageIdx === 0;
    const isBack = pageIdx === total - 1;

    if (prevBtn) prevBtn.hidden = isCover;
    if (nextBtn) nextBtn.hidden = isBack;
    if (backCoverCard) backCoverCard.hidden = true;

    // Keep targetSurface synchronized with the active page
    const sp = model.spreads[pageIdx];
    if (sp?.kind === 'cover') {
      targetSurface = 'cover';
    } else if (sp?.kind === 'back') {
      targetSurface = 'back';
    } else if (sp?.kind === 'spread' && !targetSurface.startsWith(`${sp.id}:`)) {
      targetSurface = `${sp.id}:R`;
    }

    for (const btn of pageJumpBtns) {
      const targetIdx = Number.parseInt(btn.dataset.p3dPageJump || '-1', 10);
      btn.setAttribute('aria-current', targetIdx === currentPage ? 'page' : 'false');
    }

    if (drawerOpen) customizer?.refresh();

    syncUrlParams({
      locale,
      page: currentPage,
      desk: activeDesk,
      keepShareHash: sharedView?.kind === 'snapshot',
      shareUser: sharedView?.kind === 'profile' ? sharedView.shareUser || '' : '',
    });
  }

  function updateSourceBanner() {
    if (!model) return;
    if (backProfileLink && model.identity.canonicalIdentifier) {
      backProfileLink.href = `/${locale}/u/${encodeURIComponent(model.identity.canonicalIdentifier)}/`;
    }
    if (sharedView) {
      if (sourceBadge) {
        sourceBadge.textContent = fmt(copy.sharedViewingBadge, { name: model.identity.displayName });
      }
      if (statusChip) statusChip.dataset.state = 'shared';
      if (signInBtn) signInBtn.hidden = true;
      return;
    }
    if (shareLoadWarning) {
      if (sourceBadge) sourceBadge.textContent = shareLoadWarning;
      if (statusChip) statusChip.dataset.state = 'demo';
      if (signInBtn) signInBtn.hidden = accountState.auth === 'user';
      return;
    }
    if (!runtimePolicy.enabled) {
      if (sourceBadge) sourceBadge.textContent = '护照工坊维护中（仅浏览）';
      if (statusChip) statusChip.dataset.state = 'demo';
      if (signInBtn) signInBtn.hidden = accountState.auth === 'user';
      return;
    }
    if (!accountState.viewer?.userId && !runtimePolicy.anonymousEditingEnabled) {
      if (sourceBadge) sourceBadge.textContent = '仅登录编辑 · 游客浏览模式';
      if (statusChip) statusChip.dataset.state = 'demo';
      if (signInBtn) signInBtn.hidden = false;
      return;
    }
    if (accountProfile?.observerUid) {
      if (sourceBadge) {
        sourceBadge.textContent = cloudSyncedOnce ? copy.cloudSyncedBadge : `NO. ${accountProfile.observerUid}`;
      }
      if (statusChip) statusChip.dataset.state = 'cloud';
      if (signInBtn) signInBtn.hidden = true;
    } else if (savedLocalCard && hasLocalCardContent(savedLocalCard)) {
      if (sourceBadge) sourceBadge.textContent = copy.localBadge;
      if (statusChip) statusChip.dataset.state = 'local';
      if (signInBtn) signInBtn.hidden = accountState.auth === 'user';
    } else {
      if (sourceBadge) sourceBadge.textContent = copy.demoBadge;
      if (statusChip) statusChip.dataset.state = 'demo';
      if (signInBtn) signInBtn.hidden = accountState.auth === 'user';
    }
  }

  function buildEditableCardSnapshot(resolvedModel, existingClassic) {
    const draft = {
      nickname: resolvedModel.identity.displayName,
      sinceDate: resolvedModel.identity.sinceDate,
      region: resolvedModel.identity.region,
      faction: resolvedModel.identity.faction,
      favoriteProject: resolvedModel.identity.favoriteProject,
      originStory: resolvedModel.identity.originStory,
      note: resolvedModel.identity.originStory,
      oshiIds: [...resolvedModel.oshiIds],
      signatureSongs: resolvedModel.signatureSongs.map((s) => ({
        songId: s.songId || null,
        title: s.title,
        artist: s.artist || '',
      })),
      checkedReleases: [...resolvedModel.checkedReleaseIds],
      attendedLives: { ...resolvedModel.attendedLivesMap },
    };
    return sanitizeClassicCard(draft, existingClassic, catalog);
  }

  function collectModelImageUrls(m) {
    const stickerImages = (m.design?.placedStickers || [])
      .filter((s) => s.kind === 'image' && s.src)
      .map((s) => s.src);
    return [
      ...BRAND_URLS,
      m.identity.avatarUrl,
      m.design?.pageBgImage,
      ...m.oshiList.slice(0, 5).map((a) => a.image),
      ...(m.signatureSongs || []).slice(0, 3).map((s) => s.cover),
      ...(m.releases || []).slice(0, 6).map((r) => r.cover),
      ...stickerImages,
    ].filter(Boolean);
  }

  function persistLocalState({ syncCloud = true } = {}) {
    if (sharedView) return;
    shareLoadWarning = '';
    try {
      const cleanCard = sanitizeClassicCard(editableCard, savedLocalCard, catalog);
      editableCard = cleanCard;
      savedLocalCard = cleanCard;
      localStorage.setItem(PASSPORT_KEY, JSON.stringify(cleanCard));
    } catch {}
    try {
      const cleanDesign = normalizeDesignConfig(designConfig);
      designConfig = cleanDesign;
      localStorage.setItem(PASSPORT_3D_DESIGN_KEY, JSON.stringify(cleanDesign));
    } catch {}
    if (syncCloud) scheduleAutoCloudSync();
  }

  async function applyLiveMutation(scope = {}) {
    if (sharedView) return;
    persistLocalState();
    activeDesk = designConfig.deskTheme;
    model = composePassportModel({
      accountProfile,
      localCard: savedLocalCard,
      designConfig,
      catalog,
      mediaMap,
      locale,
    });

    const requiredImageUrls = collectModelImageUrls(model);
    const hasMissingImages = requiredImageUrls.some((u) => !loadedImages.has(u));
    if (scope.reloadImages || hasMissingImages) {
      loadedImages = await preloadPassportImages(requiredImageUrls, loadedImages);
    }

    updateDeskChrome();
    if (scope.desk || scope.covers) {
      backdrop?.setTheme(activeDesk, model.identity.accentColor, loadedImages);
    }
    stage?.updatePassport(model, loadedImages, scope);
    updateSourceBanner();
    syncUrlParams({ locale, page: currentPage, desk: activeDesk });
    if (!customizeTracked) {
      customizeTracked = true;
      trackPassportEvent('passport_3d_customize', {
        eventKey: accountState.viewer?.userId ? 'account_edit' : 'anonymous_edit',
        eventLabel: accountState.viewer?.userId ? '账号定制 3D 护照' : '匿名定制 3D 护照',
      });
    }
  }

  async function handleDesignChange(patch, scope = {}) {
    designConfig = normalizeDesignConfig({ ...designConfig, ...patch });
    if (selectedStickerId && !designConfig.placedStickers.some((s) => s.id === selectedStickerId)) {
      selectedStickerId = null;
      stage?.setSelectedSticker(null);
    }
    await applyLiveMutation(scope);
  }

  async function handleCardChange(patch, scope = {}) {
    editableCard = sanitizeClassicCard({ ...editableCard, ...patch }, savedLocalCard || editableCard, catalog);
    await applyLiveMutation(scope);
  }

  // ---------- Splatoon-3-Locker Free-Placement Sticker Operations ----------
  async function handlePlaceSticker(stickerObj) {
    if (sharedView || !stickerObj || isEditingLockedByPolicy()) return { ok: false, reason: 'readonly' };
    const current = designConfig.placedStickers || [];
    const quota = canPlaceStickerOnSurface(current, stickerObj.surface, Boolean(accountState.viewer?.userId), {
      guestMaxTotal: runtimePolicy.anonymousStickerLimit,
    });
    if (!quota.ok) return quota;

    if (stickerObj.kind === 'image' && stickerObj.src && !loadedImages.has(stickerObj.src)) {
      loadedImages = await preloadPassportImages([stickerObj.src], loadedImages);
    }

    const nextList = [...current, stickerObj];
    selectedStickerId = stickerObj.id;
    targetSurface = stickerObj.surface;
    stage?.setSelectedSticker(selectedStickerId);

    const targetPage = pageIndexForSurface(model?.spreads, stickerObj.surface);
    if (stage && stage.getPage() !== targetPage) stage.setPage(targetPage);

    designConfig = normalizeDesignConfig({ ...designConfig, placedStickers: nextList });
    await applyLiveMutation({ stickersOnly: true, surfaces: [stickerObj.surface] });
    customizer?.refresh();
    return { ok: true };
  }

  function handleUpdateSticker(id, patch, { persist = true } = {}) {
    if (sharedView || !id) return;
    const list = designConfig.placedStickers || [];
    const idx = list.findIndex((s) => s.id === id);
    if (idx < 0) return;

    const prevSurface = list[idx].surface;
    const updated = { ...list[idx], ...patch };
    const nextList = list.map((item, i) => (i === idx ? updated : item));
    const dirtySurfaces = prevSurface === updated.surface ? [prevSurface] : [prevSurface, updated.surface];

    designConfig = normalizeDesignConfig({ ...designConfig, placedStickers: nextList });
    if (model) model.design = designConfig;

    if (persist) {
      persistLocalState();
      updateSourceBanner();
    }
    stage?.updatePassport(model, loadedImages, { stickersOnly: true, surfaces: dirtySurfaces });
  }

  function handleReorderSticker(id, direction) {
    if (sharedView || !id) return;
    const list = [...(designConfig.placedStickers || [])];
    const idx = list.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const surface = list[idx].surface;

    // Find next/prev neighbor on the SAME surface so z-order step always feels immediate
    let swapIdx = -1;
    if (direction === 'up') {
      for (let i = idx + 1; i < list.length; i++) {
        if (list[i].surface === surface) {
          swapIdx = i;
          break;
        }
      }
    } else {
      for (let i = idx - 1; i >= 0; i--) {
        if (list[i].surface === surface) {
          swapIdx = i;
          break;
        }
      }
    }
    if (swapIdx < 0) return;
    [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
    designConfig = normalizeDesignConfig({ ...designConfig, placedStickers: list });
    void applyLiveMutation({ stickersOnly: true, surfaces: [surface] });
    customizer?.refresh();
  }

  async function handleDuplicateSticker(id) {
    if (sharedView || !id || isEditingLockedByPolicy()) return { ok: false, reason: 'readonly' };
    const list = designConfig.placedStickers || [];
    const orig = list.find((s) => s.id === id);
    if (!orig) return { ok: false, reason: 'missing' };
    const quota = canPlaceStickerOnSurface(list, orig.surface, Boolean(accountState.viewer?.userId), {
      guestMaxTotal: runtimePolicy.anonymousStickerLimit,
    });
    if (!quota.ok) return quota;
    const clone = {
      ...orig,
      id: `dup_${Math.random().toString(36).slice(2, 9)}`,
      x: Math.min(0.9, Math.round((orig.x + 0.055) * 1000) / 1000),
      y: Math.min(0.9, Math.round((orig.y + 0.055) * 1000) / 1000),
    };
    return handlePlaceSticker(clone);
  }

  function handleDeleteSticker(id) {
    if (sharedView || !id) return;
    const list = designConfig.placedStickers || [];
    const target = list.find((s) => s.id === id);
    if (!target) return;
    const nextList = list.filter((s) => s.id !== id);
    if (selectedStickerId === id) {
      selectedStickerId = null;
      stage?.setSelectedSticker(null);
    }
    designConfig = normalizeDesignConfig({ ...designConfig, placedStickers: nextList });
    void applyLiveMutation({ stickersOnly: true, surfaces: [target.surface] });
    customizer?.refresh();
  }

  function handleClearSurfaceStickers(surface) {
    if (sharedView || !surface) return;
    const nextList = (designConfig.placedStickers || []).filter((s) => s.surface !== surface);
    if (selectedStickerId && !nextList.some((s) => s.id === selectedStickerId)) {
      selectedStickerId = null;
      stage?.setSelectedSticker(null);
    }
    designConfig = normalizeDesignConfig({ ...designConfig, placedStickers: nextList });
    void applyLiveMutation({ stickersOnly: true, surfaces: [surface] });
    customizer?.refresh();
  }

  async function handleSyncCloud() {
    if (!accountState.viewer?.userId || sharedView) return false;
    clearTimeout(autoSyncTimer);
    autoSyncTimer = 0;
    persistLocalState({ syncCloud: false });
    const prevSync = accountProfile?.observerProfile?.passportSync || {};
    const { customAvatarDataUrl: _dropLocalAvatar, ...rawCloudDesign } = designConfig;
    const cloudDesign = {
      ...rawCloudDesign,
      pageBgImage: String(rawCloudDesign.pageBgImage || '').startsWith('data:')
        ? ''
        : rawCloudDesign.pageBgImage || '',
    };

    const sinceYr = editableCard.sinceDate
      ? Number.parseInt(editableCard.sinceDate.slice(0, 4), 10)
      : null;
    const validSinceYear =
      Number.isInteger(sinceYr) && sinceYr >= 2018 && sinceYr <= 2035 ? sinceYr : null;

    const allowedSources = new Set(Object.keys(copy.discoverySources || {}));
    const safeDiscovery = allowedSources.has(designConfig.discoverySource)
      ? designConfig.discoverySource
      : '';

    const payload = {
      primaryOshiId: editableCard.oshiIds[0] || null,
      oshiIds: editableCard.oshiIds,
      favoriteSongIds: editableCard.signatureSongs.map((s) => s.songId).filter(Boolean),
      attendedLiveIds: Object.keys(editableCard.attendedLives || {}),
      fandomSinceYear: validSinceYear,
      discoverySource: safeDiscovery,
      regionCode: cleanText(editableCard.region || '', 32),
      originStory: cleanText(editableCard.note || editableCard.originStory || '', 160),
      passportSync: {
        ...prevSync,
        checkedReleases: editableCard.checkedReleases,
        attendedLives: editableCard.attendedLives,
        signatureSongs: editableCard.signatureSongs,
        design3d: cloudDesign,
      },
    };

    const updated = await api('/api/account/public-profile/observer-profile', {
      method: 'PUT',
      body: payload,
    });
    if (updated) {
      accountProfile = {
        ...(accountProfile || {}),
        ...updated,
        showcases: updated.showcases || accountProfile?.showcases || [],
      };
      cloudSyncedOnce = true;
      updateSourceBanner();
      trackPassportEvent('passport_3d_sync', {
        eventKey: 'cloud_sync',
        eventLabel: '云端同步 3D 护照',
      });
    }
    return true;
  }

  /**
   * Event stamp redemption hook for Spread 06 (CYBER STAMP BOOK).
   * Connected to production D1-backed endpoints:
   *   - Signed in: POST /api/account/passport/stamps/redeem (atomic serial NO.XXXX + cloud sync)
   *   - Guest:     POST /api/public/v1/passport/stamps/redeem (succeeds if requireLogin=false, else prompts sign-in)
   * Falls back to local built-in event stamp registry only when API is completely unreachable (offline/404/501).
   */
  async function handleRedeemEventStamp(rawCode, { source = 'code' } = {}) {
    const code = String(rawCode || '').trim();
    if (!code) return { ok: false, reason: 'empty', message: '请输入活动核销口令' };

    let resolvedStamp = null;
    let alreadyOwnedServer = false;
    let serverHandled = false;

    if (apiBase) {
      const endpoint = accountState.viewer?.userId
        ? '/api/account/passport/stamps/redeem'
        : '/api/public/v1/passport/stamps/redeem';
      try {
        const res = await fetch(`${apiBase.replace(/\/+$/, '')}${endpoint}`, {
          method: 'POST',
          credentials: accountState.viewer?.userId ? 'include' : 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, source }),
        });
        const json = await res.json().catch(() => ({}));
        const payload = json?.data || json;
        if (res.ok && payload?.stamp?.id && payload?.stamp?.title) {
          resolvedStamp = payload.stamp;
          alreadyOwnedServer = Boolean(payload.alreadyOwned);
          serverHandled = true;
        } else if (![404, 405, 501].includes(res.status)) {
          const errObj = json?.error || {};
          return {
            ok: false,
            reason: errObj.code || 'rejected',
            requireLogin: res.status === 401 || errObj.code === 'login_required' || Boolean(errObj.requireLogin),
            message: errObj.message || '活动核销码无效或已过期',
          };
        } else if (res.status === 404 && json?.error?.code === 'stamp_not_found') {
          const localFallback = lookupCyberEventStampByCode(code);
          if (!localFallback) {
            return {
              ok: false,
              reason: 'stamp_not_found',
              message: json?.error?.message || '活动核销码无效或对应活动尚未开放',
            };
          }
        }
      } catch {
        // Network offline: fall back gracefully below
      }
    }

    if (!resolvedStamp) {
      const def = lookupCyberEventStampByCode(code);
      if (!def) {
        return { ok: false, reason: 'invalid', message: '活动核销码无效或该活动暂未开放' };
      }
      resolvedStamp = {
        id: def.id,
        title: def.title,
        sub: def.sub,
        location: def.location,
        shape: def.shape,
        color: def.color,
        date: new Date().toISOString().slice(0, 10),
        isCustom: false,
      };
    }

    const existing = designConfig.eventStamps || [];
    const matchedLocal = existing.find((s) => s.id === resolvedStamp.id);
    if (matchedLocal && (!serverHandled || alreadyOwnedServer)) {
      if (resolvedStamp.serial && matchedLocal.serial !== resolvedStamp.serial) {
        const updatedList = existing.map((s) => (s.id === resolvedStamp.id ? { ...s, ...resolvedStamp } : s));
        await handleDesignChange({ eventStamps: updatedList }, { covers: false, stickers: false, spreads: ['stamps'] });
      }
      return { ok: true, alreadyOwned: true, stamp: { ...matchedLocal, ...resolvedStamp } };
    }
    const nextStamp = {
      ...resolvedStamp,
      serial: resolvedStamp.serial || `NO.${String(existing.length + 1).padStart(4, '0')}`,
    };
    const nextList = [...existing.filter((s) => s.id !== nextStamp.id), nextStamp];
    await handleDesignChange(
      { eventStamps: nextList },
      { covers: false, stickers: false, spreads: ['stamps'] },
    );
    trackPassportEvent('passport_3d_stamp', {
      eventKey: nextStamp.id,
      eventLabel: `集章: ${nextStamp.title}`,
    });
    return { ok: true, alreadyOwned: alreadyOwnedServer, stamp: nextStamp };
  }

  async function handlePinToShowcase() {
    if (!accountState.viewer?.userId || sharedView) return { ok: false, reason: 'auth' };
    try {
      await handleSyncCloud();
    } catch {
      return { ok: false, reason: 'sync' };
    }
    const existing = Array.isArray(accountProfile?.showcases) ? accountProfile.showcases : [];
    const nextModules = existing.map((m) => ({
      id: m.id,
      moduleType: m.moduleType,
      title: m.title || '',
      config: m.config || {},
      enabled: m.enabled !== false,
    }));

    const existingIdx = nextModules.findIndex((m) => m.moduleType === 'passport3d');
    if (existingIdx >= 0) {
      nextModules[existingIdx].enabled = true;
      nextModules[existingIdx].config = {
        initialPage: currentPage,
        deskTheme: activeDesk,
      };
    } else {
      if (nextModules.length >= 6) {
        return { ok: false, reason: 'full' };
      }
      const defaultTitle =
        locale === 'ja' ? '3D 観測者パスポート' : locale === 'en' ? '3D Observer Passport' : '3D 观测者护照';
      nextModules.push({
        id: `p3d_${Date.now().toString(36)}`,
        moduleType: 'passport3d',
        title: defaultTitle,
        config: {
          initialPage: currentPage,
          deskTheme: activeDesk,
        },
        enabled: true,
      });
    }

    const saved = await api('/api/account/public-profile/showcases', {
      method: 'PUT',
      body: { modules: nextModules },
    });
    if (saved) {
      accountProfile = {
        ...(accountProfile || {}),
        showcases: Array.isArray(saved.modules) ? saved.modules : nextModules,
      };
      updateSourceBanner();
    }
    return { ok: true };
  }

  function handleExportJson() {
    const bundle = {
      kind: 'kamitsubaki-observer-passport-studio',
      version: 1,
      exportedAt: new Date().toISOString(),
      card: sanitizeClassicCard(editableCard, savedLocalCard, catalog),
      design: normalizeDesignConfig(designConfig),
    };
    const blob = new Blob([`${JSON.stringify(bundle, null, 2)}\n`], { type: 'application/json' });
    const uid = model?.identity?.observerUid || 'observer';
    triggerDownload(blob, `kamitsubaki-passport-studio-${uid}.json`);
  }

  async function handleImportJson(rawText) {
    if (!rawText || rawText.length > 1024 * 1024) return false;
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') return false;

    if (parsed.kind === 'kamitsubaki-observer-passport-studio' && parsed.card) {
      const validCard = validatePassport(parsed.card, undefined);
      editableCard = validCard;
      savedLocalCard = validCard;
      if (parsed.design && typeof parsed.design === 'object') {
        designConfig = normalizeDesignConfig(parsed.design);
      }
    } else {
      const validCard = validatePassport(parsed, undefined);
      editableCard = validCard;
      savedLocalCard = validCard;
    }

    selectedStickerId = null;
    stage?.setSelectedSticker(null);
    await applyLiveMutation({ covers: true, stickers: true, spreads: 'all', desk: true, reloadImages: true });
    customizer?.refresh();
    return true;
  }

  async function handleResetDemo() {
    if (sharedView) return;
    try {
      localStorage.removeItem(PASSPORT_3D_DESIGN_KEY);
      localStorage.removeItem(PASSPORT_KEY);
    } catch {}
    const demo = buildDemoDraft(catalog, locale);
    designConfig = defaultDesignConfig();
    activeDesk = designConfig.deskTheme;
    editableCard = sanitizeClassicCard(demo, null, catalog);
    savedLocalCard = null;
    selectedStickerId = null;
    stage?.setSelectedSticker(null);

    model = composePassportModel({
      accountProfile,
      localCard: null,
      designConfig,
      catalog,
      mediaMap,
      locale,
    });
    editableCard = buildEditableCardSnapshot(model, null);
    loadedImages = await preloadPassportImages(collectModelImageUrls(model), loadedImages);
    updateDeskChrome();
    backdrop?.setTheme(activeDesk, model.identity.accentColor, loadedImages);
    stage?.updatePassport(model, loadedImages, { covers: true, stickers: true, spreads: 'all' });
    updateSourceBanner();
    syncUrlParams({ locale, page: currentPage, desk: activeDesk });
    customizer?.refresh();
  }

  async function fetchAccountProfile() {
    try {
      await Promise.race([
        refreshAuth(),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    } catch {}
    if (!accountState.viewer?.userId) return null;
    try {
      return await api('/api/account/public-profile');
    } catch {
      return null;
    }
  }

  async function fetchPublicSharedProfile(identifier) {
    try {
      const url = `${apiBase}/api/public/v1/profiles/${encodeURIComponent(identifier)}?resolve=direct`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const json = await res.json();
      const data = json?.data || json;
      if (!data?.profile || data.private) return null;
      return data.profile;
    } catch {
      return null;
    }
  }

  async function loadAndMount(preservePage = true, { forceOwn = false, openStudio = false } = {}) {
    if (loadingOverlay) loadingOverlay.hidden = false;
    root.classList.remove('is-ready');

    const params = readInitialUrlParams(root);
    if (!preservePage) currentPage = params.page;
    else if (currentPage === 0) currentPage = params.page;

    const fontsReadyBounded = Promise.race([
      document.fonts?.ready?.catch(() => {}) || Promise.resolve(),
      new Promise((resolve) => setTimeout(resolve, 900)),
    ]);

    const wantSnapshot = !forceOwn && Boolean(params.shareToken);
    const wantPublicUser = !forceOwn && !wantSnapshot && Boolean(params.shareUser);
    const ssrData = wantPublicUser ? readSsrPassportProfile(root) : null;
    const ssrMatchesUser =
      ssrData &&
      typeof ssrData.identifier === 'string' &&
      ssrData.identifier.toLowerCase() === params.shareUser.toLowerCase();

    const [loadedCatalog, loadedMediaMap, remoteSelfProfile, loadedPolicy, decodedSnapshot, remotePublicProfile] = await Promise.all([
      catalog
        ? Promise.resolve(catalog)
        : fetch(catalogUrl)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
      mediaMap
        ? Promise.resolve(mediaMap)
        : fetch(mediaMapUrl)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
      fetchAccountProfile(),
      fetchPassportRuntimePolicy(),
      wantSnapshot ? decodePassportShareToken(params.shareToken) : Promise.resolve(null),
      wantPublicUser
        ? ssrMatchesUser
          ? Promise.resolve(
              ssrData.private || ssrData.suspended || ssrData.moderated ? null : ssrData.profile || null,
            )
          : fetchPublicSharedProfile(params.shareUser)
        : Promise.resolve(null),
      fontsReadyBounded,
    ]);
    catalog = loadedCatalog || { artists: [], releases: [], lives: [], songs: [], projects: [], backgrounds: [] };
    mediaMap = loadedMediaMap || mediaMap;
    accountProfile = remoteSelfProfile;
    runtimePolicy = loadedPolicy || { ...DEFAULT_RUNTIME_POLICY };

    sharedView = null;
    shareLoadWarning = '';
    selectedStickerId = null;

    if (wantSnapshot) {
      if (!runtimePolicy.anonymousSnapshotShareEnabled && !accountState.viewer?.userId) {
        shareLoadWarning = '管理员当前已关闭匿名快照链接查看';
      } else if (decodedSnapshot) {
        sharedView = { kind: 'snapshot', card: decodedSnapshot.card, design: decodedSnapshot.design };
      } else {
        shareLoadWarning = copy.sharedLoadError;
      }
    } else if (wantPublicUser) {
      if (ssrMatchesUser && ssrData?.moderated) {
        shareLoadWarning = '该观测者的 3D 护照已被管理员治理隐藏';
      } else if (remotePublicProfile?.passport3dModerated) {
        shareLoadWarning = '该观测者的 3D 护照已被管理员治理隐藏';
      } else if (remotePublicProfile) {
        sharedView = {
          kind: 'profile',
          shareUser: remotePublicProfile.canonicalIdentifier || params.shareUser,
          profile: remotePublicProfile,
        };
      } else {
        shareLoadWarning = copy.sharedLoadError;
      }
    }

    if (sharedView) {
      drawerOpen = false;
      if (sharedView.kind === 'snapshot') {
        const sharedDesign = sharedView.design;
        activeDesk = params.desk || sharedDesign.deskTheme || 'mat';
        model = composePassportModel({
          accountProfile: null,
          localCard: sharedView.card,
          designConfig: sharedDesign,
          catalog,
          mediaMap,
          locale,
        });
      } else {
        const remoteDesign = sharedView.profile?.observerProfile?.passportSync?.design3d || null;
        const sharedDesign = normalizeDesignConfig({
          ...defaultDesignConfig(),
          ...(remoteDesign && typeof remoteDesign === 'object' ? remoteDesign : {}),
        });
        activeDesk = params.desk || sharedDesign.deskTheme || 'mat';
        model = composePassportModel({
          accountProfile: sharedView.profile,
          localCard: null,
          designConfig: sharedDesign,
          catalog,
          mediaMap,
          locale,
        });
      }
    } else {
      const rawLocalCard = readLocalClassicCard();
      savedLocalCard = hasLocalCardContent(rawLocalCard) ? rawLocalCard : null;

      const localDesign = readLocalDesignConfig();
      const remoteDesign = accountProfile?.observerProfile?.passportSync?.design3d || null;
      designConfig = normalizeDesignConfig({
        ...defaultDesignConfig(),
        ...(remoteDesign && typeof remoteDesign === 'object' ? remoteDesign : {}),
        ...(localDesign && typeof localDesign === 'object' ? localDesign : {}),
        ...(params.desk ? { deskTheme: params.desk } : {}),
      });
      activeDesk = designConfig.deskTheme;

      // Merge authoritative server-claimed official event stamps for signed-in users
      if (accountState.viewer?.userId && apiBase) {
        try {
          const claimedRes = await api('/api/account/passport/stamps');
          const serverStamps = Array.isArray(claimedRes?.items) ? claimedRes.items : [];
          if (serverStamps.length) {
            const byId = new Map((designConfig.eventStamps || []).map((s) => [s.id, s]));
            for (const sv of serverStamps) {
              if (sv?.id) byId.set(sv.id, sv);
            }
            designConfig = normalizeDesignConfig({
              ...designConfig,
              eventStamps: [...byId.values()],
            });
          }
        } catch {
          /* non-blocking */
        }
      }

      // QR / Event Stamp Deep-Link (?stamp=CODE): redeem via official backend API (with local fallback)
      let redeemedStampToast = '';
      if (params.stampCode) {
        const res = await handleRedeemEventStamp(params.stampCode, { source: 'qr' });
        if (res?.ok && res.stamp) {
          redeemedStampToast = res.alreadyOwned
            ? `已收集【${res.stamp.title}】${res.stamp.serial ? ` (${res.stamp.serial})` : ''}，为你翻至 06 集章页`
            : `咔哒！扫码获得活动章【${res.stamp.title}】${res.stamp.serial ? ` · ${res.stamp.serial}` : ''}`;
          currentPage = 6;
          drawerOpen = true;
        } else if (res?.message) {
          redeemedStampToast = res.message;
          currentPage = 6;
          drawerOpen = true;
        }
      }

      model = composePassportModel({
        accountProfile,
        localCard: savedLocalCard,
        designConfig,
        catalog,
        mediaMap,
        locale,
      });
      editableCard = buildEditableCardSnapshot(model, rawLocalCard);
      if (openStudio || params.edit) drawerOpen = true;
      if (redeemedStampToast) {
        setTimeout(() => {
          customizer?.setActiveTab('identity');
          customizer?.setStatus(redeemedStampToast, 'ok');
        }, 320);
      }
    }

    loadedImages = await preloadPassportImages(collectModelImageUrls(model), loadedImages);
    updateDeskChrome();

    if (!backdrop) {
      backdrop = mountPassportBackdrop(backdropUnder, backdropOver, {
        theme: activeDesk,
        accentColor: model.identity.accentColor,
        brandImages: loadedImages,
      });
    } else {
      backdrop.setTheme(activeDesk, model.identity.accentColor, loadedImages);
    }

    if (stage) {
      stage.destroy();
      stage = null;
    }

    const startPage = preservePage
      ? Math.max(0, Math.min(model.spreads.length - 1, currentPage))
      : 0;
    targetSurface = defaultSurfaceForPage(model.spreads, startPage);

    stage = mountPassportBookScene(sceneHost, {
      model,
      copy,
      images: loadedImages,
      initialPage: startPage,
      onPageChange: (idx) => updateNavState(idx),
      onHitHover: (hit) => {
        if (!hoverTooltip) return;
        if (hit?.type === 'link' && hit.label) {
          hoverTooltip.textContent = `${hit.label} · ${copy.polaroidHint}`;
          hoverTooltip.hidden = false;
        } else {
          hoverTooltip.hidden = true;
        }
      },
      onHitClick: (hit) => {
        if (hit?.url) window.open(hit.url, '_blank', 'noopener,noreferrer');
      },
      onStickerSelect: (id) => {
        selectedStickerId = id || null;
        if (id) {
          const found = (designConfig.placedStickers || []).find((s) => s.id === id);
          if (found) targetSurface = found.surface;
          if (drawerOpen) customizer?.setActiveTab('decor');
        } else if (drawerOpen) {
          customizer?.refresh();
        }
      },
      onStickerMove: (id, coords, isFinal) => {
        const list = designConfig.placedStickers || [];
        const idx = list.findIndex((s) => s.id === id);
        if (idx < 0) return;
        const nextList = list.map((s, i) => (i === idx ? { ...s, ...coords } : s));
        designConfig = { ...designConfig, placedStickers: nextList };
        if (model) model.design = designConfig;
        targetSurface = coords.surface;
        if (isFinal) {
          designConfig = normalizeDesignConfig(designConfig);
          if (model) model.design = designConfig;
          persistLocalState();
          updateSourceBanner();
          if (drawerOpen) customizer?.refresh();
        }
      },
      onStickerTransform: (id, patch, isFinal) => {
        const list = designConfig.placedStickers || [];
        const idx = list.findIndex((s) => s.id === id);
        if (idx < 0) return;
        const nextList = list.map((s, i) => (i === idx ? { ...s, ...patch } : s));
        designConfig = { ...designConfig, placedStickers: nextList };
        if (model) model.design = designConfig;
        if (isFinal) {
          designConfig = normalizeDesignConfig(designConfig);
          if (model) model.design = designConfig;
          persistLocalState();
          updateSourceBanner();
          if (drawerOpen) customizer?.refresh();
        }
      },
      onStickerDelete: (id) => {
        handleDeleteSticker(id);
      },
      canMoveStickerToSurface: (nextSurface, stickerId) => {
        const res = canPlaceStickerOnSurface(
          designConfig.placedStickers,
          nextSurface,
          Boolean(accountState.viewer?.userId),
          { ignoreId: stickerId, guestMaxTotal: runtimePolicy.anonymousStickerLimit },
        );
        if (!res.ok) {
          customizer?.setStatus(
            fmt(copy.locker?.pageLimitReached || '', { max: res.maxPerSurface }),
            'error',
          );
        }
        return res.ok;
      },
    });

    if (drawerHost) {
      customizer?.destroy();
      customizer = sharedView
        ? null
        : mountPassportCustomizer(drawerHost, {
            locale,
            copy,
            catalog,
            mediaMap,
            apiBase,
            getState: () => ({
              card: editableCard,
              design: designConfig,
              model,
              currentPage,
              targetSurface,
              selectedStickerId,
              isSignedIn: Boolean(accountState.viewer?.userId),
              guestStickerLimit: runtimePolicy.anonymousStickerLimit,
              runtimePolicy,
              isShowcasePinned: isShowcasePinned(),
              publicProfileUrl: accountProfile?.canonicalIdentifier
                ? `/${locale}/u/${encodeURIComponent(accountProfile.canonicalIdentifier)}/`
                : `/${locale}/u/`,
            }),
            onDesignChange: handleDesignChange,
            onCardChange: handleCardChange,
            onFocusPage: (targetPage) => {
              if (stage && typeof targetPage === 'number' && stage.getPage() !== targetPage) {
                stage.setPage(targetPage);
              }
            },
            onSetTargetSurface: (surf) => {
              targetSurface = surf;
              const pg = pageIndexForSurface(model?.spreads, surf);
              if (stage && stage.getPage() !== pg) stage.setPage(pg);
              customizer?.refresh();
            },
            onSelectSticker: (id) => {
              selectedStickerId = id || null;
              stage?.setSelectedSticker(selectedStickerId);
              if (id) {
                const found = (designConfig.placedStickers || []).find((s) => s.id === id);
                if (found) {
                  targetSurface = found.surface;
                  const pg = pageIndexForSurface(model?.spreads, found.surface);
                  if (stage && stage.getPage() !== pg) stage.setPage(pg);
                }
              }
              customizer?.refresh();
            },
            onPlaceSticker: handlePlaceSticker,
            onUpdateSticker: handleUpdateSticker,
            onReorderSticker: handleReorderSticker,
            onDuplicateSticker: handleDuplicateSticker,
            onDeleteSticker: handleDeleteSticker,
            onClearSurfaceStickers: handleClearSurfaceStickers,
            onSyncCloud: handleSyncCloud,
            onPinToShowcase: handlePinToShowcase,
            onRedeemEventStamp: handleRedeemEventStamp,
            onTriggerSignIn: triggerAccountSignIn,
            onExportJson: handleExportJson,
            onImportJson: handleImportJson,
            onResetDemo: handleResetDemo,
            onClose: () => setDrawerOpen(false),
          });
    }

    if (fallbackNotice) fallbackNotice.hidden = !stage.isFallback;
    if (exportAllSub) {
      exportAllSub.textContent = fmt(copy.exportAllSub, { n: model.spreads.length });
    }

    updateSourceBanner();
    updateNavState(stage.getPage());
    applyDrawerLayout();

    requestAnimationFrame(() => {
      root.classList.add('is-ready');
      setTimeout(() => {
        if (loadingOverlay) loadingOverlay.hidden = true;
      }, 240);
    });
  }

  function exitSharedViewToOwnPassport() {
    delete root.dataset.passportIdentifier;
    syncUrlParams({ locale, page: 0, desk: activeDesk, keepShareHash: false, shareUser: '' });
    currentPage = 0;
    void loadAndMount(false, { forceOwn: true, openStudio: true });
  }

  prevBtn?.addEventListener('click', () => {
    if (stage && currentPage > 0) stage.setPage(currentPage - 1);
  });

  nextBtn?.addEventListener('click', () => {
    if (stage && model && currentPage < model.spreads.length - 1) {
      stage.setPage(currentPage + 1);
    }
  });

  replayBtn?.addEventListener('click', () => {
    stage?.setPage(0);
  });

  customizeBtn?.addEventListener('click', () => {
    setDrawerOpen(!drawerOpen);
  });

  backCustomizeBtn?.addEventListener('click', () => {
    setDrawerOpen(true);
    stage?.setPage(0);
  });

  makeMineBtn?.addEventListener('click', exitSharedViewToOwnPassport);
  backMakeMineBtn?.addEventListener('click', exitSharedViewToOwnPassport);

  for (const btn of deskBtns) {
    btn.addEventListener('click', () => {
      const nextDesk = btn.dataset.p3dDeskBtn;
      if (!nextDesk || !DESK_THEME_KEYS.includes(nextDesk) || nextDesk === activeDesk) return;
      activeDesk = nextDesk;
      if (!sharedView) {
        designConfig = normalizeDesignConfig({ ...designConfig, deskTheme: nextDesk });
        try {
          localStorage.setItem(PASSPORT_3D_DESIGN_KEY, JSON.stringify(designConfig));
        } catch {}
      }
      updateDeskChrome();
      backdrop?.setTheme(nextDesk, model?.identity?.accentColor, loadedImages);
      syncUrlParams({
        locale,
        page: currentPage,
        desk: nextDesk,
        keepShareHash: sharedView?.kind === 'snapshot',
        shareUser: sharedView?.kind === 'profile' ? sharedView.shareUser || '' : '',
      });
      if (drawerOpen) customizer?.refresh();
    });
  }

  for (const btn of pageJumpBtns) {
    btn.addEventListener('click', () => {
      const idx = Number.parseInt(btn.dataset.p3dPageJump || '-1', 10);
      if (stage && model && idx >= 0 && idx < model.spreads.length) {
        stage.setPage(idx);
      }
    });
  }

  signInBtn?.addEventListener('click', triggerAccountSignIn);

  window.addEventListener('keydown', (e) => {
    if (!stage || !model) return;
    if (shareModal && !shareModal.hidden) {
      if (e.key === 'Escape') closeShareModal();
      return;
    }
    if (exportModal && !exportModal.hidden) {
      if (e.key === 'Escape' && !isExporting) closeExportModal();
      return;
    }
    const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '');
    if (e.key === 'Escape') {
      if (selectedStickerId) {
        selectedStickerId = null;
        stage.setSelectedSticker(null);
        customizer?.refresh();
        return;
      }
      if (drawerOpen) {
        setDrawerOpen(false);
        return;
      }
    }
    if (inField) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && drawerOpen && !sharedView && selectedStickerId) {
      e.preventDefault();
      handleDeleteSticker(selectedStickerId);
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      if (currentPage < model.spreads.length - 1) stage.setPage(currentPage + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      if (currentPage > 0) stage.setPage(currentPage - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      stage.setPage(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      stage.setPage(model.spreads.length - 1);
    }
  });

  window.addEventListener('hashchange', () => {
    const token = extractShareTokenFromHash(window.location.hash);
    if (token) {
      currentPage = 0;
      void loadAndMount(false);
    }
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      backdrop?.resize();
      stage?.resize();
      applyDrawerLayout();
    }, 80);
  });

  // ---------- Share Modal Logic ----------
  async function openShareModal() {
    if (!shareModal || !model) return;
    shareModal.hidden = false;
    if (shareStatus) shareStatus.textContent = '';

    const origin = window.location.origin;
    const basePath = `${origin}/${locale}/passport/`;

    const canShareProfile =
      !sharedView &&
      Boolean(accountProfile?.canonicalIdentifier) &&
      accountProfile?.profilePublic !== false;
    if (shareProfileSec && shareProfileInput) {
      shareProfileSec.hidden = !canShareProfile;
      if (canShareProfile) {
        const profileShortUrl = `${basePath}${encodeURIComponent(accountProfile.canonicalIdentifier)}/`;
        shareProfileInput.value = profileShortUrl;
        if (shareProfilePreviewLink) shareProfilePreviewLink.href = profileShortUrl;
      }
    }

    let snapshotUrl = window.location.href;
    const anonSnapDisabled =
      !sharedView && !accountState.viewer?.userId && !runtimePolicy.anonymousSnapshotShareEnabled;
    const snapshotSec = shareSnapshotInput?.closest?.('.p3d-share-section');
    if (snapshotSec) snapshotSec.hidden = anonSnapDisabled;
    if (anonSnapDisabled) {
      if (shareStatus) {
        shareStatus.textContent = '管理员当前已暂停匿名快照链接分享，请登录绑定账号后使用永久短链。';
      }
    } else if (sharedView?.kind === 'profile') {
      snapshotUrl = `${basePath}${encodeURIComponent(sharedView.shareUser || '')}/`;
    } else if (sharedView?.kind === 'snapshot') {
      snapshotUrl = window.location.href;
    } else {
      const cardForShare = sanitizeClassicCard(editableCard, savedLocalCard, catalog);
      const token = await encodePassportShareToken({ card: cardForShare, design: designConfig });
      snapshotUrl = `${basePath}#s=${token}`;
    }

    if (shareSnapshotInput) shareSnapshotInput.value = anonSnapDisabled ? '' : snapshotUrl;
    if (sharePreviewLink) sharePreviewLink.href = anonSnapDisabled ? '#' : snapshotUrl;
    if (shareAvatarNote) {
      shareAvatarNote.hidden = true;
    }
    if (!anonSnapDisabled) shareSnapshotCopyBtn?.focus();
  }

  function closeShareModal() {
    if (!shareModal) return;
    shareModal.hidden = true;
    shareTrigger?.focus();
  }

  shareTrigger?.addEventListener('click', () => void openShareModal());
  backShareBtn?.addEventListener('click', () => void openShareModal());
  shareCloseBtns.forEach((btn) => btn.addEventListener('click', closeShareModal));
  shareModal?.addEventListener('click', (e) => {
    if (e.target === shareModal) closeShareModal();
  });

  shareSnapshotCopyBtn?.addEventListener('click', async () => {
    const val = shareSnapshotInput?.value || '';
    if (!val) return;
    const ok = await copyTextToClipboard(val, shareSnapshotInput);
    if (ok) {
      trackPassportEvent('passport_3d_share', {
        eventKey: sharedView?.kind === 'profile' ? 'profile_shortlink' : 'anonymous_snapshot',
        eventLabel: sharedView?.kind === 'profile' ? '复制好友护照短链' : '复制匿名快照链接',
      });
    }
    if (shareStatus) shareStatus.textContent = ok ? copy.shareCopied : copy.shareCopyFailed;
  });

  shareProfileCopyBtn?.addEventListener('click', async () => {
    const val = shareProfileInput?.value || '';
    if (!val) return;
    if (shareProfileCopyBtn) shareProfileCopyBtn.disabled = true;
    if (shareStatus) shareStatus.textContent = copy.fields?.syncingCloud || '…';
    try {
      await handleSyncCloud();
    } catch {} finally {
      if (shareProfileCopyBtn) shareProfileCopyBtn.disabled = false;
    }
    const ok = await copyTextToClipboard(val, shareProfileInput);
    if (ok) {
      trackPassportEvent('passport_3d_share', {
        eventKey: 'profile_shortlink',
        eventLabel: '复制账号永久护照短链',
      });
    }
    if (shareStatus) shareStatus.textContent = ok ? copy.shareCopied : copy.shareCopyFailed;
  });

  // ---------- Export Modal Logic ----------
  let exportPosterMode = true;
  const exportModeBtns = [...root.querySelectorAll('[data-p3d-export-mode]')];
  const syncExportModeButtons = () => {
    exportModeBtns.forEach((btn) => {
      const isActive = (btn.dataset.p3dExportMode === 'poster') === exportPosterMode;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  };
  exportModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      exportPosterMode = btn.dataset.p3dExportMode !== 'clean';
      syncExportModeButtons();
    });
  });

  async function buildExportQrCanvas(targetUrl) {
    try {
      const qrCanvas = document.createElement('canvas');
      renderQrToCanvas(qrCanvas, targetUrl, {
        sizePx: 256,
        quietZone: 0,
        darkColor: 'rgba(255, 255, 255, 0.94)',
        lightColor: 'transparent',
      });
      return qrCanvas;
    } catch {
      return null;
    }
  }

  async function buildExportMeta(targetPageIndex, sharedQrCanvas = undefined) {
    const publicOrigin = 'https://kamitsubaki.wiki';
    const canonicalId =
      accountProfile?.handle ||
      accountProfile?.observerUid ||
      (sharedView?.profile?.handle || sharedView?.profile?.observerUid) ||
      '';
    const hasPersonalLink = Boolean(canonicalId);
    const fullQrUrl = hasPersonalLink
      ? `${publicOrigin}/passport/${encodeURIComponent(canonicalId)}`
      : `${publicOrigin}/${locale}/passport/`;
    const shortDisplay =
      hasPersonalLink && canonicalId.length <= 16
        ? `kamitsubaki.wiki/passport/${canonicalId}`
        : 'kamitsubaki.wiki/passport';

    const qrCanvas = exportPosterMode
      ? sharedQrCanvas !== undefined
        ? sharedQrCanvas
        : await buildExportQrCanvas(fullQrUrl)
      : null;

    const sp = model?.spreads?.[targetPageIndex];
    const pageNavLabel = copy.pageNav?.[targetPageIndex] || sp?.id || '';
    const pageLabel = sp?.kind === 'cover'
      ? (locale === 'en' ? 'COVER' : locale === 'ja' ? '表紙 · COVER' : 'COVER · 精装封面')
      : sp?.kind === 'back'
        ? (locale === 'en' ? 'BACK COVER' : locale === 'ja' ? '裏表紙 · BACK' : 'BACK · 观测封底')
        : `${pageNavLabel}`;

    const id = model?.identity || {};
    const primaryOshi = model?.oshiList?.[0]?.name || '';
    const relCount = model?.releases?.length || 0;
    const liveCount = model?.lives?.length || 0;
    const months = Number(id.observingMonths || 0);
    const statsParts = [
      months > 0 ? (locale === 'en' ? `${months}M` : locale === 'ja' ? `観測 ${months}ヶ月` : `观测 ${months} 个月`) : '',
      relCount > 0 ? (locale === 'en' ? `${relCount} RELEASES` : locale === 'ja' ? `${relCount} 音源` : `${relCount} 张音源`) : '',
      liveCount > 0 ? (locale === 'en' ? `${liveCount} LIVES` : locale === 'ja' ? `${liveCount} 公演` : `${liveCount} 场演出`) : '',
    ].filter(Boolean);

    // Ensure Space Mono Bold (700) is loaded before painting export watermark so left/right typography match 100%
    if (document.fonts?.load) {
      await Promise.allSettled([
        document.fonts.load('700 24px "Space Mono"'),
        document.fonts.load('400 16px "Space Mono"'),
      ]);
    }

    return {
      posterMode: exportPosterMode,
      locale,
      accentColor: id.accentColor || '#e85d75',
      nickname: id.displayName || id.nickname || '',
      handle: accountProfile?.handle || sharedView?.profile?.handle || '',
      observerUid: id.observerUid || '',
      primaryOshi,
      pageLabel,
      statsSummary: statsParts.join(' · '),
      displayUrl: shortDisplay,
      isPersonalLink: hasPersonalLink,
      qrCanvas,
    };
  }

  function openExportModal() {
    if (!exportModal) return;
    syncExportModeButtons();
    exportModal.hidden = false;
    if (exportStatus) exportStatus.textContent = '';
    if (exportProgressWrap) exportProgressWrap.hidden = true;
    exportCurrentBtn?.focus();
  }

  function closeExportModal() {
    if (!exportModal || isExporting) return;
    exportModal.hidden = true;
    exportTrigger?.focus();
  }

  exportTrigger?.addEventListener('click', openExportModal);
  backExportBtn?.addEventListener('click', openExportModal);
  exportCloseBtns.forEach((btn) => btn.addEventListener('click', closeExportModal));
  exportModal?.addEventListener('click', (e) => {
    if (e.target === exportModal) closeExportModal();
  });

  function setExportBusy(busy) {
    isExporting = busy;
    if (exportCurrentBtn) exportCurrentBtn.disabled = busy;
    if (exportAllBtn) exportAllBtn.disabled = busy;
    exportCloseBtns.forEach((btn) => {
      btn.disabled = busy;
    });
  }

  exportCurrentBtn?.addEventListener('click', async () => {
    if (!stage || !backdrop || !model || isExporting) return;
    setExportBusy(true);
    if (exportStatus) exportStatus.textContent = copy.exportingCurrent;
    try {
      await new Promise((r) => requestAnimationFrame(r));
      const exportMeta = await buildExportMeta(currentPage);
      const blob = await stage.captureExportPng(currentPage, backdrop.getState(), exportMeta);
      const spread = model.spreads[currentPage];
      const suffix = spread?.number ? `p${spread.number}-${spread.id}` : spread?.id || 'page';
      const uid = model.identity.observerUid || 'observer';
      triggerDownload(blob, `kamitsubaki-observer-passport-${uid}-${suffix}.png`);
      trackPassportEvent('passport_3d_export', {
        eventKey: exportPosterMode ? 'single_poster' : 'single_clean',
        eventLabel: `导出单页 (${suffix})`,
      });
      if (exportStatus) exportStatus.textContent = copy.exportDone;
    } catch {
      if (exportStatus) exportStatus.textContent = copy.exportError;
    } finally {
      setExportBusy(false);
    }
  });

  exportAllBtn?.addEventListener('click', async () => {
    if (!stage || !backdrop || !model || isExporting) return;
    setExportBusy(true);
    const total = model.spreads.length;
    if (exportProgressWrap) exportProgressWrap.hidden = false;
    if (exportProgressBar) exportProgressBar.style.width = '4%';

    try {
      const entries = [];
      const backdropState = backdrop.getState();
      const uid = model.identity.observerUid || 'observer';
      const firstMeta = await buildExportMeta(0);
      const sharedQr = firstMeta.qrCanvas;
      for (let i = 0; i < total; i++) {
        if (exportStatus) {
          exportStatus.textContent = fmt(copy.exportingProgress, { i: i + 1, n: total });
        }
        if (exportProgressBar) {
          exportProgressBar.style.width = `${Math.round(((i + 0.5) / total) * 90)}%`;
        }
        await new Promise((r) => requestAnimationFrame(r));
        const pageMeta = i === 0 ? firstMeta : await buildExportMeta(i, sharedQr);
        const blob = await stage.captureExportPng(i, backdropState, pageMeta);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const sp = model.spreads[i];
        const idxPrefix = String(i).padStart(2, '0');
        entries.push({
          name: `kamitsubaki-passport-${uid}/${idxPrefix}-${sp.id}.png`,
          data: bytes,
        });
      }
      if (exportStatus) exportStatus.textContent = copy.exportPackaging;
      if (exportProgressBar) exportProgressBar.style.width = '100%';
      const zipBlob = createZipBlob(entries);
      triggerDownload(zipBlob, `kamitsubaki-observer-passport-${uid}-full.zip`);
      trackPassportEvent('passport_3d_export', {
        eventKey: exportPosterMode ? 'zip_poster' : 'zip_clean',
        eventLabel: '导出整本护照 ZIP',
      });
      if (exportStatus) exportStatus.textContent = copy.exportDone;
    } catch {
      if (exportStatus) exportStatus.textContent = copy.exportError;
    } finally {
      setExportBusy(false);
    }
  });

  let lastAuthUserId = accountState.viewer?.userId || null;
  window.addEventListener('kamitsubaki-account-state', () => {
    const nextUserId = accountState.viewer?.userId || null;
    if (nextUserId !== lastAuthUserId && !sharedView) {
      lastAuthUserId = nextUserId;
      void loadAndMount(true);
    }
  });

  await loadAndMount(true);
}

initPassport3D();
