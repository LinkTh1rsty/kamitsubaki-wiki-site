// Clean, zero-timer procedural desk surface renderer supporting 3 customizable desk themes:
// - "mat": Classic self-healing green cutting mat with ruler ticks
// - "obsidian": Kamitsubaki Observatory precision dark star-grid desk
// - "wood": Warm walnut/oak archival desk with subtle wood-grain fibers & brass ruler grid

function hexToRgb(hex, fallback = [123, 168, 232]) {
  if (typeof hex !== 'string') return fallback;
  const m = hex.trim().match(/^#([\da-f]{6})$/i);
  if (!m) return fallback;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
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

let cachedMatGrainTile = null;
function getMatGrainTile() {
  if (cachedMatGrainTile) return cachedMatGrainTile;
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const tctx = tile.getContext('2d');
  if (tctx) {
    const rand = mulberry32(778899);
    for (let i = 0; i < 380; i++) {
      tctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.024)';
      tctx.fillRect(rand() * 128, rand() * 128, 1.5, 1.5);
    }
  }
  cachedMatGrainTile = tile;
  return tile;
}

let cachedWoodTile = null;
function getWoodGrainTile() {
  if (cachedWoodTile) return cachedWoodTile;
  const W = 256;
  const H = 256;
  const tile = document.createElement('canvas');
  tile.width = W;
  tile.height = H;
  const ctx = tile.getContext('2d');
  if (ctx) {
    const rand = mulberry32(441122);
    for (let y = 0; y < H; y += 2) {
      const wave = Math.sin(y * 0.08) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(32, 16, 6, ${0.03 + wave * 0.045})`;
      ctx.fillRect(0, y, W, 1.5);
    }
    for (let i = 0; i < 42; i++) {
      const y = rand() * H;
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(255, 224, 180, 0.035)' : 'rgba(24, 12, 4, 0.05)';
      ctx.lineWidth = 1 + rand() * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(W * 0.33, y + (rand() - 0.5) * 14, W * 0.66, y + (rand() - 0.5) * 14, W, y);
      ctx.stroke();
    }
  }
  cachedWoodTile = tile;
  return tile;
}

function drawMatBase(ctx, width, height, { theme = 'mat', accentColor = '#e85d75', brandImages = null }) {
  const [ar, ag, ab] = hexToRgb(accentColor);
  const mode = theme === 'obsidian' || theme === 'wood' ? theme : 'mat';

  // 1. Clean studio desk base gradient
  if (mode === 'obsidian') {
    const bg = ctx.createRadialGradient(
      width * 0.48,
      height * 0.46,
      width * 0.06,
      width * 0.5,
      height * 0.5,
      width * 0.78,
    );
    bg.addColorStop(0, '#171b24');
    bg.addColorStop(0.6, '#0f1219');
    bg.addColorStop(1, '#080a0e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const wash = ctx.createRadialGradient(
      width * 0.5,
      height * 0.48,
      width * 0.05,
      width * 0.5,
      height * 0.48,
      width * 0.52,
    );
    wash.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0.09)`);
    wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);
  } else if (mode === 'wood') {
    const bg = ctx.createRadialGradient(
      width * 0.42,
      height * 0.36,
      width * 0.05,
      width * 0.5,
      height * 0.5,
      width * 0.84,
    );
    bg.addColorStop(0, '#6a4c38');
    bg.addColorStop(0.55, '#523929');
    bg.addColorStop(1, '#39261b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const woodPat = ctx.createPattern(getWoodGrainTile(), 'repeat');
    if (woodPat) {
      ctx.fillStyle = woodPat;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    const bg = ctx.createRadialGradient(
      width * 0.38,
      height * 0.32,
      width * 0.05,
      width * 0.5,
      height * 0.52,
      width * 0.82,
    );
    bg.addColorStop(0, '#5a916e');
    bg.addColorStop(0.55, '#477a5a');
    bg.addColorStop(1, '#345e43');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const sunWash = ctx.createLinearGradient(0, 0, width * 0.75, height * 0.85);
    sunWash.addColorStop(0, 'rgba(255, 250, 224, 0.08)');
    sunWash.addColorStop(0.5, 'rgba(255, 250, 224, 0.02)');
    sunWash.addColorStop(1, 'rgba(10, 28, 18, 0.12)');
    ctx.fillStyle = sunWash;
    ctx.fillRect(0, 0, width, height);
  }

  const grain = ctx.createPattern(getMatGrainTile(), 'repeat');
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Precision cutting-mat / archival grid & millimeter ruler
  const cols = width >= 1500 ? 20 : width < 760 ? 11 : 18;
  const rows = 10;
  const marginX = Math.max(32, Math.round(width * 0.056));
  const marginY = Math.max(42, Math.round(height * 0.088));
  const cell = Math.min((width - marginX * 2) / cols, (height - marginY * 2) / rows);
  const gridW = cell * cols;
  const gridH = cell * rows;
  const originX = Math.round((width - gridW) / 2) + 0.5;
  const originY = Math.round((height - gridH) / 2) + 0.5;

  ctx.save();
  const majorColor =
    mode === 'obsidian'
      ? 'rgba(224, 232, 246, 0.11)'
      : mode === 'wood'
        ? 'rgba(250, 234, 206, 0.18)'
        : 'rgba(238, 250, 240, 0.30)';
  const subColor =
    mode === 'obsidian'
      ? 'rgba(224, 232, 246, 0.045)'
      : mode === 'wood'
        ? 'rgba(250, 234, 206, 0.07)'
        : 'rgba(238, 250, 240, 0.11)';
  const borderColor =
    mode === 'obsidian'
      ? 'rgba(224, 232, 246, 0.22)'
      : mode === 'wood'
        ? 'rgba(250, 234, 206, 0.34)'
        : 'rgba(238, 250, 240, 0.50)';
  const labelColor =
    mode === 'obsidian'
      ? 'rgba(216, 226, 242, 0.36)'
      : mode === 'wood'
        ? 'rgba(250, 234, 206, 0.48)'
        : 'rgba(238, 250, 240, 0.58)';

  ctx.beginPath();
  ctx.strokeStyle = subColor;
  ctx.lineWidth = 1;
  for (let i = 1; i < cols * 2; i += 2) {
    const x = originX + (cell * i) / 2;
    ctx.moveTo(x, originY);
    ctx.lineTo(x, originY + gridH);
  }
  for (let j = 1; j < rows * 2; j += 2) {
    const y = originY + (cell * j) / 2;
    ctx.moveTo(originX, y);
    ctx.lineTo(originX + gridW, y);
  }
  ctx.stroke();

  ctx.beginPath();
  ctx.strokeStyle = majorColor;
  ctx.lineWidth = 1;
  for (let i = 1; i < cols; i++) {
    const x = originX + cell * i;
    ctx.moveTo(x, originY);
    ctx.lineTo(x, originY + gridH);
  }
  for (let j = 1; j < rows; j++) {
    const y = originY + cell * j;
    ctx.moveTo(originX, y);
    ctx.lineTo(originX + gridW, y);
  }
  ctx.stroke();

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(originX, originY, gridW, gridH);

  // Subtle observatory celestial ring in center
  ctx.save();
  ctx.strokeStyle =
    mode === 'obsidian'
      ? `rgba(${ar}, ${ag}, ${ab}, 0.09)`
      : mode === 'wood'
        ? 'rgba(250, 234, 206, 0.11)'
        : 'rgba(238, 250, 240, 0.12)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.arc(width * 0.5, height * 0.5, Math.min(gridW, gridH) * 0.44, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Millimeter edge ruler ticks
  ctx.beginPath();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 0.85;
  const subTicks = 10;
  for (let i = 0; i <= cols * subTicks; i++) {
    const x = originX + (cell * i) / subTicks;
    const len = i % subTicks === 0 ? 7.5 : i % 5 === 0 ? 5 : 2.8;
    ctx.moveTo(x, originY - len);
    ctx.lineTo(x, originY);
    ctx.moveTo(x, originY + gridH);
    ctx.lineTo(x, originY + gridH + len);
  }
  for (let j = 0; j <= rows * subTicks; j++) {
    const y = originY + (cell * j) / subTicks;
    const len = j % subTicks === 0 ? 7.5 : j % 5 === 0 ? 5 : 2.8;
    ctx.moveTo(originX - len, y);
    ctx.lineTo(originX, y);
    ctx.moveTo(originX + gridW, y);
    ctx.lineTo(originX + gridW + len, y);
  }
  ctx.stroke();

  // Grid coordinates
  const fontSize = Math.max(9, Math.round(cell * 0.165));
  ctx.font = `500 ${fontSize}px "Space Mono", "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillStyle = labelColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 1; i <= cols; i++) {
    const x = originX + (i - 0.5) * cell;
    ctx.fillText(String(i), x, originY - 16);
    ctx.fillText(String(i), x, originY + gridH + 17);
  }
  for (let j = 1; j <= rows; j++) {
    const y = originY + (j - 0.5) * cell;
    ctx.fillText(String(j), originX - 18, y);
    ctx.fillText(String(j), originX + gridW + 18, y);
  }

  // Bottom-left official Kamitsubaki Wiki horizontal wordmark
  const brandLong = brandImages?.get('/brand/kamitsubakiwiki-long-dark.svg');
  const markY = originY + gridH + 27;
  if (brandLong) {
    ctx.save();
    ctx.globalAlpha = mode === 'obsidian' ? 0.44 : 0.68;
    const bh = Math.max(18, Math.round(cell * 0.34));
    const bw = Math.round((bh * 1577) / 400);
    ctx.drawImage(brandLong, originX + 2, markY - 2, bw, bh);
    ctx.restore();
  } else {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${Math.max(10, Math.round(cell * 0.17))}px "Space Mono", "JetBrains Mono", monospace`;
    ctx.fillStyle = labelColor;
    ctx.fillText('神椿观测站 · KAMITSUBAKI WIKI', originX + 4, markY);
  }
  ctx.restore();
}

export function compositeExportFrame(
  outCtx,
  width,
  height,
  bookSourceCanvas,
  { theme = 'mat', accentColor = '#e85d75', brandImages = null } = {},
) {
  drawMatBase(outCtx, width, height, { theme, accentColor, brandImages });
  if (bookSourceCanvas) {
    outCtx.drawImage(bookSourceCanvas, 0, 0, width, height);
  }
  drawExportWatermark(outCtx, width, height, { theme, brandImages });
}

export function drawExportWatermark(ctx, width, height, { theme = 'mat', brandImages = null } = {}) {
  const isObsidian = theme === 'obsidian';
  const padX = Math.round(width * 0.038);
  const padY = Math.round(height * 0.034);
  const cy = height - padY - 10;

  ctx.save();
  const logo = brandImages?.get('/brand/main-logo-dark.svg');
  let textStartX = padX;
  if (logo) {
    ctx.globalAlpha = 0.88;
    ctx.drawImage(logo, padX, cy - 13, 26, 26);
    textStartX = padX + 36;
  }
  ctx.globalAlpha = 1;
  ctx.font = '700 14px "Space Mono", "JetBrains Mono", "Noto Sans SC", monospace';
  ctx.fillStyle = isObsidian ? 'rgba(240, 244, 252, 0.78)' : 'rgba(255, 255, 255, 0.9)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('神椿观测站 KAMITSUBAKI WIKI  ·  OBSERVER PASSPORT', textStartX, cy);

  ctx.textAlign = 'right';
  ctx.fillStyle = isObsidian ? 'rgba(220, 228, 244, 0.56)' : 'rgba(255, 255, 255, 0.8)';
  ctx.fillText('kamitsubaki.wiki/passport', width - padX, cy);
  ctx.restore();
}

export function mountPassportBackdrop(underContainer, _overContainer, initial = {}) {
  let theme = initial.theme === 'obsidian' || initial.theme === 'wood' ? initial.theme : 'mat';
  let accentColor = initial.accentColor || '#e85d75';
  let brandImages = initial.brandImages || null;

  const matCanvas = document.createElement('canvas');
  matCanvas.className = 'p3d-backdrop-layer p3d-layer-mat';
  matCanvas.setAttribute('aria-hidden', 'true');
  underContainer.appendChild(matCanvas);

  let width = 1280;
  let height = 800;

  function paint() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    matCanvas.width = Math.max(1, Math.round(width * dpr));
    matCanvas.height = Math.max(1, Math.round(height * dpr));
    const mctx = matCanvas.getContext('2d');
    if (mctx) {
      mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMatBase(mctx, width, height, { theme, accentColor, brandImages });
    }
  }

  function resize() {
    const rect = underContainer.getBoundingClientRect();
    width = Math.max(320, Math.round(rect.width || window.innerWidth));
    height = Math.max(320, Math.round(rect.height || window.innerHeight));
    paint();
  }

  resize();

  return {
    setTheme(nextTheme, nextAccent, nextBrandImages) {
      theme = nextTheme === 'obsidian' || nextTheme === 'wood' ? nextTheme : 'mat';
      if (nextAccent) accentColor = nextAccent;
      if (nextBrandImages) brandImages = nextBrandImages;
      paint();
    },
    getState() {
      return { theme, accentColor, brandImages };
    },
    resize,
    destroy() {
      matCanvas.remove();
    },
  };
}
