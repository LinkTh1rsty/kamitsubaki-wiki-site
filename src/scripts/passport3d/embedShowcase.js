// Interactive Embedded 3D Observer Passport Showcase for Public Observer Profiles (/[locale]/u/{id}/).
// Lazily imported only when a profile includes a `passport3d` showcase module, keeping non-users at 0 KB cost.

import { iconMarkup } from '../../lib/icons.mjs';
import { observerPassport3dCopy } from '../../lib/observerPassport3dCopy.mjs';
import {
  DESK_THEME_KEYS,
  composePassportModel,
  defaultDesignConfig,
  normalizeDesignConfig,
  resolveCoverPalette,
  resolveFoilPalette,
} from '../../lib/observerPassport3dData.mjs';
import { mountPassportBackdrop } from './backdrop.js';
import { mountPassportBookScene } from './bookScene.js';
import { preloadPassportImages } from './pageRenderer.js';

const BRAND_URLS = [
  '/brand/main-logo-dark.svg',
  '/brand/main-logo-light.svg',
  '/brand/kamitsubakiwiki-long-dark.svg',
  '/brand/kamitsubakiwiki-long-light.svg',
];

let cachedCatalogPromise = null;
let cachedMediaMapPromise = null;
async function loadPassportCatalog(locale) {
  if (!cachedCatalogPromise) {
    cachedCatalogPromise = fetch(`/${locale}/labs/passport-catalog.json`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return cachedCatalogPromise;
}
async function loadPassportMediaMap() {
  if (!cachedMediaMapPromise) {
    cachedMediaMapPromise = fetch('/passport-media-map.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return cachedMediaMapPromise;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function mountEmbeddedPassportShowcase({
  profile,
  locale = 'zh',
  initialPage = 0,
  deskTheme = 'auto',
  isOwner = false,
}) {
  const copy = observerPassport3dCopy(locale);
  const pageNav = Array.isArray(copy.pageNav) ? copy.pageNav : ['Cover', '01', '02', '03', '04', '05', '06', '07', 'Back'];
  const maxPageIdx = Math.max(0, pageNav.length - 1);
  const canonicalId = profile?.canonicalIdentifier || profile?.handle || profile?.observerUid || '';
  const fullUrl = canonicalId
    ? `/${locale}/passport/${encodeURIComponent(canonicalId)}/`
    : `/${locale}/passport/`;
  const editUrl = `/${locale}/passport/?edit=1`;

  const remoteDesign = profile?.observerProfile?.passportSync?.design3d || null;
  const designConfig = normalizeDesignConfig({
    ...defaultDesignConfig(),
    ...(remoteDesign && typeof remoteDesign === 'object' ? remoteDesign : {}),
  });
  const explicitDesk = deskTheme && deskTheme !== 'auto' && DESK_THEME_KEYS.includes(deskTheme);
  const resolvedDesk = explicitDesk ? deskTheme : 'minimal';

  const card = el('div', 'obs-p3d-showcase');
  card.dataset.desk = resolvedDesk;

  // Header bar matching Observatory showcase aesthetics
  const coverPal = resolveCoverPalette(designConfig.coverColor, profile?.accentColor || '#e85d75');
  const foilPal = resolveFoilPalette(designConfig.foilStyle, profile?.accentColor || '#e85d75');
  const head = el('div', 'obs-p3d-head');
  const headLeft = el('div', 'obs-p3d-head-left');
  const swatch = el('span', 'obs-p3d-swatch');
  swatch.style.background = `linear-gradient(135deg, ${coverPal.top}, ${coverPal.bot})`;
  swatch.style.boxShadow = `inset 0 0 0 1.5px ${foilPal.mid}`;
  const coverLabel = copy.coverColors?.[designConfig.coverColor] || designConfig.coverColor;
  const foilLabel = copy.foilStyles?.[designConfig.foilStyle] || designConfig.foilStyle;
  headLeft.append(
    swatch,
    el('span', 'obs-p3d-kicker', '3D OBSERVER PASSPORT'),
    el(
      'span',
      'obs-p3d-meta',
      `NO. ${profile?.observerUid || '191018'} · ${coverLabel} / ${foilLabel} · ${(designConfig.placedStickers || []).length} ${
        locale === 'en' ? 'stickers' : locale === 'ja' ? 'シール' : '枚贴纸'
      }`,
    ),
  );

  const headRight = el('div', 'obs-p3d-head-actions');
  if (isOwner) {
    const editLink = el('a', 'obs-p3d-btn');
    editLink.href = editUrl;
    editLink.innerHTML = `${iconMarkup('sliders-horizontal', { width: 13, height: 13 })}<span>${
      locale === 'en' ? 'Edit in Studio' : locale === 'ja' ? '工房で編集' : '工坊装饰'
    }</span>`;
    headRight.append(editLink);
  }
  const openLink = el('a', 'obs-p3d-btn obs-p3d-btn--primary');
  openLink.href = fullUrl;
  openLink.innerHTML = `${iconMarkup('maximize', { width: 13, height: 13 })}<span>${
    locale === 'en' ? 'Full 3D View' : locale === 'ja' ? 'フル画面で見る' : '全屏翻阅'
  }</span>`;
  headRight.append(openLink);
  head.append(headLeft, headRight);

  // 3D Stage Viewport
  const viewport = el('div', 'obs-p3d-viewport');
  const underLayer = el('div', 'obs-p3d-layer');
  const sceneLayer = el('div', 'obs-p3d-layer obs-p3d-scene');
  const overLayer = el('div', 'obs-p3d-layer obs-p3d-layer--over');
  const loadingMsg = el(
    'div',
    'obs-p3d-loading',
    locale === 'en' ? 'Opening 3D Passport…' : locale === 'ja' ? '3D パスポートを展開中…' : '正在展开 3D 观测者护照…',
  );

  const prevBtn = el('button', 'obs-p3d-arrow obs-p3d-arrow--prev');
  prevBtn.type = 'button';
  prevBtn.setAttribute('aria-label', copy.prevPage || 'Previous');
  prevBtn.innerHTML = iconMarkup('chevron-left', { width: 16, height: 16 });
  prevBtn.hidden = true;

  const nextBtn = el('button', 'obs-p3d-arrow obs-p3d-arrow--next');
  nextBtn.type = 'button';
  nextBtn.setAttribute('aria-label', copy.nextPage || 'Next');
  nextBtn.innerHTML = iconMarkup('chevron-right', { width: 16, height: 16 });

  viewport.append(underLayer, sceneLayer, overLayer, prevBtn, nextBtn, loadingMsg);

  // Bottom 8-page jump dock + subtle interactive hint
  const foot = el('div', 'obs-p3d-foot');
  const pager = el('nav', 'obs-p3d-pager');
  const pageBtns = pageNav.map((lbl, idx) => {
    const b = el('button', 'obs-p3d-page-btn', lbl);
    b.type = 'button';
    b.setAttribute('aria-current', idx === initialPage ? 'page' : 'false');
    pager.append(b);
    return b;
  });
  const hint = el(
    'span',
    'obs-p3d-hint',
    locale === 'en'
      ? 'Drag to tilt · Click arrows or tabs to flip'
      : locale === 'ja'
        ? 'ドラッグで角度調整 · 矢印やタブでページめくり'
        : '拖拽倾斜视角 · 点击页签自由翻阅',
  );
  foot.append(pager, hint);

  card.append(head, viewport, foot);

  let destroyed = false;
  let stage = null;
  let backdrop = null;
  let resizeObs = null;
  let currentPage = Math.max(0, Math.min(maxPageIdx, Number(initialPage) || 0));

  const syncPageUi = (idx) => {
    currentPage = idx;
    prevBtn.hidden = idx <= 0;
    nextBtn.hidden = idx >= maxPageIdx;
    pageBtns.forEach((b, i) => b.setAttribute('aria-current', i === idx ? 'page' : 'false'));
  };

  prevBtn.addEventListener('click', () => {
    if (stage && currentPage > 0) stage.setPage(currentPage - 1);
  });
  nextBtn.addEventListener('click', () => {
    if (stage && currentPage < maxPageIdx) stage.setPage(currentPage + 1);
  });
  pageBtns.forEach((b, idx) => {
    b.addEventListener('click', () => stage?.setPage(idx));
  });

  const boot = async () => {
    const [catalog, mediaMap] = await Promise.all([
      loadPassportCatalog(locale),
      loadPassportMediaMap(),
    ]);
    if (destroyed) return;

    const model = composePassportModel({
      accountProfile: profile,
      localCard: null,
      designConfig: { ...designConfig, deskTheme: resolvedDesk },
      catalog: catalog || { artists: [], releases: [], lives: [], songs: [], projects: [], backgrounds: [] },
      mediaMap,
      locale,
    });

    const stickerImages = (model.design?.placedStickers || [])
      .filter((s) => s.kind === 'image' && s.src)
      .map((s) => s.src);
    const urls = [
      ...BRAND_URLS,
      model.identity.avatarUrl,
      model.design?.pageBgImage,
      ...model.oshiList.slice(0, 5).map((a) => a.image),
      ...(model.signatureSongs || []).slice(0, 3).map((s) => s.cover),
      ...(model.releases || []).slice(0, 6).map((r) => r.cover),
      ...stickerImages,
    ].filter(Boolean);
    const loadedImages = await preloadPassportImages(urls);
    if (destroyed) return;

    if (explicitDesk) {
      backdrop = mountPassportBackdrop(underLayer, overLayer, {
        theme: resolvedDesk,
        accentColor: model.identity.accentColor,
        brandImages: loadedImages,
      });
    }

    stage = mountPassportBookScene(sceneLayer, {
      model,
      copy,
      images: loadedImages,
      initialPage: currentPage,
      showcaseMode: true,
      onPageChange: syncPageUi,
      onHitClick: (hit) => {
        if (hit?.url) window.open(hit.url, '_blank', 'noopener,noreferrer');
      },
    });
    syncPageUi(stage.getPage());
    loadingMsg.hidden = true;

    if (typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => {
        if (destroyed) return;
        backdrop?.resize();
        stage?.resize();
      });
      resizeObs.observe(viewport);
    }
  };

  // Defer WebGL init until the card is near the viewport
  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          void boot();
        }
      },
      { rootMargin: '220px' },
    );
    io.observe(card);
    card.__obsP3dDisconnect = () => {
      destroyed = true;
      io.disconnect();
      resizeObs?.disconnect();
      stage?.destroy();
      backdrop?.destroy();
    };
  } else {
    void boot();
    card.__obsP3dDisconnect = () => {
      destroyed = true;
      resizeObs?.disconnect();
      stage?.destroy();
      backdrop?.destroy();
    };
  }

  return card;
}
