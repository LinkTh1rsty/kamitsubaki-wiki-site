const CACHE_PREFIX = 'kamitsubaki:public-bootstrap:v1:';
const DISMISS_PREFIX = 'kamitsubaki:banner-dismissed:v1:';
const CACHE_TTL_MS = 3 * 60 * 1000;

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

function renderSiteBanner(banner) {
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

  if (banner.linkUrl && (banner.linkUrl.startsWith('/') || /^https?:\/\//i.test(banner.linkUrl))) {
    const anchor = document.createElement('a');
    anchor.className = 'site-urgent-banner__cta';
    anchor.href = banner.linkUrl;
    anchor.textContent = banner.linkLabel || '查看详情';
    if (/^https?:\/\//i.test(banner.linkUrl)) {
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

function applySiteBootstrap(payload, apiOrigin) {
  if (!payload || typeof payload !== 'object') return;
  const siteConfig = payload.siteConfig;
  window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__ = { ...payload, apiOrigin };

  renderSiteBanner(resolveEffectiveBanner(payload));

  if (siteConfig && typeof siteConfig === 'object') {
    window.__KAMITSUBAKI_SITE_CONFIG__ = siteConfig;
    if (siteConfig.display) {
      const occasionMode = String(siteConfig.display.occasionMode || 'auto');
      document.documentElement.dataset.occasionMode = occasionMode;
      window.dispatchEvent(new CustomEvent('wiki-occasion-mode-change', { detail: { mode: occasionMode } }));
      applyDisplayCopy(siteConfig.display);
      if (siteConfig.display.supportFloatEnabled === false) {
        document.querySelectorAll('[data-support-float], .support-float').forEach((el) => {
          if (el instanceof HTMLElement) el.hidden = true;
        });
      }
    }
  }
  window.dispatchEvent(
    new CustomEvent('wiki-public-bootstrap-ready', {
      detail: { ...payload, apiOrigin },
    }),
  );
}

export function initSiteDisplayRuntime() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const body = document.body;
  const locale = body?.dataset?.locale || document.documentElement.lang || 'zh';
  const metaApi = document.querySelector('meta[name="wiki-api-origin"]')?.getAttribute('content') || '';
  const configuredApi =
    window.__KAMITSUBAKI_API_ORIGIN__ ||
    body?.dataset?.publicApi ||
    body?.dataset?.apiOrigin ||
    metaApi ||
    document.querySelector('[data-account-config]')?.getAttribute('data-api-base') ||
    document.querySelector('[data-observer-dashboard]')?.getAttribute('data-api') ||
    '';
  if (!configuredApi) return;
  const apiOrigin = configuredApi.replace(/\/+$/, '');
  const endpoint = `${apiOrigin}/api/public/v1/bootstrap?locale=${encodeURIComponent(locale)}`;
  const cacheKey = `${CACHE_PREFIX}${endpoint}`;

  try {
    const cachedRaw = safeStorageGet(window.sessionStorage, cacheKey);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (cached && Date.now() - Number(cached.savedAt || 0) < CACHE_TTL_MS && cached.data) {
        applySiteBootstrap(cached.data, apiOrigin);
      }
    }
  } catch {}

  const fetchRemote = () => {
    fetch(endpoint, {
      credentials: 'omit',
      cache: 'no-cache',
      signal: AbortSignal.timeout(4500),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((envelope) => {
        if (!envelope || envelope.ok !== true || !envelope.data) return;
        applySiteBootstrap(envelope.data, apiOrigin);
        safeStorageSet(
          window.sessionStorage,
          cacheKey,
          JSON.stringify({ savedAt: Date.now(), data: envelope.data }),
        );
      })
      .catch((err) => {
        console.warn('[siteDisplayRuntime] bootstrap failed:', err);
      });
  };

  if (typeof window.requestIdleCallback === 'function') {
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
