/**
 * Obsidian Mirror 3D Record Shelf (纯黑曜石镜面 3D 唱片陈列展台)
 *
 * Pure, focused 3D album showcase:
 * - Obsidian studio stage with subtle reflective floor & mirrored album reflections
 * - Coverflow 3D hardcover sleeves with spine, back cover specs & sliding spinning vinyl
 * - Unobstructed in-place 360° inspect expansion (smoothly expands stage height to 500px
 *   with generous framing and zero clipping or modal friction)
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { iconMarkup } from '../lib/icons.mjs';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
};

const lerp = (a, b, t) => a + (b - a) * t;

function sampleDominantHex(img, fallback = '#e85d75') {
  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.drawImage(img, 0, 0, 24, 24);
    const { data } = ctx.getImageData(0, 0, 24, 24);
    let r = 0;
    let g = 0;
    let b = 0;
    let weightSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const rr = data[i];
      const gg = data[i + 1];
      const bb = data[i + 2];
      const max = Math.max(rr, gg, bb);
      const min = Math.min(rr, gg, bb);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (max + min) / 510;
      if (lum < 0.08 || lum > 0.94) continue;
      const w = 0.25 + sat * 2.4;
      r += rr * w;
      g += gg * w;
      b += bb * w;
      weightSum += w;
    }
    if (!weightSum) return fallback;
    const toHex = (v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(r / weightSum)}${toHex(g / weightSum)}${toHex(b / weightSum)}`;
  } catch {
    return fallback;
  }
}

function createBackCoverTexture(release, artistName, accentHex) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(c);

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#14151b');
  grad.addColorStop(1, '#090a0d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const glow = ctx.createRadialGradient(420, 96, 10, 420, 96, 260);
  glow.addColorStop(0, `${accentHex}34`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255,255,255,0.11)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.fillStyle = accentHex;
  ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('KAMITSUBAKI RECORD  /  ARCHIVE EDITION', 46, 66);

  ctx.fillStyle = '#f3f4f6';
  ctx.font = '700 30px "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(String(release.title || '').slice(0, 18), 46, 118);

  ctx.fillStyle = 'rgba(243,244,246,0.68)';
  ctx.font = '500 18px "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(artistName || 'KAMITSUBAKI STUDIO', 46, 152);

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(46, 180, 420, 1);

  const year = release.releaseDate ? String(release.releaseDate).slice(0, 10) : 'ARCHIVE';
  const tracks = release.trackCount ? `${release.trackCount} TRACKS` : 'SINGLE / ALBUM';
  ctx.fillStyle = 'rgba(243,244,246,0.54)';
  ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`RELEASE DATE  ·  ${year}`, 46, 218);
  ctx.fillText(`TRACK COUNT   ·  ${tracks}`, 46, 246);
  ctx.fillText(`CATALOG REF   ·  ${String(release.id || 'KTR').toUpperCase().slice(0, 22)}`, 46, 274);

  const bars = [3, 1, 2, 1, 4, 2, 1, 3, 1, 2, 3, 1, 2, 1, 4, 1, 2, 3, 1, 2, 1, 3, 2, 1, 2];
  let bx = 46;
  ctx.fillStyle = 'rgba(243,244,246,0.6)';
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) ctx.fillRect(bx, 392, w * 3.2, 46);
    bx += w * 4.4;
  });
  ctx.fillStyle = 'rgba(243,244,246,0.38)';
  ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('STEREO 33⅓ RPM · KAMITSUBAKI WIKI', 46, 462);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpineTexture(release, artistName, accentHex, idx = 0) {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 1024;
  const ctx = c.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(c);

  // Obsidian studio spine gradient with crisp light-catch bevel edges so adjacent spines stay distinct
  const bg = ctx.createLinearGradient(0, 0, 192, 0);
  bg.addColorStop(0, '#1e212b');
  bg.addColorStop(0.14, '#13151c');
  bg.addColorStop(0.86, '#101218');
  bg.addColorStop(1, '#232734');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 192, 1024);

  // Subtle top-to-bottom accent wash
  const wash = ctx.createLinearGradient(0, 0, 0, 1024);
  wash.addColorStop(0, `${accentHex}38`);
  wash.addColorStop(0.24, `${accentHex}0a`);
  wash.addColorStop(0.82, 'rgba(0,0,0,0)');
  wash.addColorStop(1, `${accentHex}24`);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 192, 1024);

  // Edge highlight lines
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, 0, 4, 1024);
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fillRect(188, 0, 4, 1024);

  // Top color obi band + catalog index badge
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 192, 54);
  ctx.fillStyle = 'rgba(10,11,15,0.88)';
  ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(idx + 1).padStart(2, '0'), 96, 28);

  // Subtle divider under obi band
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(28, 86, 136, 2);

  // Smart title typography:
  // Upright vertical Obi stacking for crisp CJK titles (≤ 10 chars, no long Latin tokens),
  // high-legibility rotated sideways spine lettering for English/long titles.
  const rawTitle = String(release.title || '').trim() || 'ALBUM';
  const chars = Array.from(rawTitle);
  const hasLongLatin = /[A-Za-z0-9]{4,}/.test(rawTitle);
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(rawTitle);

  ctx.fillStyle = '#f8fafc';
  if (hasCjk && !hasLongLatin && chars.length <= 10) {
    const maxZone = 640;
    const fontSize = chars.length <= 4 ? 76 : chars.length <= 6 ? 64 : chars.length <= 8 ? 54 : 46;
    const lineStep = Math.min(fontSize * 1.18, maxZone / Math.max(1, chars.length));
    const totalH = lineStep * chars.length;
    const startY = 122 + (maxZone - totalH) / 2 + lineStep / 2;
    ctx.font = `700 ${fontSize}px "Noto Serif SC", "Noto Sans SC", -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    chars.forEach((ch, ci) => {
      const cy = startY + ci * lineStep;
      if (/[「」『』（）()—\-ー〜～]/.test(ch)) {
        ctx.save();
        ctx.translate(96, cy);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      } else {
        ctx.fillText(ch, 96, cy);
      }
    });
  } else {
    ctx.save();
    ctx.translate(96, 444);
    ctx.rotate(Math.PI / 2);
    const display = chars.length > 26 ? `${chars.slice(0, 25).join('')}…` : rawTitle;
    let fontSize = 52;
    ctx.font = `700 ${fontSize}px "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif`;
    while (fontSize > 28 && ctx.measureText(display).width > 640) {
      fontSize -= 3;
      ctx.font = `700 ${fontSize}px "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(display, 0, 0);
    ctx.restore();
  }

  // Bottom artist & release year stamp
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(28, 792, 136, 2);

  const artistClean = String(artistName || 'KAMITSUBAKI').trim();
  const year = release.releaseDate ? String(release.releaseDate).slice(0, 4) : '';
  ctx.save();
  ctx.translate(96, 864);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = 'rgba(243,245,249,0.72)';
  ctx.font = '500 22px "Noto Sans SC", -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(artistClean.slice(0, 12), 0, 0);
  ctx.restore();

  if (year) {
    ctx.fillStyle = accentHex;
    ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(year, 96, 954);
  }

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 992, 192, 32);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createVinylTexture(accentHex, title) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(c);
  const cx = 256;
  const cy = 256;

  ctx.clearRect(0, 0, 512, 512);
  ctx.beginPath();
  ctx.arc(cx, cy, 248, 0, Math.PI * 2);
  ctx.fillStyle = '#0b0c0f';
  ctx.fill();

  // Subtle anisotropic sheen wedge
  const sheen = ctx.createConicGradient(0.4, cx, cy);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.14, 'rgba(255,255,255,0.09)');
  sheen.addColorStop(0.28, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.62, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.75, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(0.9, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fill();

  for (let r = 104; r < 242; r += 3.2) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 9 < 3 ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.022)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 84, 0, Math.PI * 2);
  ctx.fillStyle = accentHex;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 72, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0,0,0,0.34)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(10,11,15,0.88)';
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('KAMITSUBAKI', cx, cy - 26);
  ctx.font = '600 13px "Noto Sans SC", sans-serif';
  ctx.fillText(String(title || '').slice(0, 12), cx, cy + 38);

  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#07080a';
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createReflectionAlphaMap() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(c);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.34)');
  grad.addColorStop(0.38, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.85, 'rgba(255,255,255,0.015)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  return new THREE.CanvasTexture(c);
}

/**
 * Pure Obsidian Mirror 3D Record Shelf with dual Coverflow & Bookshelf Spine modes,
 * plus smooth unobstructed in-place 360° inspection.
 */
export function mount3DAlbumStage(
  releases,
  artistMap,
  locale,
  fallbackAccent = '#e85d75',
  initialDisplayMode = 'carousel',
) {
  if (!releases || !releases.length) return null;

  let testCtx = null;
  try {
    const probe = document.createElement('canvas');
    testCtx = probe.getContext('webgl2') || probe.getContext('webgl');
  } catch {
    testCtx = null;
  }

  const isEn = locale === 'en';
  const isJa = locale === 'ja';

  let activeIndex = releases.length >= 3 ? Math.min(Math.floor(releases.length / 2), 2) : 0;
  let hoveredIndex = -1;
  let displayMode = initialDisplayMode === 'bookshelf' ? 'bookshelf' : 'carousel';
  let inspectMode = false;
  let vinylOut = true;
  let disposed = false;

  const wrap = el('div', 'obs-shelf3d obs-shelf3d--obsidian');
  wrap.dataset.inspect = 'false';
  wrap.dataset.displayMode = displayMode;
  wrap.style.setProperty('--shelf-accent', fallbackAccent);

  // Header bar — clean & minimal, matching the acclaimed obsidian showcase
  const header = el('div', 'obs-shelf3d-head');
  const headLeft = el('div', 'obs-shelf3d-head-left');
  const titleEl = el('span', 'obs-shelf3d-kicker', isEn ? '3D RECORD SHELF' : isJa ? '3D レコード棚' : '3D 唱片陈列展台');
  const hintEl = el('span', 'obs-shelf3d-hint');
  headLeft.append(titleEl, hintEl);

  const controlsBar = el('div', 'obs-shelf3d-controls');

  // View mode switcher: Coverflow Stage vs. Bookshelf Spine Rack
  const modeSeg = el('div', 'obs-shelf3d-view-seg');
  modeSeg.setAttribute('role', 'group');
  modeSeg.setAttribute('aria-label', isEn ? 'Display mode' : isJa ? '表示モード' : '陈列模式');

  const carouselModeBtn = el('button', 'obs-shelf3d-view-btn');
  carouselModeBtn.type = 'button';
  carouselModeBtn.dataset.shelfModeBtn = 'carousel';
  carouselModeBtn.innerHTML = `${iconMarkup('disc-3', { width: 12, height: 12 })}<span>${isEn ? 'Stage' : isJa ? 'ステージ' : '展台'}</span>`;

  const bookshelfModeBtn = el('button', 'obs-shelf3d-view-btn');
  bookshelfModeBtn.type = 'button';
  bookshelfModeBtn.dataset.shelfModeBtn = 'bookshelf';
  bookshelfModeBtn.innerHTML = `${iconMarkup('library', { width: 12, height: 12 })}<span>${isEn ? 'Shelf' : isJa ? '書架' : '书架'}</span>`;

  modeSeg.append(carouselModeBtn, bookshelfModeBtn);

  const inspectBtn = el('button', 'obs-shelf3d-inspect-btn');
  inspectBtn.type = 'button';

  const vinylBtn = el('button', 'obs-shelf3d-pill-btn');
  vinylBtn.type = 'button';
  vinylBtn.hidden = true;

  const resetBtn = el('button', 'obs-shelf3d-pill-btn');
  resetBtn.type = 'button';
  resetBtn.hidden = true;
  resetBtn.innerHTML = `${iconMarkup('rotate-ccw', { width: 12, height: 12 })}<span>${isEn ? 'Reset' : isJa ? 'リセット' : '重置视角'}</span>`;

  const navWrap = el('div', 'obs-shelf3d-nav');
  const prevBtn = el('button', 'obs-shelf3d-nav-btn');
  prevBtn.type = 'button';
  prevBtn.setAttribute('aria-label', isEn ? 'Previous album' : isJa ? '前のアルバム' : '上一张专辑');
  prevBtn.innerHTML = iconMarkup('chevron-left', { width: 14, height: 14 });

  const counterEl = el('span', 'obs-shelf3d-counter');

  const nextBtn = el('button', 'obs-shelf3d-nav-btn');
  nextBtn.type = 'button';
  nextBtn.setAttribute('aria-label', isEn ? 'Next album' : isJa ? '次のアルバム' : '下一张专辑');
  nextBtn.innerHTML = iconMarkup('chevron-right', { width: 14, height: 14 });

  navWrap.append(prevBtn, counterEl, nextBtn);
  controlsBar.append(modeSeg, vinylBtn, resetBtn, inspectBtn, navWrap);
  header.append(headLeft, controlsBar);

  // Stage canvas container
  const canvasWrap = el('div', 'obs-shelf3d-canvas-wrap');

  // Footer info bar
  const footer = el('div', 'obs-shelf3d-footer');
  const metaWrap = el('div', 'obs-shelf3d-meta');
  const metaTitle = el('strong');
  const metaSub = el('span');
  metaWrap.append(metaTitle, metaSub);

  const dotsWrap = el('div', 'obs-shelf3d-dots');
  const dotButtons = releases.map((r, i) => {
    const btn = el('button', 'obs-shelf3d-dot');
    btn.type = 'button';
    btn.setAttribute('aria-label', r.title || `#${i + 1}`);
    btn.addEventListener('click', () => selectIndex(i));
    dotsWrap.append(btn);
    return btn;
  });

  const entryLink = el('a', 'obs-shelf3d-link');
  entryLink.innerHTML = `<span>${isEn ? 'View Album Entry' : isJa ? 'アルバム記事へ' : '查看专辑词条'}</span>${iconMarkup('arrow-up-right', { width: 13, height: 13 })}`;

  footer.append(metaWrap, dotsWrap, entryLink);
  wrap.append(header, canvasWrap, footer);

  const accentColors = releases.map(() => fallbackAccent);

  const syncUi = () => {
    const r = releases[activeIndex];
    const artistName = r.primaryArtist ? artistMap.get(r.primaryArtist)?.name || r.primaryArtist : '';
    const year = r.releaseDate ? String(r.releaseDate).slice(0, 4) : '';
    const tracks = r.trackCount ? `${r.trackCount} TRACKS` : '';
    metaTitle.textContent = r.title || '';
    metaSub.textContent = [artistName, year, tracks].filter(Boolean).join(' · ');
    entryLink.href = r.url || '#';
    counterEl.textContent = `${String(activeIndex + 1).padStart(2, '0')} / ${String(releases.length).padStart(2, '0')}`;

    dotButtons.forEach((btn, idx) => {
      btn.dataset.active = String(idx === activeIndex);
    });

    wrap.dataset.inspect = String(inspectMode);
    wrap.dataset.displayMode = displayMode;
    wrap.style.setProperty('--shelf-accent', accentColors[activeIndex] || fallbackAccent);

    carouselModeBtn.setAttribute('aria-pressed', String(displayMode === 'carousel'));
    bookshelfModeBtn.setAttribute('aria-pressed', String(displayMode === 'bookshelf'));
    modeSeg.hidden = inspectMode;

    hintEl.textContent = inspectMode
      ? isEn
        ? 'Drag to rotate 360° · Scroll to zoom · Esc to return'
        : isJa
          ? 'ドラッグで360°回転 · Escで戻る'
          : '拖拽 360° 翻转 · 滚轮缩放 · Esc 返回'
      : displayMode === 'bookshelf'
        ? isEn
          ? 'Click spine to pull out · Click again for 360°'
          : isJa
            ? '背表紙クリックで抽出 · 再クリックで360°'
            : '点书脊抽出 · 再点 360° 把玩'
        : isEn
          ? 'Drag to browse · Click cover for 360°'
          : isJa
            ? 'ドラッグで切替 · クリックで360°'
            : '拖拽切碟 · 点封面 360° 把玩';

    inspectBtn.setAttribute('aria-pressed', String(inspectMode));
    inspectBtn.innerHTML = inspectMode
      ? `${iconMarkup('rotate-ccw', { width: 13, height: 13 })}<span>${
          displayMode === 'bookshelf'
            ? isEn
              ? 'Return to Shelf'
              : isJa
                ? '書架に戻す'
                : '插回书架'
            : isEn
              ? 'Back to Stage'
              : isJa
                ? '陳列に戻る'
                : '返回陈列'
        }</span>`
      : `${iconMarkup('maximize', { width: 13, height: 13 })}<span>${isEn ? '360° View' : isJa ? '360° 鑑賞' : '360° 把玩'}</span>`;

    vinylBtn.hidden = !inspectMode;
    resetBtn.hidden = !inspectMode;
    navWrap.hidden = inspectMode;
    vinylBtn.setAttribute('aria-pressed', String(vinylOut));
    vinylBtn.innerHTML = `${iconMarkup('music', { width: 12, height: 12 })}<span>${
      vinylOut
        ? isEn
          ? 'Hide Vinyl'
          : isJa
            ? '盤を収納'
            : '收回黑胶'
        : isEn
          ? 'Slide Vinyl'
          : isJa
            ? '盤を出す'
            : '抽出黑胶'
    }</span>`;
  };

  let setInspectMode = (next) => {
    inspectMode = Boolean(next);
    syncUi();
  };

  let setDisplayMode = (nextMode) => {
    const normalized = nextMode === 'bookshelf' ? 'bookshelf' : 'carousel';
    if (normalized === displayMode) return;
    displayMode = normalized;
    hoveredIndex = -1;
    if (inspectMode) setInspectMode(false);
    else syncUi();
  };

  carouselModeBtn.addEventListener('click', () => setDisplayMode('carousel'));
  bookshelfModeBtn.addEventListener('click', () => setDisplayMode('bookshelf'));

  const selectIndex = (nextIdx) => {
    activeIndex = ((nextIdx % releases.length) + releases.length) % releases.length;
    if (inspectMode) setInspectMode(false);
    else syncUi();
  };

  prevBtn.addEventListener('click', () => selectIndex(activeIndex - 1));
  nextBtn.addEventListener('click', () => selectIndex(activeIndex + 1));

  // CSS fallback when WebGL is unavailable
  if (!testCtx) {
    const fallbackStage = el('div', 'obs-shelf3d-fallback');
    const coverImg = el('img');
    coverImg.alt = releases[activeIndex].title || '';
    coverImg.src = releases[activeIndex].cover || '';
    fallbackStage.append(coverImg);
    canvasWrap.append(fallbackStage);
    inspectBtn.hidden = true;
    const origSelect = selectIndex;
    prevBtn.onclick = () => {
      origSelect(activeIndex - 1);
      coverImg.src = releases[activeIndex].cover || '';
    };
    nextBtn.onclick = () => {
      origSelect(activeIndex + 1);
      coverImg.src = releases[activeIndex].cover || '';
    };
    syncUi();
    wrap.__cleanup = () => {};
    return wrap;
  }

  // Three.js WebGL Obsidian Mirror Stage
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 60);
  camera.position.set(0, 0.28, 6.4);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'obs-shelf3d-canvas';
  canvasWrap.append(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = false;
  controls.minDistance = 3.2;
  controls.maxDistance = 7.4;
  controls.enabled = false;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.45;

  const keyLight = new THREE.DirectionalLight(0xfffaf4, 1.18);
  keyLight.position.set(2.8, 4.8, 5.8);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xdbe7ff, 0.78);
  rimLight.position.set(-4.6, 2.2, -3.6);
  scene.add(rimLight);

  const accentLight = new THREE.PointLight(new THREE.Color(fallbackAccent), 1.45, 13, 1.8);
  accentLight.position.set(0, 0.65, 3.2);
  scene.add(accentLight);

  // Subtle dark mirror floor plane
  const floorGeo = new THREE.PlaneGeometry(22, 10);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x090a0d,
    roughness: 0.18,
    metalness: 0.68,
    transparent: true,
    opacity: 0.86,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, -1.08, 0);
  scene.add(floorMesh);

  // Obsidian Bookshelf Rack Rig (appears smoothly in bookshelf mode)
  const shelfRackGroup = new THREE.Group();
  const shelfSlotStep = releases.length <= 5 ? 0.56 : releases.length <= 8 ? 0.48 : 0.4;
  const rackInnerWidth = Math.max(4.0, releases.length * shelfSlotStep + 1.86);
  const shelfPlankMat = new THREE.MeshPhysicalMaterial({
    color: 0x161922,
    roughness: 0.34,
    metalness: 0.56,
    clearcoat: 0.35,
    transparent: true,
    opacity: 0,
  });
  const shelfBackMat = new THREE.MeshStandardMaterial({
    color: 0x0b0d13,
    roughness: 0.6,
    metalness: 0.28,
    transparent: true,
    opacity: 0,
  });
  const shelfStripMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(fallbackAccent),
    transparent: true,
    opacity: 0,
  });
  const shelfBottomGeo = new THREE.BoxGeometry(rackInnerWidth + 0.52, 0.12, 2.34);
  const shelfBottomMesh = new THREE.Mesh(shelfBottomGeo, shelfPlankMat);
  shelfBottomMesh.position.set(0, -1.09, -0.04);
  shelfRackGroup.add(shelfBottomMesh);

  const shelfTopGeo = new THREE.BoxGeometry(rackInnerWidth + 0.52, 0.08, 2.26);
  const shelfTopMesh = new THREE.Mesh(shelfTopGeo, shelfPlankMat);
  shelfTopMesh.position.set(0, 1.18, -0.06);
  shelfRackGroup.add(shelfTopMesh);

  const shelfBackGeo = new THREE.BoxGeometry(rackInnerWidth + 0.52, 2.34, 0.08);
  const shelfBackMesh = new THREE.Mesh(shelfBackGeo, shelfBackMat);
  shelfBackMesh.position.set(0, 0.04, -1.16);
  shelfRackGroup.add(shelfBackMesh);

  const bookendGeo = new THREE.BoxGeometry(0.11, 2.22, 2.26);
  const leftEndMesh = new THREE.Mesh(bookendGeo, shelfPlankMat);
  leftEndMesh.position.set(-(rackInnerWidth + 0.42) / 2, 0.04, -0.05);
  const rightEndMesh = new THREE.Mesh(bookendGeo, shelfPlankMat);
  rightEndMesh.position.set((rackInnerWidth + 0.42) / 2, 0.04, -0.05);
  shelfRackGroup.add(leftEndMesh, rightEndMesh);

  const lightStripGeo = new THREE.BoxGeometry(rackInnerWidth + 0.24, 0.026, 0.032);
  const lightStripMesh = new THREE.Mesh(lightStripGeo, shelfStripMat);
  lightStripMesh.position.set(0, 1.12, 0.96);
  shelfRackGroup.add(lightStripMesh);

  const lowerStripMesh = new THREE.Mesh(lightStripGeo, shelfStripMat);
  lowerStripMesh.position.set(0, -1.03, 1.12);
  shelfRackGroup.add(lowerStripMesh);

  shelfRackGroup.visible = false;
  scene.add(shelfRackGroup);

  const sleeveGeo = new THREE.BoxGeometry(2.04, 2.04, 0.22);
  const reflectGeo = new THREE.PlaneGeometry(2.04, 2.04);
  const vinylGeo = new THREE.CircleGeometry(0.94, 64);
  const darkEdgeMat = new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.44, metalness: 0.35 });
  const reflectAlpha = createReflectionAlphaMap();
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const albumMeshes = releases.map((release, idx) => {
    const group = new THREE.Group();
    group.userData = { index: idx };
    const artistName = release.primaryArtist ? artistMap.get(release.primaryArtist)?.name || release.primaryArtist : '';

    const frontMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.4,
      metalness: 0.02,
      clearcoat: 0.28,
      clearcoatRoughness: 0.28,
    });
    const backMat = new THREE.MeshPhysicalMaterial({
      map: createBackCoverTexture(release, artistName, fallbackAccent),
      roughness: 0.38,
      metalness: 0.08,
      clearcoat: 0.32,
    });
    const spineTex = createSpineTexture(release, artistName, fallbackAccent, idx);
    spineTex.anisotropy = maxAniso;
    const spineMat = new THREE.MeshPhysicalMaterial({
      map: spineTex,
      roughness: 0.32,
      metalness: 0.16,
      clearcoat: 0.36,
      clearcoatRoughness: 0.24,
    });
    const sleeveMesh = new THREE.Mesh(sleeveGeo, [darkEdgeMat, spineMat, darkEdgeMat, darkEdgeMat, frontMat, backMat]);
    sleeveMesh.userData = { index: idx };
    group.add(sleeveMesh);

    const vinylMat = new THREE.MeshPhysicalMaterial({
      map: createVinylTexture(fallbackAccent, release.title),
      transparent: true,
      roughness: 0.22,
      metalness: 0.42,
      clearcoat: 0.78,
      side: THREE.DoubleSide,
    });
    const vinylMesh = new THREE.Mesh(vinylGeo, vinylMat);
    vinylMesh.position.set(0, 0, -0.02);
    group.add(vinylMesh);

    // Mirrored reflection plane beneath each sleeve on the obsidian floor
    const reflectMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      alphaMap: reflectAlpha,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const reflectMesh = new THREE.Mesh(reflectGeo, reflectMat);
    reflectMesh.scale.y = -1;
    reflectMesh.position.set(0, -2.1, 0.112);
    group.add(reflectMesh);

    if (release.cover) {
      loader.load(release.cover, (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAniso;
        frontMat.map = tex;
        frontMat.needsUpdate = true;
        reflectMat.map = tex;
        reflectMat.needsUpdate = true;
        if (tex.image) {
          const hex = sampleDominantHex(tex.image, fallbackAccent);
          accentColors[idx] = hex;
          if (idx === activeIndex) {
            wrap.style.setProperty('--shelf-accent', hex);
          }
          backMat.map?.dispose();
          backMat.map = createBackCoverTexture(release, artistName, hex);
          backMat.needsUpdate = true;
          spineMat.map?.dispose();
          const nextSpine = createSpineTexture(release, artistName, hex, idx);
          nextSpine.anisotropy = maxAniso;
          spineMat.map = nextSpine;
          spineMat.needsUpdate = true;
          vinylMat.map?.dispose();
          vinylMat.map = createVinylTexture(hex, release.title);
          vinylMat.needsUpdate = true;
        }
      });
    }

    scene.add(group);
    return { group, sleeveMesh, vinylMesh, reflectMesh, frontMat, backMat, spineMat, vinylMat, reflectMat };
  });

  const CAROUSEL_CAM_POS = new THREE.Vector3(0, 0.26, 6.4);
  const BOOKSHELF_CAM_POS = new THREE.Vector3(0, 0.42, 6.75);
  const INSPECT_CAM_POS = new THREE.Vector3(0.34, 0.14, 4.18);
  const ZERO_TARGET = new THREE.Vector3(0, 0, 0);
  const activeStageCamPos = () => (displayMode === 'bookshelf' ? BOOKSHELF_CAM_POS : CAROUSEL_CAM_POS);
  camera.position.copy(activeStageCamPos());
  const camGoalPos = activeStageCamPos().clone();
  const camGoalTarget = ZERO_TARGET.clone();
  let camAnimating = false;
  let inspectBlend = 0;
  let bookshelfBlend = displayMode === 'bookshelf' ? 1 : 0;
  let rackScrollX = 0;

  controls.addEventListener('start', () => {
    // Immediately yield camera control when user starts dragging/zooming
    if (inspectMode) camAnimating = false;
  });

  const resetInspectCamera = () => {
    camGoalPos.copy(INSPECT_CAM_POS);
    camGoalTarget.copy(ZERO_TARGET);
    camAnimating = true;
  };

  setInspectMode = (next) => {
    const nextVal = Boolean(next);
    if (nextVal === inspectMode) return;
    inspectMode = nextVal;
    controls.enabled = inspectMode;
    if (inspectMode) {
      hoveredIndex = -1;
      resetInspectCamera();
      try {
        window.dispatchEvent(
          new CustomEvent('wiki:analytics-event', {
            detail: { name: 'album_3d_inspect', entityId: releases[activeIndex]?.id || '' },
          }),
        );
      } catch {}
    } else {
      camGoalPos.copy(activeStageCamPos());
      camGoalTarget.copy(ZERO_TARGET);
      camAnimating = true;
    }
    syncUi();
  };

  setDisplayMode = (nextMode) => {
    const normalized = nextMode === 'bookshelf' ? 'bookshelf' : 'carousel';
    if (normalized === displayMode) return;
    displayMode = normalized;
    hoveredIndex = -1;
    if (inspectMode) {
      setInspectMode(false);
    } else {
      camGoalPos.copy(activeStageCamPos());
      camGoalTarget.copy(ZERO_TARGET);
      camAnimating = true;
      syncUi();
    }
  };

  inspectBtn.addEventListener('click', () => setInspectMode(!inspectMode));
  vinylBtn.addEventListener('click', () => {
    vinylOut = !vinylOut;
    syncUi();
  });
  resetBtn.addEventListener('click', resetInspectCamera);

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && inspectMode) {
      setInspectMode(false);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Shelf drag-to-browse + click to center or enter 360° inspect
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDown = false;
  let downX = 0;
  let moved = false;

  canvasWrap.addEventListener('pointerdown', (e) => {
    if (inspectMode) return;
    pointerDown = true;
    moved = false;
    downX = e.clientX;
  });
  canvasWrap.addEventListener('pointermove', (e) => {
    if (inspectMode) return;
    if (pointerDown) {
      if (Math.abs(e.clientX - downX) > 10) moved = true;
      return;
    }
    if (displayMode !== 'bookshelf') {
      if (hoveredIndex !== -1) hoveredIndex = -1;
      canvasWrap.style.cursor = 'grab';
      return;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(
      albumMeshes.map((m) => m.sleeveMesh),
      false,
    );
    const nextHover = hits.length ? hits[0].object.userData.index : -1;
    hoveredIndex = nextHover;
    canvasWrap.style.cursor = nextHover !== -1 ? 'pointer' : 'grab';
  });
  canvasWrap.addEventListener('pointerleave', () => {
    hoveredIndex = -1;
    canvasWrap.style.cursor = 'grab';
  });
  canvasWrap.addEventListener('pointerup', (e) => {
    if (inspectMode || !pointerDown) return;
    pointerDown = false;
    const dx = e.clientX - downX;
    if (moved && Math.abs(dx) > 36) {
      selectIndex(activeIndex + (dx < 0 ? 1 : -1));
      return;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(
      albumMeshes.map((m) => m.sleeveMesh),
      false,
    );
    if (hits.length) {
      const idx = hits[0].object.userData.index;
      if (idx === activeIndex) setInspectMode(true);
      else selectIndex(idx);
    }
  });

  const resize = () => {
    const w = canvasWrap.clientWidth || 720;
    const h = canvasWrap.clientHeight || 418;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvasWrap);

  let rafId = 0;
  let lastT = performance.now();
  const targetAccent = new THREE.Color(fallbackAccent);

  const tick = (now) => {
    if (disposed) return;
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const smooth = 1 - Math.exp(-8.5 * dt);
    const camSmooth = 1 - Math.exp(-7.2 * dt);

    inspectBlend = lerp(inspectBlend, inspectMode ? 1 : 0, smooth);
    if (Math.abs(inspectBlend - (inspectMode ? 1 : 0)) < 0.002) {
      inspectBlend = inspectMode ? 1 : 0;
    }
    bookshelfBlend = lerp(bookshelfBlend, displayMode === 'bookshelf' ? 1 : 0, smooth);
    if (Math.abs(bookshelfBlend - (displayMode === 'bookshelf' ? 1 : 0)) < 0.002) {
      bookshelfBlend = displayMode === 'bookshelf' ? 1 : 0;
    }

    // Smooth camera flight between shelf panorama and 360° inspect close-up
    if (camAnimating) {
      camera.position.lerp(camGoalPos, camSmooth);
      controls.target.lerp(camGoalTarget, camSmooth);
      if (
        camera.position.distanceToSquared(camGoalPos) < 0.0004 &&
        controls.target.distanceToSquared(camGoalTarget) < 0.0004
      ) {
        camera.position.copy(camGoalPos);
        controls.target.copy(camGoalTarget);
        camAnimating = false;
      }
      if (!inspectMode) camera.lookAt(controls.target);
    }

    // Fade obsidian mirror floor smoothly with inspect & bookshelf transitions
    const floorAlpha = 0.86 * (1 - inspectBlend) * (1 - bookshelfBlend * 0.45);
    floorMat.opacity = floorAlpha;
    floorMesh.visible = floorAlpha > 0.015;

    targetAccent.set(accentColors[activeIndex] || fallbackAccent);
    accentLight.color.lerp(targetAccent, smooth * 0.45);

    const n = albumMeshes.length;
    const slotGap = n <= 5 ? 0.56 : n <= 8 ? 0.48 : 0.4;
    const centerIdx = (n - 1) / 2;
    const activeRawSlotX = (activeIndex - centerIdx) * slotGap;
    const maxVisibleHalfSpan = 2.25;
    const targetRackScroll =
      Math.abs(activeRawSlotX) > maxVisibleHalfSpan
        ? Math.sign(activeRawSlotX) * (Math.abs(activeRawSlotX) - maxVisibleHalfSpan)
        : 0;
    rackScrollX = lerp(rackScrollX, targetRackScroll, smooth);

    // Smoothly materialize the physical obsidian bookshelf rig
    const rackVisibility = bookshelfBlend * (1 - inspectBlend);
    shelfRackGroup.visible = rackVisibility > 0.015;
    if (shelfRackGroup.visible) {
      shelfRackGroup.position.x = -rackScrollX;
      shelfRackGroup.position.z = lerp(-1.35, -0.18, rackVisibility);
      shelfPlankMat.opacity = 0.94 * rackVisibility;
      shelfBackMat.opacity = 0.88 * rackVisibility;
      shelfStripMat.color.copy(accentLight.color);
      shelfStripMat.opacity = 0.62 * rackVisibility;
    }

    albumMeshes.forEach((item, idx) => {
      // --- 1. Coverflow Stage Target ---
      let rel = idx - activeIndex;
      if (n > 2) {
        if (rel > n / 2) rel -= n;
        if (rel < -n / 2) rel += n;
      }
      const isActive = idx === activeIndex;
      const abs = Math.abs(rel);

      let cX = 0;
      let cY = 0.02;
      let cZ = 1.08;
      let cRy = 0;
      let cSc = 1.02;
      let cRefAlpha = 0.42;
      let cVisible = true;
      if (!isActive) {
        cVisible = abs <= 2.5;
        cX = Math.sign(rel) * (1.96 + (abs - 1) * 1.12);
        cY = -0.06;
        cZ = -0.78 - abs * 0.56;
        cRy = Math.sign(rel) * -0.5;
        cSc = Math.max(0.68, 0.83 - (abs - 1) * 0.08);
        cRefAlpha = 0.2;
      }

      // --- 2. Bookshelf Spine Rack Target ---
      // Keep every single spine clearly visible upright on the shelf;
      // the active sleeve slides forward out of its slot & tilts gently so cover art peeks out without occluding neighbors.
      const baseSlotX = (idx - centerIdx) * slotGap - rackScrollX;
      const neighborNudge = isActive ? 0.14 : idx < activeIndex ? -0.46 : 0.56;
      const isHovered = !isActive && hoveredIndex === idx && displayMode === 'bookshelf' && !inspectMode;
      const bX = baseSlotX + neighborNudge;
      const bY = isActive ? 0.07 : isHovered ? 0.05 : 0;
      const bZ = isActive ? 0.84 : isHovered ? 0.34 : -0.14;
      // +PI/2 puts the -X spine squarely toward the viewer; active sleeve angles slightly (~69 deg)
      // to display both its crisp spine and a vivid glimpse of the front artwork + vinyl edge without blocking neighbors.
      const bRy = isActive ? Math.PI / 2 - 0.36 : isHovered ? Math.PI / 2 - 0.22 : Math.PI / 2 - 0.08;
      const bSc = isActive ? 0.96 : 0.93;
      const bRefAlpha = 0;

      // Blend between Coverflow and Bookshelf
      let stageX = lerp(cX, bX, bookshelfBlend);
      let stageY = lerp(cY, bY, bookshelfBlend);
      let stageZ = lerp(cZ, bZ, bookshelfBlend);
      let stageRy = lerp(cRy, bRy, bookshelfBlend);
      let stageSc = lerp(cSc, bSc, bookshelfBlend);
      let stageRefAlpha = lerp(cRefAlpha, bRefAlpha, bookshelfBlend);

      if (isActive) {
        item.group.visible = true;
        const tx = lerp(stageX, vinylOut ? -0.34 : 0, inspectBlend);
        const ty = lerp(stageY, 0, inspectBlend);
        const tz = lerp(stageZ, 0.12, inspectBlend);
        const ry = lerp(stageRy, 0, inspectBlend);
        const sc = lerp(stageSc, 1.15, inspectBlend);
        item.group.position.x = lerp(item.group.position.x, tx, smooth);
        item.group.position.y = lerp(item.group.position.y, ty, smooth);
        item.group.position.z = lerp(item.group.position.z, tz, smooth);
        item.group.rotation.y = lerp(item.group.rotation.y, ry, smooth);
        item.group.scale.setScalar(lerp(item.group.scale.x, sc, smooth));

        const refAlpha = stageRefAlpha * (1 - inspectBlend);
        item.reflectMat.opacity = lerp(item.reflectMat.opacity, refAlpha, smooth);
        item.reflectMesh.visible = item.reflectMat.opacity > 0.012;

        const stageVinylX = lerp(0.64, 0.38, bookshelfBlend);
        const targetVx = inspectMode ? (vinylOut ? 0.96 : 0) : stageVinylX;
        const vx = lerp(item.vinylMesh.position.x, targetVx, smooth);
        item.vinylMesh.position.x = vx;
        item.vinylMesh.visible = vx > 0.03;
        if (item.vinylMesh.visible) item.vinylMesh.rotation.z -= dt * (inspectMode ? 0.46 : 0.42);
      } else {
        const showNow = (bookshelfBlend > 0.05 || cVisible) && inspectBlend < 0.96;
        item.group.visible = showNow;
        if (!showNow) {
          item.reflectMesh.visible = false;
          return;
        }
        const pushDir = idx < activeIndex ? -1 : 1;
        const tx = stageX + pushDir * inspectBlend * 2.5;
        const ty = stageY - inspectBlend * 0.35;
        const tz = stageZ - inspectBlend * 2.9;
        const ry = stageRy + pushDir * (-0.25 * inspectBlend);
        const sc = stageSc * (1 - inspectBlend * 0.48);

        item.group.position.x = lerp(item.group.position.x, tx, smooth);
        item.group.position.y = lerp(item.group.position.y, ty, smooth);
        item.group.position.z = lerp(item.group.position.z, tz, smooth);
        item.group.rotation.y = lerp(item.group.rotation.y, ry, smooth);
        item.group.scale.setScalar(lerp(item.group.scale.x, sc, smooth));

        const refAlpha = stageRefAlpha * (1 - inspectBlend);
        item.reflectMat.opacity = lerp(item.reflectMat.opacity, refAlpha, smooth);
        item.reflectMesh.visible = item.reflectMat.opacity > 0.012;

        const vx = lerp(item.vinylMesh.position.x, 0, smooth);
        item.vinylMesh.position.x = vx;
        item.vinylMesh.visible = vx > 0.03;
      }
    });

    if (inspectMode) controls.update();
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  };

  syncUi();
  requestAnimationFrame(() => {
    resize();
    if (!disposed) rafId = requestAnimationFrame(tick);
  });

  const cleanup = () => {
    disposed = true;
    window.removeEventListener('keydown', onKeyDown);
    cancelAnimationFrame(rafId);
    ro.disconnect();
    controls.dispose();
    envTex.dispose();
    pmrem.dispose();
    floorGeo.dispose();
    floorMat.dispose();
    shelfBottomGeo.dispose();
    shelfTopGeo.dispose();
    shelfBackGeo.dispose();
    bookendGeo.dispose();
    lightStripGeo.dispose();
    shelfPlankMat.dispose();
    shelfBackMat.dispose();
    shelfStripMat.dispose();
    sleeveGeo.dispose();
    reflectGeo.dispose();
    vinylGeo.dispose();
    darkEdgeMat.dispose();
    reflectAlpha.dispose();
    albumMeshes.forEach((m) => {
      m.frontMat.map?.dispose();
      m.frontMat.dispose();
      m.backMat.map?.dispose();
      m.backMat.dispose();
      m.spineMat.map?.dispose();
      m.spineMat.dispose();
      m.vinylMat.map?.dispose();
      m.vinylMat.dispose();
      m.reflectMat.dispose();
    });
    renderer.dispose();
  };

  wrap.__cleanup = cleanup;
  return wrap;
}
