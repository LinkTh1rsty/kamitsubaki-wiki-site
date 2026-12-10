import {
  PASSPORT_DEFAULT_ACCENT, PASSPORT_HEADING, PASSPORT_WATERMARK, passportSince, signatureSongLabel,
} from './observerPassport.mjs';

const width = 1600;
const height = 900;
const blurCanvases = new WeakMap();
const palettes = {
  obsidian: { base: '#111216', overlay: '17, 18, 22', panelRgb: '16, 18, 23', text: '#faf8f5', muted: '#d4d2df', line: '#858590', grid: '#23242b' },
  paper: { base: '#f4f0e8', overlay: '244, 240, 232', panelRgb: '250, 247, 242', text: '#222027', muted: '#46414c', line: '#8a828c', grid: '#e4ddd1' },
};

export function passportPosterFonts(locale) {
  const language = locale === 'ja' ? 'JP' : locale.startsWith('zh-') ? 'TC' : 'SC';
  const cjk = `"${language === 'JP' ? 'Yu Gothic' : 'PingFang SC'}", system-ui`;
  return {
    serif: `"Noto Serif ${language} Variable", "Yu Mincho", "Songti SC", Georgia, serif`,
    sans: `"Noto Sans ${language} Variable", ${cjk}, sans-serif`,
    mono: `"JetBrains Mono", Consolas, "Noto Sans ${language} Variable", monospace`,
  };
}

export async function renderPassportPng(document, passport, stats, copy, sides, locale, backgrounds) {
  function paint(arts) {
    const panels = sides.map((side, index) => {
      const canvas = document.createElement('canvas');
      renderPassportPoster(canvas, passport, stats, copy, side, locale, arts[index]);
      return canvas;
    });
    if (panels.length === 1) return panels[0];
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height * panels.length;
    const context = canvas.getContext('2d');
    panels.forEach((panel, index) => context.drawImage(panel, 0, index * height));
    return canvas;
  }

  function encode(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Empty PNG'));
    }, 'image/png'));
  }

  try {
    return { blob: await encode(paint(backgrounds)), usedFallback: false };
  } catch (error) {
    if (error.name !== 'SecurityError' || !backgrounds.some(art => art.image)) throw error;
    return { blob: await encode(paint([])), usedFallback: true };
  }
}

function drawCover(ctx, image, { zoom = 100, focusX, focusY }, bleed = 0) {
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  const zoomFactor = (zoom ?? 100) / 100;
  const scale = Math.max((width + bleed * 2) / w, (height + bleed * 2) / h) * zoomFactor;
  const x = (width + bleed * 2 - w * scale) * focusX / 100 - bleed;
  const y = (height + bleed * 2 - h * scale) * focusY / 100 - bleed;
  ctx.drawImage(image, x, y, w * scale, h * scale);
}

function observationId(passport) {
  let hash = 0x811c9dc5;
  for (const char of [passport.nickname, passport.sinceDate, ...passport.oshiIds].join('|')) {
    hash = Math.imul(hash ^ char.codePointAt(0), 0x01000193);
  }
  return `OBS-#${(hash & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

export function renderPassportPoster(canvas, passport, stats, copy, side = 'front', locale = 'zh', background = {}) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const colors = palettes[passport.themeStyle];
  const { serif, sans, mono } = passportPosterFonts(locale);
  const first = stats.oshi[0]?.accentColor;
  const neutral = passport.themeStyle === 'paper' ? '#48404b' : PASSPORT_DEFAULT_ACCENT;
  const accent = first && first !== PASSPORT_DEFAULT_ACCENT ? first : neutral;
  const segmenter = new Intl.Segmenter(locale, { granularity: 'grapheme' });
  const graphemes = (value) => Array.from(segmenter.segment(value), ({ segment }) => segment);
  const front = side === 'front';
  const sideBg = passport.backgrounds[front ? 'front' : 'back'];
  const alpha = passport.panelOpacity / 100;
  const dim = sideBg.dim / 100;
  const image = background.image?.naturalWidth && background.image?.naturalHeight ? background.image : null;
  let blurCanvas = null;
  if (front && image && 'filter' in ctx && canvas.ownerDocument) {
    blurCanvas = blurCanvases.get(canvas);
    if (!blurCanvas) {
      blurCanvas = canvas.ownerDocument.createElement('canvas');
      blurCanvas.width = width;
      blurCanvas.height = height;
      blurCanvases.set(canvas, blurCanvas);
    }
  }
  const blurContext = blurCanvas?.getContext('2d');
  const blurred = blurContext && 'filter' in blurContext ? blurCanvas : null;
  if (blurred) {
    blurContext.clearRect(0, 0, width, height);
    blurContext.filter = 'blur(14px)';
    drawCover(blurContext, image, sideBg, 28);
  }
  const textShadow = image && (alpha < .45 || dim < .15) && 'shadowBlur' in ctx;
  const name = passport.nickname.trim() || copy.anonymous;
  ctx.textBaseline = 'top';
  ctx.lineWidth = 1;

  function fill(color, x, y, w, h) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function line(x1, y1, x2, y2, color = colors.line) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function frame(x, y, w, h, color = colors.line) {
    ctx.strokeStyle = color;
    ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
  }

  function text(value, x, y, maxWidth, { size = 24, weight = 400, family = sans, color = colors.text, rows = 1, align = 'left', min = size } = {}) {
    const content = String(value || '—').trim() || '—';
    ctx.font = `${weight} ${size}px ${family}`;
    if (min < size && ctx.measureText(content).width > maxWidth * rows) {
      size = Math.max(min, Math.floor(size * maxWidth * rows / ctx.measureText(content).width));
      ctx.font = `${weight} ${size}px ${family}`;
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    function drawText(value, y) {
      if (textShadow) {
        ctx.shadowColor = `rgba(${colors.panelRgb}, .85)`;
        ctx.shadowBlur = 6;
      }
      ctx.fillText(value, x, y);
      if (textShadow) ctx.shadowBlur = 0;
    }
    let row = '';
    let rowIndex = 0;
    for (const segment of graphemes(content)) {
      if (row && ctx.measureText(row + segment).width > maxWidth) {
        if (rowIndex === rows - 1) {
          const clipped = graphemes(row.trimEnd());
          while (clipped.length && ctx.measureText(`${clipped.join('').trimEnd()}…`).width > maxWidth) clipped.pop();
          drawText(`${clipped.join('').trimEnd()}…`, y + rowIndex * Math.ceil(size * 1.3));
          return;
        }
        drawText(row.trimEnd(), y + rowIndex * Math.ceil(size * 1.3));
        row = segment.trimStart();
        rowIndex++;
      } else {
        row += segment;
      }
    }
    drawText(row, y + rowIndex * Math.ceil(size * 1.3));
  }

  function label(value, x, y, span, align = 'left') {
    text(value, x, y, span, { size: 16, weight: 500, family: mono, color: colors.muted, align });
  }

  function heading(value, x, y, span) {
    line(x, y, x + span, y);
    fill(accent, x, y, 28, 2);
    label(value, x, y + 12, span);
  }

  function panel(x, y, w, h, title, titleWidth = w - 32) {
    if (blurred) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.1);
      ctx.drawImage(blurred, x, y, w, h, x, y, w, h);
      ctx.restore();
    }
    fill(`rgba(${colors.panelRgb}, ${alpha})`, x, y, w, h);
    frame(x, y, w, h);
    fill(accent, x + 1, y, 28, 2);
    text(title, x + 16, y + 13, titleWidth, { size: 14.5, weight: 500, family: mono, color: colors.muted });
  }

  function paintBase() {
    fill(colors.base, 0, 0, width, height);
    if (image) {
      if (!front && 'filter' in ctx) ctx.filter = 'blur(14px)';
      drawCover(ctx, image, sideBg, front ? 0 : 28);
      if ('filter' in ctx) ctx.filter = 'none';
      const tint = (opacity) => `rgba(${colors.overlay}, ${opacity})`;
      if (front && dim > 0) {
        const vertical = ctx.createLinearGradient(0, 0, 0, height);
        const edgeDim = Math.min(1, dim / .38);
        for (const [stop, opacity] of [[0, .94], [.102, .82], [.123, 0], [.895, 0], [.95, .82], [1, .94]]) {
          vertical.addColorStop(stop, tint(opacity * edgeDim));
        }
        fill(vertical, 0, 0, width, height);
        const horizontal = ctx.createLinearGradient(0, 0, width, 0);
        const stageDim = Math.min(.08, dim * .18);
        for (const [x, opacity] of [[0, dim], [496, dim], [520, stageDim], [1080, stageDim], [1104, dim], [1600, dim]]) {
          horizontal.addColorStop(x / width, tint(opacity));
        }
        fill(horizontal, 0, 90, width, 752);
      } else if (!front && dim > 0) {
        fill(tint(dim), 0, 0, width, height);
      }
    } else {
      for (let x = 40; x < width - 24; x += 40) line(x + .5, 24, x + .5, height - 24, colors.grid);
      for (let y = 40; y < height - 24; y += 40) line(24, y + .5, width - 24, y + .5, colors.grid);
    }
    frame(24, 24, width - 48, height - 48);
    for (const x of [24, width - 24]) {
      for (const y of [24, height - 24]) {
        line(x - 7, y + .5, x + 7, y + .5, accent);
        line(x + .5, y - 7, x + .5, y + 7, accent);
      }
    }
  }

  function identity() {
    text(copy.identity, 52, 57, 1030, { family: serif, size: 28 });
    label('SYS.VER_3.4 // FRONT', 1548, 38, 450, 'right');
    label(observationId(passport), 1548, 63, 450, 'right');

    function field(x, y, w, h, title, value, style) {
      panel(x, y, w, h, title);
      text(value, x + 16, y + 39, w - 32, style);
    }

    const faction = passport.faction.trim() || '—';
    ctx.font = `400 14px ${sans}`;
    const factionWidth = Math.min(238, Math.ceil(ctx.measureText(faction).width));
    panel(52, 108, 444, 118, `NAME // ${copy.nickname}`, 412 - factionWidth - 16);
    text(faction, 480, 121, factionWidth, { size: 14, color: colors.muted, align: 'right' });
    text(name, 68, 148, 412, { family: serif, size: 34, min: 26, rows: 2 });
    field(52, 243, 216, 96, `TAG // ${copy.pronounsOrTag}`, passport.pronounsOrTag, { rows: 2, size: 19 });
    field(280, 243, 216, 96, `AGE // ${copy.ageGroup}`, passport.ageGroup, { rows: 2, size: 19 });
    field(52, 356, 216, 96, `REGION // ${copy.region}`, passport.region, { rows: 2, size: 19 });
    panel(280, 356, 216, 96, `SINCE // ${copy.since}`);
    text(passport.sinceDate, 296, 391, 184, { size: 18, family: mono });
    if (passport.sinceDate) text(passportSince(passport.sinceDate, copy).split(' · ')[1], 296, 417, 184, { size: 15 });
    field(52, 470, 444, 366, `ABOUT ME // ${copy.aboutMe}`, passport.aboutMe, { rows: 8, size: 25 });

    const right = 1104;
    panel(right, 108, 444, 132, `OSHI // ${copy.oshi}`);
    if (!stats.oshi.length) text('—', right + 16, 147, 412);
    stats.oshi.forEach((artist, index) => {
      const y = 140 + index * 18;
      fill(artist.accentColor === PASSPORT_DEFAULT_ACCENT ? neutral : artist.accentColor, right + 16, y + 3, index ? 2 : 4, 12);
      text(artist.name, right + 28, y, 395, { size: index ? 14 : 16, color: index ? colors.muted : colors.text });
    });
    field(right, 255, 444, 128, `TRIGGER // ${copy.originStory}`, passport.originStory, { rows: 3, size: 21 });
    panel(right, 398, 444, 156, `SIGNATURE SONGS // ${copy.signature}`);
    if (!passport.signatureSongs.length) text('—', right + 16, 437, 412);
    passport.signatureSongs.forEach((song, index) => {
      const y = 438 + index * 35;
      label(String(index + 1).padStart(2, '0'), right + 16, y + 2, 25);
      text(signatureSongLabel(song), right + 51, y, 377, { size: 17, rows: 1 });
    });
    field(right, 569, 216, 96, `HOBBIES // ${copy.hobbies}`, passport.hobbies, { rows: 2, size: 19 });
    field(right + 228, 569, 216, 96, `PROJECT // ${copy.favoriteProject}`, passport.favoriteProject, { rows: 2, size: 19 });
    field(right, 680, 444, 156, `MESSAGE // ${copy.note}`, passport.note, { family: serif, rows: 4, size: 20 });
  }

  function bar(x, y, w, ratio, color = accent) {
    fill(colors.grid, x, y, w, 4);
    if (ratio > 0) fill(color, x, y, w * ratio, 4);
  }

  function record() {
    if (image) {
      const underlay = `rgba(${colors.panelRgb}, ${Math.min(.9, alpha * .85)})`;
      fill(underlay, 52, 126, 1496, 120);
      fill(underlay, 40, 268, 704, 568);
      fill(underlay, 768, 268, 792, 568);
    }
    text(name, 52, 59, 750, { family: serif, size: 35, min: 26 });
    label(passportSince(passport.sinceDate, copy), 826, 76, 365);
    const rankX = 1319;
    ctx.strokeStyle = accent;
    for (const radius of [30, 35]) {
      ctx.beginPath();
      ctx.arc(rankX, 71, radius, 0, 2 * Math.PI);
      ctx.stroke();
    }
    label(String(stats.rank).padStart(2, '0'), rankX, 65, 40, 'center');
    label(`LV.${String(stats.rank).padStart(2, '0')}`, 1368, 47, 180);
    text(copy.ranks[stats.rank - 1], 1368, 68, 180, { family: serif, size: 19 });

    const { releases, lives, resonance } = stats;
    const earned = Object.values(stats.milestones).filter(Boolean).length;
    const metrics = [
      [copy.releases, `${releases.checked} / ${releases.total}`, `${releases.percent}%`, releases.percent / 100],
      [copy.lives, String(lives.checked), `${copy.onsite} ${lives.onsite} · ${copy.online} ${lives.online}`, 0],
      [copy.resonance, `${resonance.percent}%`, `${resonance.checked} / ${resonance.total}`, resonance.percent / 100],
      [copy.favorites, String(stats.favorites), `${copy.earned} ${earned} / 6`, earned / 6],
    ];
    line(52, 126, 1548, 126);
    line(52, 246, 1548, 246);
    metrics.forEach(([title, value, detail, ratio], index) => {
      const x = 52 + index * 374;
      if (index) line(x, 126, x, 246);
      label(title, x + 16, 138, 342);
      text(value, x + 16, 159, 342, { family: mono, size: 36 });
      label(detail, x + 16, 199, 342);
      bar(x + 16, 226, 342, ratio);
      if (index === 1 && lives.checked) {
        const onsiteWidth = 342 * lives.onsite / lives.checked;
        fill(accent, x + 16, 226, onsiteWidth, 4);
        ctx.globalAlpha = .5;
        fill(accent, x + 16 + onsiteWidth, 226, 342 - onsiteWidth, 4);
        ctx.globalAlpha = 1;
      }
    });

    const left = 52;
    const right = 780;
    const leftSpan = 680;
    const rightSpan = 768;
    heading(`OSHI RESONANCE & DISCOGRAPHY // ${copy.resonance}`, left, 268, leftSpan);
    heading(`LIVE ATTENDANCE MATRIX & MILESTONES // ${copy.liveMatrix}`, right, 268, rightSpan);
    if (!stats.oshi.length) text('—', left, 324, leftSpan);
    stats.oshi.forEach((artist, index) => {
      const y = 308 + index * 39;
      const { checked, total, percent } = artist.progress;
      text(artist.name, left, y, 495, { size: 20 });
      label(`${checked}/${total} · ${percent}%`, left + leftSpan, y + 3, 160, 'right');
      bar(left, y + 25, leftSpan, percent / 100, artist.accentColor === PASSPORT_DEFAULT_ACCENT ? neutral : artist.accentColor);
    });

    heading(copy.archived, left, 520, leftSpan);
    if (!stats.checkedReleases.length) text('—', left, 558, leftSpan);
    stats.checkedReleases.slice(0, 8).forEach(({ title, releaseType, releaseDate }, index) => {
      const y = 552 + index * 30;
      label(`[${releaseType.toUpperCase()}]`, left, y + 2, 128);
      text(title, left + 132, y, 483, { size: 19 });
      label(releaseDate?.slice(0, 4) ?? '—', left + leftSpan, y + 2, 55, 'right');
    });
    if (stats.checkedReleases.length > 8) {
      label(copy.moreReleases.replace('{n}', stats.checkedReleases.length - 8), left, 808, leftSpan);
    }

    label(copy.milestones, right, 308, rightSpan);
    Object.entries(stats.milestones).forEach(([key, achieved], index) => {
      const x = right + index % 3 * 260;
      const y = 331 + Math.floor(index / 3) * 62;
      frame(x, y, 248, 50, achieved ? accent : colors.line);
      if (achieved) fill(accent, x + 13, y + 22, 7, 7);
      else frame(x + 13, y + 22, 7, 7);
      text(copy.achievements[key], x + 28, y + 14, 208, { size: 16, color: achieved ? colors.text : colors.muted });
    });

    heading(copy.liveMatrix, right, 461, rightSpan);
    if (!lives.badges.length) text('—', right, 510, rightSpan);
    lives.badges.slice(0, 12).forEach(({ title, mode, date }, index) => {
      const x = right + index % 2 * 390;
      const y = 495 + Math.floor(index / 2) * 51;
      frame(x, y, 378, 47);
      if (mode === 'onsite') fill(accent, x, y, 3, 47);
      label(`${mode.toUpperCase()} / ${copy[mode]} · ${date ?? '—'}`, x + 12, y + 4, 354);
      text(title, x + 12, y + 23, 354, { size: 17 });
    });
    if (lives.badges.length > 12) label(copy.moreLives.replace('{n}', lives.badges.length - 12), right, 808, rightSpan);
  }

  paintBase();
  label(`${PASSPORT_HEADING} // ${front ? '01 · IDENTITY' : '02 · RESONANCE & FOOTPRINTS'}`, 52, 37, 1120);
  if (front) identity();
  else record();
  line(52, 848.5, 1548, 848.5);
  const credit = image && !background.local
    ? `BG: ${[background.title, sideBg.credit].filter(Boolean).join(' · ') || '—'}` : '';
  if (front) {
    label(`${PASSPORT_WATERMARK} // UNOFFICIAL OBSERVATION ARCHIVE`, 52, 856, 640);
    if (credit) label(credit, 1548, 856, 850, 'right');
  } else {
    const backCredit = credit && sideBg.src !== passport.backgrounds.front.src;
    label(`${copy.echo} // ${passport.signatureSongs[0] ? signatureSongLabel(passport.signatureSongs[0]) : '—'}`, 52, 856, backCredit ? 680 : 1100);
    if (backCredit) label(credit, 1250, 856, 500, 'right');
    label(PASSPORT_WATERMARK, 1548, 856, 270, 'right');
  }
}
