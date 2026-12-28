import { localizeSiteHref } from '../lib/contactRuntime.mjs';

const CACHE_PREFIX = 'kamitsubaki:public-bootstrap:v2:';
const DISMISS_PREFIX = 'kamitsubaki:banner-dismissed:v1:';
const POPUP_STORAGE_PREFIX = 'kamitsubaki:site-popup:v1:';
const ADMIN_PREVIEW_KEY = 'kamitsubaki:admin-preview:v1';
const ADMIN_PREVIEW_API_KEY = 'kamitsubaki:admin-preview-api:v1';
const CACHE_TTL_MS = 2 * 60 * 1000;

function isLoopbackOrigin(value) {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

function resolveAdminPreviewRequest() {
  try {
    const url = new URL(window.location.href);
    const param = (url.searchParams.get('adminPreview') || '').trim().toLowerCase();
    if (param === 'off' || param === '0' || param === 'false') {
      window.sessionStorage.removeItem(ADMIN_PREVIEW_KEY);
      window.sessionStorage.removeItem(ADMIN_PREVIEW_API_KEY);
      return { enabled: false, forcePopup: false, overrideApi: '' };
    }
    if (param === 'draft' || param === '1' || param === 'true') {
      safeStorageSet(window.sessionStorage, ADMIN_PREVIEW_KEY, 'draft');
    }
    const apiParam = (url.searchParams.get('adminPreviewApi') || '').trim();
    if (apiParam && isLoopbackOrigin(apiParam) && isLoopbackOrigin(window.location.origin)) {
      safeStorageSet(window.sessionStorage, ADMIN_PREVIEW_API_KEY, apiParam.replace(/\/+$/, ''));
    }
    const enabled = safeStorageGet(window.sessionStorage, ADMIN_PREVIEW_KEY) === 'draft';
    const forcePopup =
      enabled &&
      ['1', 'true', 'yes'].includes((url.searchParams.get('adminPreviewPopup') || '').trim().toLowerCase());
    const storedApi = safeStorageGet(window.sessionStorage, ADMIN_PREVIEW_API_KEY) || '';
    const overrideApi =
      enabled && storedApi && isLoopbackOrigin(storedApi) && isLoopbackOrigin(window.location.origin)
        ? storedApi
        : '';
    return { enabled, forcePopup, overrideApi };
  } catch {
    return { enabled: false, forcePopup: false, overrideApi: '' };
  }
}

function exitAdminPreviewMode() {
  try {
    window.sessionStorage.removeItem(ADMIN_PREVIEW_KEY);
    window.sessionStorage.removeItem(ADMIN_PREVIEW_API_KEY);
    const url = new URL(window.location.href);
    url.searchParams.delete('adminPreview');
    url.searchParams.delete('adminPreviewPopup');
    url.searchParams.delete('adminPreviewApi');
    window.location.href = url.toString();
  } catch {
    window.location.reload();
  }
}

function safeStorageGet(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {}
}

function bannerFingerprint(banner) {
  return `${banner.tone || 'info'}|${banner.title || ''}|${banner.message || ''}|${banner.linkUrl || ''}`;
}

function detectFixedTopOffset() {
  let maxBottom = 0;
  document.querySelectorAll('header, nav').forEach((el) => {
    if (!(el instanceof HTMLElement)) return;
    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') return;
    const rect = el.getBoundingClientRect();
    if (rect.top <= 40 && rect.height > 24 && rect.height < 160 && rect.width > window.innerWidth * 0.5) {
      maxBottom = Math.max(maxBottom, rect.bottom);
    }
  });
  return Math.round(maxBottom);
}

function renderSiteBanner(banner, locale = 'zh') {
  const existing = document.querySelector('[data-site-dynamic-banner]');
  if (!banner || !banner.enabled || (!banner.title && !banner.message)) {
    existing?.remove();
    return;
  }
  const fp = bannerFingerprint(banner);
  if (banner.dismissible && safeStorageGet(window.sessionStorage, DISMISS_PREFIX + fp) === '1') {
    existing?.remove();
    return;
  }
  const bar = existing || document.createElement('div');
  bar.setAttribute('data-site-dynamic-banner', '');
  bar.className = 'site-urgent-banner';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', banner.title || 'Site notice');
  const tone = banner.tone === 'urgent' ? 'urgent' : banner.tone === 'warning' ? 'warning' : 'info';
  bar.dataset.tone = tone;
  delete bar.dataset.closing;

  const navOffset = detectFixedTopOffset();
  bar.dataset.layout = navOffset > 0 ? 'floating' : 'inline';
  if (navOffset > 0) {
    bar.style.setProperty('--site-banner-top', `${navOffset + 10}px`);
  } else {
    bar.style.removeProperty('--site-banner-top');
  }

  const inner = document.createElement('div');
  inner.className = 'site-urgent-banner__inner';

  const lead = document.createElement('div');
  lead.className = 'site-urgent-banner__lead';

  const badge = document.createElement('span');
  badge.className = 'site-urgent-banner__badge';
  const dot = document.createElement('span');
  dot.className = 'site-urgent-banner__dot';
  dot.setAttribute('aria-hidden', 'true');
  badge.append(dot, document.createTextNode(tone === 'urgent' ? 'URGENT' : tone === 'warning' ? 'NOTICE' : 'INFO'));
  lead.append(badge);

  const copy = document.createElement('div');
  copy.className = 'site-urgent-banner__copy';
  if (banner.title) {
    const strong = document.createElement('strong');
    strong.className = 'site-urgent-banner__title';
    strong.textContent = banner.title;
    copy.append(strong);
  }
  if (banner.message) {
    const span = document.createElement('span');
    span.className = 'site-urgent-banner__message';
    span.textContent = banner.message;
    copy.append(span);
  }
  lead.append(copy);
  inner.append(lead);

  const actions = document.createElement('div');
  actions.className = 'site-urgent-banner__actions';

  const resolvedLinkUrl = localizeSiteHref(banner.linkUrl, locale);
  if (resolvedLinkUrl && ((resolvedLinkUrl.startsWith('/') && !resolvedLinkUrl.startsWith('//')) || /^https?:\/\//i.test(resolvedLinkUrl))) {
    const anchor = document.createElement('a');
    anchor.className = 'site-urgent-banner__cta';
    anchor.href = resolvedLinkUrl;
    anchor.textContent = banner.linkLabel || '查看详情';
    if (/^https?:\/\//i.test(resolvedLinkUrl)) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    actions.append(anchor);
  }

  if (banner.dismissible) {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'site-urgent-banner__close';
    closeBtn.setAttribute('aria-label', '关闭通知横幅');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      if (banner.broadcastId) {
        safeStorageSet(window.localStorage, `${DISMISS_PREFIX}broadcast:${banner.broadcastId}`, '1');
      } else {
        safeStorageSet(window.sessionStorage, DISMISS_PREFIX + fp, '1');
      }
      bar.dataset.closing = 'true';
      window.setTimeout(() => bar.remove(), 160);
    });
    actions.append(closeBtn);
  }

  if (actions.childNodes.length) {
    inner.append(actions);
  }

  bar.replaceChildren(inner);
  if (!existing) {
    document.body.append(bar);
  }
}

function applyDisplayCopy(display) {
  if (!display || typeof display !== 'object') return;
  const homeNotice = typeof display.homeNotice === 'string' ? display.homeNotice.trim() : '';
  const homeNoticeTarget = document.querySelector('[data-site-home-notice]');
  if (homeNoticeTarget instanceof HTMLElement) {
    homeNoticeTarget.textContent = homeNotice;
    homeNoticeTarget.hidden = !homeNotice;
  }
  const footerNote = typeof display.footerNote === 'string' ? display.footerNote.trim() : '';
  const footerNoteTarget = document.querySelector('[data-site-footer-note]');
  if (footerNoteTarget instanceof HTMLElement) {
    footerNoteTarget.textContent = footerNote;
    footerNoteTarget.hidden = !footerNote;
  } else if (footerNote) {
    const footer = document.querySelector('footer');
    if (footer) {
      let noteEl = footer.querySelector('[data-site-dynamic-footer-note]');
      if (!noteEl) {
        noteEl = document.createElement('p');
        noteEl.setAttribute('data-site-dynamic-footer-note', '');
        noteEl.style.cssText = 'margin:8px auto 0;max-width:1120px;font-size:12px;opacity:0.78;text-align:center;';
        footer.append(noteEl);
      }
      noteEl.textContent = footerNote;
    }
  }
}

function resolveEffectiveBanner(payload) {
  const urgentList = Array.isArray(payload?.urgentBroadcasts) ? payload.urgentBroadcasts : [];
  for (const item of urgentList) {
    if (!item || !item.id || (!item.title && !item.body)) continue;
    const dismissKey = `${DISMISS_PREFIX}broadcast:${item.id}`;
    if (safeStorageGet(window.localStorage, dismissKey) === '1') continue;
    return {
      enabled: true,
      tone: item.priority === 'urgent' ? 'urgent' : 'warning',
      dismissible: true,
      title: item.title || '',
      message: item.body || '',
      linkLabel: item.actionLabel || '查看详情 →',
      linkUrl: item.actionUrl || '',
      broadcastId: item.id,
    };
  }
  return payload?.siteConfig?.banner || null;
}

function popupTodayKey() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function popupToneLabel(tone, locale) {
  const isEn = locale === 'en';
  const isJa = locale === 'ja';
  const isHant = locale === 'zh-tw' || locale === 'zh-hk';
  if (tone === 'urgent') return isEn ? 'Important Notice' : isJa ? '重要なお知らせ' : isHant ? '緊急提醒' : '紧急提醒';
  if (tone === 'warning') return isEn ? 'Attention' : isJa ? 'ご注意' : isHant ? '特別提醒' : '特别提醒';
  if (tone === 'event') return isEn ? 'Featured Event' : isJa ? 'ピックアップ' : isHant ? '企劃活動' : '企划活动';
  return isEn ? 'Site Notice' : isJa ? 'サイト案内' : isHant ? '站點提醒' : '站点提醒';
}

function popupCloseLabel(locale) {
  if (locale === 'en') return 'Got it';
  if (locale === 'ja') return '閉じる';
  return locale === 'zh-tw' || locale === 'zh-hk' ? '知道了' : '知道了';
}

function isSitePopupScheduledActive(popup) {
  if (!popup || !popup.enabled || (!popup.title && !popup.bodyHtml)) return false;
  const nowIso = new Date().toISOString();
  if (popup.startsAt && popup.startsAt > nowIso) return false;
  if (popup.endsAt && popup.endsAt < nowIso) return false;
  return true;
}

function shouldShowSitePopup(popup, { force = false } = {}) {
  if (!popup || (!popup.title && !popup.bodyHtml)) return false;
  if (!force && !popup.enabled) return false;
  if (document.querySelector('.novel-host')) return false;
  if (!force && popup.scope === 'home' && !document.body?.classList?.contains('site-home')) return false;
  if (!force) {
    const nowIso = new Date().toISOString();
    if (popup.startsAt && popup.startsAt > nowIso) return false;
    if (popup.endsAt && popup.endsAt < nowIso) return false;

    const key = `${POPUP_STORAGE_PREFIX}${popup.id || 'site-popup'}`;
    const raw = safeStorageGet(window.localStorage, key);
    if (raw) {
      try {
        const record = JSON.parse(raw);
        if (popup.frequency === 'once') return false;
        if (popup.frequency === 'daily' && record?.day === popupTodayKey()) return false;
        if (popup.frequency !== 'daily' && Number(record?.version || 0) >= Number(popup.version || 1)) {
          return false;
        }
      } catch {}
    }
  }
  return true;
}

function markPopupDismissed(popup) {
  const key = `${POPUP_STORAGE_PREFIX}${popup.id || 'site-popup'}`;
  safeStorageSet(
    window.localStorage,
    key,
    JSON.stringify({
      id: popup.id || 'site-popup',
      version: Number(popup.version || 1),
      day: popupTodayKey(),
      at: Date.now(),
    }),
  );
}

let pendingPopupListener = null;

function mountSitePopup(popup, locale, { force = false, preview = false } = {}) {
  if (!shouldShowSitePopup(popup, { force })) return;
  const existing = document.querySelector('[data-site-popup-modal]');
  const fingerprint = `${popup.id || 'site-popup'}:${popup.version || 1}${preview ? ':preview' : ''}`;
  if (!force && existing && existing.getAttribute('data-popup-key') === fingerprint) return;
  existing?.remove();

  const dialog = document.createElement('dialog');
  dialog.className = 'site-popup-modal';
  dialog.setAttribute('data-site-popup-modal', '');
  dialog.setAttribute('data-popup-key', fingerprint);
  dialog.dataset.tone = ['info', 'event', 'warning', 'urgent'].includes(popup.tone) ? popup.tone : 'info';
  dialog.setAttribute('aria-label', popup.title || popupToneLabel(popup.tone, locale));

  const surface = document.createElement('div');
  surface.className = 'site-popup-modal__card';

  const head = document.createElement('header');
  head.className = 'site-popup-modal__head';
  const badge = document.createElement('span');
  badge.className = 'site-popup-modal__eyebrow';
  const dot = document.createElement('span');
  dot.className = 'site-popup-modal__dot';
  dot.setAttribute('aria-hidden', 'true');
  const eyebrowText = popup.eyebrow || popupToneLabel(popup.tone, locale);
  badge.append(dot, document.createTextNode(preview ? `${eyebrowText} · 草稿验收` : eyebrowText));
  head.append(badge);

  const dismiss = () => {
    if (!preview) markPopupDismissed(popup);
    dialog.dataset.closing = 'true';
    window.setTimeout(() => {
      try {
        if (dialog.open) dialog.close();
      } catch {}
      dialog.remove();
    }, 170);
  };

  if (popup.dismissible !== false) {
    const closeIconBtn = document.createElement('button');
    closeIconBtn.type = 'button';
    closeIconBtn.className = 'site-popup-modal__close';
    closeIconBtn.setAttribute('aria-label', locale === 'en' ? 'Close popup' : '关闭弹窗');
    closeIconBtn.textContent = '×';
    closeIconBtn.addEventListener('click', dismiss);
    head.append(closeIconBtn);
  }
  surface.append(head);

  if (popup.title) {
    const heading = document.createElement('h2');
    heading.className = 'site-popup-modal__title';
    heading.textContent = popup.title;
    surface.append(heading);
  }

  if (popup.bodyHtml) {
    const bodyEl = document.createElement('div');
    bodyEl.className = 'site-popup-modal__body';
    bodyEl.innerHTML = popup.bodyHtml;
    surface.append(bodyEl);
  }

  const actions = document.createElement('footer');
  actions.className = 'site-popup-modal__actions';

  const primaryHref = localizeSiteHref(popup.primaryUrl, locale);
  if (primaryHref && ((primaryHref.startsWith('/') && !primaryHref.startsWith('//')) || /^https?:\/\//i.test(primaryHref))) {
    const primaryLink = document.createElement('a');
    primaryLink.className = 'site-popup-modal__btn site-popup-modal__btn--primary';
    primaryLink.href = primaryHref;
    primaryLink.textContent = popup.primaryLabel || (locale === 'en' ? 'Learn more' : '查看详情');
    if (/^https?:\/\//i.test(primaryHref)) {
      primaryLink.target = '_blank';
      primaryLink.rel = 'noopener noreferrer';
    }
    primaryLink.addEventListener('click', () => {
      if (!preview) markPopupDismissed(popup);
    });
    actions.append(primaryLink);
  }

  const secondaryHref = localizeSiteHref(popup.secondaryUrl, locale);
  if (secondaryHref && ((secondaryHref.startsWith('/') && !secondaryHref.startsWith('//')) || /^https?:\/\//i.test(secondaryHref))) {
    const secondaryLink = document.createElement('a');
    secondaryLink.className = 'site-popup-modal__btn site-popup-modal__btn--secondary';
    secondaryLink.href = secondaryHref;
    secondaryLink.textContent = popup.secondaryLabel || (locale === 'en' ? 'Details' : '了解更多');
    if (/^https?:\/\//i.test(secondaryHref)) {
      secondaryLink.target = '_blank';
      secondaryLink.rel = 'noopener noreferrer';
    }
    secondaryLink.addEventListener('click', () => {
      if (!preview) markPopupDismissed(popup);
    });
    actions.append(secondaryLink);
  }

  if (popup.dismissible !== false) {
    const ackBtn = document.createElement('button');
    ackBtn.type = 'button';
    ackBtn.className = actions.children.length
      ? 'site-popup-modal__btn site-popup-modal__btn--ghost'
      : 'site-popup-modal__btn site-popup-modal__btn--primary';
    ackBtn.textContent = popupCloseLabel(locale);
    ackBtn.addEventListener('click', dismiss);
    actions.append(ackBtn);
  }

  if (actions.children.length) surface.append(actions);
  dialog.append(surface);

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (popup.dismissible !== false) dismiss();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && popup.dismissible !== false) dismiss();
  });

  document.body.append(dialog);
  try {
    dialog.showModal();
  } catch {
    dialog.setAttribute('open', '');
  }
}

function renderSitePopup(popup, locale = 'zh', { force = false, preview = false } = {}) {
  const scheduledActive = isSitePopupScheduledActive(popup);
  if (!popup || (!popup.title && !popup.bodyHtml) || (!force && !scheduledActive)) {
    delete document.documentElement.dataset.sitePopupActive;
    document.querySelector('[data-site-popup-modal]')?.remove();
    return;
  }
  document.documentElement.dataset.sitePopupActive = 'true';
  if (!shouldShowSitePopup(popup, { force })) return;
  if (document.documentElement.classList.contains('site-intro-enabled')) {
    if (pendingPopupListener) {
      window.removeEventListener('wiki-site-intro-complete', pendingPopupListener);
    }
    pendingPopupListener = () => {
      pendingPopupListener = null;
      window.setTimeout(() => mountSitePopup(popup, locale, { force, preview }), 260);
    };
    window.addEventListener('wiki-site-intro-complete', pendingPopupListener, { once: true });
    return;
  }
  mountSitePopup(popup, locale, { force, preview });
}

function renderAdminPreviewBar(payload, locale, previewReq) {
  const existing = document.querySelector('[data-site-admin-preview-bar]');
  if (!previewReq.enabled) {
    existing?.remove();
    return;
  }
  const bar = existing || document.createElement('aside');
  bar.className = 'site-admin-preview-bar';
  bar.setAttribute('data-site-admin-preview-bar', '');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', '管理员草稿前台验收模式');

  const meta = payload?.previewMode;
  const active = Boolean(meta?.active);
  bar.dataset.state = active ? 'active' : 'unauthenticated';

  const copy = document.createElement('div');
  copy.className = 'site-admin-preview-bar__copy';
  const pill = document.createElement('span');
  pill.className = 'site-admin-preview-bar__pill';
  pill.textContent = active ? '超管前台验收模式' : '未验证管理员态';
  const desc = document.createElement('span');
  desc.className = 'site-admin-preview-bar__text';
  if (active) {
    const parts = [`当前账号：${meta.actorName || 'Admin'}`];
    if (meta.draftRevision) {
      parts.push(`配置草稿 v${meta.draftRevision}（线上 v${meta.publishedRevision || 0}）`);
    }
    if (Number(meta.draftAnnouncementCount || 0) > 0) {
      parts.push(`含 ${meta.draftAnnouncementCount} 条草稿公告`);
    }
    parts.push('仅你可见，普通访客不受影响');
    desc.textContent = parts.join(' · ');
  } else {
    desc.textContent = '当前浏览器尚未持有管理员登录会话，仅展示线上公开内容。请登录管理员账号后刷新。';
  }
  copy.append(pill, desc);

  const actions = document.createElement('div');
  actions.className = 'site-admin-preview-bar__actions';

  const popupCfg = payload?.siteConfig?.popup;
  if (active && popupCfg && (popupCfg.title || popupCfg.bodyHtml)) {
    const testPopupBtn = document.createElement('button');
    testPopupBtn.type = 'button';
    testPopupBtn.className = 'site-admin-preview-bar__btn site-admin-preview-bar__btn--primary';
    testPopupBtn.textContent = '重弹草稿弹窗';
    testPopupBtn.addEventListener('click', () => {
      mountSitePopup(popupCfg, locale, { force: true, preview: true });
    });
    actions.append(testPopupBtn);
  }

  if (active) {
    const annLink = document.createElement('a');
    annLink.className = 'site-admin-preview-bar__btn';
    annLink.href = `/${locale}/announcements/`;
    annLink.textContent = '公告页验收';
    const contactLink = document.createElement('a');
    contactLink.className = 'site-admin-preview-bar__btn';
    contactLink.href = `/${locale}/contact/`;
    contactLink.textContent = '联系页验收';
    actions.append(annLink, contactLink);
  }

  const exitBtn = document.createElement('button');
  exitBtn.type = 'button';
  exitBtn.className = 'site-admin-preview-bar__btn';
  exitBtn.textContent = '退出验收';
  exitBtn.addEventListener('click', () => exitAdminPreviewMode());
  actions.append(exitBtn);

  bar.replaceChildren(copy, actions);
  if (!existing) document.body.append(bar);
}

function applySiteBootstrap(payload, apiOrigin, locale = 'zh', previewReq = { enabled: false, forcePopup: false }) {
  if (!payload || typeof payload !== 'object') return;
  const siteConfig = payload.siteConfig;
  const isAdminPreview = Boolean(previewReq.enabled && payload?.previewMode?.active);
  window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__ = { ...payload, apiOrigin, locale };
  window.__KAMITSUBAKI_ADMIN_PREVIEW__ = {
    enabled: Boolean(previewReq.enabled),
    active: isAdminPreview,
    apiOrigin,
    meta: payload?.previewMode || null,
  };

  renderSiteBanner(resolveEffectiveBanner(payload), locale);
  renderAdminPreviewBar(payload, locale, previewReq);
  if (siteConfig && typeof siteConfig === 'object') {
    renderSitePopup(siteConfig.popup, locale, {
      force: isAdminPreview && previewReq.forcePopup,
      preview: isAdminPreview,
    });
    window.__KAMITSUBAKI_SITE_CONFIG__ = siteConfig;
    if (siteConfig.display) {
      const occasionMode = String(siteConfig.display.occasionMode || 'auto');
      document.documentElement.dataset.occasionMode = occasionMode;
      // Independent site popup replaces legacy dashboard auto-open only while actively within its schedule window.
      document.documentElement.dataset.announcementsAutoOpen =
        isSitePopupScheduledActive(siteConfig.popup) || siteConfig.display.announcementsAutoOpen === false
          ? 'false'
          : 'true';
      document.documentElement.dataset.communityEventsEnabled =
        siteConfig.display.communityEventsEnabled === false ? 'false' : 'true';
      window.dispatchEvent(new CustomEvent('wiki-occasion-mode-change', { detail: { mode: occasionMode } }));
      applyDisplayCopy(siteConfig.display);
      if (siteConfig.display.supportFloatEnabled === false) {
        document.querySelectorAll('[data-support-float], .support-float').forEach((el) => {
          if (el instanceof HTMLElement) el.hidden = true;
        });
      }
      if (siteConfig.display.observerEnabled === false) {
        document.querySelectorAll('[data-obs-rail-open], .observer-float, [data-dashboard-open-observer]').forEach((el) => {
          if (el instanceof HTMLElement) el.hidden = true;
        });
      }
    }
  }
  window.dispatchEvent(
    new CustomEvent('wiki-public-bootstrap-ready', {
      detail: { ...payload, apiOrigin, locale },
    }),
  );
}

export function initSiteDisplayRuntime() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const body = document.body;
  const locale = body?.dataset?.locale || document.documentElement.lang || 'zh';
  const previewReq = resolveAdminPreviewRequest();
  const metaApi = document.querySelector('meta[name="wiki-api-origin"]')?.getAttribute('content') || '';
  const configuredApi =
    previewReq.overrideApi ||
    window.__KAMITSUBAKI_API_ORIGIN__ ||
    body?.dataset?.publicApi ||
    body?.dataset?.apiOrigin ||
    metaApi ||
    document.querySelector('[data-account-config]')?.getAttribute('data-api-base') ||
    document.querySelector('[data-observer-dashboard]')?.getAttribute('data-api') ||
    '';
  if (!configuredApi) return;
  const apiOrigin = configuredApi.replace(/\/+$/, '');
  const endpoint = `${apiOrigin}/api/public/v1/bootstrap?locale=${encodeURIComponent(locale)}${previewReq.enabled ? '&preview=draft' : ''}`;
  const cacheKey = `${CACHE_PREFIX}${endpoint}`;

  if (previewReq.enabled) {
    window.__KAMITSUBAKI_ADMIN_PREVIEW__ = {
      enabled: true,
      active: false,
      apiOrigin,
      meta: null,
    };
  } else {
    try {
      const cachedRaw = safeStorageGet(window.sessionStorage, cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && Date.now() - Number(cached.savedAt || 0) < CACHE_TTL_MS && cached.data) {
          applySiteBootstrap(cached.data, apiOrigin, locale, previewReq);
        }
      }
    } catch {}
  }

  const fetchRemote = () => {
    fetch(endpoint, {
      credentials: previewReq.enabled ? 'include' : 'omit',
      cache: 'no-cache',
      signal: AbortSignal.timeout(5000),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((envelope) => {
        if (!envelope || envelope.ok !== true || !envelope.data) return;
        applySiteBootstrap(envelope.data, apiOrigin, locale, previewReq);
        if (!previewReq.enabled) {
          safeStorageSet(
            window.sessionStorage,
            cacheKey,
            JSON.stringify({ savedAt: Date.now(), data: envelope.data }),
          );
        }
      })
      .catch((err) => {
        console.warn('[siteDisplayRuntime] bootstrap failed:', err);
      });
  };

  if (previewReq.enabled) {
    fetchRemote();
  } else if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(fetchRemote, { timeout: 2200 });
  } else {
    window.setTimeout(fetchRemote, 500);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initSiteDisplayRuntime(), { once: true });
} else {
  initSiteDisplayRuntime();
}
