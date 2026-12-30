// Interactive 4-Tab Customizer Studio Drawer for the 3D Observer Passport.
// Tabs:
//   1. craft    — Presets + Randomize, Leather, Foil, Emblem, Corner Hardware, Elastic Band, 3D Ribbon, Motto, Desk
//   2. decor    — 12 DIY Cover Die-Cut Stickers, Inner Paper Texture, Polaroid Frame, Washi Tape, Stamp Ink, HELLO Tag
//   3. identity — Portrait Upload & Style, Alias/UID/Since/Region/Faction, 12-Stamp Sheet
//   4. archive  — Oshi, Polaroid Note, Signature Tracks, Release Check-ins, Live Visas & Origin Manifesto

import { createIcon } from '../../lib/icons.mjs';
import { PASSPORT_LIMITS, PASSPORT_MAX_OSHI, PASSPORT_MAX_SONGS } from '../../lib/observerPassport.mjs';
import {
  ACCOUNT_ONLY_COVER_COLORS,
  ACCOUNT_ONLY_FOIL_STYLES,
  BOOKMARK_RIBBON_KEYS,
  COLLAGE_STYLE_KEYS,
  CORNER_HARDWARE_KEYS,
  COVER_COLOR_KEYS,
  COVER_EMBLEM_KEYS,
  COVER_STICKER_KEYS,
  DESIGN_PRESETS,
  DESK_THEME_KEYS,
  ELASTIC_BAND_KEYS,
  FOIL_STYLE_KEYS,
  PAPER_STYLE_KEYS,
  POLAROID_FRAME_KEYS,
  PORTRAIT_STYLE_KEYS,
  STAMP_INK_KEYS,
  STAMP_KEYS,
  STICKER_FRAME_KEYS,
  WASHI_STYLE_KEYS,
  canPlaceStickerOnSurface,
  createPlacedArtSticker,
  createPlacedImageSticker,
  getStickerQuota,
  lookupCyberEventStampByCode,
  resolveBandHex,
  resolveCoverPalette,
  resolveFoilPalette,
  resolveRibbonHex,
} from '../../lib/observerPassport3dData.mjs';

function fmt(template, vars = {}) {
  return String(template || '').replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function debounce(fn, wait = 140) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), wait);
  };
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickRandomSubset(arr, count) {
  const pool = [...arr];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

async function compressAvatarFile(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('read_failed'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode_failed'));
    image.src = dataUrl;
  });

  const targetW = 440;
  const targetH = 480;
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_failed');

  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.max(targetW / iw, targetH / ih);
  const sw = targetW / scale;
  const sh = targetH / scale;
  const sx = (iw - sw) * 0.5;
  const sy = Math.max(0, Math.min(ih - sh, (ih - sh) * 0.22));
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

  let out = canvas.toDataURL('image/webp', 0.84);
  if (!out.startsWith('data:image/webp') || out.length > 360_000) {
    out = canvas.toDataURL('image/jpeg', 0.82);
  }
  if (out.length > 400_000) {
    out = canvas.toDataURL('image/jpeg', 0.68);
  }
  return out;
}

export function mountPassportCustomizer(host, {
  locale = 'zh',
  copy,
  catalog,
  getState,
  onDesignChange,
  onCardChange,
  onFocusPage,
  onSetTargetSurface,
  onSelectSticker,
  onPlaceSticker,
  onUpdateSticker,
  onReorderSticker,
  onDuplicateSticker,
  onDeleteSticker,
  onClearSurfaceStickers,
  onSyncCloud,
  onPinToShowcase,
  onRedeemEventStamp,
  onTriggerSignIn,
  onExportJson,
  onImportJson,
  onResetDemo,
  onClose,
}) {
  const f = copy.fields || {};
  const lk = copy.locker || {};
  let activeTab = 'craft';
  let lockerCat = 'art';
  let lockerQuery = '';
  let lockerVisibleCount = 24;
  let releaseQuery = '';
  let releaseCheckedOnly = false;
  let liveQuery = '';
  let liveCheckedOnly = false;
  let songQuery = '';
  let resetArmed = false;
  let resetTimer = 0;

  host.innerHTML = '';

  // --- Drawer Header ---
  const head = el('div', 'p3d-drawer-head');
  const titleWrap = el('div', 'p3d-drawer-title-wrap');
  titleWrap.appendChild(createIcon('sliders-horizontal', { width: 15, height: 15 }));
  titleWrap.appendChild(el('h2', 'p3d-drawer-title', copy.studioTitle));
  head.appendChild(titleWrap);

  const closeBtn = el('button', 'p3d-drawer-close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', copy.closeDrawer || copy.close);
  closeBtn.title = copy.closeDrawer || copy.close;
  closeBtn.appendChild(createIcon('x', { width: 15, height: 15 }));
  closeBtn.addEventListener('click', () => onClose?.());
  head.appendChild(closeBtn);
  host.appendChild(head);

  // --- 4-Tab Segmented Control (Shared Observatory .ui-workspace-tabs) ---
  const tabBar = el('div', 'p3d-drawer-tabs ui-workspace-tabs');
  tabBar.setAttribute('role', 'tablist');
  const tabDefs = [
    { id: 'craft', label: copy.studioTabs?.craft || '装帧', defaultPage: 0 },
    { id: 'decor', label: copy.studioTabs?.decor || '贴纸纸张', defaultPage: null },
    { id: 'identity', label: copy.studioTabs?.identity || '身份印章', defaultPage: 1 },
    { id: 'archive', label: copy.studioTabs?.archive || '主推履历', defaultPage: 2 },
  ];
  const tabButtons = new Map();
  for (const tab of tabDefs) {
    const btn = el('button', 'p3d-drawer-tab', tab.label);
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.dataset.tab = tab.id;
    btn.addEventListener('click', () => {
      activeTab = tab.id;
      syncTabButtons();
      renderBody();
      if (typeof tab.defaultPage === 'number') onFocusPage?.(tab.defaultPage);
    });
    tabButtons.set(tab.id, btn);
    tabBar.appendChild(btn);
  }
  host.appendChild(tabBar);

  // --- Scrollable Tab Body ---
  const body = el('div', 'p3d-drawer-body');
  host.appendChild(body);

  // --- Compact Sticky Footer (Slim 2-row layout to maximize scroll canvas!) ---
  const foot = el('div', 'p3d-drawer-foot');
  const footTop = el('div', 'p3d-foot-top-row');
  const statusLine = el('p', 'p3d-drawer-status ui-terminal', f.savedLocal || '');
  statusLine.setAttribute('role', 'status');
  statusLine.setAttribute('aria-live', 'polite');

  const accountDock = el('div', 'p3d-account-dock');
  footTop.append(statusLine, accountDock);
  foot.appendChild(footTop);

  const savedCloudText =
    f.savedCloud ||
    (locale === 'en'
      ? 'Signed in · Cloud auto-sync'
      : locale === 'ja'
        ? 'ログイン中 · クラウド自動同期'
        : '已绑定账号 · 自动云端同步');
  const defaultSavedText = () => (getState().isSignedIn ? savedCloudText : f.savedLocal || '');

  function renderAccountDock() {
    const st = getState();
    accountDock.innerHTML = '';
    if (!statusLine.textContent || statusLine.textContent === f.savedLocal || statusLine.textContent === savedCloudText) {
      statusLine.textContent = defaultSavedText();
    }

    if (st.isSignedIn) {
      if (st.isShowcasePinned && st.publicProfileUrl) {
        const viewLink = el('a', 'p3d-foot-chip p3d-foot-chip--ok');
        viewLink.href = st.publicProfileUrl;
        viewLink.target = '_blank';
        viewLink.rel = 'noopener noreferrer';
        viewLink.append(
          createIcon('check', { width: 12, height: 12 }),
          el('span', '', f.showcaseViewProfile || '查看主页展柜'),
          createIcon('arrow-up-right', { width: 11, height: 11 }),
        );
        accountDock.appendChild(viewLink);
      } else {
        const pinBtn = el('button', 'p3d-foot-chip p3d-foot-chip--primary');
        pinBtn.type = 'button';
        pinBtn.dataset.p3dPinShowcase = '1';
        pinBtn.append(
          createIcon('layout-grid', { width: 12, height: 12 }),
          el('span', '', f.showcasePinBtn || '展示到主页展柜'),
        );
        pinBtn.addEventListener('click', async () => {
          if (pinBtn.disabled) return;
          pinBtn.disabled = true;
          setStatus(f.showcasePinning || '正在上架到主页…');
          try {
            const res = await onPinToShowcase?.();
            if (res?.ok) {
              setStatus(f.showcasePinSuccess, 'ok');
              renderAccountDock();
            } else if (res?.reason === 'full') {
              setStatus(f.showcasePinFull, 'error');
            } else {
              setStatus(f.showcasePinError, 'error');
            }
          } catch {
            setStatus(f.showcasePinError, 'error');
          } finally {
            pinBtn.disabled = false;
          }
        });
        accountDock.appendChild(pinBtn);
      }

      const syncIconBtn = el('button', 'p3d-drawer-sync-icon');
      syncIconBtn.type = 'button';
      syncIconBtn.title = f.syncCloud || '立即同步云端';
      syncIconBtn.setAttribute('aria-label', f.syncCloud || '立即同步云端');
      syncIconBtn.appendChild(createIcon('refresh-cw', { width: 12, height: 12 }));
      syncIconBtn.addEventListener('click', async () => {
        if (syncIconBtn.disabled) return;
        syncIconBtn.disabled = true;
        setStatus(f.syncingCloud || '同步中…');
        try {
          const ok = await onSyncCloud?.();
          setStatus(ok ? f.syncCloudDone : f.syncCloudError, ok ? 'ok' : 'error');
        } catch {
          setStatus(f.syncCloudError, 'error');
        } finally {
          syncIconBtn.disabled = false;
        }
      });
      accountDock.appendChild(syncIconBtn);
    } else {
      const btn = el('button', 'p3d-foot-chip p3d-foot-chip--primary');
      btn.type = 'button';
      btn.dataset.p3dGuestSignin = '1';
      btn.title = f.guestCloudCard || '';
      btn.append(
        createIcon('user-round', { width: 12, height: 12 }),
        el('span', '', f.guestCloudBtn || copy.signInCta || '登录绑定'),
      );
      btn.addEventListener('click', () => onTriggerSignIn?.());
      accountDock.appendChild(btn);
    }
  }

  const footActions = el('div', 'p3d-drawer-foot-actions');

  const exportJsonBtn = el('button', 'p3d-drawer-mini-btn', f.exportJson || '导出 JSON');
  exportJsonBtn.type = 'button';
  exportJsonBtn.addEventListener('click', () => onExportJson?.());

  const importFileInput = document.createElement('input');
  importFileInput.type = 'file';
  importFileInput.accept = 'application/json,.json';
  importFileInput.hidden = true;
  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files?.[0];
    importFileInput.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const ok = await onImportJson?.(text);
      setStatus(ok ? f.importSuccess : f.importFail, ok ? 'ok' : 'error');
    } catch {
      setStatus(f.importFail, 'error');
    }
  });

  const importJsonBtn = el('button', 'p3d-drawer-mini-btn', f.importJson || '导入 JSON');
  importJsonBtn.type = 'button';
  importJsonBtn.addEventListener('click', () => importFileInput.click());

  const resetBtn = el('button', 'p3d-drawer-mini-btn p3d-drawer-mini-btn--danger', f.resetDemo || '重置为示例');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.classList.add('is-armed');
      resetBtn.textContent = `${f.resetDemo || '重置'}?`;
      clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        resetArmed = false;
        resetBtn.classList.remove('is-armed');
        resetBtn.textContent = f.resetDemo || '重置为示例';
      }, 3200);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    resetBtn.classList.remove('is-armed');
    resetBtn.textContent = f.resetDemo || '重置为示例';
    onResetDemo?.();
    setStatus(f.resetDone || '', 'ok');
  });

  footActions.append(exportJsonBtn, importJsonBtn, resetBtn, importFileInput);
  foot.appendChild(footActions);
  host.appendChild(foot);

  let statusFadeTimer = 0;
  function setStatus(text, tone = 'neutral') {
    const resolved = text === f.savedLocal ? defaultSavedText() : text || '';
    statusLine.textContent = resolved;
    statusLine.dataset.tone = tone;
    clearTimeout(statusFadeTimer);
    if (tone === 'ok') {
      statusFadeTimer = window.setTimeout(() => {
        statusLine.dataset.tone = 'neutral';
      }, 2800);
    }
  }

  function syncTabButtons() {
    for (const [id, btn] of tabButtons) {
      const active = id === activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
  }

  function syncFooterVisibility() {
    renderAccountDock();
  }

  function buildChoiceGrid(keys, currentVal, labelsMap, onSelect, { cols = 2, dataAttr = 'choice', dotResolver = null } = {}) {
    const grid = el('div', cols === 4 ? 'p3d-choice-grid p3d-choice-grid--4' : cols === 3 ? 'p3d-swatch-grid' : 'p3d-foil-grid');
    for (const key of keys) {
      const btn = el('button', 'p3d-swatch-card');
      btn.type = 'button';
      btn.dataset[dataAttr] = key;
      btn.classList.toggle('is-selected', currentVal === key);
      btn.setAttribute('aria-pressed', String(currentVal === key));
      if (dotResolver) {
        const bg = dotResolver(key);
        const dot = el('span', 'p3d-swatch-dot p3d-swatch-dot--foil');
        if (bg) dot.style.background = bg;
        else dot.classList.add('p3d-swatch-dot--none');
        btn.appendChild(dot);
      }
      btn.appendChild(el('span', 'p3d-swatch-name', labelsMap?.[key] || key));
      btn.addEventListener('click', () => onSelect(key));
      grid.appendChild(btn);
    }
    return grid;
  }

  // ---------- Tab 1: Craft (Presets, Randomizer, Leather, Foil, Emblem, Hardware, Strap, Ribbon, Motto, Desk) ----------
  function renderCraftTab(st) {
    const { design, model } = st;
    const accent = model.identity.accentColor || '#e85d75';

    // 0. Style Presets + Randomize Surprise Button
    const secPreset = el('section', 'p3d-field-group');
    const presetHead = el('div', 'p3d-field-head-row');
    presetHead.appendChild(el('label', 'p3d-field-label', copy.presetsHeading || '一键灵感预设'));

    const randBtn = el('button', 'p3d-tiny-btn p3d-rand-btn');
    randBtn.type = 'button';
    randBtn.dataset.p3dRandomize = '1';
    randBtn.append(createIcon('sparkles', { width: 12, height: 12 }), el('span', '', copy.randomizeBtn || '随机搭配'));
    randBtn.addEventListener('click', () => {
      onFocusPage?.(0);
      const isSignedInNow = Boolean(getState().isSignedIn);
      const availColors = isSignedInNow
        ? COVER_COLOR_KEYS
        : COVER_COLOR_KEYS.filter((k) => !ACCOUNT_ONLY_COVER_COLORS.includes(k));
      const availFoils = isSignedInNow
        ? FOIL_STYLE_KEYS
        : FOIL_STYLE_KEYS.filter((k) => !ACCOUNT_ONLY_FOIL_STYLES.includes(k));
      const artPicks = pickRandomSubset(COVER_STICKER_KEYS, 3).map((k) => createPlacedArtSticker(k, 'cover'));
      const portraits = (catalog.backgrounds || []).filter((b) => b.mediaType === 'portrait');
      const extraBadges = portraits.length
        ? pickRandomSubset(portraits, 2)
            .map((b, i) =>
              createPlacedImageSticker({
                src: b.src,
                label: b.title,
                frame: i === 0 ? 'badge' : 'polaroid',
                surface: 'cover',
                x: i === 0 ? 0.21 : 0.75,
                y: i === 0 ? 0.34 : 0.72,
                scale: 0.96,
                rot: i === 0 ? -9 : 8,
              }),
            )
            .filter(Boolean)
        : [];
      const nextPatch = {
        coverColor: pickRandom(availColors),
        foilStyle: pickRandom(availFoils),
        coverEmblem: pickRandom(COVER_EMBLEM_KEYS),
        cornerHardware: pickRandom(CORNER_HARDWARE_KEYS),
        elasticBand: pickRandom(ELASTIC_BAND_KEYS),
        bookmarkRibbon: pickRandom(BOOKMARK_RIBBON_KEYS),
        paperStyle: pickRandom(PAPER_STYLE_KEYS),
        polaroidFrame: pickRandom(POLAROID_FRAME_KEYS),
        washiStyle: pickRandom(WASHI_STYLE_KEYS),
        stampInk: pickRandom(STAMP_INK_KEYS),
        placedStickers: [...artPicks, ...extraBadges],
      };
      onDesignChange(nextPatch, { covers: true, stickers: true, spreads: 'all', reloadImages: true });
      setStatus(f.savedLocal, 'ok');
      renderBody();
    });
    presetHead.appendChild(randBtn);
    secPreset.appendChild(presetHead);

    const presetGrid = el('div', 'p3d-preset-grid');
    for (const [key, preset] of Object.entries(DESIGN_PRESETS)) {
      const pal = resolveCoverPalette(preset.coverColor, accent);
      const foil = resolveFoilPalette(preset.foilStyle, accent);
      const btn = el('button', 'p3d-preset-card');
      btn.type = 'button';
      btn.dataset.preset = key;
      const swatch = el('span', 'p3d-preset-chip');
      swatch.style.background = `linear-gradient(135deg, ${pal.top}, ${pal.bot})`;
      swatch.style.borderColor = foil.mid;
      const foilDot = el('span', 'p3d-preset-foil-dot');
      foilDot.style.background = foil.light;
      swatch.appendChild(foilDot);
      btn.append(swatch, el('span', 'p3d-swatch-name', copy.presets?.[key] || key));
      btn.addEventListener('click', () => {
        onFocusPage?.(0);
        onDesignChange(preset, { covers: true, stickers: true, spreads: 'all', desk: true, reloadImages: true });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      presetGrid.appendChild(btn);
    }
    secPreset.appendChild(presetGrid);
    body.appendChild(secPreset);

    // 1. Cover Leather Colorways (includes 2 Account-Exclusive luxury finishes)
    const secColor = el('section', 'p3d-field-group');
    secColor.appendChild(el('label', 'p3d-field-label', f.coverColor));
    const colorGrid = el('div', 'p3d-swatch-grid');
    for (const key of COVER_COLOR_KEYS) {
      const isAccountOnly = ACCOUNT_ONLY_COVER_COLORS.includes(key);
      const locked = isAccountOnly && !st.isSignedIn;
      const pal = resolveCoverPalette(key, accent);
      const btn = el('button', `p3d-swatch-card${locked ? ' is-locked' : ''}`);
      btn.type = 'button';
      btn.dataset.coverColor = key;
      btn.classList.toggle('is-selected', design.coverColor === key);
      btn.setAttribute('aria-pressed', String(design.coverColor === key));
      if (locked) btn.title = f.accountOnlyTip || '';
      const dot = el('span', 'p3d-swatch-dot');
      dot.style.background = `linear-gradient(135deg, ${pal.top}, ${pal.bot})`;
      btn.append(dot, el('span', 'p3d-swatch-name', copy.coverColors?.[key] || key));
      if (locked) btn.appendChild(createIcon('lock', { width: 11, height: 11, class: 'p3d-lock-icon' }));
      btn.addEventListener('click', () => {
        if (locked) {
          setStatus(f.accountOnlyTip || '', 'neutral');
          onTriggerSignIn?.();
          return;
        }
        onFocusPage?.(0);
        onDesignChange({ coverColor: key }, { covers: true, spreads: 'all' });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      colorGrid.appendChild(btn);
    }
    secColor.appendChild(colorGrid);
    body.appendChild(secColor);

    // 2. Metallic Foil Finishes (includes Account-Exclusive Prismatic Holo Foil)
    const secFoil = el('section', 'p3d-field-group');
    secFoil.appendChild(el('label', 'p3d-field-label', f.foilStyle));
    const foilGrid = el('div', 'p3d-foil-grid');
    for (const key of FOIL_STYLE_KEYS) {
      const isAccountOnly = ACCOUNT_ONLY_FOIL_STYLES.includes(key);
      const locked = isAccountOnly && !st.isSignedIn;
      const p = resolveFoilPalette(key, accent);
      const btn = el('button', `p3d-swatch-card${locked ? ' is-locked' : ''}`);
      btn.type = 'button';
      btn.dataset.foilStyle = key;
      btn.classList.toggle('is-selected', design.foilStyle === key);
      btn.setAttribute('aria-pressed', String(design.foilStyle === key));
      if (locked) btn.title = f.accountOnlyTip || '';
      const dot = el('span', 'p3d-swatch-dot p3d-swatch-dot--foil');
      dot.style.background =
        key === 'holo'
          ? 'conic-gradient(#fef08a, #93c5fd, #c4b5fd, #f9a8d4, #fef08a)'
          : `linear-gradient(135deg, ${p.light}, ${p.mid} 55%, ${p.dark})`;
      btn.append(dot, el('span', 'p3d-swatch-name', copy.foilStyles?.[key] || key));
      if (locked) btn.appendChild(createIcon('lock', { width: 11, height: 11, class: 'p3d-lock-icon' }));
      btn.addEventListener('click', () => {
        if (locked) {
          setStatus(f.accountOnlyTip || '', 'neutral');
          onTriggerSignIn?.();
          return;
        }
        onFocusPage?.(0);
        onDesignChange({ foilStyle: key }, { covers: true, spreads: ['manifesto'] });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      foilGrid.appendChild(btn);
    }
    secFoil.appendChild(foilGrid);
    if (!st.isSignedIn) {
      secFoil.appendChild(el('p', 'p3d-field-hint', f.accountOnlyTip || ''));
    }
    body.appendChild(secFoil);

    // 3. Cover Centerpiece Emblem (4 styles)
    const secEmblem = el('section', 'p3d-field-group');
    secEmblem.appendChild(el('label', 'p3d-field-label', f.coverEmblem));
    secEmblem.appendChild(
      buildChoiceGrid(
        COVER_EMBLEM_KEYS,
        design.coverEmblem,
        copy.coverEmblems,
        (key) => {
          onFocusPage?.(0);
          onDesignChange({ coverEmblem: key }, { covers: true, stickers: false, spreads: [] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 2, dataAttr: 'coverEmblem' },
      ),
    );
    body.appendChild(secEmblem);

    // 4. Metal Corner Hardware (4 styles)
    const secCorner = el('section', 'p3d-field-group');
    secCorner.appendChild(el('label', 'p3d-field-label', f.cornerHardware));
    const hwColors = {
      none: '',
      brass: 'linear-gradient(135deg, #f4dc98, #a97a26)',
      silver: 'linear-gradient(135deg, #f4f7fc, #7e8da6)',
      dark: 'linear-gradient(135deg, #535b6e, #1a1e28)',
    };
    secCorner.appendChild(
      buildChoiceGrid(
        CORNER_HARDWARE_KEYS,
        design.cornerHardware,
        copy.cornerHardware,
        (key) => {
          onFocusPage?.(0);
          onDesignChange({ cornerHardware: key }, { covers: true, stickers: false, spreads: [] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 2, dataAttr: 'cornerHardware', dotResolver: (k) => hwColors[k] },
      ),
    );
    body.appendChild(secCorner);

    // 5. Journal Elastic Band (5 options)
    const secBand = el('section', 'p3d-field-group');
    secBand.appendChild(el('label', 'p3d-field-label', f.elasticBand));
    secBand.appendChild(
      buildChoiceGrid(
        ELASTIC_BAND_KEYS,
        design.elasticBand,
        copy.elasticBands,
        (key) => {
          onFocusPage?.(0);
          onDesignChange({ elasticBand: key }, { covers: true, stickers: false, spreads: [] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 3, dataAttr: 'elasticBand', dotResolver: (k) => resolveBandHex(k, accent) || '' },
      ),
    );
    body.appendChild(secBand);

    // 6. Physical 3D Bookmark Ribbon (5 options)
    const secRibbon = el('section', 'p3d-field-group');
    secRibbon.appendChild(el('label', 'p3d-field-label', f.bookmarkRibbon));
    secRibbon.appendChild(
      buildChoiceGrid(
        BOOKMARK_RIBBON_KEYS,
        design.bookmarkRibbon,
        copy.bookmarkRibbons,
        (key) => {
          onDesignChange({ bookmarkRibbon: key }, { covers: false, stickers: true, spreads: [] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 3, dataAttr: 'bookmarkRibbon', dotResolver: (k) => resolveRibbonHex(k, accent) || '' },
      ),
    );
    body.appendChild(secRibbon);

    // 7. Cover Footer Motto
    const secMotto = el('section', 'p3d-field-group');
    secMotto.appendChild(el('label', 'p3d-field-label', f.coverMotto));
    const mottoInput = document.createElement('input');
    mottoInput.type = 'text';
    mottoInput.className = 'p3d-input';
    mottoInput.maxLength = 44;
    mottoInput.placeholder = f.coverMottoPlaceholder || '';
    mottoInput.value = design.coverMotto || '';
    const commitMotto = debounce((val) => {
      onFocusPage?.(0);
      onDesignChange({ coverMotto: val || copy.coverSubtitleDefault }, { covers: true, stickers: false, spreads: [] });
      setStatus(f.savedLocal, 'ok');
    }, 150);
    mottoInput.addEventListener('input', () => commitMotto(mottoInput.value));
    secMotto.appendChild(mottoInput);
    body.appendChild(secMotto);

    // 8. Desk Surface
    const secDesk = el('section', 'p3d-field-group');
    secDesk.appendChild(el('label', 'p3d-field-label', f.deskTheme));
    const deskSeg = el('div', 'p3d-seg-group');
    const deskLabels = { mat: copy.deskMat, obsidian: copy.deskObsidian, wood: copy.deskWood };
    for (const key of DESK_THEME_KEYS) {
      const btn = el('button', 'p3d-seg-btn', deskLabels[key] || key);
      btn.type = 'button';
      btn.dataset.deskTheme = key;
      btn.classList.toggle('is-selected', design.deskTheme === key);
      btn.setAttribute('aria-pressed', String(design.deskTheme === key));
      btn.addEventListener('click', () => {
        onDesignChange({ deskTheme: key }, { covers: false, stickers: false, spreads: [], desk: true });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      deskSeg.appendChild(btn);
    }
    secDesk.appendChild(deskSeg);
    body.appendChild(secDesk);
  }

  // ---------- Tab 2: Splatoon-3-Locker Free Sticker & Site-Merch Studio + Paper/Frame/Washi ----------
  function renderDecorTab(st) {
    const { design, model, currentPage, targetSurface, selectedStickerId, isSignedIn, guestStickerLimit } = st;
    const placed = design.placedStickers || [];
    const activeSurface = targetSurface || 'cover';
    const selectedSticker = selectedStickerId ? placed.find((s) => s.id === selectedStickerId) : null;
    const currentSpread = model.spreads?.[currentPage];
    const quota = canPlaceStickerOnSurface(placed, activeSurface, isSignedIn, { guestMaxTotal: guestStickerLimit });
    const isAtLimit = !quota.ok;

    // 1. Locker Header: Dual-Tier Quota Counter + Visual Progress Bar + Account Capacity Notice
    const secLocker = el('section', 'p3d-field-group');
    const lkHead = el('div', 'p3d-field-head-row');
    lkHead.appendChild(el('label', 'p3d-field-label', lk.title || f.coverStickersHeading));
    const quotaBadge = el(
      'span',
      `p3d-field-counter ui-terminal${isAtLimit ? ' is-full' : ''}`,
      fmt(lk.quotaSummary || '{page}/{pageMax} · {total}/{totalMax}', {
        page: quota.surfaceCount,
        pageMax: quota.maxPerSurface,
        total: quota.totalCount,
        totalMax: quota.maxTotal,
      }),
    );
    quotaBadge.dataset.p3dQuotaBadge = '1';
    lkHead.appendChild(quotaBadge);
    secLocker.appendChild(lkHead);

    // Visual quota meter bar so users always know how much room remains before hitting the cap
    const meterWrap = el('div', 'p3d-quota-wrap');
    const meterBar = el('div', 'p3d-quota-track');
    const meterFill = el('div', `p3d-quota-fill${isAtLimit ? ' is-full' : ''}`);
    const pct = Math.min(100, Math.round((quota.totalCount / Math.max(1, quota.maxTotal)) * 100));
    meterFill.style.width = `${pct}%`;
    meterBar.appendChild(meterFill);
    meterWrap.appendChild(meterBar);

    if (isAtLimit) {
      const warnMsg =
        quota.reason === 'surface'
          ? fmt(lk.pageLimitReached || '', { max: quota.maxPerSurface })
          : fmt(lk.limitReached || '', { max: quota.maxTotal });
      const warnLine = el('p', 'p3d-quota-warn', warnMsg);
      warnLine.dataset.p3dQuotaWarn = '1';
      meterWrap.appendChild(warnLine);
    } else if (!isSignedIn) {
      const upsellRow = el('div', 'p3d-quota-upsell');
      upsellRow.appendChild(el('span', '', lk.guestQuotaTip || ''));
      const unlockBtn = el('button', 'p3d-tiny-btn', lk.unlockSignInBtn || copy.signInCta);
      unlockBtn.type = 'button';
      unlockBtn.addEventListener('click', () => onTriggerSignIn?.());
      upsellRow.appendChild(unlockBtn);
      meterWrap.appendChild(upsellRow);
    }
    secLocker.appendChild(meterWrap);

    // Surface switcher (when on an open spread, lets user target Left or Right page cleanly!)
    const surfBar = el('div', 'p3d-locker-bar');
    const surfLabel = el('span', 'p3d-locker-surf-label', lk.targetSurface || '贴到：');
    surfBar.appendChild(surfLabel);

    if (currentSpread?.kind === 'spread') {
      const leftId = `${currentSpread.id}:L`;
      const rightId = `${currentSpread.id}:R`;
      const seg = el('div', 'p3d-live-seg');
      for (const sid of [leftId, rightId]) {
        const sBtn = el('button', 'p3d-live-mode-btn', lk.surfaceNames?.[sid] || sid);
        sBtn.type = 'button';
        sBtn.classList.toggle('is-active', activeSurface === sid);
        sBtn.addEventListener('click', () => onSetTargetSurface?.(sid));
        seg.appendChild(sBtn);
      }
      surfBar.appendChild(seg);
    } else {
      surfBar.appendChild(
        el('span', 'p3d-share-badge ui-terminal', lk.surfaceNames?.[activeSurface] || activeSurface),
      );
    }

    const barActs = el('div', 'p3d-selected-acts');
    const randPageBtn = el('button', 'p3d-tiny-btn', lk.randomDecorBtn || '随机贴 4 枚');
    randPageBtn.type = 'button';
    randPageBtn.addEventListener('click', async () => {
      const stNow = getState();
      const { maxTotal, maxPerSurface } = getStickerQuota(stNow.isSignedIn, {
        guestMaxTotal: stNow.guestStickerLimit,
      });
      const kept = (stNow.design.placedStickers || []).filter((s) => s.surface !== activeSurface);
      const allowedAdd = Math.max(0, Math.min(4, maxPerSurface, maxTotal - kept.length));
      if (allowedAdd <= 0) {
        setStatus(fmt(lk.limitReached || '', { max: maxTotal }), 'error');
        return;
      }
      const bgs = catalog.backgrounds || [];
      const portraits = bgs.filter((b) => b.mediaType === 'portrait');
      const covers = bgs.filter((b) => b.mediaType === 'cover');
      const art2 = pickRandomSubset(COVER_STICKER_KEYS, 2).map((k, idx) =>
        createPlacedArtSticker(k, activeSurface, {
          x: idx === 0 ? 0.23 : 0.77,
          y: idx === 0 ? 0.26 : 0.76,
          rot: idx === 0 ? -10 : 8,
        }),
      );
      const extras = [];
      if (portraits.length) {
        const p = pickRandom(portraits);
        const s = createPlacedImageSticker({
          src: p.src,
          label: p.title,
          frame: 'badge',
          surface: activeSurface,
          x: 0.76,
          y: 0.3,
          scale: 0.95,
          rot: 9,
        });
        if (s) extras.push(s);
      }
      if (covers.length) {
        const c = pickRandom(covers);
        const s = createPlacedImageSticker({
          src: c.src,
          label: c.title,
          frame: 'vinyl',
          surface: activeSurface,
          x: 0.25,
          y: 0.74,
          scale: 0.92,
          rot: -7,
        });
        if (s) extras.push(s);
      }
      const merged = [...kept, ...[...art2, ...extras].slice(0, allowedAdd)];
      await onDesignChange(
        { placedStickers: merged },
        { covers: false, stickers: false, spreads: [], reloadImages: true, stickersOnly: true, surfaces: [activeSurface] },
      );
      setStatus(f.savedLocal, 'ok');
      renderBody();
    });

    const clearPageBtn = el('button', 'p3d-tiny-btn', lk.clearPageBtn || '清空本页');
    clearPageBtn.type = 'button';
    clearPageBtn.addEventListener('click', () => {
      onClearSurfaceStickers?.(activeSurface);
      setStatus(f.savedLocal, 'ok');
    });
    barActs.append(randPageBtn, clearPageBtn);
    surfBar.appendChild(barActs);
    secLocker.appendChild(surfBar);

    // 2. Selected Sticker Live Inspector Card (Scale, Rotate, 6 Merch Frames, Layer Up/Down, Flip, Clone, Delete!)
    if (selectedSticker) {
      const cardBox = el('div', 'p3d-sticker-inspector');
      const ciHead = el('div', 'p3d-field-head-row');
      const itemName =
        selectedSticker.kind === 'image'
          ? selectedSticker.label || selectedSticker.src.split('/').pop()
          : copy.coverStickers?.[selectedSticker.key]?.label || selectedSticker.key;
      ciHead.append(
        el('strong', 'p3d-field-label', `${lk.selectedTitle || '已选中'} · ${itemName}`),
        el('span', 'p3d-share-badge ui-terminal', lk.surfaceNames?.[selectedSticker.surface] || selectedSticker.surface),
      );
      cardBox.appendChild(ciHead);

      // Merch Frame Picker (6 physical styles for real site images!)
      if (selectedSticker.kind === 'image') {
        const frameGrid = el('div', 'p3d-swatch-grid');
        for (const fk of STICKER_FRAME_KEYS) {
          const fBtn = el('button', 'p3d-swatch-card p3d-swatch-card--compact', copy.stickerFrames?.[fk] || fk);
          fBtn.type = 'button';
          fBtn.dataset.stickerFrame = fk;
          fBtn.classList.toggle('is-selected', selectedSticker.frame === fk);
          fBtn.setAttribute('aria-pressed', String(selectedSticker.frame === fk));
          fBtn.addEventListener('click', () => {
            onUpdateSticker?.(selectedSticker.id, { frame: fk }, { persist: true });
            setStatus(f.savedLocal, 'ok');
            renderBody();
          });
          frameGrid.appendChild(fBtn);
        }
        cardBox.appendChild(frameGrid);
      }

      // Scale Slider
      const scaleRow = el('div', 'p3d-slider-row');
      const scaleVal = el('span', 'p3d-field-counter ui-terminal', `${Math.round((selectedSticker.scale || 1) * 100)}%`);
      const scaleInput = document.createElement('input');
      scaleInput.type = 'range';
      scaleInput.className = 'p3d-range';
      scaleInput.min = '45';
      scaleInput.max = '185';
      scaleInput.step = '5';
      scaleInput.value = String(Math.round((selectedSticker.scale || 1) * 100));
      scaleInput.addEventListener('input', () => {
        const sc = Number(scaleInput.value) / 100;
        scaleVal.textContent = `${scaleInput.value}%`;
        onUpdateSticker?.(selectedSticker.id, { scale: sc }, { persist: false });
      });
      scaleInput.addEventListener('change', () => {
        onUpdateSticker?.(selectedSticker.id, { scale: Number(scaleInput.value) / 100 }, { persist: true });
        setStatus(f.savedLocal, 'ok');
      });
      scaleRow.append(el('span', 'p3d-slider-label', lk.scaleLabel || '缩放'), scaleInput, scaleVal);
      cardBox.appendChild(scaleRow);

      // Rotation Slider
      const rotRow = el('div', 'p3d-slider-row');
      const rotVal = el('span', 'p3d-field-counter ui-terminal', `${Math.round(selectedSticker.rot || 0)}°`);
      const rotInput = document.createElement('input');
      rotInput.type = 'range';
      rotInput.className = 'p3d-range';
      rotInput.min = '-180';
      rotInput.max = '180';
      rotInput.step = '3';
      rotInput.value = String(Math.round(selectedSticker.rot || 0));
      rotInput.addEventListener('input', () => {
        const r = Number(rotInput.value);
        rotVal.textContent = `${r}°`;
        onUpdateSticker?.(selectedSticker.id, { rot: r }, { persist: false });
      });
      rotInput.addEventListener('change', () => {
        onUpdateSticker?.(selectedSticker.id, { rot: Number(rotInput.value) }, { persist: true });
        setStatus(f.savedLocal, 'ok');
      });
      rotRow.append(el('span', 'p3d-slider-label', lk.rotLabel || '旋转'), rotInput, rotVal);
      cardBox.appendChild(rotRow);

      // Quick Actions Row: Layer Up / Layer Down / Flip / Clone / Delete
      const actRow = el('div', 'p3d-locker-act-row');
      const mkAct = (label, iconName, onClick, danger = false) => {
        const b = el('button', `p3d-tiny-btn${danger ? ' p3d-tiny-btn--danger' : ''}`);
        b.type = 'button';
        b.append(createIcon(iconName, { width: 12, height: 12 }), el('span', '', label));
        b.addEventListener('click', onClick);
        return b;
      };
      actRow.append(
        mkAct(lk.layerUp || '上移', 'arrow-up', () => onReorderSticker?.(selectedSticker.id, 'up')),
        mkAct(lk.layerDown || '下移', 'arrow-down', () => onReorderSticker?.(selectedSticker.id, 'down')),
        mkAct(lk.flipBtn || '镜像', 'move-horizontal', () => {
          onUpdateSticker?.(selectedSticker.id, { flipX: !selectedSticker.flipX }, { persist: true });
          renderBody();
        }),
        mkAct(lk.dupBtn || '复制', 'copy', async () => {
          const res = await onDuplicateSticker?.(selectedSticker.id);
          if (res && !res.ok) {
            const msg =
              res.reason === 'surface'
                ? fmt(lk.pageLimitReached || '', { max: res.maxPerSurface })
                : fmt(lk.limitReached || '', { max: res.maxTotal });
            setStatus(msg, 'error');
          }
        }),
        mkAct(lk.deleteBtn || '撕下', 'trash-2', () => onDeleteSticker?.(selectedSticker.id), true),
      );
      cardBox.appendChild(actRow);
      secLocker.appendChild(cardBox);
    }

    // 3. 4-Category Asset Catalog (24 Art Stickers + 37 Artist Portraits + 57 Album Covers + 20 Promo/Live Posters!)
    const allBgs = catalog.backgrounds || [];
    const portraits = allBgs.filter((b) => b.mediaType === 'portrait');
    const covers = allBgs.filter((b) => b.mediaType === 'cover');
    const visuals = allBgs.filter((b) => b.mediaType === 'promo' || b.mediaType === 'event');

    const catBar = el('div', 'p3d-locker-cats');
    const catDefs = [
      { id: 'art', label: `${lk.cats?.art || '原创贴纸'} (${COVER_STICKER_KEYS.length})` },
      { id: 'portrait', label: `${lk.cats?.portrait || '角色立绘'} (${portraits.length})` },
      { id: 'cover', label: `${lk.cats?.cover || '专辑封面'} (${covers.length})` },
      { id: 'visual', label: `${lk.cats?.visual || '海报视觉'} (${visuals.length})` },
    ];
    for (const c of catDefs) {
      const b = el('button', 'p3d-locker-cat-btn', c.label);
      b.type = 'button';
      b.dataset.lockerCat = c.id;
      b.classList.toggle('is-active', lockerCat === c.id);
      b.setAttribute('aria-pressed', String(lockerCat === c.id));
      b.addEventListener('click', () => {
        lockerCat = c.id;
        lockerVisibleCount = 24;
        renderBody();
      });
      catBar.appendChild(b);
    }
    secLocker.appendChild(catBar);

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'p3d-input';
    searchInput.placeholder = lk.searchPlaceholder || '';
    searchInput.value = lockerQuery;
    secLocker.appendChild(searchInput);

    const catalogWrap = el('div', 'p3d-locker-catalog');
    secLocker.appendChild(catalogWrap);

    const paintCatalog = () => {
      catalogWrap.innerHTML = '';
      const q = lockerQuery.trim().toLowerCase();

      if (lockerCat === 'art') {
        const grid = el('div', 'p3d-stamp-grid');
        const filtered = COVER_STICKER_KEYS.filter((k) => {
          if (!q) return true;
          const lbl = (copy.coverStickers?.[k]?.label || k).toLowerCase();
          return lbl.includes(q) || k.includes(q);
        });
        for (const key of filtered) {
          const meta = copy.coverStickers?.[key] || { label: key, color: '#4858f0' };
          const onThisPageCount = placed.filter((s) => s.surface === activeSurface && s.kind === 'art' && s.key === key).length;
          const btn = el('button', 'p3d-stamp-btn');
          btn.type = 'button';
          btn.dataset.addArtSticker = key;
          btn.disabled = isAtLimit;
          btn.classList.toggle('is-active', onThisPageCount > 0);
          btn.style.setProperty('--stamp-accent', meta.color);

          const dot = el('span', 'p3d-stamp-dot');
          dot.style.background = meta.color;
          const lbl = el('span', 'p3d-swatch-name', meta.label);
          btn.append(dot, lbl);
          btn.addEventListener('click', async () => {
            const jitterX = (Math.random() - 0.5) * 0.08;
            const jitterY = (Math.random() - 0.5) * 0.08;
            const stk = createPlacedArtSticker(key, activeSurface, {
              ...(activeSurface !== 'cover'
                ? { x: 0.5 + jitterX * 3, y: 0.5 + jitterY * 3 }
                : onThisPageCount > 0
                  ? { x: 0.5 + jitterX * 3, y: 0.5 + jitterY * 3 }
                  : {}),
            });
            const res = await onPlaceSticker?.(stk);
            if (res?.ok) {
              setStatus(f.savedLocal, 'ok');
            } else {
              const msg =
                res?.reason === 'surface'
                  ? fmt(lk.pageLimitReached || '', { max: res.maxPerSurface })
                  : fmt(lk.limitReached || '', { max: res?.maxTotal || quota.maxTotal });
              setStatus(msg, 'error');
            }
          });
          grid.appendChild(btn);
        }
        catalogWrap.appendChild(grid);
        if (!filtered.length) catalogWrap.appendChild(el('p', 'p3d-empty-hint', '—'));
        return;
      }

      const pool = lockerCat === 'portrait' ? portraits : lockerCat === 'cover' ? covers : visuals;
      const defaultFrame = lockerCat === 'portrait' ? 'badge' : lockerCat === 'cover' ? 'vinyl' : 'tape';
      const filtered = pool.filter((item) => {
        if (!q) return true;
        return (
          (item.title && item.title.toLowerCase().includes(q)) ||
          (item.credit && item.credit.toLowerCase().includes(q)) ||
          (item.src && item.src.toLowerCase().includes(q))
        );
      });

      const grid = el('div', 'p3d-asset-grid');
      const slice = filtered.slice(0, lockerVisibleCount);
      for (const item of slice) {
        const btn = el('button', 'p3d-asset-card');
        btn.type = 'button';
        btn.dataset.addSiteAsset = item.src;
        btn.disabled = isAtLimit;
        btn.title = item.title;
        const img = document.createElement('img');
        img.src = item.src;
        img.alt = item.title || '';
        img.loading = 'lazy';
        img.decoding = 'async';
        const cap = el('span', 'p3d-asset-cap', item.title || '');
        btn.append(img, cap);
        btn.addEventListener('click', async () => {
          const jitterX = (Math.random() - 0.5) * 0.28;
          const jitterY = (Math.random() - 0.5) * 0.28;
          const stk = createPlacedImageSticker({
            src: item.src,
            label: item.title,
            frame: defaultFrame,
            surface: activeSurface,
            x: 0.5 + jitterX,
            y: 0.48 + jitterY,
            scale: 1.0,
            rot: Math.round((Math.random() - 0.5) * 18),
          });
          if (!stk) return;
          const res = await onPlaceSticker?.(stk);
          if (res?.ok) {
            setStatus(f.savedLocal, 'ok');
          } else {
            const msg =
              res?.reason === 'surface'
                ? fmt(lk.pageLimitReached || '', { max: res.maxPerSurface })
                : fmt(lk.limitReached || '', { max: res?.maxTotal || quota.maxTotal });
            setStatus(msg, 'error');
          }
        });
        grid.appendChild(btn);
      }
      catalogWrap.appendChild(grid);

      if (filtered.length > lockerVisibleCount) {
        const moreBtn = el(
          'button',
          'p3d-drawer-mini-btn p3d-more-btn',
          fmt(lk.showMore || '加载更多 ({n})', { n: filtered.length - lockerVisibleCount }),
        );
        moreBtn.type = 'button';
        moreBtn.addEventListener('click', () => {
          lockerVisibleCount += 24;
          paintCatalog();
        });
        catalogWrap.appendChild(moreBtn);
      }
      if (!filtered.length) catalogWrap.appendChild(el('p', 'p3d-empty-hint', '—'));
    };

    searchInput.addEventListener('input', () => {
      lockerQuery = searchInput.value;
      lockerVisibleCount = 24;
      paintCatalog();
    });
    paintCatalog();

    // Placed items chip strip on current surface (quick-select even if overlapping!)
    const pageStickers = placed.filter((s) => s.surface === activeSurface);
    if (pageStickers.length) {
      const layerStrip = el('div', 'p3d-placed-strip');
      for (const s of pageStickers) {
        const lbl =
          s.kind === 'image'
            ? s.label || s.src.split('/').pop()
            : copy.coverStickers?.[s.key]?.label || s.key;
        const chip = el('button', 'p3d-placed-pill', lbl);
        chip.type = 'button';
        chip.classList.toggle('is-active', s.id === selectedStickerId);
        chip.addEventListener('click', () => onSelectSticker?.(s.id));
        layerStrip.appendChild(chip);
      }
      secLocker.appendChild(layerStrip);
    }

    secLocker.appendChild(el('p', 'p3d-field-hint', lk.dragHint || ''));
    body.appendChild(secLocker);

    // 3.5 Inner Collage Visual Style + Custom Collage Background Image + Accent Color!
    const secCollage = el('section', 'p3d-field-group');
    secCollage.appendChild(el('label', 'p3d-field-label', '内页拼贴视觉风格'));
    const collageLabels = {
      editorial: '杂志撕纸撞色',
      y2k: '千禧赛博银蓝',
      botanical: '山茶和纸手账',
      noir: '暗夜剧场胶片',
    };
    const collageDots = {
      editorial: 'linear-gradient(135deg, #f19c90 0 50%, #f2c75c 50% 100%)',
      y2k: 'linear-gradient(135deg, #0f172a 0 50%, #38bdf8 50% 100%)',
      botanical: 'linear-gradient(135deg, #1e332a 0 50%, #d98a7c 50% 100%)',
      noir: 'linear-gradient(135deg, #0e0f14 0 50%, #e11d48 50% 100%)',
    };
    secCollage.appendChild(
      buildChoiceGrid(
        COLLAGE_STYLE_KEYS,
        design.collageStyle || 'editorial',
        collageLabels,
        (key) => {
          onFocusPage?.(Math.max(2, getState().currentPage || 4));
          onDesignChange({ collageStyle: key }, { covers: false, stickers: false, spreads: 'all' });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 2, dataAttr: 'collageStyle', dotResolver: (k) => collageDots[k] },
      ),
    );
    body.appendChild(secCollage);

    // Custom Collage Page Background Image (Site Gallery Picker + Local Upload + Opacity + Accent)
    const secPageBg = el('section', 'p3d-field-group');
    const bgHead = el('div', 'p3d-field-head-row');
    bgHead.appendChild(el('label', 'p3d-field-label', '内页自定义拼贴底图与撞色'));
    if (design.pageBgImage) {
      const clearBgBtn = el('button', 'p3d-drawer-mini-btn p3d-drawer-mini-btn--danger', '清除底图');
      clearBgBtn.type = 'button';
      clearBgBtn.addEventListener('click', () => {
        onDesignChange({ pageBgImage: '' }, { covers: false, stickers: false, spreads: 'all' });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      bgHead.appendChild(clearBgBtn);
    }
    secPageBg.appendChild(bgHead);

    const bgActions = el('div', 'p3d-bg-actions');
    const bgFileInput = document.createElement('input');
    bgFileInput.type = 'file';
    bgFileInput.accept = 'image/png,image/jpeg,image/webp';
    bgFileInput.hidden = true;
    bgFileInput.addEventListener('change', async () => {
      const file = bgFileInput.files?.[0];
      bgFileInput.value = '';
      if (!file) return;
      try {
        const dataUrl = await compressAvatarFile(file);
        onFocusPage?.(Math.max(1, getState().currentPage || 4));
        onDesignChange(
          { pageBgImage: dataUrl },
          { covers: false, stickers: false, spreads: 'all', reloadImages: true },
        );
        setStatus('已应用自定义拼贴底图', 'ok');
        renderBody();
      } catch {
        setStatus('图片读取失败，请换一张 PNG/JPG/WebP', 'error');
      }
    });
    const bgUploadBtn = el('button', 'p3d-drawer-mini-btn');
    bgUploadBtn.type = 'button';
    bgUploadBtn.append(createIcon('images', { width: 12, height: 12 }), el('span', '', '上传本地底图'));
    bgUploadBtn.addEventListener('click', () => bgFileInput.click());

    // Custom Collage Accent Swatches (Follow Oshi or Pick Custom)
    const accentRow = el('div', 'p3d-accent-dots');
    const accentPresets = [
      { key: '', label: '随主推色', bg: 'conic-gradient(#e85d75, #38bdf8, #facc15, #a855f7, #e85d75)' },
      { key: '#e85d75', label: '花譜绯', bg: '#e85d75' },
      { key: '#3649e0', label: '观测蓝', bg: '#3649e0' },
      { key: '#f97316', label: '春猿橙', bg: '#f97316' },
      { key: '#0d9488', label: '同位青', bg: '#0d9488' },
      { key: '#9333ea', label: '魔女紫', bg: '#9333ea' },
    ];
    for (const ap of accentPresets) {
      const dotBtn = el('button', 'p3d-accent-dot-btn');
      dotBtn.type = 'button';
      dotBtn.title = ap.label;
      dotBtn.style.background = ap.bg;
      dotBtn.classList.toggle('is-active', (design.collageAccent || '') === ap.key);
      dotBtn.addEventListener('click', () => {
        onDesignChange({ collageAccent: ap.key }, { covers: true, stickers: false, spreads: 'all' });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      accentRow.appendChild(dotBtn);
    }
    const colorPicker = document.createElement('input');
    colorPicker.type = 'color';
    colorPicker.className = 'p3d-color-input';
    colorPicker.title = '自定义任意拼贴强调色';
    colorPicker.value = design.collageAccent || model.identity.accentColor || '#e85d75';
    colorPicker.addEventListener('change', () => {
      onDesignChange({ collageAccent: colorPicker.value }, { covers: true, stickers: false, spreads: 'all' });
      setStatus(f.savedLocal, 'ok');
      renderBody();
    });
    accentRow.appendChild(colorPicker);
    bgActions.append(bgUploadBtn, bgFileInput, accentRow);
    secPageBg.appendChild(bgActions);

    // Quick Site Gallery Backgrounds Grid (pick any cover/promo/portrait as subtle zine page backdrop!)
    const siteBgs = (catalog.backgrounds || []).slice(0, 12);
    if (siteBgs.length) {
      const bgStrip = el('div', 'p3d-bg-thumb-grid');
      for (const bg of siteBgs) {
        const tile = el('button', 'p3d-bg-thumb');
        tile.type = 'button';
        tile.title = bg.title || '公式图库底图';
        tile.classList.toggle('is-active', design.pageBgImage === bg.src);
        const im = document.createElement('img');
        im.src = bg.src;
        im.alt = bg.title || '';
        im.loading = 'lazy';
        tile.appendChild(im);
        tile.addEventListener('click', () => {
          const nextSrc = getState().design.pageBgImage === bg.src ? '' : bg.src;
          onFocusPage?.(Math.max(1, getState().currentPage || 4));
          onDesignChange(
            { pageBgImage: nextSrc },
            { covers: false, stickers: false, spreads: 'all', reloadImages: true },
          );
          setStatus(nextSrc ? `已换底图：${bg.title}` : '已还原纯纸底纹', 'ok');
          renderBody();
        });
        bgStrip.appendChild(tile);
      }
      secPageBg.appendChild(bgStrip);
    }

    if (design.pageBgImage) {
      const opRow = el('div', 'p3d-slider-row');
      opRow.appendChild(el('span', 'p3d-slider-lbl', '浓度'));
      const opRange = document.createElement('input');
      opRange.type = 'range';
      opRange.min = '5';
      opRange.max = '45';
      opRange.step = '1';
      opRange.value = String(design.pageBgOpacity ?? 18);
      const opVal = el('span', 'p3d-slider-val ui-terminal', `${opRange.value}%`);
      const commitBgOp = debounce((val) => {
        onDesignChange({ pageBgOpacity: val }, { covers: false, stickers: false, spreads: 'all' });
        setStatus(f.savedLocal, 'ok');
      }, 90);
      opRange.addEventListener('input', () => {
        opVal.textContent = `${opRange.value}%`;
        commitBgOp(Number(opRange.value));
      });
      opRow.append(opRange, opVal);
      secPageBg.appendChild(opRow);
    }
    body.appendChild(secPageBg);

    // 4. Inner Paper Texture (4 journal paper options)
    const secPaper = el('section', 'p3d-field-group');
    secPaper.appendChild(el('label', 'p3d-field-label', f.paperStyle));
    const paperColors = {
      cream: '#f4f0e6',
      grid: 'linear-gradient(135deg, #f5f6f3 50%, #dbe7f5 100%)',
      dot: 'radial-gradient(circle, #5b6478 22%, #f4f0e6 26%)',
      vintage: '#e5d4b3',
    };
    secPaper.appendChild(
      buildChoiceGrid(
        PAPER_STYLE_KEYS,
        design.paperStyle,
        copy.paperStyles,
        (key) => {
          onFocusPage?.(1);
          onDesignChange({ paperStyle: key }, { covers: false, stickers: false, spreads: 'all' });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 2, dataAttr: 'paperStyle', dotResolver: (k) => paperColors[k] },
      ),
    );
    body.appendChild(secPaper);

    // 5. Polaroid Frame Style
    const secFrame = el('section', 'p3d-field-group');
    secFrame.appendChild(el('label', 'p3d-field-label', f.polaroidFrame));
    const frameColors = {
      classic: '#fdfbf7',
      black: '#1a1c24',
      washi: 'linear-gradient(135deg, #fdfbf7 55%, #d95462 100%)',
      holo: 'linear-gradient(135deg, #f5e7ff, #e3f4ff, #fff0e6)',
    };
    secFrame.appendChild(
      buildChoiceGrid(
        POLAROID_FRAME_KEYS,
        design.polaroidFrame,
        copy.polaroidFrames,
        (key) => {
          onFocusPage?.(2);
          onDesignChange({ polaroidFrame: key }, { covers: false, stickers: false, spreads: ['oshi'] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 2, dataAttr: 'polaroidFrame', dotResolver: (k) => frameColors[k] },
      ),
    );
    body.appendChild(secFrame);

    // 6. Washi Tape Pattern
    const secWashi = el('section', 'p3d-field-group');
    secWashi.appendChild(el('label', 'p3d-field-label', f.washiStyle));
    const washiColors = {
      grid: '#c8e4d4',
      stars: 'linear-gradient(135deg, #283666, #4b5e9c)',
      stripe: 'repeating-linear-gradient(45deg, #d95462 0 4px, #f7f3ea 4px 7px, #4860d8 7px 11px)',
      oshi: model.identity.accentColor || '#e85d75',
    };
    secWashi.appendChild(
      buildChoiceGrid(
        WASHI_STYLE_KEYS,
        design.washiStyle,
        copy.washiStyles,
        (key) => {
          onDesignChange(
            { washiStyle: key },
            { covers: true, stickers: false, spreads: ['identity', 'oshi', 'tracks', 'manifesto'] },
          );
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 2, dataAttr: 'washiStyle', dotResolver: (k) => washiColors[k] },
      ),
    );
    body.appendChild(secWashi);

    // 7. Stamp Ink Style
    const secInk = el('section', 'p3d-field-group');
    secInk.appendChild(el('label', 'p3d-field-label', f.stampInk));
    const inkColors = {
      vivid: 'conic-gradient(#e85d75, #4858f0, #16a34a, #d97706, #e85d75)',
      vermilion: '#c4323a',
      indigo: '#273c7d',
      oshi: model.identity.accentColor || '#e85d75',
    };
    secInk.appendChild(
      buildChoiceGrid(
        STAMP_INK_KEYS,
        design.stampInk,
        copy.stampInks,
        (key) => {
          onFocusPage?.(1);
          onDesignChange({ stampInk: key }, { covers: false, stickers: false, spreads: ['identity'] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        },
        { cols: 2, dataAttr: 'stampInk', dotResolver: (k) => inkColors[k] },
      ),
    );
    body.appendChild(secInk);

    // 8. Overhanging HELLO Sticker Name + Peeking Toggle
    const secHello = el('section', 'p3d-field-group');
    secHello.appendChild(el('label', 'p3d-field-label', f.helloName));
    const helloInput = document.createElement('input');
    helloInput.type = 'text';
    helloInput.className = 'p3d-input';
    helloInput.maxLength = 24;
    helloInput.placeholder = f.helloNamePlaceholder || '';
    helloInput.value = design.helloName || '';
    const commitHello = debounce((val) => {
      onFocusPage?.(1);
      onDesignChange({ helloName: val }, { covers: true, stickers: true, spreads: [] });
      setStatus(f.savedLocal, 'ok');
    }, 150);
    helloInput.addEventListener('input', () => commitHello(helloInput.value));
    secHello.appendChild(helloInput);
    body.appendChild(secHello);

    const secToggle = el('section', 'p3d-field-group');
    const toggleRow = el('label', 'p3d-toggle-row');
    const toggleCb = document.createElement('input');
    toggleCb.type = 'checkbox';
    toggleCb.className = 'p3d-checkbox';
    toggleCb.checked = design.showPeekingStickers !== false;
    toggleCb.addEventListener('change', () => {
      onFocusPage?.(0);
      onDesignChange({ showPeekingStickers: toggleCb.checked }, { covers: false, stickers: false, spreads: [] });
      setStatus(f.savedLocal, 'ok');
    });
    toggleRow.append(toggleCb, el('span', 'p3d-toggle-text', f.showPeeking));
    secToggle.appendChild(toggleRow);
    body.appendChild(secToggle);
  }

  // ---------- Tab 3: Identity & 12-Stamp Sheet ----------
  function renderIdentityTab(st) {
    const { card, design, model, isSignedIn } = st;

    // 1. Portrait Sync (Account Avatar Auto-Sync + Local Photo Override)
    const secAvatar = el('section', 'p3d-field-group');
    const avHead = el('div', 'p3d-field-head-row');
    avHead.appendChild(el('label', 'p3d-field-label', f.avatarLabel));
    if (model.identity.avatarSource === 'account') {
      const syncPill = el('span', 'p3d-share-badge p3d-share-badge--ok ui-terminal', f.avatarSyncedBadge || '已同步账号头像');
      avHead.appendChild(syncPill);
    } else if (model.identity.avatarSource === 'local' && isSignedIn) {
      avHead.appendChild(el('span', 'p3d-share-badge ui-terminal', f.avatarLocalOverrideBadge || '本地覆盖中'));
    }
    secAvatar.appendChild(avHead);

    const avatarRow = el('div', 'p3d-avatar-row');
    const thumb = el('div', 'p3d-avatar-thumb');
    if (model.identity.avatarUrl) {
      const img = document.createElement('img');
      img.src = model.identity.avatarUrl;
      img.alt = '';
      thumb.appendChild(img);
    } else {
      thumb.appendChild(createIcon('user-round', { width: 22, height: 22 }));
    }
    avatarRow.appendChild(thumb);

    const avatarBtns = el('div', 'p3d-avatar-actions');
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp';
    fileInput.hidden = true;
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const dataUrl = await compressAvatarFile(file);
        onFocusPage?.(1);
        await onDesignChange(
          { customAvatarDataUrl: dataUrl },
          { covers: false, stickers: false, spreads: ['identity'], reloadImages: true },
        );
        setStatus(f.savedLocal, 'ok');
        renderBody();
      } catch {
        setStatus(f.importFail, 'error');
      }
    });

    if (isSignedIn) {
      if (design.customAvatarDataUrl && model.identity.accountAvatarUrl) {
        const useAccBtn = el('button', 'p3d-drawer-mini-btn p3d-drawer-mini-btn--accent', f.avatarUseAccount || '恢复账号头像');
        useAccBtn.type = 'button';
        useAccBtn.addEventListener('click', async () => {
          onFocusPage?.(1);
          await onDesignChange(
            { customAvatarDataUrl: '' },
            { covers: false, stickers: false, spreads: ['identity'], reloadImages: true },
          );
          setStatus(f.savedLocal, 'ok');
          renderBody();
        });
        avatarBtns.appendChild(useAccBtn);
      }

      const uploadBtn = el(
        'button',
        'p3d-drawer-mini-btn',
        model.identity.accountAvatarUrl ? f.avatarUploadOverride || f.avatarUpload : f.avatarUpload,
      );
      uploadBtn.type = 'button';
      uploadBtn.addEventListener('click', () => fileInput.click());
      avatarBtns.appendChild(uploadBtn);

      if (design.customAvatarDataUrl && !model.identity.accountAvatarUrl) {
        const clearBtn = el('button', 'p3d-drawer-mini-btn', f.avatarClear);
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', () => {
          onFocusPage?.(1);
          onDesignChange({ customAvatarDataUrl: '' }, { covers: false, stickers: false, spreads: ['identity'] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        });
        avatarBtns.appendChild(clearBtn);
      }

      const manageLink = el('a', 'p3d-drawer-mini-btn p3d-drawer-mini-link');
      manageLink.href = `/${locale}/account/`;
      manageLink.target = '_blank';
      manageLink.rel = 'noopener noreferrer';
      manageLink.append(
        el('span', '', f.avatarManageAccount || '更换账号头像'),
        createIcon('arrow-up-right', { width: 12, height: 12 }),
      );
      avatarBtns.appendChild(manageLink);
    } else {
      const signInSyncBtn = el('button', 'p3d-drawer-mini-btn p3d-drawer-mini-btn--accent');
      signInSyncBtn.type = 'button';
      signInSyncBtn.dataset.p3dAvatarSignin = '1';
      signInSyncBtn.append(
        createIcon('user-round', { width: 12, height: 12 }),
        el('span', '', f.avatarSignInSync || '登录同步账号头像'),
      );
      signInSyncBtn.addEventListener('click', () => onTriggerSignIn?.());
      avatarBtns.appendChild(signInSyncBtn);

      const uploadBtn = el('button', 'p3d-drawer-mini-btn', f.avatarUpload);
      uploadBtn.type = 'button';
      uploadBtn.addEventListener('click', () => fileInput.click());
      avatarBtns.appendChild(uploadBtn);

      if (design.customAvatarDataUrl) {
        const clearBtn = el('button', 'p3d-drawer-mini-btn', f.avatarClear);
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', () => {
          onFocusPage?.(1);
          onDesignChange({ customAvatarDataUrl: '' }, { covers: false, stickers: false, spreads: ['identity'] });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        });
        avatarBtns.appendChild(clearBtn);
      }
    }
    avatarBtns.appendChild(fileInput);
    avatarRow.appendChild(avatarBtns);

    const avHintText = isSignedIn
      ? model.identity.accountAvatarUrl && !design.customAvatarDataUrl
        ? f.avatarAccountHint
        : !model.identity.accountAvatarUrl
          ? f.avatarNoAccountPhotoHint
          : f.avatarHint
      : f.avatarHint;
    secAvatar.append(avatarRow, el('p', 'p3d-field-hint', avHintText));
    body.appendChild(secAvatar);

    // Portrait Style
    const secPortrait = el('section', 'p3d-field-group');
    secPortrait.appendChild(el('label', 'p3d-field-label', f.portraitStyle));
    const portraitSeg = el('div', 'p3d-seg-group');
    for (const key of PORTRAIT_STYLE_KEYS) {
      const btn = el('button', 'p3d-seg-btn', copy.portraitStyles?.[key] || key);
      btn.type = 'button';
      btn.dataset.portraitStyle = key;
      btn.classList.toggle('is-selected', design.portraitStyle === key);
      btn.setAttribute('aria-pressed', String(design.portraitStyle === key));
      btn.addEventListener('click', () => {
        onFocusPage?.(1);
        onDesignChange({ portraitStyle: key }, { covers: false, stickers: false, spreads: ['identity'] });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      portraitSeg.appendChild(btn);
    }
    secPortrait.appendChild(portraitSeg);
    body.appendChild(secPortrait);

    // 2. Observer Nickname
    const secNick = el('section', 'p3d-field-group');
    secNick.appendChild(el('label', 'p3d-field-label', f.nickname));
    const nickInput = document.createElement('input');
    nickInput.type = 'text';
    nickInput.className = 'p3d-input';
    nickInput.dataset.field = 'nickname';
    nickInput.maxLength = PASSPORT_LIMITS.nickname;
    nickInput.placeholder = f.nicknamePlaceholder || '';
    nickInput.value = card.nickname || '';
    const commitNick = debounce((val) => {
      onFocusPage?.(1);
      onCardChange({ nickname: val }, { covers: true, stickers: true, spreads: ['identity'] });
      setStatus(f.savedLocal, 'ok');
    }, 140);
    nickInput.addEventListener('input', () => commitNick(nickInput.value));
    secNick.appendChild(nickInput);
    body.appendChild(secNick);

    // 3. UID + Since Month (strictly level 2-column alignment + unified hint below)
    const secMetaGroup = el('section', 'p3d-field-group');
    const rowMeta = el('div', 'p3d-field-row');
    const colUid = el('div', 'p3d-field-group');
    colUid.appendChild(el('label', 'p3d-field-label p3d-field-label--single', f.customUid));
    const uidInput = document.createElement('input');
    uidInput.type = 'text';
    uidInput.className = 'p3d-input p3d-input--mono';
    uidInput.maxLength = 12;
    uidInput.placeholder = f.customUidPlaceholder || '191018';
    uidInput.value = isSignedIn ? model.identity.observerUid : design.customUid || model.identity.observerUid;
    uidInput.disabled = Boolean(isSignedIn);
    const commitUid = debounce((val) => {
      onDesignChange(
        { customUid: val.replace(/[^A-Za-z0-9-]/g, '') },
        { covers: true, stickers: false, spreads: ['identity', 'manifesto'] },
      );
      setStatus(f.savedLocal, 'ok');
    }, 160);
    uidInput.addEventListener('input', () => commitUid(uidInput.value));
    colUid.appendChild(uidInput);

    const colSince = el('div', 'p3d-field-group');
    colSince.appendChild(el('label', 'p3d-field-label p3d-field-label--single', f.sinceDate));
    const sinceInput = document.createElement('input');
    sinceInput.type = 'month';
    sinceInput.className = 'p3d-input p3d-input--mono';
    sinceInput.min = '2018-01';
    sinceInput.max = `${new Date().getFullYear()}-12`;
    sinceInput.value = (card.sinceDate || '').slice(0, 7);
    sinceInput.addEventListener('change', () => {
      onCardChange(
        { sinceDate: sinceInput.value || '' },
        { covers: true, stickers: false, spreads: ['identity', 'manifesto'] },
      );
      setStatus(f.savedLocal, 'ok');
    });
    colSince.appendChild(sinceInput);
    rowMeta.append(colUid, colSince);
    secMetaGroup.append(rowMeta, el('p', 'p3d-field-hint', f.customUidHint || ''));
    body.appendChild(secMetaGroup);

    // 4. Region + Faction
    const rowPlace = el('div', 'p3d-field-row');
    const colRegion = el('section', 'p3d-field-group');
    colRegion.appendChild(el('label', 'p3d-field-label', f.region));
    const regionInput = document.createElement('input');
    regionInput.type = 'text';
    regionInput.className = 'p3d-input';
    regionInput.maxLength = PASSPORT_LIMITS.region;
    regionInput.placeholder = f.regionPlaceholder || '';
    regionInput.value = card.region || '';
    const commitRegion = debounce((val) => {
      onFocusPage?.(1);
      onCardChange({ region: val }, { covers: false, stickers: false, spreads: ['identity'] });
      setStatus(f.savedLocal, 'ok');
    }, 140);
    regionInput.addEventListener('input', () => commitRegion(regionInput.value));
    colRegion.appendChild(regionInput);

    const colFaction = el('section', 'p3d-field-group');
    colFaction.appendChild(el('label', 'p3d-field-label', f.faction));
    const factionInput = document.createElement('input');
    factionInput.type = 'text';
    factionInput.className = 'p3d-input';
    factionInput.maxLength = PASSPORT_LIMITS.faction;
    factionInput.placeholder = f.factionPlaceholder || '';
    factionInput.value = card.faction || '';
    const commitFaction = debounce((val) => {
      onFocusPage?.(1);
      onCardChange({ faction: val }, { covers: false, stickers: false, spreads: ['identity'] });
      setStatus(f.savedLocal, 'ok');
    }, 140);
    factionInput.addEventListener('input', () => commitFaction(factionInput.value));
    colFaction.appendChild(factionInput);
    rowPlace.append(colRegion, colFaction);
    body.appendChild(rowPlace);

    // 5. 12 Custom Kamitsubaki Stamps Grid
    const secStamps = el('section', 'p3d-field-group');
    const stampHead = el('div', 'p3d-field-head-row');
    stampHead.appendChild(el('label', 'p3d-field-label', f.stampsHeading));
    stampHead.appendChild(
      el('span', 'p3d-field-counter ui-terminal', fmt(f.stampsCount, { n: design.selectedStamps.length })),
    );
    secStamps.appendChild(stampHead);

    const stampGrid = el('div', 'p3d-stamp-grid');
    const activeSet = new Set(design.selectedStamps || []);
    for (const key of STAMP_KEYS) {
      const meta = copy.stamps?.[key] || { label: key, sub: key.toUpperCase(), color: '#4858f0' };
      const isActive = activeSet.has(key);
      const btn = el('button', 'p3d-stamp-btn');
      btn.type = 'button';
      btn.dataset.stampKey = key;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
      btn.style.setProperty('--stamp-accent', meta.color);

      const dot = el('span', 'p3d-stamp-dot');
      dot.style.background = meta.color;
      const textWrap = el('span', 'p3d-stamp-text');
      textWrap.append(el('strong', '', meta.label), el('small', '', meta.sub));
      btn.append(dot, textWrap);

      btn.addEventListener('click', () => {
        const next = new Set(getState().design.selectedStamps || []);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        onFocusPage?.(1);
        onDesignChange(
          { selectedStamps: STAMP_KEYS.filter((k) => next.has(k)) },
          { covers: false, stickers: false, spreads: ['identity', 'manifesto'] },
        );
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      stampGrid.appendChild(btn);
    }
    secStamps.appendChild(stampGrid);
    body.appendChild(secStamps);

    // 6. Cyber Event Stamp Redemption Desk (Spread 06 — clean production slot wired to onRedeemEventStamp hook)
    const secCyber = el('section', 'p3d-field-group p3d-cyber-box');
    const cyberHead = el('div', 'p3d-field-head-row');
    cyberHead.appendChild(el('label', 'p3d-field-label', '赛博活动集章（06 集章页）'));
    const curEventStamps = design.eventStamps || [];
    cyberHead.appendChild(el('span', 'p3d-field-counter ui-terminal', `已收集 ${curEventStamps.length} 枚`));
    secCyber.appendChild(cyberHead);
    secCyber.appendChild(
      el(
        'p',
        'p3d-field-hint',
        '线下椿O、演出或站内企划发放的活动印章可通过核销口令或现场扫码直接盖入护照。',
      ),
    );

    const codeRow = el('div', 'p3d-inline-add-row');
    const codeInput = document.createElement('input');
    codeInput.type = 'text';
    codeInput.className = 'p3d-input';
    codeInput.placeholder = '输入活动核销口令…';
    const redeemBtn = el('button', 'p3d-drawer-mini-btn p3d-drawer-mini-btn--accent', '兑换盖章');
    redeemBtn.type = 'button';
    const applyRedeem = async () => {
      const rawCode = codeInput.value.trim();
      if (!rawCode || redeemBtn.disabled) return;
      redeemBtn.disabled = true;
      try {
        const res = onRedeemEventStamp
          ? await onRedeemEventStamp(rawCode)
          : (() => {
              const def = lookupCyberEventStampByCode(rawCode);
              if (!def) return { ok: false, reason: 'invalid' };
              const existing = getState().design.eventStamps || [];
              if (existing.some((s) => s.id === def.id)) {
                return { ok: true, alreadyOwned: true, stamp: def };
              }
              const next = [
                ...existing,
                {
                  id: def.id,
                  title: def.title,
                  sub: def.sub,
                  location: def.location,
                  shape: def.shape,
                  color: def.color,
                  date: new Date().toISOString().slice(0, 10),
                  serial: `NO.${String(existing.length + 1).padStart(4, '0')}`,
                  isCustom: false,
                },
              ];
              onDesignChange({ eventStamps: next }, { covers: false, stickers: false, spreads: ['stamps'] });
              return { ok: true, alreadyOwned: false, stamp: def };
            })();

        if (!res?.ok) {
          setStatus(res?.message || '活动核销码无效或活动未开启', 'error');
          return;
        }
        codeInput.value = '';
        onFocusPage?.(6);
        setStatus(
          res.alreadyOwned
            ? `已拥有「${res.stamp?.title || '该活动章'}」，已为你翻至 06 集章页`
            : `已盖下【${res.stamp?.title || '活动印章'}】`,
          'ok',
        );
        renderBody();
      } finally {
        redeemBtn.disabled = false;
      }
    };
    redeemBtn.addEventListener('click', () => void applyRedeem());
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void applyRedeem();
      }
    });
    codeRow.append(codeInput, redeemBtn);
    secCyber.appendChild(codeRow);

    if (curEventStamps.length) {
      const ownedStrip = el('div', 'p3d-placed-strip');
      for (const stItem of curEventStamps) {
        const pill = el('button', 'p3d-placed-pill', stItem.title);
        pill.type = 'button';
        pill.title = `${stItem.title} · ${stItem.date || ''}`;
        pill.addEventListener('click', () => onFocusPage?.(6));
        ownedStrip.appendChild(pill);
      }
      secCyber.appendChild(ownedStrip);
    }

    body.appendChild(secCyber);
  }

  // ---------- Tab 4: Oshi, Songs, Releases, Lives & Origin Manifesto ----------
  function renderArchiveTab(st) {
    const { card, design } = st;
    const artistMap = new Map((catalog.artists || []).map((a) => [a.id, a]));

    // 1. Oshi Picker with Native Drag-and-Drop Reordering!
    const secOshi = el('section', 'p3d-field-group');
    secOshi.appendChild(el('label', 'p3d-field-label', f.oshiHeading));

    const oshiList = el('div', 'p3d-chip-list');
    let dragOshiIdx = -1;
    (card.oshiIds || []).forEach((id, idx) => {
      const meta = artistMap.get(id);
      const row = el('div', 'p3d-selected-item p3d-selected-item--draggable');
      row.draggable = true;
      row.dataset.oshiIdx = String(idx);
      row.dataset.oshiId = id;

      row.addEventListener('dragstart', (e) => {
        dragOshiIdx = idx;
        row.classList.add('is-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
        }
      });
      row.addEventListener('dragover', (e) => {
        if (dragOshiIdx < 0 || dragOshiIdx === idx) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const rect = row.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height * 0.5;
        row.classList.toggle('is-drop-before', before);
        row.classList.toggle('is-drop-after', !before);
      });
      row.addEventListener('dragleave', () => {
        row.classList.remove('is-drop-before', 'is-drop-after');
      });
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const wasBefore = row.classList.contains('is-drop-before');
        row.classList.remove('is-drop-before', 'is-drop-after');
        if (dragOshiIdx < 0 || dragOshiIdx === idx) return;
        const curList = [...(getState().card.oshiIds || [])];
        const [moved] = curList.splice(dragOshiIdx, 1);
        let insertAt = idx > dragOshiIdx ? idx - 1 : idx;
        if (!wasBefore) insertAt += 1;
        curList.splice(insertAt, 0, moved);
        dragOshiIdx = -1;
        onFocusPage?.(2);
        onCardChange({ oshiIds: curList }, { covers: true, stickers: true, spreads: 'all', reloadImages: true });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      row.addEventListener('dragend', () => {
        dragOshiIdx = -1;
        oshiList.querySelectorAll('.p3d-selected-item').forEach((n) => {
          n.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
        });
      });

      const left = el('div', 'p3d-selected-item-main');
      const grip = el('span', 'p3d-drag-handle');
      grip.setAttribute('aria-hidden', 'true');
      grip.appendChild(createIcon('grip-vertical', { width: 13, height: 13 }));
      const dot = el('span', 'p3d-artist-dot');
      dot.style.background = meta?.accentColor || '#e85d75';
      left.append(grip, dot, el('span', 'p3d-selected-name', meta?.name || id));
      if (idx === 0) left.appendChild(el('span', 'p3d-primary-badge', '★'));

      const acts = el('div', 'p3d-selected-acts');
      if (idx > 0) {
        const upBtn = el('button', 'p3d-tiny-btn', f.makePrimary);
        upBtn.type = 'button';
        upBtn.addEventListener('click', () => {
          const next = [id, ...card.oshiIds.filter((x) => x !== id)];
          onFocusPage?.(2);
          onCardChange({ oshiIds: next }, { covers: true, stickers: true, spreads: 'all', reloadImages: true });
          setStatus(f.savedLocal, 'ok');
          renderBody();
        });
        acts.appendChild(upBtn);
      }
      const delBtn = el('button', 'p3d-tiny-btn p3d-tiny-btn--icon');
      delBtn.type = 'button';
      delBtn.setAttribute('aria-label', f.remove);
      delBtn.appendChild(createIcon('x', { width: 13, height: 13 }));
      delBtn.addEventListener('click', () => {
        const next = card.oshiIds.filter((x) => x !== id);
        onFocusPage?.(2);
        onCardChange({ oshiIds: next }, { covers: true, stickers: true, spreads: 'all', reloadImages: true });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      acts.appendChild(delBtn);
      row.append(left, acts);
      oshiList.appendChild(row);
    });
    secOshi.appendChild(oshiList);

    const oshiSelect = document.createElement('select');
    oshiSelect.className = 'p3d-select';
    oshiSelect.disabled = (card.oshiIds || []).length >= PASSPORT_MAX_OSHI;
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = f.oshiChoose || '添加主推…';
    oshiSelect.appendChild(defOpt);
    const pickedOshi = new Set(card.oshiIds || []);
    for (const artist of catalog.artists || []) {
      if (pickedOshi.has(artist.id)) continue;
      const opt = document.createElement('option');
      opt.value = artist.id;
      opt.textContent = artist.romanized && artist.romanized !== artist.name
        ? `${artist.name} (${artist.romanized})`
        : artist.name;
      oshiSelect.appendChild(opt);
    }
    oshiSelect.addEventListener('change', () => {
      const id = oshiSelect.value;
      if (!id) return;
      const next = [...(card.oshiIds || []), id].slice(0, PASSPORT_MAX_OSHI);
      onFocusPage?.(2);
      onCardChange({ oshiIds: next }, { covers: true, stickers: true, spreads: 'all', reloadImages: true });
      setStatus(f.savedLocal, 'ok');
      renderBody();
    });
    secOshi.append(oshiSelect, el('p', 'p3d-field-hint', f.oshiHint));
    body.appendChild(secOshi);

    // 2. Polaroid Handwritten Note
    const secCap = el('section', 'p3d-field-group');
    secCap.appendChild(el('label', 'p3d-field-label', f.polaroidNote));
    const capInput = document.createElement('input');
    capInput.type = 'text';
    capInput.className = 'p3d-input';
    capInput.maxLength = 36;
    capInput.placeholder = f.polaroidNotePlaceholder || '';
    capInput.value = design.polaroidCaption || '';
    const commitCap = debounce((val) => {
      onFocusPage?.(2);
      onDesignChange({ polaroidCaption: val }, { covers: false, stickers: false, spreads: ['oshi'] });
      setStatus(f.savedLocal, 'ok');
    }, 150);
    capInput.addEventListener('input', () => commitCap(capInput.value));
    secCap.appendChild(capInput);
    body.appendChild(secCap);

    // 3. Signature Tracks (Dedicated Spread 03 + Drag-and-Drop Reorder!)
    const secSongs = el('section', 'p3d-field-group');
    secSongs.appendChild(el('label', 'p3d-field-label', f.songsHeading));
    const songList = el('div', 'p3d-chip-list');
    let dragSongIdx = -1;
    (card.signatureSongs || []).forEach((song, idx) => {
      const row = el('div', 'p3d-selected-item p3d-selected-item--draggable');
      row.draggable = true;
      row.addEventListener('dragstart', (e) => {
        dragSongIdx = idx;
        row.classList.add('is-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(idx));
        }
      });
      row.addEventListener('dragover', (e) => {
        if (dragSongIdx < 0 || dragSongIdx === idx) return;
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height * 0.5;
        row.classList.toggle('is-drop-before', before);
        row.classList.toggle('is-drop-after', !before);
      });
      row.addEventListener('dragleave', () => row.classList.remove('is-drop-before', 'is-drop-after'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const wasBefore = row.classList.contains('is-drop-before');
        row.classList.remove('is-drop-before', 'is-drop-after');
        if (dragSongIdx < 0 || dragSongIdx === idx) return;
        const curSongs = [...(getState().card.signatureSongs || [])];
        const [moved] = curSongs.splice(dragSongIdx, 1);
        let insertAt = idx > dragSongIdx ? idx - 1 : idx;
        if (!wasBefore) insertAt += 1;
        curSongs.splice(insertAt, 0, moved);
        dragSongIdx = -1;
        onFocusPage?.(3);
        onCardChange({ signatureSongs: curSongs }, { covers: false, stickers: false, spreads: ['tracks'], reloadImages: true });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      row.addEventListener('dragend', () => {
        dragSongIdx = -1;
        songList.querySelectorAll('.p3d-selected-item').forEach((n) => {
          n.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
        });
      });

      const left = el('div', 'p3d-selected-item-main');
      const grip = el('span', 'p3d-drag-handle');
      grip.setAttribute('aria-hidden', 'true');
      grip.appendChild(createIcon('grip-vertical', { width: 13, height: 13 }));
      left.append(grip, createIcon('music', { width: 13, height: 13 }));
      left.appendChild(el('span', 'p3d-selected-name', song.artist ? `${song.title} · ${song.artist}` : song.title));
      const delBtn = el('button', 'p3d-tiny-btn p3d-tiny-btn--icon');
      delBtn.type = 'button';
      delBtn.setAttribute('aria-label', f.remove);
      delBtn.appendChild(createIcon('x', { width: 13, height: 13 }));
      delBtn.addEventListener('click', () => {
        const next = card.signatureSongs.filter((_, i) => i !== idx);
        onFocusPage?.(3);
        onCardChange({ signatureSongs: next }, { covers: false, stickers: false, spreads: ['tracks'], reloadImages: true });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      });
      row.append(left, delBtn);
      songList.appendChild(row);
    });
    secSongs.appendChild(songList);

    if ((card.signatureSongs || []).length < PASSPORT_MAX_SONGS) {
      const addRow = el('div', 'p3d-inline-add-row');
      const songInput = document.createElement('input');
      songInput.type = 'text';
      songInput.className = 'p3d-input';
      songInput.placeholder = f.songSearchPlaceholder || '';
      songInput.value = songQuery;

      const addBtn = el('button', 'p3d-drawer-mini-btn', f.addCustomSong);
      addBtn.type = 'button';
      const suggestBox = el('div', 'p3d-suggest-list');

      const addSongEntry = (entry) => {
        const existing = getState().card.signatureSongs || [];
        if (existing.length >= PASSPORT_MAX_SONGS) return;
        const dup = existing.some((s) => (entry.songId && s.songId === entry.songId) || s.title === entry.title);
        if (dup) return;
        songQuery = '';
        onFocusPage?.(3);
        onCardChange({ signatureSongs: [...existing, entry] }, { covers: false, stickers: false, spreads: ['tracks'], reloadImages: true });
        setStatus(f.savedLocal, 'ok');
        renderBody();
      };

      const renderSuggestions = () => {
        suggestBox.innerHTML = '';
        const q = songQuery.trim().toLowerCase();
        if (!q) {
          suggestBox.hidden = true;
          return;
        }
        const matches = (catalog.songs || [])
          .filter((s) => s.title.toLowerCase().includes(q) || (s.romanized && s.romanized.toLowerCase().includes(q)))
          .slice(0, 6);
        if (!matches.length) {
          suggestBox.hidden = true;
          return;
        }
        suggestBox.hidden = false;
        for (const s of matches) {
          const artistName = s.artistIds?.[0] ? artistMap.get(s.artistIds[0])?.name || '' : '';
          const item = el('button', 'p3d-suggest-item');
          item.type = 'button';
          item.append(el('strong', '', s.title), el('span', '', artistName || s.releaseDate || ''));
          item.addEventListener('click', () => addSongEntry({ songId: s.id, title: s.title, artist: artistName }));
          suggestBox.appendChild(item);
        }
      };

      songInput.addEventListener('input', () => {
        songQuery = songInput.value;
        renderSuggestions();
      });
      songInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && songInput.value.trim()) {
          e.preventDefault();
          addSongEntry({ songId: null, title: songInput.value.trim().slice(0, 120), artist: '' });
        }
      });
      addBtn.addEventListener('click', () => {
        if (!songInput.value.trim()) return;
        addSongEntry({ songId: null, title: songInput.value.trim().slice(0, 120), artist: '' });
      });

      addRow.append(songInput, addBtn);
      secSongs.append(addRow, suggestBox);
      renderSuggestions();
    }
    body.appendChild(secSongs);

    // 4. Releases Check-ins
    const secRel = el('section', 'p3d-field-group');
    const relHead = el('div', 'p3d-field-head-row');
    relHead.appendChild(el('label', 'p3d-field-label', f.releasesHeading));
    const checkedSet = new Set(card.checkedReleases || []);
    const relCounter = el(
      'span',
      'p3d-field-counter ui-terminal',
      fmt(f.releaseStats, { checked: checkedSet.size, total: (catalog.releases || []).length }),
    );
    relHead.appendChild(relCounter);
    secRel.appendChild(relHead);

    const relTools = el('div', 'p3d-filter-row');
    const relSearch = document.createElement('input');
    relSearch.type = 'search';
    relSearch.className = 'p3d-input';
    relSearch.placeholder = f.releaseSearchPlaceholder || '';
    relSearch.value = releaseQuery;

    const relFilterBtn = el('button', 'p3d-drawer-mini-btn', f.releaseCheckedOnly);
    relFilterBtn.type = 'button';
    relFilterBtn.classList.toggle('is-active', releaseCheckedOnly);
    relFilterBtn.setAttribute('aria-pressed', String(releaseCheckedOnly));
    relTools.append(relSearch, relFilterBtn);
    secRel.appendChild(relTools);

    const relList = el('div', 'p3d-scroll-list');
    const paintReleaseList = () => {
      relList.innerHTML = '';
      const activeChecked = new Set(getState().card.checkedReleases || []);
      relCounter.textContent = fmt(f.releaseStats, { checked: activeChecked.size, total: (catalog.releases || []).length });
      const q = releaseQuery.trim().toLowerCase();
      const filtered = (catalog.releases || []).filter((r) => {
        if (releaseCheckedOnly && !activeChecked.has(r.id)) return false;
        if (!q) return true;
        const artistName = r.primaryArtist ? artistMap.get(r.primaryArtist)?.name || '' : '';
        return r.title.toLowerCase().includes(q) || artistName.toLowerCase().includes(q) || (r.releaseDate && r.releaseDate.includes(q));
      });
      const slice = filtered.slice(0, 60);
      for (const rel of slice) {
        const isChecked = activeChecked.has(rel.id);
        const row = el('label', 'p3d-check-row');
        row.classList.toggle('is-checked', isChecked);
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'p3d-checkbox';
        cb.checked = isChecked;
        cb.addEventListener('change', () => {
          const next = new Set(getState().card.checkedReleases || []);
          if (cb.checked) next.add(rel.id);
          else next.delete(rel.id);
          onFocusPage?.(4);
          onCardChange(
            { checkedReleases: [...next] },
            { covers: false, stickers: false, spreads: ['releases'], reloadImages: true },
          );
          setStatus(f.savedLocal, 'ok');
          row.classList.toggle('is-checked', cb.checked);
          relCounter.textContent = fmt(f.releaseStats, { checked: next.size, total: (catalog.releases || []).length });
        });
        const info = el('span', 'p3d-check-info');
        info.append(el('strong', '', rel.title), el('small', '', [rel.releaseDate, rel.releaseType].filter(Boolean).join(' · ')));
        row.append(cb, info);
        relList.appendChild(row);
      }
      if (!slice.length) relList.appendChild(el('p', 'p3d-empty-hint', '—'));
    };

    relSearch.addEventListener('input', () => {
      releaseQuery = relSearch.value;
      paintReleaseList();
    });
    relFilterBtn.addEventListener('click', () => {
      releaseCheckedOnly = !releaseCheckedOnly;
      relFilterBtn.classList.toggle('is-active', releaseCheckedOnly);
      relFilterBtn.setAttribute('aria-pressed', String(releaseCheckedOnly));
      paintReleaseList();
    });
    paintReleaseList();
    secRel.appendChild(relList);
    body.appendChild(secRel);

    // 5. Live Attendance Visas
    const secLive = el('section', 'p3d-field-group');
    const liveHead = el('div', 'p3d-field-head-row');
    liveHead.appendChild(el('label', 'p3d-field-label', f.livesHeading));
    const liveCounter = el('span', 'p3d-field-counter ui-terminal');
    liveHead.appendChild(liveCounter);
    secLive.appendChild(liveHead);

    const liveTools = el('div', 'p3d-filter-row');
    const liveSearch = document.createElement('input');
    liveSearch.type = 'search';
    liveSearch.className = 'p3d-input';
    liveSearch.placeholder = f.liveSearchPlaceholder || '';
    liveSearch.value = liveQuery;

    const liveFilterBtn = el('button', 'p3d-drawer-mini-btn', f.liveCheckedOnly);
    liveFilterBtn.type = 'button';
    liveFilterBtn.classList.toggle('is-active', liveCheckedOnly);
    liveFilterBtn.setAttribute('aria-pressed', String(liveCheckedOnly));
    liveTools.append(liveSearch, liveFilterBtn);
    secLive.appendChild(liveTools);

    const liveList = el('div', 'p3d-scroll-list p3d-scroll-list--lives');
    const paintLiveList = () => {
      liveList.innerHTML = '';
      const activeLives = getState().card.attendedLives || {};
      const customLivesList = getState().design.customLives || [];
      const vals = [...Object.values(activeLives), ...customLivesList.map((cl) => cl.mode)];
      const onsite = vals.filter((v) => v === 'onsite').length;
      liveCounter.textContent = fmt(f.liveStats, { checked: vals.length, onsite, online: vals.length - onsite });

      const q = liveQuery.trim().toLowerCase();
      const filtered = (catalog.lives || []).filter((l) => {
        if (liveCheckedOnly && !Object.hasOwn(activeLives, l.id)) return false;
        if (!q) return true;
        return l.title.toLowerCase().includes(q) || (l.date && l.date.includes(q)) || (l.venue?.name && l.venue.name.toLowerCase().includes(q));
      });

      const slice = filtered.slice(0, 60);
      for (const live of slice) {
        const curMode = activeLives[live.id] || 'none';
        const row = el('div', 'p3d-live-row');
        row.classList.toggle('is-attended', curMode !== 'none');
        const info = el('div', 'p3d-check-info');
        info.append(el('strong', '', live.title), el('small', '', [live.date, live.venue?.city || live.venue?.name].filter(Boolean).join(' · ')));

        const seg = el('div', 'p3d-live-seg');
        for (const mode of ['none', 'onsite', 'online']) {
          const label = mode === 'onsite' ? f.liveOnsite : mode === 'online' ? f.liveOnline : f.liveNone;
          const btn = el('button', 'p3d-live-mode-btn', label);
          btn.type = 'button';
          btn.classList.toggle('is-active', curMode === mode);
          btn.addEventListener('click', () => {
            const nextMap = { ...(getState().card.attendedLives || {}) };
            if (mode === 'none') delete nextMap[live.id];
            else nextMap[live.id] = mode;
            onFocusPage?.(5);
            onCardChange(
              { attendedLives: nextMap },
              { covers: false, stickers: false, spreads: ['lives'] },
            );
            setStatus(f.savedLocal, 'ok');
            paintLiveList();
          });
          seg.appendChild(btn);
        }
        row.append(info, seg);
        liveList.appendChild(row);
      }
      if (!slice.length) {
        const emptyWrap = el('div', 'p3d-live-missing-hint');
        emptyWrap.appendChild(
          el(
            'p',
            'p3d-empty-hint',
            q ? `站内暂未收录「${liveQuery.trim()}」` : '暂无匹配的演出记录',
          ),
        );
        if (q && customLiveTitleInput) {
          const fillBtn = el('button', 'p3d-drawer-mini-btn', '一键填入下方手动添加票根 ↓');
          fillBtn.type = 'button';
          fillBtn.addEventListener('click', () => {
            customLiveTitleInput.value = liveQuery.trim();
            customLiveTitleInput.focus();
          });
          emptyWrap.appendChild(fillBtn);
        }
        liveList.appendChild(emptyWrap);
      }
    };

    // Custom Unlisted Live Ticket Adder + Create Wiki Entry Link
    const customLiveCard = el('div', 'p3d-custom-live-box');
    const clHead = el('div', 'p3d-field-head-row');
    clHead.appendChild(el('span', 'p3d-custom-live-title', '未收录演出 · 手动加票根'));
    const contribLink = el('a', 'p3d-contrib-invite-link');
    contribLink.href = `/${locale}/contribute/editor/`;
    contribLink.target = '_blank';
    contribLink.rel = 'noopener noreferrer';
    contribLink.append(
      createIcon('plus', { width: 11, height: 11 }),
      el('span', '', '新建演出词条'),
      createIcon('arrow-up-right', { width: 11, height: 11 }),
    );
    clHead.appendChild(contribLink);
    customLiveCard.appendChild(clHead);

    const customLiveTitleInput = document.createElement('input');
    customLiveTitleInput.type = 'text';
    customLiveTitleInput.className = 'p3d-input';
    customLiveTitleInput.maxLength = 72;
    customLiveTitleInput.placeholder = '输入未收录的演出 / 椿O / 专场名称…';

    const clMetaRow = el('div', 'p3d-cl-meta-row');
    const clDateInput = document.createElement('input');
    clDateInput.type = 'text';
    clDateInput.className = 'p3d-input';
    clDateInput.maxLength = 16;
    clDateInput.placeholder = '日期 (如 2026-05-01)';

    const clVenueInput = document.createElement('input');
    clVenueInput.type = 'text';
    clVenueInput.className = 'p3d-input';
    clVenueInput.maxLength = 48;
    clVenueInput.placeholder = '场馆/城市';

    const clModeSelect = document.createElement('select');
    clModeSelect.className = 'p3d-select';
    for (const [mv, ml] of [
      ['onsite', f.liveOnsite || '线下'],
      ['online', f.liveOnline || '线上'],
    ]) {
      const o = document.createElement('option');
      o.value = mv;
      o.textContent = ml;
      clModeSelect.appendChild(o);
    }
    const clAddBtn = el('button', 'p3d-drawer-mini-btn p3d-drawer-mini-btn--accent', '+ 添加票根');
    clAddBtn.type = 'button';
    clAddBtn.addEventListener('click', () => {
      const title = customLiveTitleInput.value.trim();
      if (!title) return;
      const curList = getState().design.customLives || [];
      if (curList.length >= 20) {
        setStatus('自定义票根最多 20 场', 'error');
        return;
      }
      const next = [
        ...curList,
        {
          id: `clive_${Date.now().toString(36)}`,
          title,
          date: clDateInput.value.trim() || new Date().toISOString().slice(0, 10),
          venue: clVenueInput.value.trim() || (clModeSelect.value === 'online' ? 'STREAM' : 'ONSITE'),
          mode: clModeSelect.value === 'online' ? 'online' : 'onsite',
        },
      ];
      customLiveTitleInput.value = '';
      clDateInput.value = '';
      clVenueInput.value = '';
      onFocusPage?.(5);
      onDesignChange({ customLives: next }, { covers: false, stickers: false, spreads: ['lives'] });
      setStatus(`已将「${title}」印入 05 演出票根页！`, 'ok');
      renderBody();
    });
    clMetaRow.append(clDateInput, clVenueInput, clModeSelect, clAddBtn);
    customLiveCard.append(customLiveTitleInput, clMetaRow);

    const existingCustomLives = design.customLives || [];
    if (existingCustomLives.length) {
      const clStrip = el('div', 'p3d-placed-strip');
      for (const cl of existingCustomLives) {
        const chip = el('button', 'p3d-placed-pill', `${cl.mode === 'onsite' ? '★' : '◈'} ${cl.title} ×`);
        chip.type = 'button';
        chip.addEventListener('click', () => {
          const next = (getState().design.customLives || []).filter((x) => x.id !== cl.id);
          onFocusPage?.(5);
          onDesignChange({ customLives: next }, { covers: false, stickers: false, spreads: ['lives'] });
          renderBody();
        });
        clStrip.appendChild(chip);
      }
      customLiveCard.appendChild(clStrip);
    }

    liveSearch.addEventListener('input', () => {
      liveQuery = liveSearch.value;
      paintLiveList();
    });
    liveFilterBtn.addEventListener('click', () => {
      liveCheckedOnly = !liveCheckedOnly;
      liveFilterBtn.classList.toggle('is-active', liveCheckedOnly);
      liveFilterBtn.setAttribute('aria-pressed', String(liveCheckedOnly));
      paintLiveList();
    });
    paintLiveList();
    secLive.append(liveList, customLiveCard);
    body.appendChild(secLive);

    // 6. Discovery Source + Favorite Project + Origin Story
    const rowExtras = el('div', 'p3d-field-row');
    const colDisc = el('section', 'p3d-field-group');
    colDisc.appendChild(el('label', 'p3d-field-label', f.discoverySource));
    const discSelect = document.createElement('select');
    discSelect.className = 'p3d-select';
    const dEmpty = document.createElement('option');
    dEmpty.value = '';
    dEmpty.textContent = f.discoveryChoose || '—';
    discSelect.appendChild(dEmpty);
    for (const [k, label] of Object.entries(copy.discoverySources || {})) {
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = label;
      if (design.discoverySource === k) opt.selected = true;
      discSelect.appendChild(opt);
    }
    discSelect.addEventListener('change', () => {
      onFocusPage?.(7);
      onDesignChange({ discoverySource: discSelect.value }, { covers: false, stickers: false, spreads: ['manifesto'] });
      setStatus(f.savedLocal, 'ok');
    });
    colDisc.appendChild(discSelect);

    const colProj = el('section', 'p3d-field-group');
    colProj.appendChild(el('label', 'p3d-field-label', f.favoriteProject));
    const projInput = document.createElement('input');
    projInput.type = 'text';
    projInput.className = 'p3d-input';
    projInput.maxLength = PASSPORT_LIMITS.favoriteProject;
    projInput.placeholder = f.favoriteProjectChoose || '';
    projInput.value = card.favoriteProject || '';
    const dlId = 'p3d-projects-datalist';
    projInput.setAttribute('list', dlId);
    const dl = document.createElement('datalist');
    dl.id = dlId;
    for (const p of catalog.projects || []) {
      const opt = document.createElement('option');
      opt.value = p.title;
      dl.appendChild(opt);
    }
    const commitProj = debounce((val) => {
      onFocusPage?.(7);
      onCardChange({ favoriteProject: val }, { covers: false, stickers: false, spreads: ['identity', 'manifesto'] });
      setStatus(f.savedLocal, 'ok');
    }, 160);
    projInput.addEventListener('input', () => commitProj(projInput.value));
    colProj.append(projInput, dl);
    rowExtras.append(colDisc, colProj);
    body.appendChild(rowExtras);

    const secStory = el('section', 'p3d-field-group');
    secStory.appendChild(el('label', 'p3d-field-label', f.originStory));
    const storyInput = document.createElement('textarea');
    storyInput.className = 'p3d-textarea';
    storyInput.rows = 3;
    storyInput.maxLength = PASSPORT_LIMITS.note;
    storyInput.placeholder = f.originStoryPlaceholder || '';
    storyInput.value = card.note || card.originStory || '';
    const commitStory = debounce((val) => {
      onFocusPage?.(7);
      onCardChange(
        { originStory: val.slice(0, PASSPORT_LIMITS.originStory), note: val.slice(0, PASSPORT_LIMITS.note) },
        { covers: false, stickers: false, spreads: ['manifesto'] },
      );
      setStatus(f.savedLocal, 'ok');
    }, 160);
    storyInput.addEventListener('input', () => commitStory(storyInput.value));
    secStory.appendChild(storyInput);
    body.appendChild(secStory);
  }

  function renderBody() {
    const st = getState();
    syncFooterVisibility();
    body.innerHTML = '';
    if (activeTab === 'craft') renderCraftTab(st);
    else if (activeTab === 'decor') renderDecorTab(st);
    else if (activeTab === 'identity') renderIdentityTab(st);
    else renderArchiveTab(st);
  }

  syncTabButtons();
  renderBody();

  return {
    refresh() {
      syncTabButtons();
      renderBody();
    },
    setActiveTab(tabId) {
      if (tabButtons.has(tabId)) {
        activeTab = tabId;
        syncTabButtons();
        renderBody();
      }
    },
    setStatus,
    destroy() {
      clearTimeout(resetTimer);
      clearTimeout(statusFadeTimer);
      host.innerHTML = '';
    },
  };
}
