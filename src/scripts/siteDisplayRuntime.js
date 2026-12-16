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
    if (rect.top <= 8 && rect.height > 24 && rect.height < 160 && rect.width > window.innerWidth * 0.5) {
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
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', banner.title || 'Site notice');
  const tone = banner.tone === 'urgent' ? 'urgent' : banner.tone === 'warning' ? 'warning' : 'info';
  const palette =
    tone === 'urgent'
      ? { bg: 'rgba(127, 29, 29, 0.94)', border: 'rgba(248, 113, 113, 0.45)', fg: '#fff7f7' }
      : tone === 'warning'
        ? { bg: 'rgba(120, 72, 12, 0.94)', border: 'rgba(251, 191, 36, 0.45)', fg: '#fffbeb' }
        : { bg: 'rgba(24, 26, 31, 0.92)', border: 'rgba(255, 255, 255, 0.14)', fg: '#f4f3f0' };

  const navOffset = detectFixedTopOffset();
  bar.style.cssText =
    navOffset > 0
      ? [
          'position:fixed',
          `top:${navOffset + 10}px`,
          'left:50%',
          'transform:translateX(-50%)',
          'width:min(calc(100vw - 32px), 920px)',
          'z-index:38',
          `background:${palette.bg}`,
          `color:${palette.fg}`,
          `border:1px solid ${palette.border}`,
          'border-radius:12px',
          'box-shadow:0 8px 28px rgba(0, 0, 0, 0.22)',
          'padding:9px 16px',
          'font-size:13px',
          'line-height:1.5',
          'backdrop-filter:blur(12px)',
        ].join(';')
      : [
          'position:relative',
          'z-index:38',
          `background:${palette.bg}`,
          `color:${palette.fg}`,
          `border-bottom:1px solid ${palette.border}`,
          'padding:9px 16px',
          'font-size:13px',
          'line-height:1.5',
          'backdrop-filter:blur(10px)',
        ].join(';');

  const inner = document.createElement('div');
  inner.style.cssText =
    'max-width:1240px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;';

  const textWrap = document.createElement('div');
  textWrap.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
  if (banner.title) {
    const strong = document.createElement('strong');
    strong.textContent = banner.title;
    strong.style.fontWeight = '600';
    textWrap.append(strong);
  }
  if (banner.message) {
    const span = document.createElement('span');
    span.textContent = banner.message;
    span.style.opacity = '0.92';
    textWrap.append(span);
  }
  if (banner.linkUrl && (banner.linkUrl.startsWith('/') || /^https?:\/\//i.test(banner.linkUrl))) {
    const anchor = document.createElement('a');
    anchor.href = banner.linkUrl;
    anchor.textContent = banner.linkLabel || '查看详情 →';
    anchor.style.cssText =
      'color:inherit;text-decoration:underline;text-underline-offset:3px;font-weight:500;';
    if (/^https?:\/\//i.test(banner.linkUrl)) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    textWrap.append(anchor);
  }
  inner.append(textWrap);

  if (banner.dismissible) {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '关闭通知横幅');
    closeBtn.textContent = '×';
    closeBtn.style.cssText =
      'background:transparent;border:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:2px 6px;opacity:0.8;';
    closeBtn.addEventListener('click', () => {
      safeStorageSet(window.sessionStorage, DISMISS_PREFIX + fp, '1');
      bar.remove();
    });
    inner.append(closeBtn);
  }

  bar.replaceChildren(inner);
  if (!existing) {
    document.body.prepend(bar);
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

function applySiteBootstrap(payload, apiOrigin) {
  if (!payload || typeof payload !== 'object') return;
  const siteConfig = payload.siteConfig;
  window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__ = { ...payload, apiOrigin };

  if (siteConfig && typeof siteConfig === 'object') {
    window.__KAMITSUBAKI_SITE_CONFIG__ = siteConfig;
    renderSiteBanner(siteConfig.banner);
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
    .catch(() => {
      // Static fallback remains active with zero visual disruption.
    });
}

initSiteDisplayRuntime();
