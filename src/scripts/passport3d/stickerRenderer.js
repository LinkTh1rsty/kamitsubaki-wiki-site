// Splatoon-3-Locker-inspired Free-Placement Sticker & Site-Merch Renderer.
// Renders:
// - 24 curated Kamitsubaki / Observatory / Music / Stationery die-cut art stickers
// - 6 physical merch frames for any real site image (/images/artists/*, /images/albums/*, promo/event):
//     diecut | badge (metal pin) | polaroid | stamp (perforated) | vinyl (exposed disc) | tape (washi-pinned)
// - Sub-3ms fast compositing onto cached base canvases (60fps smooth dragging directly on 3D pages!)
// - Exact inverse-rotated hit-testing and Observatory selection reticle overlay

import { resolveBandHex } from '../../lib/observerPassport3dData.mjs';

const PAGE_W = 1024;
const PAGE_H = 1408;

const FONT_ZINE_DISPLAY = '"Anton", "Archivo", "Montserrat", "Noto Sans SC", "Noto Sans JP", Impact, sans-serif';
const FONT_ZINE_SANS = '"Noto Sans SC", "Noto Sans JP", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_ZINE_MONO = '"Space Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const FONT_ZINE_HAND = '"Permanent Marker", "Marker Felt", "Noto Sans SC", cursive';

function hexToRgb(hex, fallback = [232, 93, 117]) {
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

function drawCoverImage(ctx, img, x, y, w, h, focusY = 0.22) {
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

export function drawWashiStripAtOrigin(ctx, w, h, washiStyle, accentHex) {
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
  ctx.globalAlpha = 0.86;
  if (washiStyle === 'stars') {
    ctx.fillStyle = '#283666';
    ctx.fillRect(-hw - 8, -hh - 4, w + 16, h + 8);
    ctx.fillStyle = '#f8e39d';
    for (let sx = -hw + 14; sx < hw - 8; sx += 24) {
      const sy = (((Math.abs(sx) * 7) % 3) - 1) * (hh * 0.42);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (washiStyle === 'stripe') {
    ctx.fillStyle = '#f7f3ea';
    ctx.fillRect(-hw - 8, -hh - 4, w + 16, h + 8);
    for (let sx = -hw - h; sx < hw + h; sx += 26) {
      ctx.fillStyle = Math.round(sx / 26) % 2 === 0 ? '#d95462' : '#4860d8';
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
    g.addColorStop(0, rgba(accentHex, 0.8));
    g.addColorStop(0.5, rgba(accentHex, 0.56));
    g.addColorStop(1, rgba(accentHex, 0.84));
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
}

export function getStickerBounds(sticker) {
  if (sticker.kind === 'image') {
    switch (sticker.frame) {
      case 'badge':
        return { hw: 86, hh: 86 };
      case 'polaroid':
        return { hw: 94, hh: 112 };
      case 'vinyl':
        return { hw: 118, hh: 82 };
      case 'stamp':
        return { hw: 92, hh: 98 };
      case 'tape':
        return { hw: 92, hh: 96 };
      default:
        return { hw: 92, hh: 92 };
    }
  }
  switch (sticker.key) {
    case 'washi-tape':
    case 'moon-phase':
    case 'film-strip':
      return { hw: 114, hh: 32 };
    case 'vwp-witches':
    case 'live-pass':
    case 'ticket-stub':
    case 'fragile-tag':
    case 'station-sign':
      return { hw: 98, hh: 44 };
    case 'city-ticket':
    case 'hello-tag':
    case 'cassette':
    case 'earphone-tag':
    case 'kaf-ribbon':
    case 'lace-bow':
      return { hw: 100, hh: 58 };
    case 'barcode-id':
    case 'equalizer':
    case 'isotope-wave':
    case 'cat-signal':
    case 'airmail-seal':
      return { hw: 88, hh: 38 };
    case 'wax-mini':
    case 'brass-clip':
      return { hw: 52, hh: 52 };
    case 'midnight-coffee':
    case 'penlight-duo':
    case 'joucho-feather':
      return { hw: 68, hh: 82 };
    default:
      return { hw: 76, hh: 76 };
  }
}

function withShadow(ctx, fn) {
  ctx.save();
  ctx.shadowColor = 'rgba(4, 6, 14, 0.42)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 6;
  fn();
  ctx.restore();
}

function drawArtStickerAtOrigin(ctx, key, model, images) {
  const accent = model.identity.accentColor || '#e85d75';
  const washiStyle = model.design.washiStyle || 'stripe';
  const logoDark = images?.get('/brand/main-logo-dark.svg');

  if (key === 'kamitsubaki-oct') {
    const drawOct = (rad, fill) => {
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
    withShadow(ctx, () => drawOct(74, '#faf7f0'));
    drawOct(63, '#cf4858');
    if (logoDark) ctx.drawImage(logoDark, -42, -42, 84, 84);
  } else if (key === 'kaf-bloom') {
    withShadow(ctx, () => {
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
    withShadow(ctx, () => {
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
    withShadow(ctx, () => {
      roundRectPath(ctx, -98, -58, 196, 116, 16);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -90, -50, 180, 100, 11);
    ctx.fillStyle = '#cf5650';
    ctx.fill();
    roundRectPath(ctx, -84, -13, 168, 54, 6);
    ctx.fillStyle = '#faf7f0';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 22px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('HELLO', 0, -32);
    ctx.fillStyle = '#18181b';
    ctx.font = `700 23px ${FONT_ZINE_HAND}`;
    ctx.fillText(truncateText(ctx, model.identity.helloName || 'OBSERVER', 152), 0, 15);
  } else if (key === 'city-ticket') {
    withShadow(ctx, () => {
      roundRectPath(ctx, -102, -52, 204, 104, 14);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -94, -44, 188, 88, 9);
    ctx.fillStyle = '#e7effa';
    ctx.fill();
    ctx.fillStyle = '#245299';
    ctx.fillRect(-94, -44, 188, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 12px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('KAMITSUBAKI CITY PASS', -82, -32);
    ctx.fillStyle = '#1b2b4a';
    ctx.font = `800 24px ${FONT_ZINE_SANS}`;
    ctx.fillText('神椿市電鉄', -82, 4);
    ctx.font = `700 13px ${FONT_ZINE_MONO}`;
    ctx.fillText('SECTOR 01 → ∞', -82, 30);
  } else if (key === 'cassette') {
    withShadow(ctx, () => {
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
    ctx.textBaseline = 'middle';
    ctx.fillText('SIDE A · MIDNIGHT', 0, -16);
    for (const rx of [-30, 30]) {
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.arc(rx, 18, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1d2029';
      ctx.beginPath();
      ctx.arc(rx, 18, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (key === 'star-chart') {
    withShadow(ctx, () => {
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
    withShadow(ctx, () => {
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
    withShadow(ctx, () => {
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
    drawWashiStripAtOrigin(ctx, 220, 44, washiStyle, accent);
  } else if (key === 'wax-mini') {
    withShadow(ctx, () => {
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
    withShadow(ctx, () => {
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
    ctx.fillText('SIGNAL ON', 64, -10);
  } else if (key === 'isotope-wave') {
    // 13. Musical Isotope Voice Waveform Sticker
    withShadow(ctx, () => {
      roundRectPath(ctx, -86, -34, 172, 68, 15);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -78, -26, 156, 52, 10);
    const g = ctx.createLinearGradient(-78, 0, 78, 0);
    g.addColorStop(0, '#0ea5e9');
    g.addColorStop(1, '#6366f1');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    const bars = [10, 22, 34, 18, 28, 38, 20, 32, 16, 26, 12];
    bars.forEach((bh, i) => {
      ctx.fillRect(-62 + i * 11, -bh / 2 - 4, 5, bh);
    });
    ctx.font = `700 10px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('MUSICAL ISOTOPE · CeVIO', 0, 20);
  } else if (key === 'observatory-eye') {
    // 14. Celestial Observatory Eye Emblem Sticker
    withShadow(ctx, () => {
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.ellipse(0, 0, 78, 52, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#181c36';
    ctx.beginPath();
    ctx.ellipse(0, 0, 68, 42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c8d6ff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-54, 0);
    ctx.quadraticCurveTo(0, -34, 54, 0);
    ctx.quadraticCurveTo(0, 34, -54, 0);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-5, -5, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (key === 'witch-crest') {
    // 15. Purple Gold Witch Crest Diamond Sticker
    const drawDiam = (r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.82, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.82, 0);
      ctx.closePath();
      ctx.fill();
    };
    withShadow(ctx, () => drawDiam(76, '#faf7f0'));
    drawDiam(65, '#4c1d95');
    ctx.strokeStyle = '#f3d27a';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.fillStyle = '#fef0c7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 22px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('WITCH', 0, -6);
    ctx.font = `700 11px ${FONT_ZINE_MONO}`;
    ctx.fillText('✦ 05 ✦', 0, 18);
  } else if (key === 'pick-guitar') {
    // 16. Live Concert Guitar Pick Sticker
    const pickPath = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, 62 * s);
      ctx.bezierCurveTo(60 * s, 26 * s, 68 * s, -48 * s, 0, -56 * s);
      ctx.bezierCurveTo(-68 * s, -48 * s, -60 * s, 26 * s, 0, 62 * s);
      ctx.closePath();
    };
    withShadow(ctx, () => {
      pickPath(1.12);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    pickPath(0.96);
    const g = ctx.createLinearGradient(-50, -50, 50, 50);
    g.addColorStop(0, '#f97316');
    g.addColorStop(1, '#dc2626');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = '#fffbeb';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 22px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('KMTB', 0, -10);
    ctx.font = `700 11px ${FONT_ZINE_MONO}`;
    ctx.fillText('TOUR PICK', 0, 14);
  } else if (key === 'ticket-stub') {
    // 17. Golden Concert Admit-One Ticket Stub
    withShadow(ctx, () => {
      roundRectPath(ctx, -98, -42, 196, 84, 12);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -90, -34, 180, 68, 8);
    ctx.fillStyle = '#eab308';
    ctx.fill();
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(42, -34);
    ctx.lineTo(42, 34);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#291b04';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `900 24px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('ADMIT ONE', -78, -6);
    ctx.font = `700 11px ${FONT_ZINE_MONO}`;
    ctx.fillText('SEAT A-01 · LIVE', -78, 17);
    ctx.textAlign = 'center';
    ctx.font = `800 16px ${FONT_ZINE_MONO}`;
    ctx.fillText('VIP', 66, 2);
  } else if (key === 'earphone-tag') {
    // 18. Midnight Repeat Music Player Card Sticker
    withShadow(ctx, () => {
      roundRectPath(ctx, -96, -50, 192, 100, 16);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -88, -42, 176, 84, 11);
    ctx.fillStyle = '#18181f';
    ctx.fill();
    ctx.fillStyle = '#ec4899';
    ctx.font = `700 11px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('♪ ON REPEAT · 02:47', -74, -22);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 18px ${FONT_ZINE_SANS}`;
    ctx.fillText(truncateText(ctx, model.signatureSongs?.[0]?.title || 'KAMITSUBAKI MIX', 148), -74, 4);
    roundRectPath(ctx, -74, 22, 148, 6, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    roundRectPath(ctx, -74, 22, 98, 6, 3);
    ctx.fillStyle = '#ec4899';
    ctx.fill();
  } else if (key === 'equalizer') {
    // 19. Neon Studio EQ Meter Sticker
    withShadow(ctx, () => {
      roundRectPath(ctx, -84, -34, 168, 68, 14);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -76, -26, 152, 52, 9);
    ctx.fillStyle = '#101419';
    ctx.fill();
    const cols = [4, 7, 5, 8, 6, 3, 7, 5, 6, 4];
    cols.forEach((h, c) => {
      for (let r = 0; r < h; r++) {
        ctx.fillStyle = r >= 6 ? '#f43f5e' : r >= 4 ? '#facc15' : '#10b981';
        ctx.fillRect(-66 + c * 13.5, 16 - r * 5, 9, 3.5);
      }
    });
  } else if (key === 'airmail-seal') {
    // 20. Classic Blue PAR AVION Stamp Sticker
    withShadow(ctx, () => {
      roundRectPath(ctx, -86, -34, 172, 68, 10);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -78, -26, 156, 52, 6);
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(-72, -20, 144, 40);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 22px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('PAR AVION', 0, -4);
    ctx.font = `700 10px ${FONT_ZINE_MONO}`;
    ctx.fillText('BY AIR MAIL · OBSERVATORY', 0, 14);
  } else if (key === 'barcode-id') {
    // 21. Archival Barcode Strip Sticker
    withShadow(ctx, () => {
      roundRectPath(ctx, -88, -36, 176, 72, 10);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    ctx.fillStyle = '#18181b';
    const widths = [3, 1.5, 4, 2, 1.5, 3, 2, 4, 1.5, 3, 1.5, 2, 4, 1.5, 3, 2, 1.5, 4, 2, 3, 1.5, 3];
    let bx = -72;
    widths.forEach((w, i) => {
      if (i % 2 === 0) ctx.fillRect(bx, -24, w * 1.9, 34);
      bx += w * 2.5;
    });
    ctx.font = `700 12px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(`KMTB-${model.identity.observerUid || '191018'}`, 0, 22);
  } else if (key === 'fragile-tag') {
    // 22. Red & White HANDLE WITH CARE Warning Label
    withShadow(ctx, () => {
      roundRectPath(ctx, -96, -38, 192, 76, 12);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -88, -30, 176, 60, 8);
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, -82, -24, 164, 48, 5);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 22px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('FRAGILE · MUSIC', 0, -5);
    ctx.font = `700 10px ${FONT_ZINE_MONO}`;
    ctx.fillText('HANDLE WITH OBSERVER CARE', 0, 15);
  } else if (key === 'moon-phase') {
    // 23. Gold Foil Moon Phases Bar Sticker
    withShadow(ctx, () => {
      roundRectPath(ctx, -112, -28, 224, 56, 28);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -104, -20, 208, 40, 20);
    ctx.fillStyle = '#171925';
    ctx.fill();
    const xs = [-72, -36, 0, 36, 72];
    xs.forEach((mx, i) => {
      ctx.fillStyle = '#f6d57a';
      ctx.beginPath();
      ctx.arc(mx, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      if (i !== 2) {
        ctx.fillStyle = '#171925';
        const off = i === 0 ? -5 : i === 1 ? -9 : i === 3 ? 9 : 5;
        ctx.beginPath();
        ctx.arc(mx + off, 0, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  } else if (key === 'sparkle-cluster') {
    // 24. Gold Foil 4-Point Star Sparkle Cluster Sticker
    const drawStar4 = (sx, sy, r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.quadraticCurveTo(sx, sy, sx + r, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy + r);
      ctx.quadraticCurveTo(sx, sy, sx - r, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy - r);
      ctx.closePath();
      ctx.fill();
    };
    withShadow(ctx, () => {
      drawStar4(-12, -4, 34, '#fde68a');
      drawStar4(26, -24, 20, '#fef3c7');
      drawStar4(22, 22, 16, '#f59e0b');
    });
    drawStar4(-12, -4, 22, '#ffffff');
  } else if (key === 'gold-oct-seal') {
    // 25. Gilded Octagonal Kamitsubaki Seal
    const drawOct = (rad, fill) => {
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
    withShadow(ctx, () => drawOct(74, '#faf7f0'));
    const g = ctx.createLinearGradient(-60, -60, 60, 60);
    g.addColorStop(0, '#fef3c7');
    g.addColorStop(0.5, '#d4a238');
    g.addColorStop(1, '#926512');
    drawOct(64, g);
    if (logoDark) ctx.drawImage(logoDark, -40, -40, 80, 80);
  } else if (key === 'rim-butterfly') {
    // 26. RIM Azure Morpho Butterfly Die-Cut
    const wingPath = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, -10 * s);
      ctx.bezierCurveTo(38 * s, -68 * s, 78 * s, -22 * s, 48 * s, 12 * s);
      ctx.bezierCurveTo(64 * s, 38 * s, 26 * s, 68 * s, 0, 22 * s);
      ctx.bezierCurveTo(-26 * s, 68 * s, -64 * s, 38 * s, -48 * s, 12 * s);
      ctx.bezierCurveTo(-78 * s, -22 * s, -38 * s, -68 * s, 0, -10 * s);
      ctx.closePath();
    };
    withShadow(ctx, () => {
      wingPath(1.12);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    wingPath(0.96);
    const g = ctx.createLinearGradient(-60, -50, 60, 50);
    g.addColorStop(0, '#60a5fa');
    g.addColorStop(0.5, '#2563eb');
    g.addColorStop(1, '#1e3a8a');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#dbeafe';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    roundRectPath(ctx, -4, -30, 8, 58, 4);
    ctx.fill();
  } else if (key === 'haru-flame') {
    // 27. Harusaruhi Crimson Flame Emblem
    const flamePath = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, -68 * s);
      ctx.bezierCurveTo(44 * s, -28 * s, 66 * s, 18 * s, 38 * s, 54 * s);
      ctx.quadraticCurveTo(0, 74 * s, -38 * s, 54 * s);
      ctx.bezierCurveTo(-66 * s, 18 * s, -44 * s, -28 * s, 0, -68 * s);
      ctx.closePath();
    };
    withShadow(ctx, () => {
      flamePath(1.08);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    flamePath(0.93);
    const g = ctx.createLinearGradient(0, -60, 0, 60);
    g.addColorStop(0, '#facc15');
    g.addColorStop(0.45, '#f97316');
    g.addColorStop(1, '#dc2626');
    ctx.fillStyle = g;
    ctx.fill();
    flamePath(0.52);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
  } else if (key === 'joucho-feather') {
    // 28. Isekaijoucho Pure White Star Feather
    withShadow(ctx, () => {
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.ellipse(0, 0, 44, 78, 0.24, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.save();
    ctx.rotate(0.24);
    const g = ctx.createLinearGradient(-30, -64, 30, 64);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.65, '#e0e7ff');
    g.addColorStop(1, '#818cf8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, -4, 32, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -58);
    ctx.lineTo(0, 68);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(99, 102, 241, 0.35)';
    ctx.lineWidth = 1.6;
    for (let y = -40; y <= 36; y += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(24, y - 10);
      ctx.moveTo(0, y);
      ctx.lineTo(-24, y - 10);
      ctx.stroke();
    }
    ctx.restore();
  } else if (key === 'koko-cross') {
    // 29. KOKO Violet Cross Star Crest
    withShadow(ctx, () => {
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.arc(0, 0, 70, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#2e1065';
    ctx.beginPath();
    ctx.arc(0, 0, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e9d5ff';
    ctx.beginPath();
    ctx.moveTo(0, -44);
    ctx.lineTo(10, -10);
    ctx.lineTo(44, 0);
    ctx.lineTo(10, 10);
    ctx.lineTo(0, 44);
    ctx.lineTo(-10, 10);
    ctx.lineTo(-44, 0);
    ctx.lineTo(-10, -10);
    ctx.closePath();
    ctx.fill();
  } else if (key === 'kaf-ribbon') {
    // 30. KAF Crimson Double Bow Ribbon
    const bowShape = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, -10 * s);
      ctx.bezierCurveTo(54 * s, -54 * s, 96 * s, -12 * s, 72 * s, 20 * s);
      ctx.quadraticCurveTo(32 * s, 32 * s, 0, 10 * s);
      ctx.quadraticCurveTo(-32 * s, 32 * s, -72 * s, 20 * s);
      ctx.bezierCurveTo(-96 * s, -12 * s, -54 * s, -54 * s, 0, -10 * s);
      ctx.closePath();
    };
    withShadow(ctx, () => {
      bowShape(1.12);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    // Ribbon tails
    ctx.fillStyle = '#be123c';
    ctx.beginPath();
    ctx.moveTo(-10, 8);
    ctx.lineTo(-42, 54);
    ctx.lineTo(-16, 48);
    ctx.lineTo(0, 16);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(10, 8);
    ctx.lineTo(42, 54);
    ctx.lineTo(16, 48);
    ctx.lineTo(0, 16);
    ctx.closePath();
    ctx.fill();
    bowShape(0.96);
    ctx.fillStyle = '#f43f5e';
    ctx.fill();
    ctx.strokeStyle = '#ffe4e6';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#be123c';
    roundRectPath(ctx, -14, -14, 28, 28, 9);
    ctx.fill();
  } else if (key === 'station-sign') {
    // 31. Japanese Railway Station Sign "神椿駅"
    withShadow(ctx, () => {
      roundRectPath(ctx, -98, -44, 196, 88, 12);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -90, -36, 180, 72, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(-90, 4, 180, 12);
    ctx.fillStyle = '#18181b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 28px ${FONT_ZINE_SANS}`;
    ctx.fillText('神 椿 駅', 0, -14);
    ctx.font = `700 11px ${FONT_ZINE_MONO}`;
    ctx.fillText('KAMITSUBAKI STA.', 0, 26);
  } else if (key === 'minidisc-silver') {
    // 32. Y2K Metallic Silver MiniDisc
    withShadow(ctx, () => {
      roundRectPath(ctx, -70, -70, 140, 140, 16);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -62, -62, 124, 124, 10);
    const g = ctx.createLinearGradient(-62, -62, 62, 62);
    g.addColorStop(0, '#e2e8f0');
    g.addColorStop(0.5, '#94a3b8');
    g.addColorStop(1, '#475569');
    ctx.fillStyle = g;
    ctx.fill();
    roundRectPath(ctx, -46, -46, 72, 92, 6);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(34, -44, 24, 88);
    ctx.fillStyle = accent;
    ctx.fillRect(-46, -46, 72, 22);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 10px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('MD 74m', -38, -32);
    ctx.fillStyle = '#1e293b';
    ctx.font = `800 16px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('KMTB', -38, 12);
  } else if (key === 'cd-prism') {
    // 33. Holographic Iridescent Prism CD
    withShadow(ctx, () => {
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.arc(0, 0, 72, 0, Math.PI * 2);
      ctx.fill();
    });
    const g = ctx.createLinearGradient(-62, -62, 62, 62);
    g.addColorStop(0, '#e0f2fe');
    g.addColorStop(0.28, '#c4b5fd');
    g.addColorStop(0.55, '#fbcfe8');
    g.addColorStop(0.8, '#fef08a');
    g.addColorStop(1, '#a7f3d0');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#faf7f0';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
  } else if (key === 'penlight-duo') {
    // 34. Concert Dual Cheering Penlights
    withShadow(ctx, () => {
      roundRectPath(ctx, -56, -74, 112, 148, 28);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    const drawStick = (rot, color) => {
      ctx.save();
      ctx.rotate(rot);
      roundRectPath(ctx, -11, -56, 22, 74, 11);
      ctx.fillStyle = color;
      ctx.fill();
      roundRectPath(ctx, -8, 16, 16, 40, 5);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(-5, -48, 4, 54);
      ctx.restore();
    };
    drawStick(-0.34, '#ec4899');
    drawStick(0.34, '#38bdf8');
  } else if (key === 'film-strip') {
    // 35. 35mm Cinema Film Strip
    withShadow(ctx, () => {
      roundRectPath(ctx, -112, -32, 224, 64, 8);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    roundRectPath(ctx, -106, -26, 212, 52, 5);
    ctx.fillStyle = '#18181b';
    ctx.fill();
    ctx.fillStyle = '#faf7f0';
    for (let sx = -96; sx <= 90; sx += 18) {
      ctx.fillRect(sx, -22, 8, 6);
      ctx.fillRect(sx, 16, 8, 6);
    }
    const tints = ['#e85d75', '#4c82d8', '#6366f1', '#f59e0b'];
    tints.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(-94 + i * 48, -11, 40, 22);
    });
  } else if (key === 'oshi-heart') {
    // 36. Hand-drawn "推" Oshi Heart Badge
    const heartPath = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, 54 * s);
      ctx.bezierCurveTo(68 * s, 14 * s, 72 * s, -48 * s, 30 * s, -54 * s);
      ctx.bezierCurveTo(10 * s, -56 * s, 0, -34 * s, 0, -24 * s);
      ctx.bezierCurveTo(0, -34 * s, -10 * s, -56 * s, -30 * s, -54 * s);
      ctx.bezierCurveTo(-72 * s, -48 * s, -68 * s, 14 * s, 0, 54 * s);
      ctx.closePath();
    };
    withShadow(ctx, () => {
      heartPath(1.1);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    heartPath(0.95);
    ctx.fillStyle = '#e11d48';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 40px ${FONT_ZINE_SANS}`;
    ctx.fillText('推', 0, -2);
  } else if (key === 'midnight-coffee') {
    // 37. Midnight Listening Coffee Cup
    withShadow(ctx, () => {
      roundRectPath(ctx, -58, -74, 116, 148, 22);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    ctx.fillStyle = '#e7dfd0';
    ctx.beginPath();
    ctx.moveTo(-36, -34);
    ctx.lineTo(36, -34);
    ctx.lineTo(26, 62);
    ctx.lineTo(-26, 62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-32, -8, 64, 34);
    roundRectPath(ctx, -44, -48, 88, 18, 6);
    ctx.fillStyle = '#18181b';
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 12px ${FONT_ZINE_MONO}`;
    ctx.fillText('02:00 AM', 0, 9);
  } else if (key === 'brass-clip') {
    // 38. Vintage Brass Binder Clip
    withShadow(ctx, () => {
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.arc(0, 0, 48, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, -18, 18, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-30, 34);
    ctx.lineTo(30, 34);
    ctx.lineTo(20, -12);
    ctx.lineTo(-20, -12);
    ctx.closePath();
    const g = ctx.createLinearGradient(-30, -12, 30, 34);
    g.addColorStop(0, '#fde68a');
    g.addColorStop(0.55, '#d97706');
    g.addColorStop(1, '#78350f');
    ctx.fillStyle = g;
    ctx.fill();
  } else if (key === 'obs-verified') {
    // 39. Double-Ring Blue Observatory Verified Seal
    withShadow(ctx, () => {
      ctx.fillStyle = '#faf7f0';
      ctx.beginPath();
      ctx.arc(0, 0, 72, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#2563eb';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 10px ${FONT_ZINE_MONO}`;
    ctx.fillText('OBSERVATORY', 0, -24);
    ctx.font = `900 24px ${FONT_ZINE_DISPLAY}`;
    ctx.fillText('VERIFIED', 0, 2);
    ctx.font = `700 10px ${FONT_ZINE_MONO}`;
    ctx.fillText('★ OFFICIAL ★', 0, 26);
  } else if (key === 'lace-bow') {
    // 40. Gothic Midnight Lace Bow
    const bow = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, -12 * s);
      ctx.bezierCurveTo(60 * s, -52 * s, 96 * s, -6 * s, 72 * s, 26 * s);
      ctx.quadraticCurveTo(30 * s, 34 * s, 0, 12 * s);
      ctx.quadraticCurveTo(-30 * s, 34 * s, -72 * s, 26 * s);
      ctx.bezierCurveTo(-96 * s, -6 * s, -60 * s, -52 * s, 0, -12 * s);
      ctx.closePath();
    };
    withShadow(ctx, () => {
      bow(1.12);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    bow(0.96);
    ctx.fillStyle = '#3b0764';
    ctx.fill();
    ctx.strokeStyle = '#e9d5ff';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f5d0fe';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawImageMerchStickerAtOrigin(ctx, sticker, img, accentHex, washiStyle) {
  const frame = sticker.frame || 'badge';

  const drawImgOrFallback = (x, y, w, h) => {
    if (img) {
      drawCoverImage(ctx, img, x, y, w, h, 0.2);
    } else {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, accentHex);
      g.addColorStop(1, '#20263b');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    }
  };

  if (frame === 'badge') {
    // Metallic Ita-Bag Pin Badge (吧唧)
    const r = 80;
    withShadow(ctx, () => {
      ctx.fillStyle = '#e5e7eb';
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    drawImgOrFallback(-r, -r, r * 2, r * 2);

    // Glossy enamel highlight arc + subtle metallic rim shading
    const sheen = ctx.createLinearGradient(-r, -r, r * 0.6, r * 0.4);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.06)');
    sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.26)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r - 1.5, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  if (frame === 'polaroid') {
    const w = 180;
    const h = 216;
    withShadow(ctx, () => {
      roundRectPath(ctx, -w / 2, -h / 2, w, h, 8);
      ctx.fillStyle = '#fdfbf7';
      ctx.fill();
    });
    ctx.strokeStyle = 'rgba(24, 24, 30, 0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    roundRectPath(ctx, -w / 2 + 12, -h / 2 + 12, w - 24, 152, 4);
    ctx.clip();
    drawImgOrFallback(-w / 2 + 12, -h / 2 + 12, w - 24, 152);
    ctx.restore();

    ctx.fillStyle = '#18181b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 18px ${FONT_ZINE_SANS}`;
    ctx.fillText(truncateText(ctx, sticker.label || 'KAMITSUBAKI', w - 28), 0, h / 2 - 24);
    return;
  }

  if (frame === 'vinyl') {
    // Exposed Vinyl Record + Album Sleeve
    withShadow(ctx, () => {
      ctx.fillStyle = '#15171d';
      ctx.beginPath();
      ctx.arc(40, 0, 74, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    for (const rr of [62, 50, 38]) {
      ctx.beginPath();
      ctx.arc(40, 0, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(40, 0, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#faf7f0';
    ctx.beginPath();
    ctx.arc(40, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    // Square Jacket on the left
    const s = 152;
    withShadow(ctx, () => {
      roundRectPath(ctx, -112, -s / 2, s, s, 6);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    ctx.save();
    roundRectPath(ctx, -108, -s / 2 + 4, s - 8, s - 8, 4);
    ctx.clip();
    drawImgOrFallback(-108, -s / 2 + 4, s - 8, s - 8);
    ctx.restore();
    return;
  }

  if (frame === 'stamp') {
    // Perforated Postage Stamp Sticker
    const w = 176;
    const h = 190;
    withShadow(ctx, () => {
      ctx.fillStyle = '#faf7f0';
      ctx.fillRect(-w / 2, -h / 2, w, h);
    });
    ctx.save();
    ctx.fillStyle = '#faf7f0';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    // Scalloped stamp edge dots (subtle dark notch impression)
    ctx.fillStyle = 'rgba(18, 22, 32, 0.22)';
    for (let x = -w / 2 + 12; x <= w / 2 - 12; x += 18) {
      ctx.beginPath();
      ctx.arc(x, -h / 2, 4, 0, Math.PI * 2);
      ctx.arc(x, h / 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let y = -h / 2 + 12; y <= h / 2 - 12; y += 18) {
      ctx.beginPath();
      ctx.arc(-w / 2, y, 4, 0, Math.PI * 2);
      ctx.arc(w / 2, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(-w / 2 + 14, -h / 2 + 14, w - 28, h - 42);
    ctx.clip();
    drawImgOrFallback(-w / 2 + 14, -h / 2 + 14, w - 28, h - 42);
    ctx.restore();

    ctx.fillStyle = '#27272a';
    ctx.font = `700 11px ${FONT_ZINE_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('KMTB POST', -w / 2 + 15, h / 2 - 11);
    ctx.textAlign = 'right';
    ctx.fillText('191', w / 2 - 15, h / 2 - 11);
    ctx.restore();
    return;
  }

  if (frame === 'tape') {
    // Photo Print Pinned with Translucent Washi Tape
    const s = 166;
    withShadow(ctx, () => {
      roundRectPath(ctx, -s / 2, -s / 2, s, s, 6);
      ctx.fillStyle = '#faf7f0';
      ctx.fill();
    });
    ctx.save();
    roundRectPath(ctx, -s / 2 + 8, -s / 2 + 8, s - 16, s - 16, 4);
    ctx.clip();
    drawImgOrFallback(-s / 2 + 8, -s / 2 + 8, s - 16, s - 16);
    ctx.restore();

    ctx.save();
    ctx.translate(0, -s / 2 + 2);
    ctx.rotate(-0.08);
    drawWashiStripAtOrigin(ctx, 118, 28, washiStyle, accentHex);
    ctx.restore();
    return;
  }

  // Default: Thick White Die-Cut Sticker
  const s = 172;
  withShadow(ctx, () => {
    roundRectPath(ctx, -s / 2, -s / 2, s, s, 20);
    ctx.fillStyle = '#fbf8f2';
    ctx.fill();
  });
  ctx.save();
  roundRectPath(ctx, -s / 2 + 11, -s / 2 + 11, s - 22, s - 22, 12);
  ctx.clip();
  drawImgOrFallback(-s / 2 + 11, -s / 2 + 11, s - 22, s - 22);
  ctx.restore();
}

export function drawCornerHardwareOverlay(ctx, hardwareKey, side) {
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

export function drawElasticBandOverlay(ctx, bandKey, accentHex, side) {
  const hex = resolveBandHex(bandKey, accentHex);
  if (!hex) return;
  const bw = 58;
  const bx = side === 'right' ? PAGE_W - 148 : 90;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.46)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = side === 'right' ? -4 : 4;
  ctx.fillStyle = hex;
  ctx.fillRect(bx, 0, bw, PAGE_H);
  ctx.shadowColor = 'transparent';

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

const GIZMO_PAD = 12;
const GIZMO_ROT_OFFSET = 46;

function getGizmoHandleCenters(sticker) {
  const { hw, hh } = getStickerBounds(sticker);
  const sc = Math.max(0.45, sticker.scale || 1);
  const shw = hw * sc;
  const shh = hh * sc;
  return {
    shw,
    shh,
    rotate: { x: 0, y: -(shh + GIZMO_PAD + GIZMO_ROT_OFFSET) },
    scale: { x: shw + GIZMO_PAD, y: shh + GIZMO_PAD },
    delete: { x: shw + GIZMO_PAD, y: -(shh + GIZMO_PAD) },
  };
}

/**
 * Draws a crisp scale-independent interactive manipulation Gizmo directly on the 3D passport surface:
 * - Top stem + circular Rotate handle
 * - Bottom-right diagonal Scale handle
 * - Top-right crimson Delete (×) handle
 * - Subtle bottom numeric readout pill (scale% · rot°)
 */
function drawSelectionReticle(ctx, sticker, activeDragMode = null) {
  const { shw, shh, rotate, scale, delete: del } = getGizmoHandleCenters(sticker);
  const boxX = -shw - GIZMO_PAD;
  const boxY = -shh - GIZMO_PAD;
  const boxW = (shw + GIZMO_PAD) * 2;
  const boxH = (shh + GIZMO_PAD) * 2;

  ctx.save();
  // High-contrast double dashed bounding frame (readable on both dark leather and light paper)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 3.6;
  ctx.setLineDash([10, 7]);
  roundRectPath(ctx, boxX, boxY, boxW, boxH, 12);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([10, 7]);
  ctx.lineDashOffset = 8.5;
  ctx.stroke();
  ctx.setLineDash([]);

  // Top stem leading to Rotate Handle
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, boxY);
  ctx.lineTo(rotate.x, rotate.y + 18);
  ctx.stroke();
  ctx.strokeStyle = '#11131a';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Subtle passive corner dots on top-left & bottom-left
  for (const [cx, cy] of [[boxX, boxY], [boxX, boxY + boxH]]) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#11131a';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 1. Rotate Handle (Top Center)
  ctx.save();
  ctx.translate(rotate.x, rotate.y);
  ctx.shadowColor = 'rgba(0,0,0,0.42)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = activeDragMode === 'rotate' ? '#4858f0' : '#ffffff';
  ctx.strokeStyle = '#11131a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 21, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();

  ctx.strokeStyle = activeDragMode === 'rotate' ? '#ffffff' : '#11131a';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 9.5, -Math.PI * 0.72, Math.PI * 0.72);
  ctx.stroke();
  // Arrowhead on circular arc
  ctx.beginPath();
  ctx.moveTo(5, -10.5);
  ctx.lineTo(10.5, -6.5);
  ctx.lineTo(4.5, -2.5);
  ctx.stroke();
  ctx.restore();

  // 2. Scale Handle (Bottom-Right Corner)
  ctx.save();
  ctx.translate(scale.x, scale.y);
  ctx.shadowColor = 'rgba(0,0,0,0.42)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = activeDragMode === 'scale' ? '#4858f0' : '#ffffff';
  ctx.strokeStyle = '#11131a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 21, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();

  ctx.strokeStyle = activeDragMode === 'scale' ? '#ffffff' : '#11131a';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-7.5, -7.5);
  ctx.lineTo(7.5, 7.5);
  ctx.moveTo(-7.5, -1.5);
  ctx.lineTo(-7.5, -7.5);
  ctx.lineTo(-1.5, -7.5);
  ctx.moveTo(1.5, 7.5);
  ctx.lineTo(7.5, 7.5);
  ctx.lineTo(7.5, 1.5);
  ctx.stroke();
  ctx.restore();

  // 3. Delete Handle (Top-Right Corner, Crimson ×)
  ctx.save();
  ctx.translate(del.x, del.y);
  ctx.shadowColor = 'rgba(0,0,0,0.42)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#dc2626';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-6.5, -6.5);
  ctx.lineTo(6.5, 6.5);
  ctx.moveTo(6.5, -6.5);
  ctx.lineTo(-6.5, 6.5);
  ctx.stroke();
  ctx.restore();

  // 4. Compact Live Numeric HUD Pill below frame
  const pct = Math.round((sticker.scale || 1) * 100);
  const deg = Math.round(sticker.rot || 0);
  const readout = activeDragMode === 'scale' ? `${pct}%` : activeDragMode === 'rotate' ? `${deg}°` : `${pct}% · ${deg}°`;
  ctx.font = `700 15px ${FONT_ZINE_MONO}`;
  const pillW = Math.max(88, ctx.measureText(readout).width + 24);
  const pillH = 28;
  const pillY = boxY + boxH + 16;
  roundRectPath(ctx, -pillW / 2, pillY, pillW, pillH, 14);
  ctx.fillStyle = activeDragMode ? '#4858f0' : 'rgba(15, 18, 28, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(readout, 0, pillY + pillH / 2 + 0.5);

  ctx.restore();
}

/**
 * Hit-tests the interactive Rotate / Scale / Delete handles of the currently selected sticker.
 * Operates in unscaled rotated canvas-pixel space so handles stay equally easy to grab at any scale!
 */
export function hitTestSelectedGizmo(placedStickers, selectedId, surface, u, v) {
  if (!selectedId || !Array.isArray(placedStickers)) return null;
  const s = placedStickers.find((item) => item.id === selectedId && item.surface === surface);
  if (!s) return null;

  const px = u * PAGE_W;
  const py = v * PAGE_H;
  const cx = s.x * PAGE_W;
  const cy = s.y * PAGE_H;
  const dx = px - cx;
  const dy = py - cy;
  const rad = -((s.rot || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  const { rotate, scale, delete: del } = getGizmoHandleCenters(s);
  if (Math.hypot(lx - del.x, ly - del.y) <= 44) return { sticker: s, handle: 'delete' };
  if (Math.hypot(lx - rotate.x, ly - rotate.y) <= 46) return { sticker: s, handle: 'rotate' };
  if (Math.hypot(lx - scale.x, ly - scale.y) <= 46) return { sticker: s, handle: 'scale' };
  return null;
}

/**
 * Exact inverse-transformed hit-test for selecting/dragging placed stickers directly on 3D book pages.
 */
export function hitTestPlacedSticker(placedStickers, surface, u, v) {
  if (!Array.isArray(placedStickers) || !placedStickers.length) return null;
  const px = u * PAGE_W;
  const py = v * PAGE_H;

  for (let i = placedStickers.length - 1; i >= 0; i--) {
    const s = placedStickers[i];
    if (s.surface !== surface) continue;
    const cx = s.x * PAGE_W;
    const cy = s.y * PAGE_H;
    const dx = px - cx;
    const dy = py - cy;
    const rad = -((s.rot || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const sc = Math.max(0.45, s.scale || 1);
    const lx = (dx * cos - dy * sin) / sc;
    const ly = (dx * sin + dy * cos) / sc;
    const { hw, hh } = getStickerBounds(s);
    const hitPad = 14;
    if (Math.abs(lx) <= hw + hitPad && Math.abs(ly) <= hh + hitPad) {
      return s;
    }
  }
  return null;
}

/**
 * High-speed compositing (2–3ms) of placed stickers + cover hardware/band onto a cached baseCanvas.
 * Enables 60fps real-time dragging, scaling & rotating directly on the Three.js curved pages!
 */
export function compositeSurfaceStickers(
  targetCanvas,
  baseCanvas,
  { surface, model, images, selectedId = null, showSelection = false, activeDragMode = null },
) {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx || !baseCanvas) return;

  ctx.clearRect(0, 0, PAGE_W, PAGE_H);
  ctx.drawImage(baseCanvas, 0, 0);

  const placed = (model.design.placedStickers || []).filter((s) => s.surface === surface);
  const accent = model.identity.accentColor || '#e85d75';
  const washiStyle = model.design.washiStyle || 'stripe';

  // Clip stickers cleanly inside the rounded physical sheet boundary
  ctx.save();
  const isLeft = surface === 'back' || surface.endsWith(':L');
  const rOut = surface === 'cover' || surface === 'back' ? 56 : 42;
  const rIn = surface === 'cover' || surface === 'back' ? 10 : 0;
  const rTL = isLeft ? rOut : rIn;
  const rBL = isLeft ? rOut : rIn;
  const rTR = isLeft ? rIn : rOut;
  const rBR = isLeft ? rIn : rOut;
  ctx.beginPath();
  ctx.moveTo(rTL, 0);
  ctx.lineTo(PAGE_W - rTR, 0);
  ctx.arcTo(PAGE_W, 0, PAGE_W, rTR, rTR);
  ctx.lineTo(PAGE_W, PAGE_H - rBR);
  ctx.arcTo(PAGE_W, PAGE_H, PAGE_W - rBR, PAGE_H, rBR);
  ctx.lineTo(rBL, PAGE_H);
  ctx.arcTo(0, PAGE_H, 0, PAGE_H - rBL, rBL);
  ctx.lineTo(0, rTL);
  ctx.arcTo(0, 0, rTL, 0, rTL);
  ctx.closePath();
  ctx.clip();

  let selectedOverlaySticker = null;
  for (const s of placed) {
    ctx.save();
    ctx.translate(s.x * PAGE_W, s.y * PAGE_H);
    ctx.rotate(((s.rot || 0) * Math.PI) / 180);
    const sc = s.scale || 1;
    ctx.scale(s.flipX ? -sc : sc, sc);

    if (s.kind === 'image') {
      const img = s.src ? images?.get(s.src) || null : null;
      drawImageMerchStickerAtOrigin(ctx, s, img, accent, washiStyle);
    } else {
      drawArtStickerAtOrigin(ctx, s.key, model, images);
    }
    ctx.restore();

    if (showSelection && selectedId && s.id === selectedId) {
      selectedOverlaySticker = s;
    }
  }

  // On front & back covers, strap and metal corner protectors sit physically OVER stickers!
  if (surface === 'cover') {
    drawElasticBandOverlay(ctx, model.design.elasticBand, accent, 'right');
    drawCornerHardwareOverlay(ctx, model.design.cornerHardware, 'right');
  } else if (surface === 'back') {
    drawElasticBandOverlay(ctx, model.design.elasticBand, accent, 'left');
    drawCornerHardwareOverlay(ctx, model.design.cornerHardware, 'left');
  }

  // Draw interactive selection Gizmo on TOP of everything so handles are never obscured!
  if (selectedOverlaySticker) {
    ctx.save();
    ctx.translate(selectedOverlaySticker.x * PAGE_W, selectedOverlaySticker.y * PAGE_H);
    ctx.rotate(((selectedOverlaySticker.rot || 0) * Math.PI) / 180);
    drawSelectionReticle(ctx, selectedOverlaySticker, activeDragMode);
    ctx.restore();
  }
  ctx.restore();
}
