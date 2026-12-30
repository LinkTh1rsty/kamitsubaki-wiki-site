// Customizable 3D Observer Passport 2D Texture Renderer (1024 x 1408 per physical sheet).
// Evergreen custom design engine:
// - 6 leather cover colorways (including dynamic Primary-Oshi leather) + 4 metallic foil finishes
// - Official Kamitsubaki Wiki octagonal 4-kanji seal ("神椿維基") dot-matrix foil embossing, security watermark & wax seal
// - 3 selectable ID portrait treatments: Duotone Bayer Halftone, Color Film, Monochrome Silver
// - 4 customizable spreads:
//     01 Identity & Custom 12-Stamp Sheet
//     02 Oshi Polaroid Gallery & Signature Tracks
//     03 Discography Check-ins & Live Pilgrimage Visas
//     04 Observer Summary, Origin Manifesto & Certified Gold/Silver Seal

import {
  COLLAGE_THEMES,
  STAMP_KEYS,
  resolveBandHex,
  resolveCoverPalette,
  resolveFoilPalette,
  resolveRibbonHex,
} from '../../lib/observerPassport3dData.mjs';

export const PAGE_W = 1024;
export const PAGE_H = 1408;

const FONT_ZINE_DISPLAY = '"Anton", "Archivo", "Montserrat", "Noto Sans SC", "Noto Sans JP", Impact, sans-serif';
const FONT_ZINE_SERIF = '"Fraunces", "Noto Serif SC", "Noto Serif JP", Georgia, serif';
const FONT_ZINE_SANS = '"Noto Sans SC", "Noto Sans JP", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_ZINE_MONO = '"Space Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const FONT_ZINE_HAND = '"Permanent Marker", "Marker Felt", "Noto Sans SC", cursive';

function fmt(template, vars = {}) {
  return String(template || '').replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

function hexToRgb(hex, fallback = [73, 89, 240]) {
  if (typeof hex !== 'string') return fallback;
  const m = hex.trim().match(/^#([\da-f]{6})$/i);
  if (!m) return fallback;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function passportSheetPath(ctx, x, y, w, h, side, rOuter = 54, rInner = 6) {
  const rTL = side === 'left' ? rOuter : rInner;
  const rBL = side === 'left' ? rOuter : rInner;
  const rTR = side === 'right' ? rOuter : rInner;
  const rBR = side === 'right' ? rOuter : rInner;
  ctx.beginPath();
  ctx.moveTo(x + rTL, y);
  ctx.lineTo(x + w - rTR, y);
  ctx.arcTo(x + w, y, x + w, y + rTR, rTR);
  ctx.lineTo(x + w, y + h - rBR);
  ctx.arcTo(x + w, y + h, x + w - rBR, y + h, rBR);
  ctx.lineTo(x + rBL, y + h);
  ctx.arcTo(x, y + h, x, y + h - rBL, rBL);
  ctx.lineTo(x, y + rTL);
  ctx.arcTo(x, y, x + rTL, y, rTL);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text || '').trim();
  if (!str) return '';
  if (ctx.measureText(str).width <= maxWidth) return str;
  let out = str;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function wrapText(ctx, text, maxWidth, maxLines = 4) {
  const str = String(text || '').trim();
  if (!str) return [];
  const tokens = str.match(/[A-Za-z0-9'-]+|\s+|[^\sA-Za-z0-9'-]/g) || [];
  const lines = [];
  let line = '';
  let truncated = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.includes('\n')) {
      lines.push(line.trimEnd());
      line = '';
      if (lines.length >= maxLines) {
        truncated = i < tokens.length - 1;
        break;
      }
      continue;
    }
    if (!line && /^\s+$/.test(tok)) continue;
    const candidate = line + tok;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line.length > 0) {
      lines.push(line.trimEnd());
      line = '';
      if (lines.length >= maxLines) {
        truncated = true;
        break;
      }
      if (/^\s+$/.test(tok)) continue;
      if (ctx.measureText(tok).width <= maxWidth) {
        line = tok;
        continue;
      }
    }
    for (const ch of tok) {
      const next = line + ch;
      if (ctx.measureText(next).width > maxWidth && line.length > 0) {
        lines.push(line.trimEnd());
        line = ch;
        if (lines.length >= maxLines) {
          truncated = true;
          break;
        }
      } else {
        line = next;
      }
    }
    if (truncated) break;
  }

  if (line.trim() && lines.length < maxLines) {
    lines.push(line.trimEnd());
  }
  if (truncated && lines.length === maxLines) {
    lines[maxLines - 1] = truncateText(ctx, `${lines[maxLines - 1]}…`, maxWidth);
  }
  return lines;
}

// ---------- Cached Procedural Textures ----------

let cachedPaperTile = null;
function getPaperGrainTile() {
  if (cachedPaperTile) return cachedPaperTile;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const ctx = c.getContext('2d');
  if (ctx) {
    const rand = mulberry32(918273);
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = rand() > 0.45 ? 'rgba(28, 22, 14, 0.022)' : 'rgba(255, 255, 255, 0.035)';
      ctx.fillRect(rand() * 160, rand() * 160, 1.6, 1.6);
    }
  }
  cachedPaperTile = c;
  return c;
}

let cachedLeatherTile = null;
function getOrganicLeatherTile() {
  if (cachedLeatherTile) return cachedLeatherTile;
  const S = 160;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const rand = mulberry32(19101899);
  const N = 168;
  const pts = [];
  for (let i = 0; i < N; i++) {
    pts.push([rand() * S, rand() * S, 0.85 + rand() * 0.3]);
  }

  const img = ctx.createImageData(S, S);
  const data = img.data;
  const H = 80;
  for (let gy = 0; gy < H; gy++) {
    const py = gy * 2;
    for (let gx = 0; gx < H; gx++) {
      const px = gx * 2;
      let d1 = 1e9;
      let d2 = 1e9;
      let bestDx = 0;
      let bestDy = 0;
      for (let i = 0; i < N; i++) {
        let dx = px - pts[i][0];
        let dy = py - pts[i][1];
        if (dx > S / 2) dx -= S;
        else if (dx < -S / 2) dx += S;
        if (dy > S / 2) dy -= S;
        else if (dy < -S / 2) dy += S;
        const dist = Math.hypot(dx, dy) * pts[i][2];
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
          bestDx = dx;
          bestDy = dy;
        } else if (dist < d2) {
          d2 = dist;
        }
      }
      const edge = Math.min(1, (d2 - d1) / 7.5);
      const light = (-bestDx * 0.65 - bestDy * 0.75) / 14;
      const shade = Math.max(-1, Math.min(1, (edge - 0.38) * 1.15 + light * 0.55));
      const isLight = shade > 0;
      const r = isLight ? 255 : 6;
      const g = isLight ? 255 : 10;
      const b = isLight ? 255 : 22;
      const a = Math.round(Math.min(0.14, Math.abs(shade) * 0.12) * 255);

      for (let oy = 0; oy < 2; oy++) {
        for (let ox = 0; ox < 2; ox++) {
          const idx = ((py + oy) * S + (px + ox)) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = a;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedLeatherTile = c;
  return c;
}

export function createLeatherBumpCanvas() {
  return getOrganicLeatherTile();
}

const foilDotCache = new Map();
function getFoilDotSprite(foilPalette) {
  const key = foilPalette.dot.join('|');
  if (foilDotCache.has(key)) return foilDotCache.get(key);
  const s = 32;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(8, 12, 24, 0.5)';
    ctx.beginPath();
    ctx.arc(s / 2, s / 2 + 1.4, s * 0.41, 0, Math.PI * 2);
    ctx.fill();

    const g = ctx.createLinearGradient(3, s - 3, s - 3, 3);
    g.addColorStop(0, foilPalette.dot[0]);
    g.addColorStop(0.45, foilPalette.dot[1]);
    g.addColorStop(0.78, foilPalette.dot[2]);
    g.addColorStop(1, foilPalette.dot[3]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s * 0.39, 0, Math.PI * 2);
    ctx.fill();
  }
  foilDotCache.set(key, c);
  return c;
}

export async function preloadPassportImages(urls, existingMap = null) {
  const map = existingMap ? new Map(existingMap) : new Map();
  const unique = [...new Set((urls || []).filter((u) => typeof u === 'string' && u.length > 0 && !map.has(u)))];
  await Promise.all(
    unique.map(
      (url) =>
        new Promise((resolve) => {
          const img = new Image();
          if (!url.startsWith('data:')) img.crossOrigin = 'anonymous';
          let settled = false;
          const finish = (ok) => {
            if (settled) return;
            settled = true;
            if (ok && img.naturalWidth > 0) map.set(url, img);
            resolve();
          };
          const timer = setTimeout(() => finish(false), 3000);
          img.onload = () => {
            clearTimeout(timer);
            finish(true);
          };
          img.onerror = () => {
            clearTimeout(timer);
            finish(false);
          };
          img.src = url;
        }),
    ),
  );
  return map;
}

function drawCoverImage(ctx, img, x, y, w, h, focusY = 0.24) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) * 0.5;
  const sy = Math.max(0, Math.min(ih - sh, (ih - sh) * focusY));
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawTintedLogo(ctx, logoImg, x, y, w, h, colorHex, alpha = 1) {
  if (!logoImg) return;
  const buf = document.createElement('canvas');
  buf.width = Math.max(1, Math.round(w));
  buf.height = Math.max(1, Math.round(h));
  const bctx = buf.getContext('2d');
  if (!bctx) return;
  bctx.drawImage(logoImg, 0, 0, buf.width, buf.height);
  bctx.globalCompositeOperation = 'source-in';
  bctx.fillStyle = colorHex;
  bctx.fillRect(0, 0, buf.width, buf.height);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(buf, x, y, w, h);
  ctx.restore();
}

/**
 * Embosses the official Kamitsubaki Wiki octagonal 4-kanji seal (/brand/main-logo-dark.svg)
 * in customizable metallic dot-matrix foil (Silver, Gold, Rose, or Oshi Accent).
 */
function drawOfficialKamitsubakiFoilEmblem(ctx, cx, cy, size, images, foilPalette, accentHex) {
  const logoImg = images?.get('/brand/main-logo-dark.svg');
  const sprite = getFoilDotSprite(foilPalette);

  if (logoImg) {
    const G = 46;
    const sample = document.createElement('canvas');
    sample.width = G;
    sample.height = G;
    const sctx = sample.getContext('2d', { willReadFrequently: true });
    if (sctx) {
      sctx.clearRect(0, 0, G, G);
      sctx.drawImage(logoImg, 0, 0, G, G);
      const data = sctx.getImageData(0, 0, G, G).data;
      const step = size / G;

      drawTintedLogo(ctx, logoImg, cx - size / 2 + 2, cy - size / 2 + 4, size, size, '#050814', 0.44);

      for (let r = 0; r < G; r++) {
        for (let c = 0; c < G; c++) {
          const a = data[(r * G + c) * 4 + 3] / 255;
          if (a < 0.14) continue;
          const dSize = step * (0.64 + 0.48 * Math.min(1, a * 1.15));
          const px = cx - size / 2 + (c + 0.5) * step - dSize / 2;
          const py = cy - size / 2 + (r + 0.5) * step - dSize / 2;
          ctx.drawImage(sprite, px, py, dSize, dSize);
        }
      }

      drawTintedLogo(ctx, logoImg, cx - size / 2, cy - size / 2, size, size, foilPalette.light, 0.25);
    }
  } else {
    ctx.save();
    ctx.translate(cx, cy);
    const r = size * 0.46;
    ctx.strokeStyle = foilPalette.mid;
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, cy);
  const outerR = size * 0.545;
  ctx.strokeStyle = rgba(accentHex, 0.36);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.moveTo(Math.cos(a) * (outerR - 8), Math.sin(a) * (outerR - 8));
    ctx.lineTo(Math.cos(a) * (outerR + 6), Math.sin(a) * (outerR + 6));
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws customizable cover centerpiece emblem:
 * - "seal": Official Kamitsubaki Wiki octagonal dot-matrix foil seal
 * - "star": Observatory celestial compass rose with miniature official seal
 * - "prism": V.W.P geometric five-point witch prism with miniature official seal
 * - "minimal": Clean embossed observatory rule leaving generous room for DIY cover stickers
 */
function drawCoverEmblem(ctx, cx, cy, size, images, foilPalette, accentHex, emblemType = 'seal') {
  if (emblemType === 'minimal') {
    ctx.save();
    ctx.strokeStyle = rgba(foilPalette.mid, 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 170, cy);
    ctx.lineTo(cx - 32, cy);
    ctx.moveTo(cx + 32, cy);
    ctx.lineTo(cx + 170, cy);
    ctx.stroke();

    const logoImg = images?.get('/brand/main-logo-dark.svg');
    if (logoImg) {
      drawTintedLogo(ctx, logoImg, cx - 22, cy - 22, 44, 44, foilPalette.light, 0.85);
    }
    ctx.fillStyle = rgba(foilPalette.light, 0.65);
    ctx.font = `700 17px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('OBSERVATORY ARCHIVE EDITION', cx, cy + 40);
    ctx.restore();
    return;
  }

  if (emblemType === 'star') {
    ctx.save();
    ctx.translate(cx, cy);
    const r = size * 0.48;
    ctx.strokeStyle = rgba(foilPalette.mid, 0.82);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = rgba(foilPalette.light, 0.44);
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.stroke();

    // 8-point celestial compass spikes
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? r * 1.08 : r * 0.78;
      const base = i % 2 === 0 ? 18 : 11;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(base, -r * 0.28);
      ctx.lineTo(0, -r * 0.22);
      ctx.closePath();
      ctx.fillStyle = foilPalette.light;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(-base, -r * 0.28);
      ctx.lineTo(0, -r * 0.22);
      ctx.closePath();
      ctx.fillStyle = foilPalette.dark;
      ctx.fill();
      ctx.restore();
    }

    // Fine degree ticks
    ctx.strokeStyle = rgba(foilPalette.light, 0.6);
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI * 2) / 36;
      const r0 = i % 3 === 0 ? r - 14 : r - 7;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }

    const logoImg = images?.get('/brand/main-logo-dark.svg');
    if (logoImg) {
      drawTintedLogo(ctx, logoImg, -52, -52, 104, 104, foilPalette.light, 0.94);
    }
    ctx.restore();
    return;
  }

  if (emblemType === 'prism') {
    ctx.save();
    ctx.translate(cx, cy);
    const r = size * 0.49;

    // Outer nested diamond prisms
    const drawPoly = (sides, rad, rot, stroke, lw) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i * Math.PI * 2) / sides + rot;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    };

    drawPoly(5, r, -Math.PI / 2, foilPalette.light, 3.2);
    drawPoly(5, r * 0.78, Math.PI / 2, rgba(foilPalette.mid, 0.72), 2);
    drawPoly(10, r * 0.92, -Math.PI / 2, rgba(foilPalette.light, 0.28), 1.4);

    // Pentagram chords + 5 witch constellation nodes
    ctx.strokeStyle = rgba(foilPalette.mid, 0.56);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a1 = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const a2 = (((i + 2) % 5) * Math.PI * 2) / 5 - Math.PI / 2;
      ctx.moveTo(Math.cos(a1) * r, Math.sin(a1) * r);
      ctx.lineTo(Math.cos(a2) * r, Math.sin(a2) * r);
    }
    ctx.stroke();

    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      ctx.fillStyle = foilPalette.light;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    const logoImg = images?.get('/brand/main-logo-dark.svg');
    if (logoImg) {
      drawTintedLogo(ctx, logoImg, -56, -56, 112, 112, foilPalette.light, 0.96);
    }
    ctx.restore();
    return;
  }

  // Default: Official Kamitsubaki Wiki octagonal dot-matrix foil seal
  drawOfficialKamitsubakiFoilEmblem(ctx, cx, cy, size, images, foilPalette, accentHex);
}

/**
 * Draws metallic corner protectors with specular sheen & rivets on outer hardcover corners.
 */
function drawCornerHardware(ctx, hardwareKey, side) {
  if (!hardwareKey || hardwareKey === 'none') return;
  const palettes = {
    brass: { a: '#f4dc98', b: '#c89b3c', c: '#7c5716', rivet: '#fff3c8' },
    silver: { a: '#f4f7fc', b: '#b8c4d9', c: '#66758f', rivet: '#ffffff' },
    dark: { a: '#505768', b: '#2b303d', c: '#11141c', rivet: '#7a8499' },
  };
  const pal = palettes[hardwareKey];
  if (!pal) return;

  const drawCorner = (isTop) => {
    ctx.save();
    const cx = side === 'right' ? PAGE_W : 0;
    const cy = isTop ? 0 : PAGE_H;
    ctx.translate(cx, cy);
    ctx.scale(side === 'right' ? -1 : 1, isTop ? 1 : -1);

    const arm = 128;
    const thick = 34;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 4;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(arm, 0);
    ctx.lineTo(arm - 14, thick);
    ctx.lineTo(thick + 14, thick);
    ctx.arcTo(thick, thick, thick, thick + 14, 14);
    ctx.lineTo(thick, arm - 14);
    ctx.lineTo(0, arm);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, 0, arm * 0.9, arm * 0.9);
    grad.addColorStop(0, pal.a);
    grad.addColorStop(0.45, pal.b);
    grad.addColorStop(1, pal.c);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Two embossed rivets
    for (const [rx, ry] of [[arm - 26, 17], [17, arm - 26], [24, 24]]) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.arc(rx + 1, ry + 1.5, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.rivet;
      ctx.beginPath();
      ctx.arc(rx, ry, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  drawCorner(true);
  drawCorner(false);
}

/**
 * Draws a woven vertical elastic journal strap wrapping around the outer cover edge.
 */
function drawElasticBand(ctx, bandKey, accentHex, side) {
  const hex = resolveBandHex(bandKey, accentHex);
  if (!hex) return;
  const bw = 58;
  const bx = side === 'right' ? PAGE_W - 148 : 90;

  ctx.save();
  // Soft drop shadow cast onto the leather
  ctx.shadowColor = 'rgba(0, 0, 0, 0.46)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = side === 'right' ? -4 : 4;
  ctx.shadowOffsetY = 0;

  const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  grad.addColorStop(0, rgba(hex, 0.92));
  grad.addColorStop(0.18, hex);
  grad.addColorStop(0.82, hex);
  grad.addColorStop(1, rgba('#000000', 0.35));
  ctx.fillStyle = hex;
  ctx.fillRect(bx, 0, bw, PAGE_H);
  ctx.shadowColor = 'transparent';

  // Woven horizontal ribbing texture
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  for (let y = 0; y < PAGE_H; y += 6) {
    ctx.fillRect(bx, y, bw, 2);
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.fillRect(bx, 0, 3, PAGE_H);
  ctx.fillRect(bx + bw - 3, 0, 3, PAGE_H);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(bx + 6, 0, 2, PAGE_H);
  ctx.fillRect(bx + bw - 8, 0, 2, PAGE_H);
  ctx.restore();
}

/**
 * Draws a translucent hand-torn washi tape strip in 4 customizable journal patterns.
 */
function drawWashiTapeStrip(ctx, cx, cy, w, h, angle, washiStyle, accentHex) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  const hw = w / 2;
  const hh = h / 2;
  const teeth = 5;

  ctx.beginPath();
  ctx.moveTo(-hw, -hh);
  ctx.lineTo(hw, -hh);
  for (let i = 0; i <= teeth; i++) {
    const ty = -hh + (h * i) / teeth;
    const tx = hw + (i % 2 === 0 ? 0 : -6);
    ctx.lineTo(tx, ty);
  }
  ctx.lineTo(-hw, hh);
  for (let i = teeth; i >= 0; i--) {
    const ty = -hh + (h * i) / teeth;
    const tx = -hw + (i % 2 === 0 ? 0 : 6);
    ctx.lineTo(tx, ty);
  }
  ctx.closePath();

  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.84;

  if (washiStyle === 'stars') {
    ctx.fillStyle = '#283666';
    ctx.fillRect(-hw - 8, -hh - 4, w + 16, h + 8);
    ctx.fillStyle = '#f8e39d';
    for (let sx = -hw + 14; sx < hw - 8; sx += 24) {
      const sy = ((Math.abs(sx) * 7) % 3 - 1) * (hh * 0.42);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (washiStyle === 'stripe') {
    ctx.fillStyle = '#f7f3ea';
    ctx.fillRect(-hw - 8, -hh - 4, w + 16, h + 8);
    for (let sx = -hw - h; sx < hw + h; sx += 26) {
      ctx.fillStyle = (Math.round(sx / 26) % 2 === 0) ? '#d95462' : '#4860d8';
      ctx.beginPath();
      ctx.moveTo(sx, -hh - 4);
      ctx.lineTo(sx + 10, -hh - 4);
      ctx.lineTo(sx - 8, hh + 4);
      ctx.lineTo(sx - 18, hh + 4);
      ctx.closePath();
      ctx.fill();
    }
  } else if (washiStyle === 'oshi') {
    const g = ctx.createLinearGradient(-hw, 0, hw, 0);
    g.addColorStop(0, rgba(accentHex, 0.78));
    g.addColorStop(0.5, rgba(accentHex, 0.56));
    g.addColorStop(1, rgba(accentHex, 0.82));
    ctx.fillStyle = g;
    ctx.fillRect(-hw - 8, -hh - 4, w + 16, h + 8);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 1.5;
    for (let sx = -hw; sx < hw; sx += 18) {
      ctx.beginPath();
      ctx.moveTo(sx, -hh);
      ctx.lineTo(sx + 10, hh);
      ctx.stroke();
    }
  } else {
    // Classic journal grid washi
    ctx.fillStyle = '#e2efe7';
    ctx.fillRect(-hw - 8, -hh - 4, w + 16, h + 8);
    ctx.strokeStyle = 'rgba(54, 114, 88, 0.34)';
    ctx.lineWidth = 1.2;
    for (let sx = -hw; sx < hw; sx += 12) {
      ctx.beginPath();
      ctx.moveTo(sx, -hh);
      ctx.lineTo(sx, hh);
      ctx.stroke();
    }
    for (let sy = -hh; sy <= hh; sy += 12) {
      ctx.beginPath();
      ctx.moveTo(-hw, sy);
      ctx.lineTo(hw, sy);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(20, 20, 24, 0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws up to 12 curated Kamitsubaki die-cut travel stickers on the front hardcover leather,
 * carefully staggered around the edges so they decorate richly without obscuring title or emblem.
 */
function drawCoverStickers(ctx, model, images) {
  const stickers = model.design.coverStickers || [];
  if (!stickers.length) return;
  const accent = model.identity.accentColor || '#e85d75';
  const logoDark = images?.get('/brand/main-logo-dark.svg');

  const withDieCutShadow = (fn) => {
    ctx.save();
    ctx.shadowColor = 'rgba(4, 6, 14, 0.42)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 6;
    fn();
    ctx.restore();
  };

  for (const key of stickers) {
    ctx.save();
    if (key === 'kamitsubaki-oct') {
      ctx.translate(822, 392);
      ctx.rotate(0.16);
      withDieCutShadow(() => {
        ctx.fillStyle = '#faf7f0';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          const px = Math.cos(a) * 74;
          const py = Math.sin(a) * 74;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      });
      ctx.fillStyle = '#cf4858';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = Math.cos(a) * 63;
        const py = Math.sin(a) * 63;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      if (logoDark) ctx.drawImage(logoDark, -42, -42, 84, 84);
    } else if (key === 'kaf-bloom') {
      ctx.translate(216, 404);
      ctx.rotate(-0.18);
      withDieCutShadow(() => {
        ctx.fillStyle = '#fbf8f2';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          ctx.arc(Math.cos(a) * 32, Math.sin(a) * 32, 36, 0, Math.PI * 2);
        }
        ctx.fill();
      });
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.fillStyle = i % 2 === 0 ? '#e85d75' : '#f18296';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 26, Math.sin(a) * 26, 26, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(0, 0, 17, 0, Math.PI * 2);
      ctx.fill();
    } else if (key === 'vwp-witches') {
      ctx.translate(226, 1112);
      ctx.rotate(-0.14);
      withDieCutShadow(() => {
        roundRectPath(ctx, -96, -42, 192, 84, 18);
        ctx.fillStyle = '#fbf8f2';
        ctx.fill();
      });
      roundRectPath(ctx, -88, -34, 176, 68, 12);
      ctx.fillStyle = '#25316d';
      ctx.fill();
      ctx.strokeStyle = '#e5c168';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#f9e3a6';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 32px ${FONT_ZINE_DISPLAY}`;
      ctx.fillText('V.W.P', 0, -6);
      ctx.font = `700 11px ${FONT_ZINE_MONO}`;
      ctx.fillText('VIRTUAL WITCH PHENOMENON', 0, 20);
    } else if (key === 'hello-tag') {
      ctx.translate(770, 1084);
      ctx.rotate(-0.12);
      withDieCutShadow(() => {
        roundRectPath(ctx, -98, -60, 196, 120, 16);
        ctx.fillStyle = '#faf7f0';
        ctx.fill();
      });
      roundRectPath(ctx, -90, -52, 180, 104, 11);
      ctx.fillStyle = '#cf5650';
      ctx.fill();
      roundRectPath(ctx, -84, -14, 168, 56, 6);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 22px ${FONT_ZINE_DISPLAY}`;
      ctx.fillText('HELLO', 0, -33);
      ctx.fillStyle = '#18181b';
      ctx.font = `700 24px ${FONT_ZINE_HAND}`;
      ctx.fillText(truncateText(ctx, model.identity.helloName || 'OBSERVER', 152), 0, 16);
    } else if (key === 'city-ticket') {
      ctx.translate(206, 874);
      ctx.rotate(0.14);
      withDieCutShadow(() => {
        roundRectPath(ctx, -104, -52, 208, 104, 14);
        ctx.fillStyle = '#faf7f0';
        ctx.fill();
      });
      roundRectPath(ctx, -96, -44, 192, 88, 9);
      ctx.fillStyle = '#e7effa';
      ctx.fill();
      ctx.fillStyle = '#245299';
      ctx.fillRect(-96, -44, 192, 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 12px ${FONT_ZINE_MONO}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('KAMITSUBAKI CITY PASS', -84, -32);
      ctx.fillStyle = '#1b2b4a';
      ctx.font = `800 24px ${FONT_ZINE_SANS}`;
      ctx.fillText('神椿市電鉄', -84, 4);
      ctx.font = `700 13px ${FONT_ZINE_MONO}`;
      ctx.fillText('SECTOR 01 → ∞', -84, 30);
    } else if (key === 'cassette') {
      ctx.translate(828, 608);
      ctx.rotate(-0.13);
      withDieCutShadow(() => {
        roundRectPath(ctx, -84, -56, 168, 112, 16);
        ctx.fillStyle = '#faf7f0';
        ctx.fill();
      });
      roundRectPath(ctx, -76, -48, 152, 96, 10);
      ctx.fillStyle = '#1d2029';
      ctx.fill();
      roundRectPath(ctx, -64, -36, 128, 42, 6);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.fillStyle = '#18181b';
      ctx.font = `700 12px ${FONT_ZINE_MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText('SIDE A · MIDNIGHT', 0, -19);
      for (const rx of [-30, 30]) {
        ctx.fillStyle = '#faf7f0';
        ctx.beginPath();
        ctx.arc(rx, 16, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1d2029';
        ctx.beginPath();
        ctx.arc(rx, 16, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (key === 'star-chart') {
      ctx.translate(198, 628);
      ctx.rotate(0.11);
      withDieCutShadow(() => {
        ctx.fillStyle = '#faf7f0';
        ctx.beginPath();
        ctx.arc(0, 0, 68, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = '#251e4a';
      ctx.beginPath();
      ctx.arc(0, 0, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e8d08e';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.moveTo(-50, 0);
      ctx.lineTo(50, 0);
      ctx.moveTo(0, -50);
      ctx.lineTo(0, 50);
      ctx.stroke();
      ctx.fillStyle = '#fff3c4';
      for (const [sx, sy, sr] of [[-18, -16, 4], [22, -10, 3], [10, 20, 4.5], [-20, 18, 2.5], [0, 0, 5]]) {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (key === 'live-pass') {
      ctx.translate(392, 1184);
      ctx.rotate(0.06);
      withDieCutShadow(() => {
        roundRectPath(ctx, -96, -38, 192, 76, 14);
        ctx.fillStyle = '#faf7f0';
        ctx.fill();
      });
      roundRectPath(ctx, -88, -30, 176, 60, 9);
      ctx.fillStyle = '#db2777';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 24px ${FONT_ZINE_DISPLAY}`;
      ctx.fillText('ALL ACCESS', 0, -6);
      ctx.font = `700 11px ${FONT_ZINE_MONO}`;
      ctx.fillText('KAMITSUBAKI LIVE PASS', 0, 17);
    } else if (key === 'vinyl-disc') {
      ctx.translate(824, 860);
      ctx.rotate(0.18);
      withDieCutShadow(() => {
        ctx.fillStyle = '#faf7f0';
        ctx.beginPath();
        ctx.arc(0, 0, 72, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = '#181a20';
      ctx.beginPath();
      ctx.arc(0, 0, 62, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.6;
      for (const rr of [52, 42, 34]) {
        ctx.beginPath();
        ctx.arc(0, 0, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (key === 'washi-tape') {
      drawWashiTapeStrip(ctx, 250, 258, 220, 44, -0.25, model.design.washiStyle, accent);
    } else if (key === 'wax-mini') {
      ctx.translate(650, 1184);
      ctx.rotate(-0.08);
      withDieCutShadow(() => {
        ctx.fillStyle = '#b45309';
        ctx.beginPath();
        ctx.arc(0, 0, 42, 0, Math.PI * 2);
        ctx.fill();
      });
      const g = ctx.createRadialGradient(-10, -10, 4, 0, 0, 42);
      g.addColorStop(0, '#f7d582');
      g.addColorStop(0.65, '#c78a29');
      g.addColorStop(1, '#7c4c0f');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 245, 210, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#4a2b06';
      ctx.font = `900 22px ${FONT_ZINE_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 1);
    } else if (key === 'cat-signal') {
      ctx.translate(790, 256);
      ctx.rotate(0.11);
      withDieCutShadow(() => {
        roundRectPath(ctx, -84, -34, 168, 68, 14);
        ctx.fillStyle = '#faf7f0';
        ctx.fill();
      });
      roundRectPath(ctx, -76, -26, 152, 52, 9);
      ctx.fillStyle = '#14191f';
      ctx.fill();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-62, 6);
      ctx.lineTo(-42, 6);
      ctx.lineTo(-32, -12);
      ctx.lineTo(-20, 16);
      ctx.lineTo(-8, -8);
      ctx.lineTo(4, 6);
      ctx.lineTo(62, 6);
      ctx.stroke();
      ctx.fillStyle = '#a7f3d0';
      ctx.font = `700 10px ${FONT_ZINE_MONO}`;
      ctx.textAlign = 'right';
      ctx.fillText('SIGNAL ON', 64, -12);
    }
    ctx.restore();
  }
}

/**
 * Generates a woven bookmark ribbon with V-notched swallowtail cut for the 3D scene.
 */
export function createBookmarkRibbonCanvas(ribbonKey, accentHex) {
  const hex = resolveRibbonHex(ribbonKey, accentHex) || '#b93146';
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 384;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(114, 0);
  ctx.lineTo(114, 368);
  ctx.lineTo(64, 318);
  ctx.lineTo(14, 368);
  ctx.closePath();

  ctx.save();
  ctx.clip();
  const g = ctx.createLinearGradient(14, 0, 114, 0);
  g.addColorStop(0, rgba(hex, 0.85));
  g.addColorStop(0.25, hex);
  g.addColorStop(0.55, hex);
  g.addColorStop(1, rgba('#000000', 0.42));
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, 128, 384);

  // Subtle satin diagonal weave sheen
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  for (let y = -128; y < 440; y += 10) {
    ctx.beginPath();
    ctx.moveTo(14, y);
    ctx.lineTo(114, y + 36);
    ctx.lineTo(114, y + 40);
    ctx.lineTo(14, y + 4);
    ctx.closePath();
    ctx.fill();
  }

  // Woven edge trim lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(22, 0, 2.5, 370);
  ctx.fillRect(103.5, 0, 2.5, 370);
  ctx.restore();

  return c;
}

export function renderCoverCanvas(model, _copy, { isBack = false, images = null } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas };

  const accent = model.identity.accentColor || '#e85d75';
  const coverPal = resolveCoverPalette(model.design.coverColor, accent);
  const foilPal = resolveFoilPalette(model.design.foilStyle, accent);
  const side = isBack ? 'left' : 'right';

  ctx.save();
  passportSheetPath(ctx, 0, 0, PAGE_W, PAGE_H, side, 56, 10);
  ctx.clip();

  const grad = ctx.createLinearGradient(0, 0, PAGE_W, PAGE_H);
  grad.addColorStop(0, coverPal.top);
  grad.addColorStop(0.52, coverPal.mid);
  grad.addColorStop(1, coverPal.bot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  const leatherPat = ctx.createPattern(getOrganicLeatherTile(), 'repeat');
  if (leatherPat) {
    ctx.fillStyle = leatherPat;
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  }

  const sheen = ctx.createRadialGradient(PAGE_W * 0.28, PAGE_H * 0.2, 40, PAGE_W * 0.45, PAGE_H * 0.45, PAGE_W * 0.95);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  sheen.addColorStop(0.6, 'rgba(255, 255, 255, 0.0)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Stitched perimeter thread
  ctx.save();
  passportSheetPath(ctx, 18, 18, PAGE_W - 36, PAGE_H - 36, side, 42, 6);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.lineWidth = 3;
  ctx.setLineDash([9, 7]);
  ctx.stroke();

  passportSheetPath(ctx, 18, 17, PAGE_W - 36, PAGE_H - 36, side, 42, 6);
  ctx.strokeStyle = coverPal.stitch;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Vertical embossed spine groove
  const grooveX = isBack ? PAGE_W - 72 : 72;
  const gGrad = ctx.createLinearGradient(grooveX - 16, 0, grooveX + 18, 0);
  gGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  gGrad.addColorStop(0.38, 'rgba(4, 7, 18, 0.52)');
  gGrad.addColorStop(0.56, 'rgba(4, 7, 18, 0.35)');
  gGrad.addColorStop(0.74, 'rgba(255, 255, 255, 0.1)');
  gGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gGrad;
  ctx.fillRect(grooveX - 16, 0, 34, PAGE_H);

  const centerX = isBack ? PAGE_W * 0.47 : PAGE_W * 0.535;
  const logoDark = images?.get('/brand/main-logo-dark.svg');
  const longLogoDark = images?.get('/brand/kamitsubakiwiki-long-dark.svg');

  if (isBack) {
    if (logoDark) {
      drawTintedLogo(ctx, logoDark, centerX - 180, PAGE_H * 0.44 - 180, 360, 360, '#070c1c', 0.36);
      drawTintedLogo(ctx, logoDark, centerX - 182, PAGE_H * 0.44 - 182, 360, 360, foilPal.light, 0.16);
    }
    if (longLogoDark) {
      const lw = 340;
      const lh = Math.round((lw * 400) / 1577);
      drawTintedLogo(ctx, longLogoDark, centerX - lw / 2, PAGE_H - 176, lw, lh, foilPal.light, 0.38);
    }
    ctx.restore();
    return { canvas };
  }

  const makeFoilGrad = (yTop, yBot) => {
    const fg = ctx.createLinearGradient(centerX - 220, yTop, centerX + 220, yBot);
    fg.addColorStop(0, foilPal.light);
    fg.addColorStop(0.45, foilPal.mid);
    fg.addColorStop(0.75, foilPal.dark);
    fg.addColorStop(1, foilPal.light);
    return fg;
  };

  const drawStampedText = (text, x, y, font, align, fill) => {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(6, 10, 24, 0.55)';
    ctx.fillText(text, x, y + 2.5);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
    ctx.restore();
  };

  // Top header
  if (logoDark) {
    drawTintedLogo(ctx, logoDark, 116, 115, 28, 28, foilPal.light, 0.92);
    drawStampedText('神椿观测站', 152, 118, `700 21px ${FONT_ZINE_SANS}`, 'left', foilPal.light);
  } else {
    drawStampedText('KAMITSUBAKI', 118, 118, `700 21px ${FONT_ZINE_SANS}`, 'left', foilPal.light);
  }
  const topRightTag = model.identity.sinceDate ? `EST.${model.identity.sinceYear}` : `NO.${model.identity.observerUid}`;
  const hasBand = Boolean(resolveBandHex(model.design.elasticBand, accent));
  drawStampedText(topRightTag, hasBand ? PAGE_W - 172 : PAGE_W - 72, 118, `700 20px ${FONT_ZINE_MONO}`, 'right', foilPal.mid);

  drawStampedText('OBSERVER', centerX, 110, `800 72px ${FONT_ZINE_DISPLAY}`, 'center', makeFoilGrad(110, 190));
  drawStampedText('PASSPORT', centerX, 192, `800 72px ${FONT_ZINE_DISPLAY}`, 'center', makeFoilGrad(192, 272));
  drawStampedText('KAMITSUBAKI OBSERVATORY  ·  観測者旅券', centerX, 284, `600 17px ${FONT_ZINE_SANS}`, 'center', rgba(foilPal.light, 0.72));

  // Center Customizable Emblem (Seal / Star Compass / Witch Prism / Minimal)
  drawCoverEmblem(ctx, centerX, 744, 466, images, foilPal, accent, model.design.coverEmblem);

  // Personalized bottom cover motto + Observer No.
  const motto = truncateText(ctx, model.design.coverMotto || 'OBSERVER. FOREVER.', PAGE_W - 220);
  drawStampedText(motto, centerX, PAGE_H - 150, `700 22px ${FONT_ZINE_MONO}`, 'center', foilPal.light);
  drawStampedText(
    `NO. ${model.identity.observerUid}  ·  KAMITSUBAKI.WIKI`,
    centerX,
    PAGE_H - 112,
    `600 15px ${FONT_ZINE_MONO}`,
    'center',
    rgba(foilPal.mid, 0.65),
  );

  ctx.restore();
  return { canvas };
}

// ---------- Open-Book Spread Frame (Follows Custom Leather Color!) ----------

function drawPassportSpreadPageFrame(ctx, paperHex, side, model, images = null) {
  const coverPal = resolveCoverPalette(model.design.coverColor, model.identity.accentColor);
  const bezelColor = coverPal.bezel;
  const bezelStroke = coverPal.bezelStroke;
  const collageStyle = model.design.collageStyle || 'editorial';
  const theme = COLLAGE_THEMES[collageStyle] || COLLAGE_THEMES.editorial;

  ctx.clearRect(0, 0, PAGE_W, PAGE_H);
  ctx.save();

  passportSheetPath(ctx, 0, 0, PAGE_W, PAGE_H, side, 56, 4);
  ctx.clip();
  ctx.fillStyle = bezelColor;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.strokeStyle = bezelStroke;
  ctx.lineWidth = 3;
  ctx.stroke();

  const topInset = 11;
  const botInset = 13;
  const outerInset = 14;
  for (let layer = 3; layer >= 1; layer--) {
    const off = layer * 2.4;
    const lx = side === 'left' ? outerInset - off : 0;
    const lw = PAGE_W - outerInset + off;
    const ly = topInset + (3 - layer) * 0.6;
    const lh = PAGE_H - topInset - botInset + off * 0.7;
    passportSheetPath(ctx, lx, ly, lw, lh, side, 45, 2);
    ctx.fillStyle = layer % 2 === 0 ? '#dcd7cc' : '#cbc5b8';
    ctx.fill();
  }

  const sheetX = side === 'left' ? outerInset : 0;
  const sheetY = topInset;
  const sheetW = PAGE_W - outerInset;
  const sheetH = PAGE_H - topInset - botInset;

  ctx.save();
  passportSheetPath(ctx, sheetX, sheetY, sheetW, sheetH, side, 42, 0);
  ctx.clip();

  const paperStyle = model.design.paperStyle || 'cream';
  const isNeutralCream =
    paperHex.toLowerCase().startsWith('#f') ||
    paperHex.toLowerCase().startsWith('#e');
  let resolvedPaper = paperHex;
  if (isNeutralCream) {
    if (collageStyle === 'y2k') resolvedPaper = '#eef3fc';
    else if (collageStyle === 'botanical') resolvedPaper = '#f6efe2';
    else if (paperStyle === 'vintage') resolvedPaper = '#eadec6';
    else if (paperStyle === 'grid') resolvedPaper = '#f5f6f3';
  }

  ctx.fillStyle = resolvedPaper;
  ctx.fillRect(sheetX, sheetY, sheetW, sheetH);

  // User-customizable Collage Background Image (site gallery art or uploaded photo!)
  const bgSrc = model.design.pageBgImage || '';
  const bgOpacity = Math.max(0, Math.min(45, Number(model.design.pageBgOpacity ?? 18))) / 100;
  if (bgSrc && bgOpacity > 0.005 && images?.get(bgSrc)) {
    ctx.save();
    ctx.globalAlpha = bgOpacity;
    drawCoverImage(ctx, images.get(bgSrc), sheetX, sheetY, sheetW, sheetH, 0.35);
    ctx.restore();
    // Subtle paper tint veil so collage foreground & typography stay crisp
    ctx.fillStyle = isNeutralCream ? 'rgba(247, 243, 234, 0.24)' : 'rgba(12, 14, 22, 0.28)';
    ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
  }

  // Customizable Journal Paper Texture Overlay (Blueprint Grid, Bullet Dot, or Vintage Kraft Edge)
  if (paperStyle === 'grid' || collageStyle === 'y2k') {
    ctx.save();
    ctx.strokeStyle =
      collageStyle === 'y2k'
        ? isNeutralCream
          ? 'rgba(56, 114, 232, 0.14)'
          : 'rgba(125, 211, 252, 0.16)'
        : isNeutralCream
          ? 'rgba(54, 98, 168, 0.11)'
          : 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    const step = collageStyle === 'y2k' ? 40 : 34;
    ctx.beginPath();
    for (let gx = sheetX + step; gx < sheetX + sheetW; gx += step) {
      ctx.moveTo(gx, sheetY);
      ctx.lineTo(gx, sheetY + sheetH);
    }
    for (let gy = sheetY + step; gy < sheetY + sheetH; gy += step) {
      ctx.moveTo(sheetX, gy);
      ctx.lineTo(sheetX + sheetW, gy);
    }
    ctx.stroke();
    ctx.restore();
  } else if (paperStyle === 'dot') {
    ctx.save();
    ctx.fillStyle = isNeutralCream ? 'rgba(34, 40, 58, 0.16)' : 'rgba(255, 255, 255, 0.25)';
    const step = 34;
    for (let gy = sheetY + step; gy < sheetY + sheetH - 12; gy += step) {
      for (let gx = sheetX + step; gx < sheetX + sheetW - 12; gx += step) {
        ctx.fillRect(gx - 1.2, gy - 1.2, 2.4, 2.4);
      }
    }
    ctx.restore();
  } else if (paperStyle === 'vintage' || collageStyle === 'botanical') {
    const vig = ctx.createRadialGradient(
      sheetX + sheetW * 0.5,
      sheetY + sheetH * 0.5,
      sheetW * 0.28,
      sheetX + sheetW * 0.5,
      sheetY + sheetH * 0.5,
      sheetH * 0.65,
    );
    vig.addColorStop(0, 'rgba(130, 88, 36, 0)');
    vig.addColorStop(1, collageStyle === 'botanical' ? 'rgba(94, 118, 86, 0.12)' : 'rgba(116, 76, 28, 0.13)');
    ctx.fillStyle = vig;
    ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
  }

  // Distinct Collage Art Style Edge Framing
  if (collageStyle === 'noir') {
    ctx.save();
    const edgeX = side === 'left' ? sheetX + 14 : sheetX + sheetW - 36;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
    ctx.fillRect(edgeX - 4, sheetY, 30, sheetH);
    ctx.fillStyle = isNeutralCream ? 'rgba(20, 22, 32, 0.25)' : 'rgba(255, 255, 255, 0.22)';
    for (let py = sheetY + 34; py < sheetY + sheetH - 34; py += 58) {
      roundRectPath(ctx, edgeX + 2, py, 18, 28, 4);
      ctx.fill();
    }
    ctx.restore();
  } else if (collageStyle === 'y2k') {
    ctx.save();
    ctx.strokeStyle = isNeutralCream ? 'rgba(37, 99, 235, 0.35)' : 'rgba(125, 211, 252, 0.42)';
    ctx.lineWidth = 2;
    const cx = side === 'left' ? sheetX + 44 : sheetX + sheetW - 44;
    for (const cy of [sheetY + 44, sheetY + sheetH - 44]) {
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy);
      ctx.lineTo(cx + 12, cy);
      ctx.moveTo(cx, cy - 12);
      ctx.lineTo(cx, cy + 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  void theme;

  const pat = ctx.createPattern(getPaperGrainTile(), 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
  }

  const gutterW = 86;
  if (side === 'left') {
    const gx = PAGE_W - gutterW;
    const g = ctx.createLinearGradient(gx, 0, PAGE_W, 0);
    g.addColorStop(0, 'rgba(20, 18, 15, 0)');
    g.addColorStop(0.62, 'rgba(20, 18, 15, 0.045)');
    g.addColorStop(0.92, 'rgba(16, 15, 14, 0.14)');
    g.addColorStop(1, 'rgba(12, 16, 32, 0.28)');
    ctx.fillStyle = g;
    ctx.fillRect(gx, sheetY, gutterW, sheetH);
    ctx.fillStyle = bezelColor;
    ctx.fillRect(PAGE_W - 3, sheetY, 3, sheetH);
  } else {
    const g = ctx.createLinearGradient(0, 0, gutterW, 0);
    g.addColorStop(0, 'rgba(12, 16, 32, 0.28)');
    g.addColorStop(0.08, 'rgba(16, 15, 14, 0.14)');
    g.addColorStop(0.38, 'rgba(20, 18, 15, 0.045)');
    g.addColorStop(1, 'rgba(20, 18, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, sheetY, gutterW, sheetH);
    ctx.fillStyle = bezelColor;
    ctx.fillRect(0, sheetY, 3, sheetH);
  }

  ctx.restore();
  ctx.restore();
}

function drawZineChapterPill(ctx, number, label, { side = 'left', dark = false, images = null } = {}) {
  const x = side === 'left' ? 84 : 78;
  const y = 74;
  ctx.save();
  roundRectPath(ctx, x, y, 82, 36, 18);
  ctx.fillStyle = dark ? '#f5f2ea' : '#18181b';
  ctx.fill();

  const logo = images?.get('/brand/main-logo-dark.svg');
  if (logo) {
    drawTintedLogo(ctx, logo, x + 12, y + 8, 20, 20, dark ? '#18181b' : '#ffffff', 0.95);
    ctx.fillStyle = dark ? '#18181b' : '#ffffff';
    ctx.font = `700 17px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), x + 39, y + 19);
  } else {
    ctx.fillStyle = dark ? '#18181b' : '#ffffff';
    ctx.font = `700 17px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`◈ ${number}`, x + 41, y + 19);
  }

  ctx.fillStyle = dark ? 'rgba(245, 242, 234, 0.84)' : '#27272a';
  ctx.font = `700 19px ${FONT_ZINE_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 98, y + 19);
  ctx.restore();
}

// ---------- Portrait Renderer (Supports 3 Custom Styles: Halftone, Color Film, Monochrome) ----------

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function drawFallbackPortraitArt(sctx, gridW, gridH) {
  const bg = sctx.createLinearGradient(0, 0, 0, gridH);
  bg.addColorStop(0, '#7888bb');
  bg.addColorStop(1, '#c8d0e8');
  sctx.fillStyle = bg;
  sctx.fillRect(0, 0, gridW, gridH);

  sctx.fillStyle = '#1e2230';
  sctx.beginPath();
  sctx.arc(gridW * 0.5, gridH * 0.44, gridW * 0.36, 0, Math.PI * 2);
  sctx.fill();
  sctx.fillRect(gridW * 0.2, gridH * 0.44, gridW * 0.6, gridH * 0.36);

  sctx.fillStyle = '#faf8f5';
  sctx.beginPath();
  sctx.arc(gridW * 0.5, gridH * 0.48, gridW * 0.24, 0, Math.PI * 2);
  sctx.fill();

  sctx.fillStyle = '#252a3a';
  sctx.beginPath();
  sctx.arc(gridW * 0.5, gridH * 0.34, gridW * 0.26, Math.PI * 0.95, Math.PI * 2.05);
  sctx.fill();

  sctx.fillStyle = '#1a1e2c';
  sctx.beginPath();
  sctx.arc(gridW * 0.41, gridH * 0.5, gridW * 0.048, 0, Math.PI * 2);
  sctx.arc(gridW * 0.59, gridH * 0.5, gridW * 0.048, 0, Math.PI * 2);
  sctx.fill();

  sctx.fillStyle = '#2a3045';
  sctx.beginPath();
  sctx.ellipse(gridW * 0.5, gridH * 0.96, gridW * 0.34, gridH * 0.22, 0, Math.PI, 0);
  sctx.fill();
}

function drawPassportPortrait(ctx, x, y, w, h, sourceImg, style = 'halftone', inkHex = '#4657eb', paperHex = '#f4f0e6') {
  if (style === 'color' || style === 'mono') {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, 6);
    ctx.clip();
    if (sourceImg) {
      if (style === 'mono') {
        const tmp = document.createElement('canvas');
        tmp.width = Math.round(w * 0.5);
        tmp.height = Math.round(h * 0.5);
        const tctx = tmp.getContext('2d', { willReadFrequently: true });
        if (tctx) {
          drawCoverImage(tctx, sourceImg, 0, 0, tmp.width, tmp.height, 0.2);
          const id = tctx.getImageData(0, 0, tmp.width, tmp.height);
          const px = id.data;
          for (let i = 0; i < px.length; i += 4) {
            const g = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
            // Subtle warm silver gelatin tone
            px[i] = Math.min(255, g + 6);
            px[i + 1] = Math.min(255, g + 3);
            px[i + 2] = Math.max(0, g - 4);
          }
          tctx.putImageData(id, 0, 0);
          ctx.drawImage(tmp, x, y, w, h);
        }
      } else {
        drawCoverImage(ctx, sourceImg, x, y, w, h, 0.2);
      }
    } else {
      const fb = document.createElement('canvas');
      fb.width = 240;
      fb.height = 260;
      const fctx = fb.getContext('2d');
      if (fctx) {
        drawFallbackPortraitArt(fctx, 240, 260);
        ctx.drawImage(fb, x, y, w, h);
      }
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(24, 24, 30, 0.22)';
    ctx.lineWidth = 3;
    roundRectPath(ctx, x, y, w, h, 6);
    ctx.stroke();
    return;
  }

  // Default: Duotone 4x4 Bayer Ordered-Dither Halftone Pop Portrait
  const gridW = 110;
  const gridH = Math.round((gridW * h) / w);
  const small = document.createElement('canvas');
  small.width = gridW;
  small.height = gridH;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  if (!sctx) return;

  sctx.fillStyle = '#ffffff';
  sctx.fillRect(0, 0, gridW, gridH);
  if (sourceImg) drawCoverImage(sctx, sourceImg, 0, 0, gridW, gridH, 0.2);
  else drawFallbackPortraitArt(sctx, gridW, gridH);

  const pixels = sctx.getImageData(0, 0, gridW, gridH);
  const d = pixels.data;
  const [ir, ig, ib] = hexToRgb(inkHex);
  const [pr, pg, pb] = hexToRgb(paperHex);

  const totalPx = gridW * gridH;
  const lums = new Float32Array(totalPx);
  let lumSum = 0;
  for (let i = 0; i < totalPx; i++) {
    const idx = i * 4;
    const alpha = d[idx + 3] / 255;
    const r = d[idx] * alpha + 96 * (1 - alpha);
    const g = d[idx + 1] * alpha + 108 * (1 - alpha);
    const b = d[idx + 2] * alpha + 170 * (1 - alpha);
    const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    lums[i] = l;
    lumSum += l;
  }
  const meanLum = lumSum / Math.max(1, totalPx);
  const gamma = meanLum > 0.05 && meanLum < 0.95 ? Math.log(0.5) / Math.log(meanLum) : 1.0;
  const clampedGamma = Math.max(0.55, Math.min(2.4, gamma));

  for (let py = 0; py < gridH; py++) {
    const bRow = BAYER_4X4[py & 3];
    for (let px = 0; px < gridW; px++) {
      const pIdx = py * gridW + px;
      const idx = pIdx * 4;
      let lum = Math.pow(lums[pIdx], clampedGamma);
      lum = Math.max(0, Math.min(1, (lum - 0.14) / 0.74));
      const threshold = (bRow[px & 3] + 0.5) / 16;
      const usePaper = lum > threshold;
      d[idx] = usePaper ? pr : ir;
      d[idx + 1] = usePaper ? pg : ig;
      d[idx + 2] = usePaper ? pb : ib;
      d[idx + 3] = 255;
    }
  }
  sctx.putImageData(pixels, 0, 0);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, x, y, w, h);
  ctx.strokeStyle = rgba(inkHex, 0.28);
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.restore();
}

function drawForeEdgePerforationText(ctx, word = 'KAMITSUBAKI', bezelColor = '#1d2d59') {
  ctx.save();
  const x = PAGE_W - 58;
  ctx.font = `800 32px ${FONT_ZINE_MONO}`;
  ctx.strokeStyle = 'rgba(24, 24, 30, 0.54)';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([2.5, 2.5]);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = word.split('');
  const startY = 278;
  const stepY = 44;
  chars.forEach((ch, idx) => {
    ctx.strokeText(ch, x, startY + idx * stepY);
  });
  ctx.setLineDash([]);

  ctx.fillStyle = bezelColor;
  ctx.beginPath();
  ctx.arc(PAGE_W - 14, 726, 15, Math.PI / 2, -Math.PI / 2);
  ctx.fill();
  ctx.restore();
}

function drawTornPaperRect(
  ctx,
  x,
  y,
  w,
  h,
  {
    fill = '#fffdf7',
    stroke = 'rgba(24, 24, 30, 0.14)',
    seed = 42,
    amp = 7,
    step = 26,
    roughTop = true,
    roughBottom = true,
    roughLeft = false,
    roughRight = false,
    shadow = true,
  } = {},
) {
  const rand = mulberry32(seed);
  ctx.save();
  if (shadow) {
    ctx.shadowColor = 'rgba(14, 16, 24, 0.2)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = 9;
  }
  ctx.beginPath();
  ctx.moveTo(x, y);
  if (roughTop) {
    for (let px = x + step; px < x + w; px += step) {
      ctx.lineTo(px, y + (rand() - 0.5) * amp * 2);
    }
  }
  ctx.lineTo(x + w, y);
  if (roughRight) {
    for (let py = y + step; py < y + h; py += step) {
      ctx.lineTo(x + w + (rand() - 0.5) * amp * 2, py);
    }
  }
  ctx.lineTo(x + w, y + h);
  if (roughBottom) {
    for (let px = x + w - step; px > x; px -= step) {
      ctx.lineTo(px, y + h + (rand() - 0.5) * amp * 2);
    }
  }
  ctx.lineTo(x, y + h);
  if (roughLeft) {
    for (let py = y + h - step; py > y; py -= step) {
      ctx.lineTo(x + (rand() - 0.5) * amp * 2, py);
    }
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  ctx.restore();
}

function drawFourPointSparkle(ctx, x, y, r, fill) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawHighlighterBand(ctx, x, y, w, h, colorHex, alpha = 0.28, angle = -0.02) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);
  ctx.fillStyle = rgba(colorHex, alpha);
  roundRectPath(ctx, -w / 2, -h / 2, w, h, h * 0.28);
  ctx.fill();
  ctx.restore();
}

function drawObserverStamp(
  ctx,
  cx,
  cy,
  r,
  { label, sub, color = '#4959f0', angle = 0, active = false, shape = 'circle', yearTag = '2026' },
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  if (!active) {
    // Clean, minimal archival crop marks so unstamped slots stay airy & uncluttered
    const box = r * 0.78;
    ctx.strokeStyle = 'rgba(38, 44, 66, 0.16)';
    ctx.lineWidth = 2;
    const corner = 18;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(sx * box, sy * (box - corner));
      ctx.lineTo(sx * box, sy * box);
      ctx.lineTo(sx * (box - corner), sy * box);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(38, 44, 66, 0.32)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.34)}px ${FONT_ZINE_SANS}`;
    ctx.fillText(label, 0, -10);
    ctx.font = `700 ${Math.round(r * 0.2)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(sub, 0, 22);
    ctx.restore();
    return;
  }

  // Big, Bold, High-Legibility Hand-Stamped Ink Visas (readable even in 3D view!)
  ctx.globalAlpha = 0.94;
  if (shape === 'diamond') {
    const d = r * 1.06;
    const drawD = (rad) => {
      ctx.beginPath();
      ctx.moveTo(0, -rad);
      ctx.lineTo(rad * 0.95, 0);
      ctx.lineTo(0, rad);
      ctx.lineTo(-rad * 0.95, 0);
      ctx.closePath();
    };
    drawD(d);
    ctx.fillStyle = rgba(color, 0.14);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.stroke();

    drawD(d - 12);
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(r * 0.42)}px ${FONT_ZINE_SANS}`;
    ctx.fillText(label, 0, -4);
    ctx.font = `700 ${Math.round(r * 0.21)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(sub, 0, 32);
  } else if (shape === 'rect') {
    const rw = r * 2.02;
    const rh = r * 1.48;
    roundRectPath(ctx, -rw / 2, -rh / 2, rw, rh, 14);
    ctx.fillStyle = rgba(color, 0.13);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.stroke();

    roundRectPath(ctx, -rw / 2 + 10, -rh / 2 + 10, rw - 20, rh - 20, 8);
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.18)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(`KMTB · ${yearTag}`, 0, -rh * 0.29);
    ctx.font = `900 ${Math.round(r * 0.44)}px ${FONT_ZINE_SANS}`;
    ctx.fillText(label, 0, 4);
    ctx.font = `700 ${Math.round(r * 0.21)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(sub, 0, rh * 0.31);
  } else if (shape === 'hex') {
    const drawHex = (rad) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };
    drawHex(r * 1.04);
    ctx.fillStyle = rgba(color, 0.14);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.stroke();

    drawHex(r * 0.87);
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(r * 0.43)}px ${FONT_ZINE_SANS}`;
    ctx.fillText(label, 0, -6);
    ctx.font = `700 ${Math.round(r * 0.21)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(`★ ${sub} ★`, 0, 32);
  } else {
    // Classic Bold Double-Ring Official Postal Seal
    ctx.fillStyle = rgba(color, 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.arc(0, 0, r + 2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r - 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = rgba(color, 0.55);
    ctx.beginPath();
    ctx.moveTo(-r + 16, -24);
    ctx.lineTo(r - 16, -24);
    ctx.moveTo(-r + 16, 26);
    ctx.lineTo(r - 16, 26);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.18)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(`★ ${yearTag} ★`, 0, -45);
    ctx.font = `900 ${Math.round(r * 0.44)}px ${FONT_ZINE_SANS}`;
    ctx.fillText(label, 0, 2);
    ctx.font = `700 ${Math.round(r * 0.21)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(sub, 0, 46);
  }

  ctx.restore();
}

// ---------- Overhanging 3D Stickers ----------

export function createPostcardStickerCanvas(subtitle = 'KAMITSUBAKI', images = null) {
  const c = document.createElement('canvas');
  c.width = 420;
  c.height = 280;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  roundRectPath(ctx, 4, 4, 412, 272, 18);
  ctx.fillStyle = '#faf8f2';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 24, 32, 0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.save();
  roundRectPath(ctx, 18, 18, 384, 244, 10);
  ctx.clip();
  const sky = ctx.createLinearGradient(18, 18, 18, 262);
  sky.addColorStop(0, '#27437d');
  sky.addColorStop(0.58, '#5f87be');
  sky.addColorStop(1, '#f4cfa4');
  ctx.fillStyle = sky;
  ctx.fillRect(18, 18, 384, 244);

  ctx.fillStyle = 'rgba(18, 24, 44, 0.42)';
  for (const [bx, bw, bh] of [[24, 34, 70], [64, 28, 96], [98, 42, 62], [250, 32, 88], [288, 44, 110], [338, 36, 76]]) {
    ctx.fillRect(bx, 262 - bh, bw, bh);
  }
  ctx.beginPath();
  ctx.arc(196, 262, 62, Math.PI, 0);
  ctx.fill();

  const logoDark = images?.get('/brand/main-logo-dark.svg');
  if (logoDark) {
    ctx.globalAlpha = 0.85;
    ctx.drawImage(logoDark, 344, 34, 42, 42);
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = '#fde68a';
  ctx.font = `600 22px ${FONT_ZINE_SERIF}`;
  ctx.fillText('Greetings from Kamitsubaki', 34, 58);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 32px ${FONT_ZINE_SANS}`;
  ctx.fillText(subtitle, 34, 100);
  ctx.restore();
  return c;
}

export function createHelloNameStickerCanvas(displayName, subLabel = 'KAMITSUBAKI OBSERVER') {
  const c = document.createElement('canvas');
  c.width = 520;
  c.height = 330;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  roundRectPath(ctx, 8, 8, 504, 314, 28);
  ctx.fillStyle = '#f5f2eb';
  ctx.fill();
  ctx.strokeStyle = 'rgba(24, 22, 20, 0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.save();
  roundRectPath(ctx, 18, 18, 484, 294, 20);
  ctx.clip();

  ctx.fillStyle = '#cf5c56';
  ctx.fillRect(18, 18, 484, 104);
  ctx.fillRect(18, 282, 484, 30);
  ctx.strokeStyle = '#cf5c56';
  ctx.lineWidth = 10;
  roundRectPath(ctx, 21, 21, 478, 288, 18);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = `800 50px ${FONT_ZINE_DISPLAY}`;
  ctx.fillText('HELLO', 260, 74);
  ctx.font = `500 20px ${FONT_ZINE_SERIF}`;
  ctx.fillText('my name is', 260, 104);

  ctx.fillStyle = '#18181b';
  ctx.font = `700 62px ${FONT_ZINE_HAND}`;
  ctx.fillText(truncateText(ctx, `${displayName}.`, 430), 260, 222);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = `700 15px ${FONT_ZINE_MONO}`;
  ctx.fillText(subLabel, 260, 302);
  ctx.restore();
  return c;
}

export function createDieCutStickerCanvas(accent = '#e85d75', images = null) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.save();
  ctx.translate(128, 128);
  const drawOctagon = (rad, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  };

  drawOctagon(118, '#faf8f2');
  drawOctagon(102, accent);

  const logoDark = images?.get('/brand/main-logo-dark.svg');
  if (logoDark) {
    ctx.drawImage(logoDark, -78, -78, 156, 156);
  }
  ctx.restore();
  return c;
}

// ---------- 6 Oversized Collage-Zine Spreads (Zero AI-Dashboard Clutter, Max Legibility) ----------

function makeSpreadCanvases() {
  const leftCanvas = document.createElement('canvas');
  leftCanvas.width = PAGE_W;
  leftCanvas.height = PAGE_H;
  const rightCanvas = document.createElement('canvas');
  rightCanvas.width = PAGE_W;
  rightCanvas.height = PAGE_H;
  return {
    leftCanvas,
    rightCanvas,
    lctx: leftCanvas.getContext('2d'),
    rctx: rightCanvas.getContext('2d'),
    leftHits: [],
    rightHits: [],
  };
}

// SPREAD 01: Bold Risograph Passport Identity + Oversized Hand-Stamped Visas (3x4 Big Stamps!)
function renderIdentitySpread(model, copy, images, number) {
  const { leftCanvas, rightCanvas, lctx, rctx, leftHits, rightHits } = makeSpreadCanvases();
  const sc = copy.spreads.identity;
  const royalBlue = '#3649e0';
  const risoCoral = '#ef6f64';
  const accent = model.identity.accentColor || royalBlue;
  const coverPal = resolveCoverPalette(model.design.coverColor, accent);
  const logoDark = images?.get('/brand/main-logo-dark.svg');

  // --- LEFT: Tactile Collage Passport Biodata Page (Large Typography, Zero Micro-Text!) ---
  drawPassportSpreadPageFrame(lctx, '#f4efe3', 'left', model, images);
  if (logoDark) {
    drawTintedLogo(lctx, logoDark, PAGE_W * 0.52 - 260, PAGE_H * 0.48 - 260, 520, 520, royalBlue, 0.048);
  }
  drawZineChapterPill(lctx, number, sc.label, { side: 'left', images });

  // Hand-torn coral backing sheet tilted slightly behind the bold pop portrait
  const px = 84;
  const py = 160;
  const pw = 454;
  const ph = 510;
  lctx.save();
  lctx.translate(px + pw / 2 + 12, py + ph / 2 + 12);
  lctx.rotate(0.025);
  drawTornPaperRect(lctx, -pw / 2, -ph / 2, pw, ph, {
    fill: risoCoral,
    stroke: null,
    seed: 101,
    amp: 9,
    roughTop: true,
    roughBottom: true,
    roughLeft: true,
    roughRight: true,
    shadow: true,
  });
  lctx.restore();

  const avatarImg = model.identity.avatarUrl ? images.get(model.identity.avatarUrl) : null;
  const oshiImg = model.primaryOshi?.image ? images.get(model.primaryOshi.image) : null;
  drawPassportPortrait(lctx, px, py, pw, ph, avatarImg || oshiImg, model.design.portraitStyle, royalBlue, '#f4efe3');

  // Two layered hand-torn washi tape strips holding down the ID photo
  drawWashiTapeStrip(lctx, px + 92, py - 4, 184, 38, -0.18, model.design.washiStyle, accent);

  if (logoDark) {
    lctx.save();
    lctx.translate(px + pw - 10, py + ph - 10);
    lctx.rotate(-0.18);
    drawTintedLogo(lctx, logoDark, -58, -58, 116, 116, accent, 0.9);
    lctx.restore();
  }

  // Right-of-portrait: ONLY 3 bold oversized specs (crystal clear from afar!)
  const sx = 584;
  const colW = PAGE_W - sx - 52;

  lctx.fillStyle = rgba('#18181b', 0.62);
  lctx.font = `700 22px ${FONT_ZINE_MONO}`;
  lctx.fillText(sc.statMonths, sx, 204);
  lctx.fillStyle = royalBlue;
  lctx.font = `900 104px ${FONT_ZINE_DISPLAY}`;
  const monthsStr = model.identity.monthsObserving > 0 ? `${model.identity.monthsObserving}M` : 'NEW';
  lctx.fillText(monthsStr, sx, 304);

  lctx.fillStyle = '#18181b';
  lctx.font = `700 24px ${FONT_ZINE_MONO}`;
  lctx.fillText(model.identity.sinceDate ? `SINCE ${model.identity.sinceDate}` : `NO. ${model.identity.observerUid}`, sx, 344);

  // Torn highlighter swatch for Primary Oshi
  drawHighlighterBand(lctx, sx - 6, 408, colW + 8, 52, accent, 0.22, -0.02);
  lctx.fillStyle = rgba('#18181b', 0.6);
  lctx.font = `700 20px ${FONT_ZINE_MONO}`;
  lctx.fillText(sc.oshiLabel, sx, 396);
  lctx.fillStyle = '#141418';
  lctx.font = `800 38px ${FONT_ZINE_SANS}`;
  lctx.fillText(truncateText(lctx, model.primaryOshi?.name || 'KAMITSUBAKI', colW), sx, 448);

  const metaTag = [model.identity.region, model.identity.faction].filter(Boolean).join(' · ');
  if (metaTag) {
    lctx.fillStyle = rgba('#18181b', 0.72);
    lctx.font = `700 24px ${FONT_ZINE_SANS}`;
    const tagLines = wrapText(lctx, metaTag, colW, 2);
    tagLines.forEach((ln, idx) => lctx.fillText(ln, sx, 528 + idx * 34));
  }

  lctx.fillStyle = royalBlue;
  lctx.font = `700 24px ${FONT_ZINE_MONO}`;
  lctx.fillText(`NO. ${model.identity.observerUid}`, sx, 640);

  // Giant Risograph Offset Observer Name Headline
  const fullHeadline = `${model.identity.displayName}.`;
  const maxHeadlineW = PAGE_W - 148;
  lctx.save();
  let headSize = 112;
  lctx.font = `900 ${headSize}px ${FONT_ZINE_DISPLAY}`;
  while (headSize > 52 && lctx.measureText(fullHeadline).width > maxHeadlineW) {
    headSize -= 4;
    lctx.font = `900 ${headSize}px ${FONT_ZINE_DISPLAY}`;
  }
  const fittedText = truncateText(lctx, fullHeadline, maxHeadlineW);
  lctx.fillStyle = risoCoral;
  lctx.fillText(fittedText, 92, 856);
  lctx.fillStyle = royalBlue;
  lctx.fillText(fittedText, 84, 848);
  lctx.restore();

  // Bold handle / favorite project subline
  lctx.fillStyle = 'rgba(24, 24, 28, 0.7)';
  lctx.font = `700 26px ${FONT_ZINE_MONO}`;
  const subMeta = [
    model.identity.handle ? `@${model.identity.handle}` : `KMTB-${model.identity.observerUid}`,
    model.identity.favoriteProject || 'KAMITSUBAKI OBSERVATORY',
  ]
    .filter(Boolean)
    .join('  ·  ');
  lctx.fillText(truncateText(lctx, subMeta, PAGE_W - 156), 86, 924);

  // Oversized, razor-sharp ICAO MRZ strip on torn archival kraft strip
  drawTornPaperRect(lctx, 76, 1028, PAGE_W - 140, 236, {
    fill: '#e6dfd0',
    stroke: 'rgba(24, 24, 28, 0.14)',
    seed: 109,
    amp: 6,
    roughTop: true,
    roughBottom: false,
    shadow: false,
  });
  lctx.fillStyle = rgba(royalBlue, 0.68);
  lctx.font = `700 20px ${FONT_ZINE_MONO}`;
  lctx.fillText('PASSPORT MACHINE READABLE ZONE', 106, 1080);
  lctx.fillStyle = '#18181c';
  lctx.font = `700 27px ${FONT_ZINE_MONO}`;
  lctx.fillText(model.identity.mrz[0], 106, 1148);
  lctx.fillText(model.identity.mrz[1], 106, 1206);

  // --- RIGHT: OVERSIZED 3x4 Hand-Stamped Visa Sheet (Nearly 2x Larger & Effortless to Read!) ---
  drawPassportSpreadPageFrame(rctx, '#f4efe3', 'right', model, images);
  if (logoDark) {
    drawTintedLogo(rctx, logoDark, PAGE_W * 0.5 - 270, PAGE_H * 0.54 - 270, 540, 540, accent, 0.045);
  }
  drawForeEdgePerforationText(rctx, 'KAMITSUBAKI', coverPal.bezel);

  // Bold Magazine Masthead
  rctx.fillStyle = '#141417';
  rctx.font = `900 84px ${FONT_ZINE_DISPLAY}`;
  rctx.fillText(sc.rightHeading, 78, 174);

  const selectedSet = new Set(model.design.selectedStamps || []);
  drawHighlighterBand(rctx, 76, 200, 520, 38, accent, 0.2, -0.012);
  rctx.fillStyle = '#1c1c22';
  rctx.font = `700 26px ${FONT_ZINE_SANS}`;
  rctx.fillText(
    truncateText(rctx, fmt(sc.rightSub, { n: selectedSet.size }), PAGE_W - 180),
    82,
    228,
  );

  // 3 cols x 4 rows — MASSIVE 90px radius stamps so every single character pops sharply!
  const cols = 3;
  const startX = 202;
  const startY = 390;
  const stepX = 276;
  const stepY = 256;
  const stampShapes = ['circle', 'rect', 'hex', 'diamond'];
  const yearTag = String(model.identity.sinceYear || new Date().getFullYear());
  const stampInkMode = model.design.stampInk || 'vivid';

  STAMP_KEYS.forEach((stampKey, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const jitterX = ((idx * 19) % 21) - 10;
    const jitterY = ((idx * 23) % 19) - 9;
    const cx = startX + col * stepX + (selectedSet.has(stampKey) ? jitterX : 0);
    const cy = startY + row * stepY + (selectedSet.has(stampKey) ? jitterY : 0);
    const meta = copy.stamps?.[stampKey] || { label: stampKey.toUpperCase(), sub: 'OBS', color: royalBlue };
    const active = selectedSet.has(stampKey);
    const angle = active ? (((idx * 29) % 11) - 5) * 0.048 : 0;
    const resolvedColor =
      stampInkMode === 'vermilion'
        ? idx % 2 === 0
          ? '#c4323a'
          : '#a82730'
        : stampInkMode === 'indigo'
          ? idx % 2 === 0
            ? '#273c7d'
            : '#36519e'
          : stampInkMode === 'oshi'
            ? accent
            : meta.color;
    drawObserverStamp(rctx, cx, cy, 88, {
      label: meta.label,
      sub: meta.sub,
      color: resolvedColor,
      angle,
      active,
      shape: stampShapes[idx % stampShapes.length],
      yearTag,
    });
  });

  return { leftCanvas, rightCanvas, leftHits, rightHits };
}

function drawPolaroid(
  ctx,
  { x, y, w, h, angle = 0, img, accent = '#e85d75', title, subtitle, hitTargets, url, frameStyle = 'classic', washiStyle = 'stripe' },
) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);

  ctx.shadowColor = 'rgba(18, 16, 12, 0.24)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 10;

  const isDark = frameStyle === 'black';
  if (frameStyle === 'holo') {
    const hg = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    hg.addColorStop(0, '#f5e7ff');
    hg.addColorStop(0.38, '#e3f4ff');
    hg.addColorStop(0.72, '#fff0e6');
    hg.addColorStop(1, '#e8e7ff');
    ctx.fillStyle = hg;
  } else {
    ctx.fillStyle = isDark ? '#1a1c24' : '#fdfbf7';
  }
  roundRectPath(ctx, -w / 2, -h / 2, w, h, 10);
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(24, 24, 30, 0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const pad = Math.round(w * 0.055);
  const imgW = w - pad * 2;
  const imgH = Math.round(h * 0.71);
  const ix = -w / 2 + pad;
  const iy = -h / 2 + pad;

  ctx.save();
  roundRectPath(ctx, ix, iy, imgW, imgH, 5);
  ctx.clip();
  if (img) {
    drawCoverImage(ctx, img, ix, iy, imgW, imgH, 0.2);
  } else {
    const grad = ctx.createLinearGradient(ix, iy, ix + imgW, iy + imgH);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, '#22273a');
    ctx.fillStyle = grad;
    ctx.fillRect(ix, iy, imgW, imgH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(imgW * 0.34)}px ${FONT_ZINE_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(title || 'K').slice(0, 2), ix + imgW * 0.5, iy + imgH * 0.52);
  }
  ctx.restore();

  ctx.fillStyle = isDark ? '#f8fafc' : '#18181b';
  ctx.font = `700 ${Math.round(w * 0.082)}px ${FONT_ZINE_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(truncateText(ctx, title, imgW), ix + 4, iy + imgH + 14);

  if (subtitle) {
    ctx.fillStyle = isDark ? 'rgba(248, 250, 252, 0.58)' : 'rgba(24, 24, 30, 0.52)';
    ctx.font = `600 ${Math.round(w * 0.054)}px ${FONT_ZINE_MONO}`;
    ctx.fillText(truncateText(ctx, subtitle, imgW), ix + 4, iy + imgH + 16 + Math.round(w * 0.1));
  }

  // Washi tape strip pinning top of Polaroid!
  if (frameStyle === 'washi') {
    drawWashiTapeStrip(ctx, -w * 0.26, -h / 2 + 4, 136, 32, -0.36, washiStyle, accent);
    drawWashiTapeStrip(ctx, w * 0.28, -h / 2 + 6, 118, 30, 0.32, washiStyle, accent);
  } else if (frameStyle === 'classic') {
    drawWashiTapeStrip(ctx, 0, -h / 2 + 2, 132, 30, -0.06, washiStyle, accent);
  }

  ctx.restore();

  if (hitTargets && url) {
    hitTargets.push({
      u0: x / PAGE_W,
      v0: y / PAGE_H,
      u1: (x + w) / PAGE_W,
      v1: (y + h) / PAGE_H,
      url,
      label: title,
    });
  }
}

// SPREAD 02: Full-Spread Oshi Poster & Torn-Tape Polaroid Scrapbook (Dedicated to Oshi Visuals!)
function renderOshiSpread(model, copy, images, number) {
  const { leftCanvas, rightCanvas, lctx, rctx, leftHits, rightHits } = makeSpreadCanvases();
  const accent = model.identity.accentColor || '#e85d75';
  const sc = copy.spreads.oshi;

  // --- LEFT: High-Contrast Torn-Paper Zine Collage Poster ---
  const ct = COLLAGE_THEMES[model.design.collageStyle || 'editorial'] || COLLAGE_THEMES.editorial;
  drawPassportSpreadPageFrame(lctx, ct.oshiBg, 'left', model, images);

  // Big diagonal hand-torn coral sheet pasted across the dark card stock
  lctx.save();
  lctx.translate(PAGE_W * 0.52, PAGE_H * 0.52);
  lctx.rotate(-0.025);
  drawTornPaperRect(lctx, -450, -610, 890, 1200, {
    fill: ct.oshiSlash,
    stroke: null,
    seed: 202,
    amp: 12,
    step: 32,
    roughTop: true,
    roughBottom: true,
    roughLeft: true,
    roughRight: false,
    shadow: true,
  });
  lctx.restore();

  drawZineChapterPill(lctx, number, 'OSHI COLLAGE', { side: 'left', dark: true, images });

  // Oversized Bleeding Poster Number
  lctx.fillStyle = '#151519';
  lctx.font = `900 340px ${FONT_ZINE_DISPLAY}`;
  lctx.fillText(String(model.oshiList.length), 80, 488);

  lctx.font = `700 62px ${FONT_ZINE_SERIF}`;
  lctx.fillText(sc.statOshi, 90, 582);

  // Tilted Oversized Pantone Swatch Cutout Pinned with Tape (Top Right)
  lctx.save();
  lctx.translate(744, 304);
  lctx.rotate(0.085);
  drawTornPaperRect(lctx, -148, -172, 296, 344, {
    fill: '#fffdf7',
    stroke: 'rgba(24,24,28,0.14)',
    seed: 211,
    amp: 5,
    roughTop: false,
    roughBottom: true,
    shadow: true,
  });
  roundRectPath(lctx, -126, -150, 252, 206, 6);
  lctx.fillStyle = accent;
  lctx.fill();
  lctx.fillStyle = 'rgba(255,255,255,0.88)';
  lctx.font = `700 18px ${FONT_ZINE_MONO}`;
  lctx.fillText('OSHI COLOR', -108, -118);
  lctx.fillStyle = '#16161a';
  lctx.font = `900 36px ${FONT_ZINE_SANS}`;
  lctx.fillText(truncateText(lctx, model.primaryOshi?.name || 'KAMITSUBAKI', 236), -122, 102);
  lctx.fillStyle = 'rgba(22,22,26,0.62)';
  lctx.font = `700 22px ${FONT_ZINE_MONO}`;
  lctx.fillText(accent.toUpperCase(), -122, 142);
  lctx.restore();
  drawWashiTapeStrip(lctx, 744, 134, 168, 36, -0.05, model.design.washiStyle, accent);

  // Asymmetrical Torn Label Strips for Oshi Roster (NO sterile SaaS white pills!)
  if (model.oshiList.length) {
    const tilts = [-0.028, 0.022, -0.018, 0.026, -0.02];
    model.oshiList.slice(0, 5).forEach((artist, idx) => {
      const cy = 696 + idx * 124;
      const sx = idx % 2 === 0 ? 86 : 114;
      const sw = PAGE_W - 196;
      lctx.save();
      lctx.translate(sx + sw / 2, cy + 48);
      lctx.rotate(tilts[idx % tilts.length]);
      drawTornPaperRect(lctx, -sw / 2, -48, sw, 96, {
        fill: idx === 0 ? '#181922' : '#fffdf7',
        stroke: null,
        seed: 230 + idx * 13,
        amp: 6,
        roughTop: false,
        roughBottom: false,
        roughLeft: true,
        roughRight: true,
        shadow: true,
      });

      // Bold color swatch block on left edge
      lctx.fillStyle = artist.accentColor;
      lctx.fillRect(-sw / 2 + 12, -38, 22, 76);

      lctx.fillStyle = idx === 0 ? '#faf7f0' : '#16161a';
      lctx.font = `900 40px ${FONT_ZINE_SANS}`;
      lctx.textAlign = 'left';
      lctx.textBaseline = 'middle';
      lctx.fillText(truncateText(lctx, artist.name, sw - 230), -sw / 2 + 54, 0);

      lctx.fillStyle = idx === 0 ? artist.accentColor : 'rgba(22,22,26,0.52)';
      lctx.font = `800 24px ${FONT_ZINE_MONO}`;
      lctx.textAlign = 'right';
      lctx.fillText(idx === 0 ? '★ PRIMARY' : `#0${idx + 1}`, sw / 2 - 28, 2);
      lctx.restore();
    });
  } else {
    lctx.fillStyle = '#181518';
    lctx.font = `700 34px ${FONT_ZINE_SANS}`;
    const emptyLines = wrapText(lctx, sc.emptyOshiHint, PAGE_W - 196, 3);
    emptyLines.forEach((ln, idx) => lctx.fillText(ln, 96, 760 + idx * 48));
  }

  // --- RIGHT: Oversized Free-Form Polaroid Scrapbook Wall (No Tracklist Cramping It!) ---
  drawPassportSpreadPageFrame(rctx, '#f6f1e6', 'right', model, images);

  // Subtle large hand-drawn editorial backdrop stroke
  drawHighlighterBand(rctx, 118, 86, 620, 48, accent, 0.22, -0.025);
  rctx.save();
  rctx.translate(136, 122);
  rctx.rotate(-0.025);
  rctx.fillStyle = '#18181c';
  rctx.font = `700 38px ${FONT_ZINE_HAND}`;
  rctx.fillText(truncateText(rctx, model.design.polaroidCaption || 'CLICK ONE TO OPEN IT ↘', 720), 0, 0);
  rctx.restore();

  drawFourPointSparkle(rctx, 886, 146, 22, accent);
  drawFourPointSparkle(rctx, 122, 1246, 18, '#3649e0');

  const cards = model.oshiList.slice(0, 3);
  const layouts =
    cards.length === 1
      ? [{ x: 186, y: 230, w: 620, h: 740, angle: -0.035 }]
      : cards.length === 2
        ? [
            { x: 96, y: 204, w: 472, h: 576, angle: -0.065 },
            { x: 438, y: 632, w: 472, h: 576, angle: 0.055 },
          ]
        : [
            { x: 74, y: 190, w: 454, h: 552, angle: -0.065 },
            { x: 492, y: 266, w: 422, h: 514, angle: 0.065 },
            { x: 214, y: 742, w: 460, h: 558, angle: -0.028 },
          ];
  cards.forEach((artist, idx) => {
    drawPolaroid(rctx, {
      ...layouts[idx],
      img: artist.image ? images.get(artist.image) : null,
      accent: artist.accentColor,
      title: artist.name,
      subtitle: artist.romanized || 'KAMITSUBAKI',
      hitTargets: rightHits,
      url: artist.url,
      frameStyle: model.design.polaroidFrame || 'classic',
      washiStyle: model.design.washiStyle || 'stripe',
    });
  });

  return { leftCanvas, rightCanvas, leftHits, rightHits };
}

// SPREAD 03: Oversized Bleeding Vinyl Art (With Real Song Cover Center Label!) + Cover-Art Torn Track Strips!
function renderTracksSpread(model, copy, images, number) {
  const { leftCanvas, rightCanvas, lctx, rctx, leftHits, rightHits } = makeSpreadCanvases();
  const accent = model.identity.accentColor || '#e85d75';
  const ct = COLLAGE_THEMES[model.design.collageStyle || 'editorial'] || COLLAGE_THEMES.editorial;
  const scOshi = copy.spreads.oshi;
  const tracks = model.signatureSongs.slice(0, 3);
  const leadTrackImg = tracks[0]?.cover ? images?.get(tracks[0].cover) : null;

  // --- LEFT: Dark Studio Zine Card + Full-Bleed Giant Vinyl Disc + Tilted Cassette Cutout ---
  drawPassportSpreadPageFrame(lctx, ct.tracksBg, 'left', model, images);
  drawZineChapterPill(lctx, number, 'HEAVY ROTATION', { side: 'left', dark: true, images });

  // Giant half-bleeding vinyl record emerging dramatically from left edge!
  const vcx = 160;
  const vcy = 720;
  const vRad = 490;
  lctx.save();
  lctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  lctx.shadowBlur = 34;
  lctx.fillStyle = '#0c0e14';
  lctx.beginPath();
  lctx.arc(vcx, vcy, vRad, 0, Math.PI * 2);
  lctx.fill();
  lctx.shadowColor = 'transparent';

  // Specular vinyl reflection cone
  const vSheen = lctx.createLinearGradient(vcx - vRad, vcy - vRad, vcx + vRad, vcy + vRad);
  vSheen.addColorStop(0, 'rgba(255,255,255,0)');
  vSheen.addColorStop(0.42, 'rgba(255,255,255,0.09)');
  vSheen.addColorStop(0.54, 'rgba(255,255,255,0.02)');
  vSheen.addColorStop(1, 'rgba(255,255,255,0)');
  lctx.fillStyle = vSheen;
  lctx.beginPath();
  lctx.arc(vcx, vcy, vRad - 6, 0, Math.PI * 2);
  lctx.fill();

  lctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  lctx.lineWidth = 2;
  for (let rr = 210; rr <= 465; rr += 24) {
    lctx.beginPath();
    lctx.arc(vcx, vcy, rr, 0, Math.PI * 2);
    lctx.stroke();
  }
  // Center vinyl label: real album/track cover artwork when available!
  lctx.save();
  lctx.beginPath();
  lctx.arc(vcx, vcy, 184, 0, Math.PI * 2);
  lctx.clip();
  lctx.fillStyle = accent;
  lctx.fillRect(vcx - 190, vcy - 190, 380, 380);
  if (leadTrackImg) {
    drawCoverImage(lctx, leadTrackImg, vcx - 184, vcy - 184, 368, 368, 0.25);
    lctx.fillStyle = 'rgba(10, 12, 20, 0.22)';
    lctx.fillRect(vcx - 184, vcy - 184, 368, 368);
  }
  lctx.restore();
  lctx.strokeStyle = 'rgba(255,255,255,0.82)';
  lctx.lineWidth = 4;
  lctx.beginPath();
  lctx.arc(vcx, vcy, 182, 0, Math.PI * 2);
  lctx.stroke();
  lctx.strokeStyle = 'rgba(255,255,255,0.45)';
  lctx.lineWidth = 2;
  lctx.beginPath();
  lctx.arc(vcx, vcy, 152, 0, Math.PI * 2);
  lctx.stroke();

  if (!leadTrackImg) {
    lctx.fillStyle = '#ffffff';
    lctx.textAlign = 'center';
    lctx.font = `900 42px ${FONT_ZINE_DISPLAY}`;
    lctx.fillText('SIDE A', vcx + 28, vcy - 54);
    lctx.font = `700 22px ${FONT_ZINE_MONO}`;
    lctx.fillText('33⅓ RPM', vcx + 28, vcy + 86);
  }
  lctx.fillStyle = '#151824';
  lctx.beginPath();
  lctx.arc(vcx, vcy, 24, 0, Math.PI * 2);
  lctx.fill();
  lctx.strokeStyle = 'rgba(255,255,255,0.65)';
  lctx.lineWidth = 2.5;
  lctx.stroke();
  lctx.restore();

  // Torn warm paper zine headline note slapped across top-right
  lctx.save();
  lctx.translate(646, 294);
  lctx.rotate(0.05);
  drawTornPaperRect(lctx, -238, -110, 476, 220, {
    fill: '#f7f2e6',
    stroke: null,
    seed: 301,
    amp: 8,
    roughTop: true,
    roughBottom: true,
    roughLeft: true,
    roughRight: true,
    shadow: true,
  });
  lctx.fillStyle = accent;
  lctx.font = `800 24px ${FONT_ZINE_MONO}`;
  lctx.fillText('NOW SPINNING', -196, -54);
  lctx.fillStyle = '#15151a';
  lctx.font = `900 58px ${FONT_ZINE_DISPLAY}`;
  lctx.fillText('SIGNATURE', -196, 18);
  lctx.fillText('TRACKS.', -196, 80);
  lctx.restore();
  drawWashiTapeStrip(lctx, 646, 182, 184, 38, -0.07, model.design.washiStyle, accent);

  // Oversized Vintage Cassette Cutout Collage in bottom-right
  lctx.save();
  lctx.translate(674, 1084);
  lctx.rotate(-0.09);
  drawTornPaperRect(lctx, -214, -140, 428, 280, {
    fill: '#f5f1e6',
    stroke: null,
    seed: 315,
    amp: 4,
    roughTop: false,
    roughBottom: false,
    shadow: true,
  });
  roundRectPath(lctx, -196, -122, 392, 244, 16);
  lctx.fillStyle = '#202430';
  lctx.fill();
  roundRectPath(lctx, -168, -94, 336, 98, 8);
  lctx.fillStyle = '#f59e0b';
  lctx.fill();
  lctx.fillStyle = '#15151a';
  lctx.textAlign = 'center';
  lctx.font = `800 18px ${FONT_ZINE_MONO}`;
  lctx.fillText('KAMITSUBAKI MIXTAPE · C90', 0, -52);
  lctx.font = `700 21px ${FONT_ZINE_SANS}`;
  lctx.fillText(truncateText(lctx, tracks[0]?.title || model.identity.displayName, 280), 0, -16);
  for (const rx of [-76, 76]) {
    lctx.fillStyle = '#f5f1e6';
    lctx.beginPath();
    lctx.arc(rx, 54, 34, 0, Math.PI * 2);
    lctx.fill();
    lctx.fillStyle = '#202430';
    lctx.beginPath();
    lctx.arc(rx, 54, 14, 0, Math.PI * 2);
    lctx.fill();
  }
  lctx.restore();

  // --- RIGHT: 3 Giant Torn-Paper Typewriter Memo Strips with Real Song Cover Sleeves! ---
  drawPassportSpreadPageFrame(rctx, '#f5f0e5', 'right', model, images);

  rctx.fillStyle = rgba(accent, 0.9);
  rctx.font = `800 22px ${FONT_ZINE_MONO}`;
  rctx.fillText(scOshi.signatureHeading.split('·')[0].trim(), 78, 92);
  rctx.fillStyle = '#16161a';
  rctx.font = `900 76px ${FONT_ZINE_DISPLAY}`;
  rctx.fillText('SIGNATURE TRACKS', 76, 174);
  drawHighlighterBand(rctx, 72, 184, 480, 24, accent, 0.28, -0.01);

  const stripColors = ['#fffdf8', '#f2e8d5', '#fffdf8'];
  const stripAngles = [-0.026, 0.024, -0.018];
  const badgeColors = [accent, '#3649e0', '#d97706'];

  if (tracks.length) {
    tracks.forEach((song, idx) => {
      const cy = 410 + idx * 324;
      const trackImg = song.cover ? images?.get(song.cover) : null;
      rctx.save();
      rctx.translate(PAGE_W * 0.5, cy);
      rctx.rotate(stripAngles[idx]);

      const sw = 836;
      const sh = 250;
      drawTornPaperRect(rctx, -sw / 2, -sh / 2, sw, sh, {
        fill: stripColors[idx],
        stroke: 'rgba(24,24,28,0.12)',
        seed: 330 + idx * 17,
        amp: 9,
        step: 30,
        roughTop: true,
        roughBottom: true,
        roughLeft: true,
        roughRight: true,
        shadow: true,
      });

      // Left Cover Art Jacket (Real album/artist artwork with corner #01 stamp!)
      const artX = -sw / 2 + 28;
      const artY = -88;
      const artS = 176;
      rctx.save();
      rctx.shadowColor = 'rgba(12, 14, 24, 0.22)';
      rctx.shadowBlur = 12;
      rctx.shadowOffsetY = 4;
      rctx.fillStyle = '#ffffff';
      roundRectPath(rctx, artX - 6, artY - 6, artS + 12, artS + 12, 12);
      rctx.fill();
      rctx.shadowColor = 'transparent';
      roundRectPath(rctx, artX, artY, artS, artS, 8);
      rctx.clip();
      rctx.fillStyle = badgeColors[idx];
      rctx.fillRect(artX, artY, artS, artS);
      if (trackImg) {
        drawCoverImage(rctx, trackImg, artX, artY, artS, artS, 0.22);
      } else {
        rctx.fillStyle = '#ffffff';
        rctx.textAlign = 'center';
        rctx.textBaseline = 'middle';
        rctx.font = `900 72px ${FONT_ZINE_DISPLAY}`;
        rctx.fillText(`0${idx + 1}`, artX + artS / 2, artY + artS / 2 + 4);
      }
      rctx.restore();

      // Bold Track Index Corner Tag over cover
      roundRectPath(rctx, artX - 10, artY - 10, 56, 36, 8);
      rctx.fillStyle = badgeColors[idx];
      rctx.fill();
      rctx.fillStyle = '#ffffff';
      rctx.textAlign = 'center';
      rctx.textBaseline = 'middle';
      rctx.font = `900 22px ${FONT_ZINE_MONO}`;
      rctx.fillText(`0${idx + 1}`, artX + 18, artY + 9);

      // Oversized Song Title + Artist
      rctx.textAlign = 'left';
      rctx.textBaseline = 'alphabetic';
      rctx.fillStyle = '#141418';
      rctx.font = `900 38px ${FONT_ZINE_SANS}`;
      const titleLines = wrapText(rctx, song.title, sw - 266, 2);
      titleLines.forEach((ln, li) => rctx.fillText(ln, -sw / 2 + 234, -14 + li * 50));

      if (song.artist) {
        rctx.fillStyle = 'rgba(20,20,24,0.65)';
        rctx.font = `700 25px ${FONT_ZINE_MONO}`;
        rctx.fillText(truncateText(rctx, `♪ ${song.artist}`, sw - 266), -sw / 2 + 234, 86);
      }

      // Washi Tape pinning alternating corner
      drawWashiTapeStrip(
        rctx,
        idx % 2 === 0 ? sw / 2 - 110 : -sw / 2 + 120,
        -sh / 2 + 6,
        178,
        36,
        idx % 2 === 0 ? 0.14 : -0.14,
        model.design.washiStyle,
        accent,
      );
      rctx.restore();
    });
  } else {
    rctx.fillStyle = 'rgba(24,24,28,0.52)';
    rctx.font = `700 36px ${FONT_ZINE_SANS}`;
    rctx.fillText('在右侧工坊添加最多 3 首本命曲…', 96, 460);
  }

  return { leftCanvas, rightCanvas, leftHits, rightHits };
}

// SPREAD 04: Real Album Cover Vinyl Collage Wall (NO empty giant number!) + Cover-Art Japanese OBI Strips!
function renderReleasesSpread(model, copy, images, number) {
  const { leftCanvas, rightCanvas, lctx, rctx, leftHits, rightHits } = makeSpreadCanvases();
  const accent = model.identity.accentColor || '#3649e0';
  const ct = COLLAGE_THEMES[model.design.collageStyle || 'editorial'] || COLLAGE_THEMES.editorial;
  const sc = copy.spreads.archive;
  const topReleases = model.releases.slice(0, 6);

  // --- LEFT: Rich Record-Store Album Sleeve & Vinyl Collage Wall ---
  drawPassportSpreadPageFrame(lctx, ct.releasesBg, 'left', model, images);
  const darkLeftBg = (model.design.collageStyle || 'editorial') === 'noir';
  drawZineChapterPill(lctx, number, sc.leftTitle, { side: 'left', dark: darkLeftBg, images });

  // Diagonal dark torn paper shelf anchoring bottom half
  lctx.save();
  lctx.translate(PAGE_W * 0.5, 1110);
  lctx.rotate(-0.035);
  drawTornPaperRect(lctx, -510, -175, 1040, 420, {
    fill: ct.releasesBand,
    stroke: null,
    seed: 404,
    amp: 12,
    step: 34,
    roughTop: true,
    roughBottom: false,
    shadow: true,
  });
  lctx.restore();

  // Subtle etched vinyl grooves in upper-right corner
  lctx.save();
  lctx.strokeStyle = darkLeftBg ? 'rgba(255, 255, 255, 0.08)' : 'rgba(23, 25, 32, 0.11)';
  lctx.lineWidth = 2.5;
  for (let rr = 110; rr <= 430; rr += 28) {
    lctx.beginPath();
    lctx.arc(PAGE_W - 30, 260, rr, 0, Math.PI * 2);
    lctx.stroke();
  }
  lctx.restore();

  // 1. Secondary Collage Album Sleeve (Top Right, tilted)
  const rel2 = topReleases[1];
  const img2 = rel2?.cover ? images?.get(rel2.cover) : null;
  if (rel2) {
    lctx.save();
    lctx.translate(724, 344);
    lctx.rotate(0.095);
    drawTornPaperRect(lctx, -162, -176, 324, 368, {
      fill: '#fffdf7',
      stroke: 'rgba(20,20,24,0.14)',
      seed: 411,
      amp: 5,
      roughTop: false,
      roughBottom: true,
      shadow: true,
    });
    lctx.save();
    roundRectPath(lctx, -142, -156, 284, 284, 6);
    lctx.clip();
    lctx.fillStyle = '#3649e0';
    lctx.fillRect(-142, -156, 284, 284);
    if (img2) drawCoverImage(lctx, img2, -142, -156, 284, 284, 0.25);
    lctx.restore();
    lctx.fillStyle = '#18181c';
    lctx.font = `800 22px ${FONT_ZINE_SANS}`;
    lctx.fillText(truncateText(lctx, rel2.title, 268), -138, 162);
    lctx.restore();
    drawWashiTapeStrip(lctx, 728, 168, 152, 34, -0.08, model.design.washiStyle, accent);
  }

  // 2. Hero Featured Album Jacket + Exposed 12" Vinyl Record emerging from right!
  const rel1 = topReleases[0];
  const img1 = rel1?.cover ? images?.get(rel1.cover) : null;
  lctx.save();
  lctx.translate(364, 520);
  lctx.rotate(-0.045);

  // Exposed glossy 12" vinyl disc sliding out of the sleeve
  lctx.save();
  lctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  lctx.shadowBlur = 24;
  lctx.fillStyle = '#11131a';
  lctx.beginPath();
  lctx.arc(210, 0, 212, 0, Math.PI * 2);
  lctx.fill();
  lctx.shadowColor = 'transparent';
  lctx.strokeStyle = 'rgba(255,255,255,0.16)';
  lctx.lineWidth = 2;
  for (let rr = 96; rr <= 198; rr += 20) {
    lctx.beginPath();
    lctx.arc(210, 0, rr, 0, Math.PI * 2);
    lctx.stroke();
  }
  lctx.fillStyle = accent;
  lctx.beginPath();
  lctx.arc(210, 0, 74, 0, Math.PI * 2);
  lctx.fill();
  lctx.fillStyle = '#f8f5ec';
  lctx.beginPath();
  lctx.arc(210, 0, 14, 0, Math.PI * 2);
  lctx.fill();
  lctx.restore();

  // Physical Cardboard Vinyl Sleeve with real album cover artwork
  lctx.save();
  lctx.shadowColor = 'rgba(12, 14, 24, 0.36)';
  lctx.shadowBlur = 28;
  lctx.shadowOffsetY = 12;
  roundRectPath(lctx, -238, -238, 476, 476, 12);
  lctx.fillStyle = '#fffdf8';
  lctx.fill();
  lctx.shadowColor = 'transparent';
  roundRectPath(lctx, -224, -224, 448, 448, 8);
  lctx.clip();
  lctx.fillStyle = '#242938';
  lctx.fillRect(-224, -224, 448, 448);
  if (img1) {
    drawCoverImage(lctx, img1, -224, -224, 448, 448, 0.25);
  } else {
    lctx.fillStyle = '#ffffff';
    lctx.textAlign = 'center';
    lctx.font = `900 44px ${FONT_ZINE_DISPLAY}`;
    lctx.fillText('KAMITSUBAKI', 0, -10);
    lctx.font = `700 26px ${FONT_ZINE_MONO}`;
    lctx.fillText('DISCOGRAPHY', 0, 42);
  }
  // Authentic Japanese OBI strip wrapping left edge of hero vinyl jacket!
  lctx.fillStyle = accent;
  lctx.fillRect(-224, -224, 72, 448);
  lctx.save();
  lctx.translate(-188, 0);
  lctx.rotate(-Math.PI / 2);
  lctx.fillStyle = '#ffffff';
  lctx.textAlign = 'center';
  lctx.textBaseline = 'middle';
  lctx.font = `900 22px ${FONT_ZINE_MONO}`;
  lctx.fillText('★ FEATURED RELEASE · HI-FI', 0, 0);
  lctx.restore();
  lctx.restore();

  // Hand-drawn sleeve caption banner taped below hero sleeve
  if (rel1) {
    drawTornPaperRect(lctx, -220, 206, 440, 62, {
      fill: '#171920',
      stroke: null,
      seed: 416,
      amp: 4,
      shadow: true,
    });
    lctx.fillStyle = '#faf7f0';
    lctx.textAlign = 'center';
    lctx.textBaseline = 'middle';
    lctx.font = `800 26px ${FONT_ZINE_SANS}`;
    lctx.fillText(truncateText(lctx, rel1.title, 400), 0, 238);
  }
  lctx.restore();
  drawWashiTapeStrip(lctx, 224, 286, 174, 38, -0.34, model.design.washiStyle, accent);

  // 3. Third Collage Sleeve Cutout (Bottom Right, overlapping dark shelf!)
  const rel3 = topReleases[2];
  const img3 = rel3?.cover ? images?.get(rel3.cover) : null;
  if (rel3) {
    lctx.save();
    lctx.translate(744, 868);
    lctx.rotate(-0.07);
    drawTornPaperRect(lctx, -148, -148, 296, 326, {
      fill: '#fffdf7',
      stroke: 'rgba(20,20,24,0.12)',
      seed: 418,
      amp: 5,
      shadow: true,
    });
    lctx.save();
    roundRectPath(lctx, -130, -130, 260, 260, 6);
    lctx.clip();
    lctx.fillStyle = '#d93848';
    lctx.fillRect(-130, -130, 260, 260);
    if (img3) drawCoverImage(lctx, img3, -130, -130, 260, 260, 0.25);
    lctx.restore();
    lctx.fillStyle = '#18181c';
    lctx.font = `800 20px ${FONT_ZINE_SANS}`;
    lctx.fillText(truncateText(lctx, rel3.title, 244), -126, 158);
    lctx.restore();
  }

  // 4. Compact Record-Store Price Sticker + Collection Counter Badge (Bottom Left)
  lctx.save();
  lctx.translate(318, 1110);
  lctx.rotate(0.055);
  drawTornPaperRect(lctx, -220, -104, 440, 208, {
    fill: '#fffdf7',
    stroke: null,
    seed: 419,
    amp: 5,
    roughTop: false,
    roughBottom: false,
    shadow: true,
  });
  lctx.fillStyle = '#d93848';
  lctx.fillRect(-204, -88, 408, 52);
  lctx.fillStyle = '#ffffff';
  lctx.textAlign = 'center';
  lctx.font = `900 28px ${FONT_ZINE_DISPLAY}`;
  lctx.fillText('KAMITSUBAKI RECORDS', 0, -52);
  lctx.fillStyle = '#16161a';
  lctx.font = `900 42px ${FONT_ZINE_MONO}`;
  lctx.fillText(`${String(model.releases.length).padStart(2, '0')} DISCS · 33⅓`, 0, 24);
  lctx.fillStyle = 'rgba(22,22,26,0.62)';
  lctx.font = `700 22px ${FONT_ZINE_SANS}`;
  lctx.fillText(`${model.releases.length} ${sc.statReleases}`, 0, 72);
  lctx.restore();

  // --- RIGHT: Cover-Art Japanese Vinyl OBI-Strip Collage Stack! ---
  drawPassportSpreadPageFrame(rctx, '#f5f1e6', 'right', model, images);

  rctx.fillStyle = '#16161a';
  rctx.font = `900 68px ${FONT_ZINE_DISPLAY}`;
  rctx.fillText('DISCOGRAPHY LOG', 76, 142);
  drawHighlighterBand(rctx, 74, 152, 410, 22, accent, 0.24, -0.01);

  if (topReleases.length) {
    const obiPalette = [accent, '#3649e0', '#d93848', '#0d9488', '#7c3aed', '#b45309'];
    const obiAngles = [-0.018, 0.016, -0.014, 0.02, -0.016, 0.014];
    topReleases.forEach((rel, idx) => {
      const cy = 282 + idx * 184;
      const color = obiPalette[idx % obiPalette.length];
      const coverImg = rel.cover ? images?.get(rel.cover) : null;
      rctx.save();
      rctx.translate(PAGE_W * 0.5, cy);
      rctx.rotate(obiAngles[idx % obiAngles.length]);

      const ow = 848;
      const oh = 154;
      drawTornPaperRect(rctx, -ow / 2, -oh / 2, ow, oh, {
        fill: '#fffdf8',
        stroke: 'rgba(24,24,28,0.14)',
        seed: 440 + idx * 11,
        amp: 5,
        roughTop: false,
        roughBottom: false,
        roughLeft: false,
        roughRight: true,
        shadow: true,
      });

      // Slim Japanese OBI Color Spine on Far Left
      rctx.fillStyle = color;
      rctx.fillRect(-ow / 2, -oh / 2, 54, oh);
      rctx.save();
      rctx.translate(-ow / 2 + 27, 0);
      rctx.rotate(-Math.PI / 2);
      rctx.fillStyle = '#ffffff';
      rctx.textAlign = 'center';
      rctx.textBaseline = 'middle';
      rctx.font = `900 22px ${FONT_ZINE_MONO}`;
      rctx.fillText(`#${String(idx + 1).padStart(2, '0')} ${String(rel.releaseType || 'DISC').toUpperCase().slice(0, 5)}`, 0, 0);
      rctx.restore();

      // Real Square Album Cover Thumbnail next to OBI spine!
      const cSize = 122;
      const cx0 = -ow / 2 + 72;
      const cy0 = -cSize / 2;
      rctx.save();
      roundRectPath(rctx, cx0, cy0, cSize, cSize, 8);
      rctx.clip();
      rctx.fillStyle = rgba(color, 0.2);
      rctx.fillRect(cx0, cy0, cSize, cSize);
      if (coverImg) {
        drawCoverImage(rctx, coverImg, cx0, cy0, cSize, cSize, 0.25);
      } else {
        rctx.fillStyle = color;
        rctx.textAlign = 'center';
        rctx.textBaseline = 'middle';
        rctx.font = `900 34px ${FONT_ZINE_DISPLAY}`;
        rctx.fillText(`0${idx + 1}`, cx0 + cSize / 2, cy0 + cSize / 2);
      }
      rctx.restore();
      rctx.strokeStyle = 'rgba(20, 20, 24, 0.14)';
      rctx.lineWidth = 2;
      roundRectPath(rctx, cx0, cy0, cSize, cSize, 8);
      rctx.stroke();

      // Oversized Album Title + Release Date
      rctx.textAlign = 'left';
      rctx.textBaseline = 'alphabetic';
      rctx.fillStyle = '#141418';
      rctx.font = `800 33px ${FONT_ZINE_SANS}`;
      rctx.fillText(truncateText(rctx, rel.title, ow - 252), -ow / 2 + 216, -4);

      rctx.fillStyle = 'rgba(20,20,24,0.62)';
      rctx.font = `700 21px ${FONT_ZINE_MONO}`;
      const relMeta = [rel.releaseDate || 'ARCHIVED', 'CHECKED ✓'].join('  ·  ');
      rctx.fillText(relMeta, -ow / 2 + 216, 42);
      rctx.restore();
    });

    if (model.releases.length > 6) {
      rctx.fillStyle = '#18181b';
      rctx.font = `800 26px ${FONT_ZINE_MONO}`;
      rctx.textAlign = 'center';
      rctx.fillText(`+ ${model.releases.length - 6} MORE IN ARCHIVE`, PAGE_W * 0.5, 1344);
    }
  } else {
    rctx.fillStyle = 'rgba(24,24,28,0.62)';
    rctx.font = `700 34px ${FONT_ZINE_SANS}`;
    const emptyLines = wrapText(rctx, sc.leftEmpty, PAGE_W - 180, 4);
    emptyLines.forEach((ln, idx) => rctx.fillText(ln, 88, 360 + idx * 54));
  }

  return { leftCanvas, rightCanvas, leftHits, rightHits };
}

// SPREAD 05 (DEDICATED LIVE VISAS SPREAD): Midnight Tour Poster + 4 Giant Perforated Ticket Stubs!
function renderLivesSpread(model, copy, images, number) {
  const { leftCanvas, rightCanvas, lctx, rctx, leftHits, rightHits } = makeSpreadCanvases();
  const accent = model.identity.accentColor || '#e85d75';
  const ct = COLLAGE_THEMES[model.design.collageStyle || 'editorial'] || COLLAGE_THEMES.editorial;
  const sc = copy.spreads.archive;

  // --- LEFT: Midnight Black Concert Scrapbook + Neon Slashed Torn Strip + Backstage Pass ---
  drawPassportSpreadPageFrame(lctx, ct.livesBg, 'left', model, images);
  drawZineChapterPill(lctx, number, sc.rightTitle, { side: 'left', dark: true, images });

  // Dramatic diagonal crimson torn paper slash behind stat
  lctx.save();
  lctx.translate(PAGE_W * 0.48, 360);
  lctx.rotate(-0.08);
  drawTornPaperRect(lctx, -520, -130, 1080, 260, {
    fill: ct.livesSlash,
    stroke: null,
    seed: 505,
    amp: 11,
    step: 30,
    roughTop: true,
    roughBottom: true,
    shadow: false,
  });
  lctx.restore();

  lctx.fillStyle = '#ffffff';
  lctx.font = `900 340px ${FONT_ZINE_DISPLAY}`;
  lctx.fillText(String(model.liveSplit.total), 82, 502);

  lctx.fillStyle = '#faf7f0';
  lctx.font = `700 58px ${FONT_ZINE_SERIF}`;
  lctx.fillText(sc.statLives, 90, 598);

  // Two oversized neon-style slapped sticker tags for Onsite vs Online
  lctx.save();
  lctx.translate(256, 738);
  lctx.rotate(-0.045);
  drawTornPaperRect(lctx, -168, -56, 336, 112, { fill: '#fde047', stroke: null, seed: 511, amp: 5, shadow: true });
  lctx.fillStyle = '#141418';
  lctx.textAlign = 'center';
  lctx.textBaseline = 'middle';
  lctx.font = `900 40px ${FONT_ZINE_SANS}`;
  lctx.fillText(`${sc.onsiteLabel} ${model.liveSplit.onsite}`, 0, 2);
  lctx.restore();

  lctx.save();
  lctx.translate(648, 756);
  lctx.rotate(0.05);
  drawTornPaperRect(lctx, -168, -56, 336, 112, { fill: '#38bdf8', stroke: null, seed: 512, amp: 5, shadow: true });
  lctx.fillStyle = '#0f172a';
  lctx.textAlign = 'center';
  lctx.textBaseline = 'middle';
  lctx.font = `900 40px ${FONT_ZINE_SANS}`;
  lctx.fillText(`${sc.onlineLabel} ${model.liveSplit.online}`, 0, 2);
  lctx.restore();

  // Giant Tilted "ALL ACCESS" Concert Lanyard Backstage Pass Collage
  lctx.save();
  lctx.translate(480, 1086);
  lctx.rotate(-0.05);
  drawTornPaperRect(lctx, -280, -166, 560, 332, {
    fill: '#faf7f0',
    stroke: null,
    seed: 522,
    amp: 4,
    roughTop: false,
    roughBottom: false,
    shadow: true,
  });
  roundRectPath(lctx, -258, -144, 516, 288, 16);
  lctx.fillStyle = '#1f2336';
  lctx.fill();
  // Lanyard slot punch hole
  roundRectPath(lctx, -56, -122, 112, 18, 9);
  lctx.fillStyle = '#faf7f0';
  lctx.fill();
  lctx.fillStyle = accent;
  lctx.fillRect(-258, -76, 516, 104);
  lctx.fillStyle = '#ffffff';
  lctx.textAlign = 'center';
  lctx.textBaseline = 'middle';
  lctx.font = `900 66px ${FONT_ZINE_DISPLAY}`;
  lctx.fillText('ALL ACCESS', 0, -20);
  lctx.fillStyle = '#e2e8f0';
  lctx.font = `700 24px ${FONT_ZINE_MONO}`;
  lctx.fillText(`PILGRIM · NO.${model.identity.observerUid}`, 0, 78);
  lctx.restore();

  // --- RIGHT: 4 Giant Full-Width Perforated Concert Ticket Stubs (Huge 34px+ Titles!) ---
  drawPassportSpreadPageFrame(rctx, '#f5f1e7', 'right', model, images);

  rctx.fillStyle = '#141418';
  rctx.font = `900 72px ${FONT_ZINE_DISPLAY}`;
  rctx.fillText('TICKET STUBS', 78, 148);
  drawHighlighterBand(rctx, 74, 158, 380, 26, '#d93854', 0.28, -0.015);

  if (model.lives.length) {
    const onsitePalette = ['#d93854', '#c87f19', '#9333ea'];
    const onlinePalette = ['#3649e0', '#0d9488', '#2563eb'];
    const angles = [-0.028, 0.024, -0.02, 0.026];

    model.lives.slice(0, 4).forEach((live, idx) => {
      const cy = 342 + idx * 282;
      const isOnsite = live.mode === 'onsite';
      const color = isOnsite
        ? onsitePalette[idx % onsitePalette.length]
        : onlinePalette[idx % onlinePalette.length];

      rctx.save();
      rctx.translate(PAGE_W * 0.5, cy);
      rctx.rotate(angles[idx % angles.length]);

      const tw = 824;
      const th = 228;
      const notchR = 18;
      rctx.beginPath();
      rctx.moveTo(-tw / 2 + 16, -th / 2);
      rctx.lineTo(tw / 2 - 16, -th / 2);
      rctx.arcTo(tw / 2, -th / 2, tw / 2, -th / 2 + 16, 16);
      rctx.lineTo(tw / 2, -notchR);
      rctx.arc(tw / 2, 0, notchR, -Math.PI / 2, Math.PI / 2, true);
      rctx.lineTo(tw / 2, th / 2 - 16);
      rctx.arcTo(tw / 2, th / 2, tw / 2 - 16, th / 2, 16);
      rctx.lineTo(-tw / 2 + 16, th / 2);
      rctx.arcTo(-tw / 2, th / 2, -tw / 2, th / 2 - 16, 16);
      rctx.lineTo(-tw / 2, notchR);
      rctx.arc(-tw / 2, 0, notchR, Math.PI / 2, -Math.PI / 2, true);
      rctx.lineTo(-tw / 2, -th / 2 + 16);
      rctx.arcTo(-tw / 2, -th / 2, -tw / 2 + 16, -th / 2, 16);
      rctx.closePath();

      rctx.shadowColor = 'rgba(18, 20, 32, 0.2)';
      rctx.shadowBlur = 20;
      rctx.shadowOffsetY = 8;
      rctx.fillStyle = '#fffdf8';
      rctx.fill();
      rctx.shadowColor = 'transparent';
      rctx.strokeStyle = color;
      rctx.lineWidth = 4.5;
      rctx.stroke();

      // Colored Header Bar
      rctx.save();
      rctx.clip();
      rctx.fillStyle = color;
      rctx.fillRect(-tw / 2, -th / 2, tw, 58);
      rctx.restore();

      rctx.fillStyle = '#ffffff';
      rctx.font = `800 22px ${FONT_ZINE_MONO}`;
      rctx.textAlign = 'left';
      const ticketPrefix = live.isCustom
        ? isOnsite
          ? '★ CUSTOM ONSITE'
          : '◈ CUSTOM STREAM'
        : isOnsite
          ? '★ ONSITE TICKET'
          : '◈ STREAM PASS';
      rctx.fillText(ticketPrefix, -tw / 2 + 34, -th / 2 + 37);
      rctx.textAlign = 'right';
      rctx.fillText(live.date || 'LIVE ARCHIVE', tw / 2 - 34, -th / 2 + 37);

      // Vertical tear perforation dividing main body and right stub barcode
      const tearX = tw / 2 - 148;
      rctx.strokeStyle = rgba(color, 0.45);
      rctx.lineWidth = 2.4;
      rctx.setLineDash([7, 7]);
      rctx.beginPath();
      rctx.moveTo(tearX, -th / 2 + 64);
      rctx.lineTo(tearX, th / 2 - 12);
      rctx.stroke();
      rctx.setLineDash([]);

      // Oversized Concert Title (34px bold, zero cramped wrapping!)
      rctx.fillStyle = '#141418';
      rctx.textAlign = 'left';
      rctx.font = `900 33px ${FONT_ZINE_SANS}`;
      const titleLines = wrapText(rctx, live.title, tw - 216, 2);
      titleLines.forEach((ln, li) => rctx.fillText(ln, -tw / 2 + 34, -12 + li * 42));

      rctx.fillStyle = color;
      rctx.font = `700 23px ${FONT_ZINE_MONO}`;
      rctx.fillText(truncateText(rctx, `★ ${live.venue}`, tw - 216), -tw / 2 + 34, 86);

      // Vertical Barcode on Right Stub
      rctx.fillStyle = '#18181c';
      for (let bi = 0; bi < 12; bi++) {
        rctx.fillRect(tearX + 28, -32 + bi * 10, 88, bi % 3 === 0 ? 5 : 2.5);
      }
      rctx.restore();
    });
  } else {
    rctx.fillStyle = 'rgba(24,24,28,0.58)';
    rctx.font = `700 34px ${FONT_ZINE_SANS}`;
    const emptyLines = wrapText(rctx, sc.rightEmpty, PAGE_W - 180, 4);
    emptyLines.forEach((ln, idx) => rctx.fillText(ln, 88, 360 + idx * 54));
  }

  return { leftCanvas, rightCanvas, leftHits, rightHits };
}

function drawMetallicSeal(ctx, cx, cy, r, labelTop, labelMain, foilPalette, images = null) {
  ctx.save();
  ctx.translate(cx, cy);

  const teeth = 30;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const rad = i % 2 === 0 ? r : r * 0.91;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  ctx.shadowColor = 'rgba(34, 24, 8, 0.28)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 7;

  const metal = ctx.createLinearGradient(-r, -r, r, r);
  metal.addColorStop(0, foilPalette.light);
  metal.addColorStop(0.35, foilPalette.mid);
  metal.addColorStop(0.6, foilPalette.light);
  metal.addColorStop(0.85, foilPalette.dark);
  metal.addColorStop(1, foilPalette.mid);
  ctx.fillStyle = metal;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = 'rgba(34, 26, 16, 0.42)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
  ctx.stroke();

  const logoDark = images?.get('/brand/main-logo-dark.svg');
  if (logoDark) {
    drawTintedLogo(ctx, logoDark, -r * 0.44, -r * 0.56, r * 0.88, r * 0.88, '#2b1e0a', 0.78);
    ctx.fillStyle = '#2b1e0a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 22px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText(`${labelTop} · ${labelMain}`, 0, r * 0.54);
  } else {
    ctx.fillStyle = '#2b1e0a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 30px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText(labelMain, 0, 4);
  }
  ctx.restore();
}

// SPREAD 06 (NEW DEDICATED CYBER STAMP BOOK): Official & Offline Event Stamps (e.g. 椿O / Live / QR Redeem)!
function drawCyberEventStamp(ctx, stamp, cx, cy, r, angle = -0.09, images = null) {
  const color = stamp.color || '#d93854';
  const shape = stamp.shape || 'octagon';
  const logoDark = images?.get('/brand/main-logo-dark.svg');

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.globalAlpha = 0.88;

  // Authentic rubber-ink subtle bleed
  ctx.fillStyle = rgba(color, 0.065);
  ctx.strokeStyle = color;

  const traceShape = (rad) => {
    ctx.beginPath();
    if (shape === 'octagon') {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (shape === 'hex') {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (shape === 'diamond') {
      ctx.moveTo(0, -rad * 1.06);
      ctx.lineTo(rad * 1.06, 0);
      ctx.lineTo(0, rad * 1.06);
      ctx.lineTo(-rad * 1.06, 0);
      ctx.closePath();
    } else if (shape === 'rect') {
      roundRectPath(ctx, -rad * 1.08, -rad * 0.72, rad * 2.16, rad * 1.44, 18);
    } else {
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
    }
  };

  traceShape(r);
  ctx.fill();
  ctx.lineWidth = Math.max(5, r * 0.045);
  ctx.stroke();

  traceShape(r * 0.87);
  ctx.lineWidth = 2.4;
  ctx.stroke();

  if (shape === 'wave') {
    // Classic Japanese postal wave cancellation streaks on right side
    ctx.lineWidth = 3;
    for (let wi = -2; wi <= 2; wi++) {
      ctx.beginPath();
      const wy = wi * (r * 0.22);
      ctx.moveTo(r * 0.75, wy);
      ctx.bezierCurveTo(r * 0.98, wy - 10, r * 1.15, wy + 10, r * 1.38, wy);
      ctx.stroke();
    }
  }

  if (shape !== 'diamond') {
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.66, -r * 0.34);
    ctx.lineTo(r * 0.66, -r * 0.34);
    ctx.moveTo(-r * 0.66, r * 0.34);
    ctx.lineTo(r * 0.66, r * 0.34);
    ctx.stroke();
  }

  if (logoDark && r >= 115) {
    drawTintedLogo(ctx, logoDark, -24, -r * 0.74, 48, 48, color, 0.22);
  }

  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(r * 0.145)}px ${FONT_ZINE_MONO}`;
  ctx.fillText(truncateText(ctx, stamp.sub || 'CYBER STAMP', r * 1.48), 0, -r * 0.52);

  const titleStr = String(stamp.title || '');
  const titleRatio = titleStr.length >= 8 ? 0.165 : titleStr.length >= 6 ? 0.19 : 0.23;
  ctx.font = `900 ${Math.round(r * titleRatio)}px ${FONT_ZINE_SANS}`;
  const mainTitle = truncateText(ctx, titleStr, r * 1.72);
  ctx.fillText(mainTitle, 0, -4);

  ctx.font = `800 ${Math.round(r * 0.135)}px ${FONT_ZINE_MONO}`;
  ctx.fillText(stamp.date || '2026-10-18', 0, r * 0.49);
  ctx.font = `700 ${Math.round(r * 0.115)}px ${FONT_ZINE_MONO}`;
  ctx.fillText(truncateText(ctx, stamp.serial || stamp.location || 'VERIFIED', r * 1.32), 0, r * 0.69);

  ctx.restore();
}

function renderCyberStampsSpread(model, _copy, images, number) {
  const { leftCanvas, rightCanvas, lctx, rctx, leftHits, rightHits } = makeSpreadCanvases();
  const accent = model.identity.accentColor || '#d93854';
  const ct = COLLAGE_THEMES[model.design.collageStyle || 'editorial'] || COLLAGE_THEMES.editorial;
  const eventStamps = Array.isArray(model.eventStamps) ? model.eventStamps : [];
  const logoDark = images?.get('/brand/main-logo-dark.svg');

  // --- LEFT: Official Cyber Stamp Passport Visa Intro + 2 Oversized Featured Event Stamps ---
  drawPassportSpreadPageFrame(lctx, '#f5f0e3', 'left', model, images);
  if (logoDark) {
    drawTintedLogo(lctx, logoDark, PAGE_W * 0.5 - 240, PAGE_H * 0.56 - 240, 480, 480, '#1e2234', 0.04);
  }
  lctx.save();
  lctx.strokeStyle = rgba(ct.stampsInk || accent, 0.08);
  lctx.lineWidth = 1.6;
  for (let rr = 90; rr <= 420; rr += 36) {
    lctx.beginPath();
    lctx.arc(PAGE_W * 0.5, 760, rr, 0, Math.PI * 2);
    lctx.stroke();
  }
  lctx.restore();

  drawZineChapterPill(lctx, number, 'CYBER STAMP BOOK', { side: 'left', images });

  lctx.fillStyle = '#14151c';
  lctx.font = `900 72px ${FONT_ZINE_DISPLAY}`;
  lctx.fillText('CYBER STAMPS', 78, 224);
  drawHighlighterBand(lctx, 74, 232, 430, 22, accent, 0.25, -0.01);

  lctx.fillStyle = 'rgba(20, 21, 28, 0.68)';
  lctx.font = `600 24px ${FONT_ZINE_SANS}`;
  lctx.fillText('线下椿O / 演唱会 / 同好活动限定赛博盖章签证页', 80, 294);

  roundRectPath(lctx, 78, 336, PAGE_W - 156, 86, 12);
  lctx.fillStyle = '#161822';
  lctx.fill();
  lctx.fillStyle = '#f8f5ec';
  lctx.font = `800 22px ${FONT_ZINE_MONO}`;
  lctx.fillText(`BEARER NO.${model.identity.observerUid}`, 106, 372);
  lctx.fillStyle = '#fde047';
  lctx.textAlign = 'right';
  lctx.fillText(`COLLECTED: ${eventStamps.length} STAMPS`, PAGE_W - 106, 372);
  lctx.textAlign = 'left';
  lctx.fillStyle = 'rgba(248, 245, 236, 0.62)';
  lctx.font = `600 18px ${FONT_ZINE_MONO}`;
  lctx.fillText('REDEEM VIA EVENT CODE OR QR (?stamp=CODE)', 106, 404);

  const leftSlots = [
    { x: 298, y: 700, r: 158, angle: -0.09 },
    { x: 694, y: 1020, r: 158, angle: 0.08 },
  ];
  leftSlots.forEach((slot, idx) => {
    const stamp = eventStamps[idx] || null;
    if (stamp) {
      drawCyberEventStamp(lctx, stamp, slot.x, slot.y, slot.r, slot.angle, images);
    } else {
      lctx.save();
      lctx.translate(slot.x, slot.y);
      lctx.strokeStyle = 'rgba(20, 22, 30, 0.2)';
      lctx.lineWidth = 3;
      lctx.setLineDash([10, 8]);
      lctx.beginPath();
      lctx.arc(0, 0, slot.r - 12, 0, Math.PI * 2);
      lctx.stroke();
      lctx.setLineDash([]);
      lctx.fillStyle = 'rgba(20, 22, 30, 0.35)';
      lctx.textAlign = 'center';
      lctx.font = `800 22px ${FONT_ZINE_MONO}`;
      lctx.fillText(idx === 0 ? 'TSUBAKI ONLY' : 'EVENT STAMP', 0, -6);
      lctx.font = `600 18px ${FONT_ZINE_SANS}`;
      lctx.fillText('输入口令或扫码盖章', 0, 24);
      lctx.restore();
    }
  });

  // --- RIGHT: 2x3 Large Visa Collection Grid (6 Big Cyber Stamp Slots!) ---
  drawPassportSpreadPageFrame(rctx, '#f6f1e5', 'right', model, images);
  rctx.fillStyle = '#15161d';
  rctx.font = `900 58px ${FONT_ZINE_DISPLAY}`;
  rctx.fillText('EVENT VISAS · 集章区', 76, 128);
  rctx.fillStyle = 'rgba(21, 22, 29, 0.56)';
  rctx.font = `700 21px ${FONT_ZINE_MONO}`;
  rctx.fillText('KAMITSUBAKI ONLY / LIVE / COMMUNITY CHECK-IN', 78, 168);

  const slotCols = 2;
  const slotW = 414;
  const slotH = 352;
  const startX = 80;
  const startY = 216;
  const gapX = 36;
  const gapY = 30;
  const slotAngles = [-0.08, 0.09, 0.06, -0.1, -0.06, 0.08];

  for (let i = 0; i < 6; i++) {
    const col = i % slotCols;
    const row = Math.floor(i / slotCols);
    const sx = startX + col * (slotW + gapX);
    const sy = startY + row * (slotH + gapY);

    rctx.save();
    roundRectPath(rctx, sx, sy, slotW, slotH, 18);
    rctx.fillStyle = 'rgba(255, 253, 247, 0.72)';
    rctx.fill();
    rctx.strokeStyle = 'rgba(24, 26, 36, 0.16)';
    rctx.lineWidth = 2.4;
    rctx.setLineDash([8, 6]);
    rctx.stroke();
    rctx.setLineDash([]);

    rctx.fillStyle = 'rgba(24, 26, 36, 0.36)';
    rctx.font = `700 16px ${FONT_ZINE_MONO}`;
    rctx.fillText(`VISA SLOT #${String(i + 3).padStart(2, '0')}`, sx + 18, sy + 28);
    rctx.restore();

    const stamp = eventStamps[i + 2] || null;
    if (stamp) {
      drawCyberEventStamp(
        rctx,
        stamp,
        sx + slotW * 0.5,
        sy + slotH * 0.52,
        118,
        slotAngles[i % slotAngles.length],
        images,
      );
      rctx.fillStyle = 'rgba(20, 22, 30, 0.55)';
      rctx.textAlign = 'center';
      rctx.font = `700 17px ${FONT_ZINE_MONO}`;
      rctx.fillText(truncateText(rctx, stamp.location || 'CYBER STAMP', slotW - 36), sx + slotW * 0.5, sy + slotH - 16);
      rctx.textAlign = 'left';
    } else {
      rctx.save();
      rctx.fillStyle = 'rgba(24, 26, 36, 0.25)';
      rctx.textAlign = 'center';
      rctx.font = `800 22px ${FONT_ZINE_MONO}`;
      rctx.fillText('READY FOR STAMP', sx + slotW * 0.5, sy + slotH * 0.5 - 6);
      rctx.font = `600 18px ${FONT_ZINE_SANS}`;
      rctx.fillText('等待活动现场发放', sx + slotW * 0.5, sy + slotH * 0.5 + 26);
      rctx.restore();
    }
  }

  return { leftCanvas, rightCanvas, leftHits, rightHits };
}

// SPREAD 07: Hand-Torn Origin Letter Collage + Grand Official Metallic Wax-Seal Finale (ZERO AI Dashboard!)
function renderManifestoSpread(model, copy, images, number) {
  const { leftCanvas, rightCanvas, lctx, rctx, leftHits, rightHits } = makeSpreadCanvases();
  const accent = model.identity.accentColor || '#3649e0';
  const foilPal = resolveFoilPalette(model.design.foilStyle, accent);
  const sc = copy.spreads.manifesto;
  const logoDark = images?.get('/brand/main-logo-dark.svg');

  // --- LEFT: Oversized Hand-Torn Ruled Letter + Slapped Memo Note Stickers ---
  drawPassportSpreadPageFrame(lctx, '#ece4d2', 'left', model, images);
  drawZineChapterPill(lctx, number, sc.noteTitle, { side: 'left', images });

  // Large slightly tilted hand-torn lined stationery sheet
  lctx.save();
  lctx.translate(PAGE_W * 0.5, 534);
  lctx.rotate(-0.02);
  const nw = 830;
  const nh = 680;
  drawTornPaperRect(lctx, -nw / 2, -nh / 2, nw, nh, {
    fill: '#fffdf7',
    stroke: 'rgba(24,24,28,0.12)',
    seed: 601,
    amp: 10,
    step: 30,
    roughTop: true,
    roughBottom: true,
    roughLeft: true,
    roughRight: true,
    shadow: true,
  });

  // Big translucent serif quote mark
  lctx.fillStyle = rgba(accent, 0.16);
  lctx.font = `700 220px ${FONT_ZINE_SERIF}`;
  lctx.fillText('“', -nw / 2 + 28, -nh / 2 + 186);

  // Clean wide notebook rules
  lctx.strokeStyle = 'rgba(54, 73, 224, 0.15)';
  lctx.lineWidth = 2;
  for (let ly = -nh / 2 + 168; ly < nh / 2 - 96; ly += 76) {
    lctx.beginPath();
    lctx.moveTo(-nw / 2 + 46, ly);
    lctx.lineTo(nw / 2 - 46, ly);
    lctx.stroke();
  }

  lctx.fillStyle = accent;
  lctx.font = `800 24px ${FONT_ZINE_MONO}`;
  lctx.fillText(sc.noteTitle, -nw / 2 + 52, -nh / 2 + 78);

  // HUGE, super-legible 42px Manifesto Text!
  lctx.fillStyle = '#16161a';
  lctx.font = `500 40px ${FONT_ZINE_SERIF}`;
  const noteText = model.identity.originStory || sc.defaultNote;
  const noteLines = wrapText(lctx, noteText, nw - 112, 5);
  noteLines.forEach((ln, idx) => lctx.fillText(ln, -nw / 2 + 54, -nh / 2 + 154 + idx * 76));

  lctx.fillStyle = 'rgba(22,22,26,0.68)';
  lctx.font = `700 32px ${FONT_ZINE_HAND}`;
  lctx.textAlign = 'right';
  lctx.fillText(`— ${model.identity.displayName}`, nw / 2 - 54, nh / 2 - 46);
  lctx.restore();

  drawWashiTapeStrip(lctx, PAGE_W * 0.5, 190, 230, 42, -0.04, model.design.washiStyle, accent);

  // Two bold slapped sticky notes at bottom for Discovery Source & Favorite Project (32px+ bold!)
  const discLabel = model.identity.discoverySource
    ? copy.discoverySources?.[model.identity.discoverySource] || model.identity.discoverySource
    : 'STARFIELD';
  const projLabel = model.identity.favoriteProject || 'KAMITSUBAKI CITY';

  lctx.save();
  lctx.translate(296, 1110);
  lctx.rotate(0.045);
  drawTornPaperRect(lctx, -206, -112, 412, 224, { fill: '#fde68a', stroke: null, seed: 620, amp: 7, shadow: true });
  lctx.fillStyle = 'rgba(24,24,28,0.58)';
  lctx.font = `800 20px ${FONT_ZINE_MONO}`;
  lctx.fillText('FIRST SIGNAL', -172, -58);
  lctx.fillStyle = '#141418';
  lctx.font = `900 40px ${FONT_ZINE_SANS}`;
  const dLines = wrapText(lctx, discLabel, 344, 2);
  dLines.forEach((ln, i) => lctx.fillText(ln, -172, 12 + i * 48));
  lctx.restore();

  lctx.save();
  lctx.translate(722, 1126);
  lctx.rotate(-0.04);
  drawTornPaperRect(lctx, -214, -112, 428, 224, { fill: '#dbeafe', stroke: null, seed: 625, amp: 7, shadow: true });
  lctx.fillStyle = 'rgba(30,58,138,0.72)';
  lctx.font = `800 20px ${FONT_ZINE_MONO}`;
  lctx.fillText('FAVORITE PROJECT', -178, -58);
  lctx.fillStyle = '#172554';
  lctx.font = `900 38px ${FONT_ZINE_SANS}`;
  const pLines = wrapText(lctx, projLabel, 356, 2);
  pLines.forEach((ln, i) => lctx.fillText(ln, -178, 12 + i * 48));
  lctx.restore();

  // --- RIGHT: Grand Official Archival Seal & Bearer Signature Finale (Pure Breathing Elegance!) ---
  drawPassportSpreadPageFrame(rctx, '#f6f2e8', 'right', model, images);
  if (logoDark) {
    drawTintedLogo(rctx, logoDark, PAGE_W * 0.5 - 290, PAGE_H * 0.48 - 290, 580, 580, '#18181b', 0.04);
  }
  drawZineChapterPill(rctx, number, 'CERTIFIED PASSPORT', { side: 'right', images });

  // Oversized Tilted Customs Verification Stamp
  rctx.save();
  rctx.translate(454, 426);
  rctx.rotate(-0.11);
  rctx.globalAlpha = 0.92;
  roundRectPath(rctx, -322, -166, 644, 332, 24);
  rctx.strokeStyle = '#151720';
  rctx.lineWidth = 8;
  rctx.stroke();
  roundRectPath(rctx, -304, -148, 608, 296, 16);
  rctx.lineWidth = 2.6;
  rctx.stroke();

  rctx.fillStyle = '#151720';
  rctx.textAlign = 'center';
  rctx.font = `800 26px ${FONT_ZINE_MONO}`;
  rctx.fillText('KAMITSUBAKI OBSERVATORY', 0, -84);
  rctx.font = `900 78px ${FONT_ZINE_DISPLAY}`;
  rctx.fillText('VERIFIED', 0, 14);
  rctx.font = `800 26px ${FONT_ZINE_MONO}`;
  rctx.fillText(sc.stampTop, 0, 82);
  rctx.font = `700 24px ${FONT_ZINE_MONO}`;
  rctx.fillText(`NO. ${model.identity.observerUid}`, 0, 122);
  rctx.restore();

  // Giant Official Embossed Metallic Seal (182px radius!)
  const sealYearTag = model.identity.sinceDate ? `EST.${model.identity.sinceYear}` : 'KMTB';
  drawMetallicSeal(rctx, 684, 836, 182, sealYearTag, sc.sealText, foilPal, images);

  // Expressive Large Bearer Signature Line at Bottom
  rctx.save();
  rctx.fillStyle = '#141418';
  rctx.font = `700 58px ${FONT_ZINE_HAND}`;
  rctx.fillText(truncateText(rctx, model.identity.helloName || model.identity.displayName, 640), 96, 1184);

  rctx.strokeStyle = 'rgba(20,20,24,0.38)';
  rctx.lineWidth = 3;
  rctx.beginPath();
  rctx.moveTo(86, 1206);
  rctx.lineTo(820, 1206);
  rctx.stroke();

  rctx.fillStyle = 'rgba(20,20,24,0.62)';
  rctx.font = `700 22px ${FONT_ZINE_MONO}`;
  rctx.fillText(`SIGNATURE OF BEARER  ·  NO. ${model.identity.observerUid}`, 88, 1248);
  rctx.restore();

  return { leftCanvas, rightCanvas, leftHits, rightHits };
}

export function renderSpreadCanvases(spread, model, copy, images) {
  switch (spread.id) {
    case 'identity':
      return renderIdentitySpread(model, copy, images, spread.number);
    case 'oshi':
      return renderOshiSpread(model, copy, images, spread.number);
    case 'tracks':
      return renderTracksSpread(model, copy, images, spread.number);
    case 'releases':
      return renderReleasesSpread(model, copy, images, spread.number);
    case 'lives':
      return renderLivesSpread(model, copy, images, spread.number);
    case 'stamps':
      return renderCyberStampsSpread(model, copy, images, spread.number);
    case 'manifesto':
    default:
      return renderManifestoSpread(model, copy, images, spread.number || '07');
  }
}
