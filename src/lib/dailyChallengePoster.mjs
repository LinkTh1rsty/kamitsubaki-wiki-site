const squares = { '🟩': '#8bd9b2', '🟨': '#e8bb67', '⬜': '#aeb7c8', '🟦': '#8dbaf8' };
const mono = 'Consolas, monospace';
const fonts = {
  zh: {
    serif: '"Noto Serif SC Variable", "Songti SC", serif',
    sans: '"Noto Sans SC Variable", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  'zh-tw': {
    serif: '"Noto Serif TC Variable", "Songti TC", serif',
    sans: '"Noto Sans TC Variable", "PingFang TC", "Microsoft JhengHei", sans-serif',
  },
  'zh-hk': {
    serif: '"Songti HK", "Noto Serif TC Variable", "Songti TC", serif',
    sans: '"PingFang HK", "Noto Sans TC Variable", "Microsoft JhengHei", sans-serif',
  },
  ja: {
    serif: '"Noto Serif JP Variable", "Hiragino Mincho ProN", "Yu Mincho", serif',
    sans: '"Noto Sans JP Variable", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif',
  },
  en: {
    serif: '"Iowan Old Style", Georgia, serif',
    sans: '"Montserrat Variable", system-ui, sans-serif',
  },
};

export async function drawChallengeReportForExport(canvas, report, copy, url, locale) {
  const { fonts: fontSet } = canvas.ownerDocument;
  if (fontSet) {
    const { serif, sans } = fonts[locale] ?? fonts.en;
    await Promise.allSettled([
      fontSet.load(`54px ${serif}`, copy.report),
      fontSet.load(`32px ${sans}`, `${challengeReportDate(report, copy)} · JST ${copy.mode} ${challengeReportScore(report, copy)}`),
    ]);
    await fontSet.ready;
  }
  drawChallengeReport(canvas, report, copy, url, locale);
}

export function drawChallengeReport(canvas, report, copy, url, locale) {
  const { serif, sans } = fonts[locale] ?? fonts.en;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  const { width, height } = canvas;
  ctx.fillStyle = '#171a23';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#262b39';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 32; x < width; x += 32) { ctx.moveTo(x, 32); ctx.lineTo(x, height - 32); }
  for (let y = 32; y < height; y += 32) { ctx.moveTo(32, y); ctx.lineTo(width - 32, y); }
  ctx.stroke();
  ctx.strokeStyle = '#56637b';
  ctx.strokeRect(32, 32, width - 64, height - 64);
  ctx.textBaseline = 'top';
  const text = (value, y, size, font, color = '#f4f1ed') => {
    ctx.font = `${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.fillText(value, 72, y, width - 144);
  };
  text(`${challengeReportDate(report, copy)} · JST`, 78, 26, sans, '#b1ccf8');
  text(copy.report, 131, 54, serif);
  text(copy.mode, 214, 32, sans);
  text(challengeReportScore(report, copy), 265, 29, sans, '#c2cbdc');
  report.rows.forEach((row, y) => {
    [...row].forEach((cell, x) => {
      ctx.fillStyle = squares[cell];
      ctx.fillRect(72 + x * 47, 338 + y * 40, 33, 29);
    });
  });
  ctx.fillStyle = '#56637b';
  ctx.fillRect(72, 602, width - 144, 1);
  text(url, 624, 23, mono, '#b1ccf8');
}
import { challengeReportDate, challengeReportScore } from './dailyChallenge.mjs';
