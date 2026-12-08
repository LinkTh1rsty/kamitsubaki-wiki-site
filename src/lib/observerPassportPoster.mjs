import { PASSPORT_DEFAULT_ACCENT, PASSPORT_HEADING, PASSPORT_WATERMARK, passportSince } from './observerPassport.mjs';

const palettes = {
  obsidian: { background: '#14151a', text: '#f3f0eb', muted: '#b7b4bd', line: '#41414a', grid: '#202128' },
  paper: { background: '#f5f1e8', text: '#232129', muted: '#5e5764', line: '#c2b8c0', grid: '#eae4da' },
};
const serif = '"Noto Serif SC Variable", "Noto Serif JP", "Songti SC", "SimSun", "Yu Mincho", Georgia, serif';
const sans = '"Noto Sans SC Variable", "Noto Sans JP Variable", "PingFang SC", "Microsoft YaHei", "Yu Gothic", sans-serif';
const mono = '"JetBrains Mono", Consolas, monospace';

export function renderPassportPoster(canvas, passport, stats, copy, ratio = 'portrait', locale = 'zh') {
  const wide = ratio === 'landscape';
  const width = wide ? 1600 : 1200;
  const height = wide ? 900 : 1600;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  const paper = passport.themeStyle === 'paper';
  const colors = palettes[passport.themeStyle];
  const first = stats.oshi[0];
  const accent = !first || first.accentColor === PASSPORT_DEFAULT_ACCENT
    ? (paper ? '#282828' : PASSPORT_DEFAULT_ACCENT)
    : first.accentColor;
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(locale, { granularity: 'grapheme' }) : null;
  const graphemes = (value) => segmenter ? Array.from(segmenter.segment(value), ({ segment }) => segment) : [...value];
  ctx.textBaseline = 'top';

  function line(x1, y1, x2, y2, color = colors.line) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function text(value, x, y, maxWidth, { size = 26, family = sans, color = colors.text, rows = 1 } = {}) {
    value = String(value);
    ctx.font = `${size}px ${family}`;
    const measured = ctx.measureText(value).width;
    if (rows > 1 && measured > rows * (maxWidth - size)) {
      size = Math.max(16, Math.floor(size * rows * (maxWidth - size) / measured));
      ctx.font = `${size}px ${family}`;
    }
    ctx.fillStyle = color;
    let row = '';
    let yOffset = 0;
    for (const segment of graphemes(value)) {
      if (row && ctx.measureText(row + segment).width > maxWidth) {
        if (rows === 1) {
          const suffix = graphemes(row);
          while (suffix.length && ctx.measureText(`${suffix.join('')}…`).width > maxWidth) suffix.pop();
          ctx.fillText(`${suffix.join('').trimEnd()}…`, x, y + yOffset);
          return;
        }
        ctx.fillText(row.trimEnd(), x, y + yOffset);
        rows -= 1;
        yOffset += Math.ceil(size * 1.28);
        row = segment.trimStart();
      } else {
        row += segment;
      }
    }
    ctx.fillText(row, x, y + yOffset);
  }

  function section(label, x, y, span) {
    line(x, y, x + span, y);
    line(x, y, x + 38, y, accent);
    text(label, x, y + 13, span, { size: 23, color: colors.muted });
  }

  function meter(x, y, span, label, numbers, total, onsite = total.checked) {
    section(label, x, y, span);
    text(numbers, x, y + 49, span, { size: wide ? 32 : 35 });
    ctx.fillStyle = colors.line;
    ctx.fillRect(x, y + 102, span, 5);
    if (!total.total) return;
    ctx.fillStyle = accent;
    ctx.fillRect(x, y + 102, span * onsite / total.total, 5);
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x + span * onsite / total.total, y + 102, span * (total.checked - onsite) / total.total, 5);
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  for (let x = 40; x <= width - 40; x += 40) line(x, 40, x, height - 40, colors.grid);
  for (let y = 40; y <= height - 40; y += 40) line(40, y, width - 40, y, colors.grid);
  ctx.strokeStyle = colors.line;
  ctx.strokeRect(40, 40, width - 80, height - 80);
  for (const x of [40, width - 40]) {
    for (const y of [40, height - 40]) {
      line(x - 9, y, x + 9, y, accent);
      line(x, y - 9, x, y + 9, accent);
    }
  }

  const left = 80;
  const span = wide ? 680 : width - 160;
  const right = wide ? 820 : left;
  const rightSpan = wide ? width - right - 80 : span;
  const identityY = wide ? 128 : 156;
  const stampX = left + span - 55;
  ctx.strokeStyle = accent;
  for (const radius of [42, 53]) {
    ctx.beginPath();
    ctx.arc(stampX, identityY + 50, radius, 0, 2 * Math.PI);
    ctx.stroke();
  }
  line(stampX - 23, identityY + 50, stampX + 23, identityY + 50, accent);
  line(stampX, identityY + 27, stampX, identityY + 73, accent);
  text(PASSPORT_HEADING, left, 75, width - 160, { size: 20, family: mono, color: colors.muted });
  text(passport.nickname.trim() || copy.anonymous, left, identityY, span - 120, { size: wide ? 50 : 68, family: serif, rows: 2 });
  text(`${copy.since} · ${passportSince(passport.sinceDate, copy)}`, left, wide ? 267 : 335, span, { size: 24, color: colors.muted });

  const oshiY = wide ? 315 : 388;
  section(copy.oshi, left, oshiY, span);
  if (!stats.oshi.length) text('—', left, oshiY + 53, span);
  stats.oshi.forEach((artist, index) => {
    const y = oshiY + 49 + index * 40;
    const { checked, total, percent } = artist.progress;
    const numberX = left + span - 154;
    ctx.fillStyle = index === 0 ? accent : colors.line;
    ctx.fillRect(left, y + 8, 9, 21);
    text(artist.name, left + 23, y, numberX - left - 35, { size: 27 });
    text(`${checked}/${total} · ${percent}%`, numberX, y + 4, 154, { size: 20, family: mono, color: colors.muted });
  });

  const release = stats.releases;
  const live = stats.lives;
  const meterY = wide ? 128 : 668;
  const meterSpan = wide ? rightSpan : (rightSpan - 48) / 2;
  meter(right, meterY, meterSpan, copy.releases, `${release.checked} / ${release.total}   ·   ${release.percent}%`, release);
  meter(wide ? right : right + meterSpan + 48, wide ? 262 : meterY, meterSpan,
    copy.lives, `${copy.onsite} ${live.onsite}  /  ${copy.online} ${live.online}`, live, live.onsite);

  const badgeY = wide ? 408 : 819;
  section(copy.badges, right, badgeY, rightSpan);
  const badgeLimit = 12;
  if (!live.badges.length) text('—', right, badgeY + 51, rightSpan);
  live.badges.slice(0, badgeLimit).forEach(({ title, mode, date }, index) => {
    const y = badgeY + 51 + index * (wide ? 26 : 28);
    const modeWidth = 120;
    const dateWidth = 144;
    text(copy[mode], right, y + 2, modeWidth - 10, { size: 20, color: colors.muted });
    text(title, right + modeWidth, y, rightSpan - modeWidth - dateWidth, { size: 21 });
    text(date ?? '—', right + rightSpan - dateWidth + 10, y + 3, dateWidth - 10, { size: 19, family: mono, color: colors.muted });
  });
  if (live.badges.length > badgeLimit) {
    text(copy.more.replace('{n}', live.badges.length - badgeLimit), right, badgeY + (wide ? 367 : 395), rightSpan, { size: 20, color: colors.muted });
  }

  const signatureY = wide ? 580 : 1238;
  const noteY = wide ? 694 : 1351;
  section(copy.signature, left, signatureY, span);
  text(passport.signatureSong.trim() || '—', left, signatureY + 47, span, { family: serif, size: 25, rows: 2 });
  section(copy.note, left, noteY, span);
  text(passport.note.trim() || '—', left, noteY + 47, span, { family: serif, size: 25, rows: 2 });

  const footerY = height - 83;
  line(left, footerY - 13, width - 80, footerY - 13);
  text(PASSPORT_WATERMARK, left, footerY, 360, { size: 20, family: mono, color: colors.muted });
  if (stats.favorites !== null) {
    text(`${copy.favorites} · ${stats.favorites}`, width - 468, footerY, 388, { size: 20, color: colors.muted });
  }
}
