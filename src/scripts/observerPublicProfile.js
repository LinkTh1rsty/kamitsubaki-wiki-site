import { iconMarkup } from '../lib/icons.mjs';
import { readLibrary, writeLibrary } from '../lib/personalLibrary.mjs';
import { createObserverProfileSocial } from './observerProfileSocial.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function safeLocalePath(path, locale) {
  if (typeof path !== 'string' || !path.startsWith('/')) return `/${locale}/`;
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\//.test(path)) return path;
  return `/${locale}${path}`;
}

function formatDate(iso, locale) {
  if (!iso) return '';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(locale === 'zh' ? 'zh-CN' : locale === 'ja' ? 'ja-JP' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

let albumStage3DPromise = null;
let albumStage3DModule = null;
async function getAlbumStage3D() {
  if (albumStage3DModule) return albumStage3DModule;
  if (!albumStage3DPromise) {
    albumStage3DPromise = import('./observerAlbumStage3D.js').then((mod) => {
      albumStage3DModule = mod;
      return mod;
    });
  }
  return albumStage3DPromise;
}

let passport3dShowcasePromise = null;
let passport3dShowcaseModule = null;
async function getPassport3DShowcase() {
  if (passport3dShowcaseModule) return passport3dShowcaseModule;
  if (!passport3dShowcasePromise) {
    passport3dShowcasePromise = import('./passport3d/embedShowcase.js').then((mod) => {
      passport3dShowcaseModule = mod;
      return mod;
    });
  }
  return passport3dShowcasePromise;
}

/**
 * Partition 1..6 images into 1..2 seamless justified rows minimizing aspect distortion
 * against a target gallery row sum-ratio (~2.7–3.2 on desktop).
 */
function partitionSeamlessRows(ratios) {
  const n = ratios.length;
  if (n <= 2) return [ratios.map((_, i) => i)];
  const sum = (indices) => indices.reduce((acc, idx) => acc + ratios[idx], 0);
  const candidates = [];
  if (n === 3) {
    candidates.push([[0, 1, 2]], [[0], [1, 2]], [[0, 1], [2]]);
  } else if (n === 4) {
    candidates.push([[0, 1], [2, 3]], [[0, 1, 2], [3]], [[0], [1, 2, 3]]);
  } else if (n === 5) {
    candidates.push([[0, 1, 2], [3, 4]], [[0, 1], [2, 3, 4]]);
  } else {
    candidates.push([[0, 1, 2], [3, 4, 5]], [[0, 1], [2, 3], [4, 5]]);
  }
  const targetSum = 2.85;
  let best = candidates[0];
  let bestScore = Infinity;
  for (const rows of candidates) {
    const sums = rows.map(sum);
    // Penalize rows that are too tall (sum < 1.5) or too squat (sum > 4.4), plus variance between rows
    let score = 0;
    for (const s of sums) {
      score += Math.abs(s - targetSum) * 1.15;
      if (s < 1.55) score += (1.55 - s) * 4;
      if (s > 4.4) score += (s - 4.4) * 3;
    }
    if (sums.length > 1) {
      score += (Math.max(...sums) - Math.min(...sums)) * 1.4;
    }
    if (score < bestScore) {
      bestScore = score;
      best = rows;
    }
  }
  return best;
}

function buildSeamlessCollage(items, onOpen) {
  const collage = el('div', 'obs-collage');
  const ratios = items.map(() => 1);
  const tiles = items.map((item, idx) => {
    const tile = el('button', 'obs-collage-tile');
    tile.type = 'button';
    const img = el('img');
    img.src = item.src;
    img.alt = item.caption || item.title || '';
    img.loading = idx < 3 ? 'eager' : 'lazy';
    img.decoding = 'async';
    tile.append(img);

    tile.append(el('span', 'obs-collage-index', String(idx + 1).padStart(2, '0')));
    const zoomBadge = el('span', 'obs-collage-zoom');
    zoomBadge.innerHTML = iconMarkup('zoom-in', { width: 13, height: 13 });
    tile.append(zoomBadge);

    if (item.caption || item.title || item.credit) {
      const cap = el('div', 'obs-collage-caption');
      if (item.caption || item.title) cap.append(el('strong', '', item.caption || item.title));
      if (item.credit) cap.append(el('small', '', item.credit));
      tile.append(cap);
    }

    tile.addEventListener('click', () => onOpen(idx, tile));
    return { tile, img, idx };
  });

  let layoutScheduled = false;
  const applyLayout = () => {
    layoutScheduled = false;
    const rows = partitionSeamlessRows(ratios);
    collage.replaceChildren();
    for (const rowIndices of rows) {
      const row = el('div', 'obs-collage-row');
      const totalRatio = rowIndices.reduce((acc, idx) => acc + ratios[idx], 0);
      row.style.aspectRatio = `${totalRatio.toFixed(4)} / 1`;
      for (const idx of rowIndices) {
        const entry = tiles[idx];
        entry.tile.style.flex = `${ratios[idx].toFixed(4)} 1 0%`;
        row.append(entry.tile);
      }
      collage.append(row);
    }
  };

  const scheduleLayout = () => {
    if (layoutScheduled) return;
    layoutScheduled = true;
    requestAnimationFrame(applyLayout);
  };

  tiles.forEach(({ img, idx }) => {
    const capture = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const r = Math.max(0.55, Math.min(2.35, img.naturalWidth / img.naturalHeight));
        if (Math.abs(r - ratios[idx]) > 0.03) {
          ratios[idx] = r;
          scheduleLayout();
        }
      }
    };
    if (img.complete) capture();
    else img.addEventListener('load', capture, { once: true });
  });

  applyLayout();
  return collage;
}
let sharedGalleryViewerPromise = null;
async function getSitePhotoSwipeViewer() {
  if (!sharedGalleryViewerPromise) {
    sharedGalleryViewerPromise = import('../lib/galleryImageViewerRuntime.mjs').then((mod) =>
      mod.galleryImageViewer(),
    );
  }
  return sharedGalleryViewerPromise;
}

function drawShareCardCanvas(profile, catalogMaps, copy, locale) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const accent = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(profile.accentColor || '')
    ? profile.accentColor
    : '#9bb2dc';

  ctx.fillStyle = '#0c0d10';
  ctx.fillRect(0, 0, 1200, 630);

  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 1200; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 630);
    ctx.stroke();
  }
  for (let y = 0; y < 630; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1200, y);
    ctx.stroke();
  }

  const grad = ctx.createLinearGradient(0, 0, 720, 320);
  grad.addColorStop(0, `${accent}33`);
  grad.addColorStop(1, 'rgba(12,13,16,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 630);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 1200, 5);

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.strokeRect(36, 36, 1128, 558);

  ctx.fillStyle = 'rgba(236,238,242,0.58)';
  ctx.font = '500 16px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText('KAMITSUBAKI WIKI // OBSERVER PROFILE', 76, 94);

  ctx.fillStyle = '#f4f5f8';
  ctx.font = '600 50px "Noto Serif SC", "Noto Sans SC", serif';
  ctx.fillText(String(profile.displayName || '').slice(0, 22), 76, 178);

  ctx.fillStyle = accent;
  ctx.font = '500 21px "JetBrains Mono", ui-monospace, monospace';
  const idParts = [];
  if (profile.handle) idParts.push(`@${profile.handle}`);
  idParts.push(`${copy.observerIdLabel} ${profile.observerUid}`);
  if (profile.observerProfile?.fandomSinceYear) {
    idParts.push(`SINCE ${profile.observerProfile.fandomSinceYear}`);
  }
  ctx.fillText(idParts.join('  ·  '), 76, 226);

  if (profile.bio) {
    ctx.fillStyle = 'rgba(236,238,242,0.84)';
    ctx.font = '400 22px "Noto Sans SC", system-ui, sans-serif';
    const bioLines = String(profile.bio).slice(0, 96).match(/.{1,34}/g) || [];
    bioLines.slice(0, 2).forEach((line, idx) => {
      ctx.fillText(line, 76, 286 + idx * 34);
    });
  }

  let y = 382;
  const oshiIds = profile.observerProfile?.oshiIds || [];
  if (oshiIds.length > 0) {
    ctx.fillStyle = 'rgba(236,238,242,0.52)';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.fillText('OSHI', 76, y);
    ctx.fillStyle = '#eceef2';
    ctx.font = '500 22px "Noto Sans SC", system-ui, sans-serif';
    const names = oshiIds
      .slice(0, 5)
      .map((id) => catalogMaps.artists.get(id)?.name || id)
      .join('  /  ');
    ctx.fillText(names.slice(0, 48), 76, y + 32);
    y += 72;
  }

  const songIds = profile.observerProfile?.favoriteSongIds || [];
  if (songIds.length > 0) {
    ctx.fillStyle = 'rgba(236,238,242,0.52)';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.fillText('SIGNATURE TRACKS', 76, y);
    ctx.fillStyle = '#eceef2';
    ctx.font = '400 20px "Noto Sans SC", system-ui, sans-serif';
    const titles = songIds
      .slice(0, 3)
      .map((id) => `《${catalogMaps.songs.get(id)?.title || id}》`)
      .join('  ');
    ctx.fillText(titles.slice(0, 54), 76, y + 30);
  }

  const canonicalUrl = `kamitsubaki.wiki/${locale}/u/${profile.canonicalIdentifier || profile.observerUid}/`;
  ctx.fillStyle = 'rgba(236,238,242,0.58)';
  ctx.font = '500 18px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(canonicalUrl, 76, 558);

  if (profile.contributions?.total > 0) {
    const statText = `${profile.contributions.total} CONTRIBUTIONS`;
    const width = ctx.measureText(statText).width;
    ctx.fillText(statText, 1124 - width, 558);
  }

  return canvas;
}

/**
 * Interactive 3D Coverflow / Vinyl Album Shelf.
 * Features physical 3D sleeve thickness, specular jewel sheen, sliding rotating vinyl disc,
 * wheel/drag/click navigation and live album nameplate linking straight to the album entry.
 */
function build3DAlbumShelf(releases, artistMap, locale) {
  const wrap = el('div', 'obs-shelf3d');
  let activeIndex = releases.length >= 3 ? Math.min(Math.floor(releases.length / 2), 2) : 0;

  const topBar = el('div', 'obs-shelf3d-top');
  const topLabel = el(
    'span',
    'obs-sublabel',
    locale === 'en' ? '3D DISC COLLECTION' : locale === 'ja' ? '3D ディスク陳列棚' : '3D 唱片陈列架',
  );
  const nav = el('div', 'obs-shelf3d-nav');
  const prevBtn = el('button');
  prevBtn.type = 'button';
  prevBtn.setAttribute('aria-label', locale === 'en' ? 'Previous album' : '上一张专辑');
  prevBtn.innerHTML = iconMarkup('chevron-left', { width: 14, height: 14 });
  const counterEl = el('span', 'obs-section-stat');
  const nextBtn = el('button');
  nextBtn.type = 'button';
  nextBtn.setAttribute('aria-label', locale === 'en' ? 'Next album' : '下一张专辑');
  nextBtn.innerHTML = iconMarkup('chevron-right', { width: 14, height: 14 });
  nav.append(prevBtn, counterEl, nextBtn);
  topBar.append(topLabel, nav);

  const stage = el('div', 'obs-shelf3d-stage');
  const footer = el('div', 'obs-shelf3d-footer');
  const metaBox = el('div', 'obs-shelf3d-meta');
  const titleEl = el('strong');
  const subEl = el('span');
  metaBox.append(titleEl, subEl);
  const openBtn = el('a', 'obs-action-btn');
  openBtn.innerHTML = `<span>${locale === 'en' ? 'Open album' : locale === 'ja' ? '作品を見る' : '查看专辑词条'}</span>${iconMarkup('arrow-up-right', { width: 13, height: 13 })}`;
  footer.append(metaBox, openBtn);

  const discNodes = releases.map((release, idx) => {
    const btn = el('button', 'obs-disc3d');
    btn.type = 'button';
    btn.setAttribute('aria-label', release.title);

    const vinyl = el('div', 'obs-disc3d-vinyl');
    const caseBox = el('div', 'obs-disc3d-case');
    const spine = el('div', 'obs-disc3d-spine');
    const front = el('div', 'obs-disc3d-front');
    if (release.cover) {
      const img = el('img');
      img.src = release.cover;
      img.alt = release.title;
      img.decoding = 'async';
      front.append(img);
    } else {
      front.textContent = release.title.slice(0, 2);
    }
    caseBox.append(spine, front);
    btn.append(vinyl, caseBox);

    btn.addEventListener('click', () => {
      if (idx === activeIndex) {
        if (release.url) window.location.href = release.url;
        return;
      }
      activeIndex = idx;
      sync();
    });

    // Subtle 3D tilt reaction when hovering the focused album
    btn.addEventListener('pointermove', (ev) => {
      if (idx !== activeIndex) return;
      const rect = btn.getBoundingClientRect();
      const nx = (ev.clientX - rect.left) / rect.width - 0.5;
      const ny = (ev.clientY - rect.top) / rect.height - 0.5;
      caseBox.style.transform = `rotateY(${(nx * 14).toFixed(1)}deg) rotateX(${(-ny * 10).toFixed(1)}deg)`;
    });
    btn.addEventListener('pointerleave', () => {
      caseBox.style.transform = '';
    });

    stage.append(btn);
    return btn;
  });

  const sync = () => {
    discNodes.forEach((node, idx) => {
      const offset = idx - activeIndex;
      const abs = Math.abs(offset);
      const isActive = offset === 0;
      node.dataset.active = String(isActive);

      if (abs > 3) {
        node.style.opacity = '0';
        node.style.pointerEvents = 'none';
        node.style.transform = `translateX(${offset * 120}px) translateZ(-260px) rotateY(${offset > 0 ? -48 : 48}deg) scale(0.7)`;
        node.style.zIndex = '1';
        return;
      }

      const tx = isActive ? -22 : offset * 132 + (offset > 0 ? 54 : -22);
      const tz = isActive ? 52 : -82 - abs * 44;
      const ry = isActive ? -7 : offset > 0 ? -42 : 42;
      const sc = isActive ? 1.04 : Math.max(0.72, 0.88 - abs * 0.08);
      node.style.transform = `translateX(${tx}px) translateZ(${tz}px) rotateY(${ry}deg) scale(${sc})`;
      node.style.opacity = isActive ? '1' : String(Math.max(0.32, 0.82 - abs * 0.2));
      node.style.filter = isActive ? 'none' : 'brightness(0.72)';
      node.style.zIndex = String(20 - abs);
      node.style.pointerEvents = 'auto';
    });

    const cur = releases[activeIndex];
    const artistName = cur.primaryArtist ? artistMap.get(cur.primaryArtist)?.name || cur.primaryArtist : '';
    const year = cur.releaseDate ? String(cur.releaseDate).slice(0, 4) : '';
    const parts = [artistName, year, cur.trackCount ? `${cur.trackCount} TRACKS` : ''].filter(Boolean);
    titleEl.textContent = cur.title;
    subEl.textContent = parts.join('  ·  ');
    openBtn.href = cur.url || `/${locale}/database/music/`;
    counterEl.textContent = `${String(activeIndex + 1).padStart(2, '0')} / ${String(releases.length).padStart(2, '0')}`;
    prevBtn.disabled = activeIndex === 0;
    nextBtn.disabled = activeIndex === releases.length - 1;
  };

  prevBtn.addEventListener('click', () => {
    if (activeIndex > 0) {
      activeIndex -= 1;
      sync();
    }
  });
  nextBtn.addEventListener('click', () => {
    if (activeIndex < releases.length - 1) {
      activeIndex += 1;
      sync();
    }
  });

  // Pointer drag support
  let dragStartX = null;
  stage.addEventListener('pointerdown', (e) => {
    dragStartX = e.clientX;
  });
  stage.addEventListener('pointerup', (e) => {
    if (dragStartX === null) return;
    const dx = e.clientX - dragStartX;
    dragStartX = null;
    if (dx < -36 && activeIndex < releases.length - 1) {
      activeIndex += 1;
      sync();
    } else if (dx > 36 && activeIndex > 0) {
      activeIndex -= 1;
      sync();
    }
  });

  sync();
  wrap.append(topBar, stage, footer);
  return wrap;
}

export function initObserverPublicProfile(root) {
  let config;
  try {
    config = JSON.parse(root.dataset.config || '{}');
  } catch {
    return;
  }

  const { locale = 'zh', apiBase = 'https://api.kamitsubaki.wiki', copy = {} } = config;
  const interestLabelMap = new Map((config.interestTags || []).map((t) => [t.id, t.label]));
  const showcaseTitleMap = new Map((config.showcaseMeta || []).map((m) => [m.type, m.label]));

  // Warm up the Three.js 3D album stage chunk immediately so it mounts directly without flashing a 2D placeholder.
  void getAlbumStage3D().catch(() => {});

  const $ = (sel) => root.querySelector(sel);
  const toastEl = $('[data-profile-toast]');
  let toastTimer = null;

  const showToast = (msg) => {
    if (!toastEl || !msg) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 2200);
  };

  const profileSocial = createObserverProfileSocial({
    root,
    apiBase,
    locale,
    config,
    showToast,
  });

  const setState = (active) => {
    root.querySelectorAll('[data-profile-state]').forEach((node) => {
      node.hidden = node.dataset.profileState !== active;
    });
  };

  const buildProfileNavUrl = (id) => `/${locale}/u/${encodeURIComponent(id)}/`;

  // Directory / lookup forms
  root.querySelectorAll('[data-profile-lookup-form]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = form.querySelector('input[name="identifier"]');
      const raw = String(input?.value || '').trim().replace(/^@+/, '');
      const errNode = form.parentElement?.querySelector('[data-lookup-error]');
      if (!raw) {
        if (errNode) {
          errNode.textContent = copy.lookupEmpty || '';
          errNode.hidden = false;
        }
        return;
      }
      if (errNode) errNode.hidden = true;
      window.location.href = buildProfileNavUrl(raw);
    });
  });

  // Open native site PhotoSwipe viewer for any showcase gallery
  const openSiteGalleryLightbox = async (items, index, trigger) => {
    try {
      const viewer = await getSitePhotoSwipeViewer();
      const slides = items.map((item) => ({
        id: item.galleryItemId || item.src,
        src: item.src,
        title: item.caption || item.title || '',
        caption: item.caption || item.title || '',
        metadata: [
          ...(item.title ? [{ label: locale === 'en' ? 'Title' : '标题', value: item.title }] : []),
          ...(item.caption && item.caption !== item.title
            ? [{ label: locale === 'en' ? 'Note' : '策展批注', value: item.caption }]
            : []),
          ...(item.credit ? [{ label: locale === 'en' ? 'Credit' : '出处 / 画师', value: item.credit }] : []),
        ],
      }));
      viewer.open(slides, index, trigger);
    } catch {
      window.open(items[index]?.src, '_blank', 'noopener');
    }
  };

  const resolveIdentifierFromLocation = () => {
    const ssrId = (root.dataset.profileIdentifier || '').trim();
    if (ssrId) return ssrId;
    const match = window.location.pathname.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/u\/([^/]+)\/?$/i);
    if (match && match[1]) return decodeURIComponent(match[1]);
    const paramId = new URLSearchParams(window.location.search).get('id');
    return paramId ? paramId.trim() : '';
  };

  let catalogMaps = {
    artists: new Map(),
    songs: new Map(),
    lives: new Map(),
    releases: new Map(),
    releaseList: [],
  };

  const loadCatalog = async () => {
    try {
      const [catRes, mediaRes] = await Promise.all([
        fetch(`/${locale}/labs/passport-catalog.json`),
        fetch('/u-media-index.json').catch(() => null),
      ]);
      if (!catRes.ok) return;
      const data = await catRes.json();
      const covers = mediaRes && mediaRes.ok ? await mediaRes.json().catch(() => ({})) : {};
      const withCover = (item) => ({ ...item, cover: item.cover || covers[item.id] || null });
      const releases = (data.releases || []).map(withCover);
      catalogMaps = {
        artists: new Map((data.artists || []).map((a) => [a.id, withCover(a)])),
        songs: new Map((data.songs || []).map((s) => [s.id, withCover(s)])),
        lives: new Map((data.lives || []).map((l) => [l.id, withCover(l)])),
        releases: new Map(releases.map((r) => [r.id, r])),
        releaseList: releases,
      };
    } catch {
      /* graceful fallback */
    }
  };

  const renderHeatmap = (heatmapObj) => {
    const grid = $('[data-contrib-heatmap]');
    const monthsRow = $('[data-contrib-heatmap-months]');
    const summaryEl = $('[data-contrib-heatmap-summary]');
    const section = $('[data-contrib-heatmap-section]');
    const tipEl = $('[data-contrib-heatmap-tip]');
    if (!grid || !section) return;
    const entries = Object.entries(heatmapObj || {});
    if (!entries.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    grid.replaceChildren();
    if (monthsRow) monthsRow.replaceChildren();

    // Always render an exact rectangular 52-week grid (Sun..Sat × 52 cols = 364 cells)
    // padded through the Saturday of the current week so the right edge is always perfectly aligned.
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const todayYmd = todayUtc.toISOString().slice(0, 10);
    const endOfWeek = new Date(todayUtc);
    endOfWeek.setUTCDate(endOfWeek.getUTCDate() + (6 - endOfWeek.getUTCDay()));
    const start = new Date(endOfWeek);
    start.setUTCDate(start.getUTCDate() - (52 * 7 - 1));
    const cursor = new Date(start);

    let total = 0;
    let activeDays = 0;
    let curStreak = 0;
    let maxStreak = 0;
    const monthNames =
      locale === 'en'
        ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
        : ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
    const weekMonths = [];

    while (cursor <= endOfWeek) {
      if (cursor.getUTCDay() === 0) {
        weekMonths.push(cursor.getUTCMonth());
      }
      const ymd = cursor.toISOString().slice(0, 10);
      const isFuture = cursor > todayUtc;
      const count = isFuture ? 0 : Number(heatmapObj[ymd] || 0);
      if (!isFuture) {
        if (count > 0) {
          total += count;
          activeDays++;
          curStreak++;
          if (curStreak > maxStreak) maxStreak = curStreak;
        } else {
          curStreak = 0;
        }
      }
      const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
      const cell = el('span', 'obs-heatmap-cell');
      cell.dataset.level = String(level);
      cell.dataset.date = ymd;
      cell.dataset.count = String(count);
      if (isFuture) {
        cell.dataset.future = '1';
      } else if (ymd === todayYmd) {
        cell.dataset.today = '1';
      }
      cell.setAttribute(
        'aria-label',
        isFuture
          ? ymd
          : locale === 'en'
            ? `${ymd}: ${count} contributions`
            : locale === 'ja'
              ? `${ymd} · ${count} 件`
              : `${ymd} · ${count} 次贡献`,
      );
      grid.append(cell);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    if (tipEl) {
      const hideTip = () => {
        tipEl.hidden = true;
      };
      grid.onpointerover = (e) => {
        const cell = e.target.closest?.('.obs-heatmap-cell');
        if (!cell || cell.dataset.future === '1') {
          hideTip();
          return;
        }
        const label = cell.getAttribute('aria-label') || '';
        tipEl.textContent = label;
        tipEl.hidden = false;
        const shellRect = section.getBoundingClientRect();
        const cellRect = cell.getBoundingClientRect();
        const x = Math.max(
          54,
          Math.min(shellRect.width - 54, cellRect.left - shellRect.left + cellRect.width / 2),
        );
        const y = Math.max(8, cellRect.top - shellRect.top - 32);
        tipEl.style.left = `${x}px`;
        tipEl.style.top = `${y}px`;
      };
      grid.onpointerleave = hideTip;
    }

    if (monthsRow) {
      const labels = weekMonths.map((m, idx) =>
        idx === 0 || m !== weekMonths[idx - 1] ? monthNames[m] : '',
      );
      const secondIdx = labels.findIndex((txt, i) => i > 0 && txt);
      if (secondIdx > 0 && secondIdx < 3) labels[0] = '';
      for (const txt of labels) {
        monthsRow.append(el('span', '', txt));
      }
    }

    if (summaryEl) {
      summaryEl.textContent =
        locale === 'en'
          ? `${total} contributions · ${activeDays} active days · ${maxStreak}d streak`
          : locale === 'ja'
            ? `直近52週 ${total} 件 · 活動 ${activeDays} 日 · 最長連続 ${maxStreak} 日`
            : `近 52 周共 ${total} 次贡献 · 活跃 ${activeDays} 天 · 最长连击 ${maxStreak} 天`;
    }
  };

  const savePublicListToLibrary = (list) => {
    try {
      const current = readLibrary(window.localStorage);
      const existingPaths = new Set((current.items || []).map((i) => i.path));
      const nextItems = [...(current.items || [])];
      const listPaths = [];
      for (const item of list.items || []) {
        if (!item?.path) continue;
        listPaths.push(item.path);
        if (!existingPaths.has(item.path)) {
          existingPaths.add(item.path);
          nextItems.push({
            path: item.path,
            title: item.title || item.path,
            kind: item.kind || 'database',
            savedAt: Date.now(),
          });
        }
      }
      const nextLists = [
        ...(current.lists || []),
        {
          id: `imported-${list.id}-${Date.now().toString(36)}`,
          name: list.name,
          description: list.description || '',
          paths: listPaths,
        },
      ];
      writeLibrary(window.localStorage, { version: 1, items: nextItems, lists: nextLists });
      showToast(copy.listSaved || 'Saved!');
    } catch {
      showToast(copy.loadError || 'Error');
    }
  };

  const renderPublicListCard = (list) => {
    const card = el('div', 'obs-list-card');
    const head = el('div', 'obs-list-head');
    const left = el('div');
    left.append(el('strong', '', list.name));
    const countLabel = (copy.listItemCount || '{n}').replace('{n}', String(list.itemCount || list.items?.length || 0));
    left.append(el('span', 'obs-kicker', countLabel));
    const saveBtn = el('button', 'obs-action-btn');
    saveBtn.type = 'button';
    saveBtn.innerHTML = `${iconMarkup('heart', { width: 13, height: 13 })}<span>${copy.saveListAction}</span>`;
    saveBtn.addEventListener('click', () => savePublicListToLibrary(list));
    head.append(left, saveBtn);
    card.append(head);
    if (list.description) card.append(el('p', 'obs-list-desc', list.description));
    if (Array.isArray(list.items) && list.items.length) {
      const ul = el('ul', 'obs-list-items');
      for (const item of list.items.slice(0, 18)) {
        const li = el('li');
        const a = el('a', '', item.title || item.path);
        a.href = safeLocalePath(item.path, locale);
        li.append(a);
        ul.append(li);
      }
      card.append(ul);
    }
    return card;
  };

  let liveStudioHandle = null;
  let lastServerPayload = null;
  let autoEditTriggered = false;
  let cached3DShelf = { sig: '', node: null };
  let cachedPassport3D = { sig: '', node: null };

  const enterLiveStudio = async () => {
    if (liveStudioHandle || !lastServerPayload?.isOwner) return;
    try {
      const { startLiveProfileStudio } = await import('./observerProfileLiveEditor.js');
      liveStudioHandle = await startLiveProfileStudio({
        root,
        apiBase,
        locale,
        config,
        catalogMaps,
        basePayload: lastServerPayload,
        renderLive: (nextPayload, hooks) => renderProfile(nextPayload, hooks),
        showToast,
        onExit: () => {
          liveStudioHandle = null;
          void load();
        },
      });
    } catch (err) {
      autoEditTriggered = false;
      showToast(`无法进入装修模式：${err?.message || '请确认已登录本人账号'}`);
    }
  };

  root.querySelectorAll('[data-enter-live-studio]').forEach((btn) => {
    btn.addEventListener('click', () => void enterLiveStudio());
  });

  const renderShowcaseModule = (mod, profile, editHooks = null, listIndex = -1, totalModules = 0) => {
    const section = el('section', 'obs-editorial-section');
    const studioIdx = typeof mod.__studioIdx === 'number' ? mod.__studioIdx : listIndex;
    const isEditing = Boolean(editHooks && studioIdx >= 0);

    if (isEditing) {
      section.classList.add('obs-block--editable');
      section.dataset.showcaseIdx = String(studioIdx);
      section.dataset.selected = String(editHooks.selectedModuleIndex === studioIdx);
      section.dataset.hiddenModule = String(mod.enabled === false);
    }

    const head = el('header', 'obs-section-head');
    const titleWrap = el('div');
    const h2 = el('h2', '', mod.title || showcaseTitleMap.get(mod.moduleType) || mod.moduleType);
    if (isEditing && mod.enabled === false) {
      h2.append(el('span', 'obs-hidden-pill', '已隐藏'));
    }
    titleWrap.append(
      el('span', 'obs-kicker', `${copy.showcasesKicker || 'SHOWCASE'} / ${String(mod.moduleType).toUpperCase()}`),
      h2,
    );
    head.append(titleWrap);

    if (isEditing) {
      const tb = el('div', 'obs-block-toolbar');
      const editBtn = el('button');
      editBtn.type = 'button';
      editBtn.dataset.tone = 'primary';
      editBtn.innerHTML = `${iconMarkup('square-pen', { width: 12, height: 12 })}<span>编辑</span>`;
      editBtn.addEventListener('click', () => editHooks.onEditModule(studioIdx));

      const upBtn = el('button');
      upBtn.type = 'button';
      upBtn.title = '上移';
      upBtn.disabled = studioIdx <= 0;
      upBtn.innerHTML = iconMarkup('arrow-up', { width: 12, height: 12 });
      upBtn.addEventListener('click', () => editHooks.onMoveModule(studioIdx, -1));

      const downBtn = el('button');
      downBtn.type = 'button';
      downBtn.title = '下移';
      downBtn.disabled = studioIdx >= totalModules - 1;
      downBtn.innerHTML = iconMarkup('arrow-down', { width: 12, height: 12 });
      downBtn.addEventListener('click', () => editHooks.onMoveModule(studioIdx, 1));

      const visBtn = el('button', '', mod.enabled === false ? '显示' : '隐藏');
      visBtn.type = 'button';
      visBtn.addEventListener('click', () => editHooks.onToggleModule(studioIdx));

      const delBtn = el('button');
      delBtn.type = 'button';
      delBtn.title = '删除展柜';
      delBtn.dataset.tone = 'danger';
      delBtn.innerHTML = iconMarkup('trash-2', { width: 12, height: 12 });
      delBtn.addEventListener('click', () => editHooks.onDeleteModule(studioIdx));

      tb.append(editBtn, upBtn, downBtn, visBtn, delBtn);
      head.append(tb);
    }

    section.append(head);

    const emptyEditablePlaceholder = (hint) => {
      const box = el('button', 'obs-add-slot-btn');
      box.type = 'button';
      box.append(el('strong', '', hint), el('small', '', '点击此处在右侧面板直接添加内容，左侧实时预览'));
      box.addEventListener('click', () => editHooks.onEditModule(studioIdx));
      section.append(box);
      return section;
    };

    const cfg = mod.config || {};

    if (mod.moduleType === 'gallery') {
      const items = Array.isArray(cfg.items) ? cfg.items.slice(0, 6) : [];
      if (!items.length) return isEditing ? emptyEditablePlaceholder('此画廊展柜暂无作品') : null;
      if (!isEditing) {
        head.append(
          el(
            'span',
            'obs-section-stat',
            `${String(items.length).padStart(2, '0')} WORKS · ${locale === 'en' ? 'CLICK TO INSPECT' : locale === 'ja' ? 'クリックで拡大' : '点击原图灯箱'}`,
          ),
        );
      }

      const collage = buildSeamlessCollage(items, (idx, trigger) => {
        void openSiteGalleryLightbox(items, idx, trigger);
      });
      if (cfg.layout === 'grid-4') collage.classList.add('obs-collage--uniform');
      section.append(collage);
      return section;
    }

    if (mod.moduleType === 'entities') {
      const items = Array.isArray(cfg.items) ? cfg.items : [];
      if (!items.length) return isEditing ? emptyEditablePlaceholder('此词条陈列柜暂无词条') : null;
      if (!isEditing) head.append(el('span', 'obs-section-stat', `${String(items.length).padStart(2, '0')} ENTRIES`));
      const grid = el('div', 'obs-entities-grid');
      for (const item of items.slice(0, 6)) {
        const card = el('a', 'obs-profile-entity-card');
        card.href = safeLocalePath(item.path, locale);
        const thumb = el('div', 'obs-entity-thumb');
        const resolvedCover =
          item.cover ||
          catalogMaps.artists.get(item.entityId)?.cover ||
          catalogMaps.releases.get(item.entityId)?.cover ||
          catalogMaps.songs.get(item.entityId)?.cover ||
          '';
        if (resolvedCover) {
          const img = el('img');
          img.src = resolvedCover;
          img.alt = '';
          img.loading = 'lazy';
          thumb.append(img);
        } else {
          thumb.textContent = String(item.title || '?').slice(0, 1);
        }
        const meta = el('div', 'obs-entity-meta');
        if (item.category) meta.append(el('small', '', item.category));
        meta.append(el('strong', '', item.title));
        if (item.note) meta.append(el('p', '', item.note));
        card.append(thumb, meta);
        grid.append(card);
      }
      section.append(grid);
      return section;
    }

    if (mod.moduleType === 'passport') {
      const obs = profile.observerProfile;
      if (!obs) return null;
      const body = el('div', 'obs-music-block');
      let hasAny = false;

      // 1. Oshi artists with real portraits
      if (cfg.showOshi !== false && obs.oshiIds?.length) {
        hasAny = true;
        const block = el('div', 'obs-subblock');
        block.append(el('span', 'obs-sublabel', copy.oshiTitle));
        const grid = el('div', 'obs-oshi-grid');
        obs.oshiIds.forEach((id, idx) => {
          const info = catalogMaps.artists.get(id);
          const isPrimary = idx === 0 || id === obs.primaryOshiId;
          const card = el('a', 'obs-oshi-card');
          card.href = info?.url || `/${locale}/database/`;
          card.dataset.primary = String(isPrimary);
          if (info?.accentColor) card.style.setProperty('--oshi-color', info.accentColor);

          const av = el('span', 'obs-oshi-avatar');
          if (info?.cover) {
            const img = el('img');
            img.src = info.cover;
            img.alt = '';
            img.loading = 'lazy';
            av.append(img);
          } else {
            av.textContent = (info?.name || id).slice(0, 1);
          }
          card.append(av, el('span', '', info?.name || id));
          if (isPrimary) card.append(el('span', 'obs-oshi-tag', copy.primaryOshiTag));
          grid.append(card);
        });
        block.append(grid);
        body.append(block);
      }

      // 2. Signature Tracks with real covers & artist credits
      if (cfg.showSongs !== false && obs.favoriteSongIds?.length) {
        hasAny = true;
        const block = el('div', 'obs-subblock');
        block.append(el('span', 'obs-sublabel', copy.songsTitle));
        const grid = el('div', 'obs-tracks-grid');
        obs.favoriteSongIds.forEach((id, idx) => {
          const info = catalogMaps.songs.get(id);
          const firstArtist = info?.artistIds?.[0] ? catalogMaps.artists.get(info.artistIds[0]) : null;
          const cover = info?.cover || firstArtist?.cover || '';
          const card = el('a', 'obs-track-card');
          card.href = info?.url || `/${locale}/database/music/`;

          const coverWrap = el('div', 'obs-track-cover');
          if (cover) {
            const img = el('img');
            img.src = cover;
            img.alt = '';
            img.loading = 'lazy';
            coverWrap.append(img);
          } else {
            coverWrap.textContent = `0${idx + 1}`;
          }

          const meta = el('div', 'obs-track-info');
          meta.append(
            el('span', 'obs-track-idx', `TRACK 0${idx + 1}`),
            el('strong', '', info?.title || id),
          );
          const subParts = [
            firstArtist?.name || '',
            info?.releaseDate ? String(info.releaseDate).slice(0, 4) : '',
          ].filter(Boolean);
          if (subParts.length) meta.append(el('span', 'obs-track-sub', subParts.join(' · ')));

          card.append(coverWrap, meta);
          grid.append(card);
        });
        block.append(grid);
        body.append(block);
      }

      // 3. Interactive 3D Album Shelf (explicit featured releases or curated from oshi discography)
      let shelfReleases = [];
      if (Array.isArray(obs.featuredReleaseIds) && obs.featuredReleaseIds.length) {
        shelfReleases = obs.featuredReleaseIds
          .map((rid) => catalogMaps.releases.get(rid))
          .filter((r) => r && r.cover);
      }
      if (shelfReleases.length === 0 && obs.oshiIds?.length && catalogMaps.releaseList.length) {
        const oshiSet = new Set(obs.oshiIds);
        shelfReleases = catalogMaps.releaseList
          .filter((r) => r.cover && r.primaryArtist && oshiSet.has(r.primaryArtist))
          .slice(0, 7);
      }
      if (shelfReleases.length >= 1) {
        hasAny = true;
        const accentHex =
          profile.accentColor ||
          (obs.primaryOshiId ? catalogMaps.artists.get(obs.primaryOshiId)?.accentColor : '') ||
          '#9bb2dc';
        const shelfMode = obs.shelfDisplayMode === 'bookshelf' ? 'bookshelf' : 'carousel';
        const sig = `${shelfReleases.map((r) => r.id).join(',')}|${locale}|${shelfMode}`;
        if (cached3DShelf.sig === sig && cached3DShelf.node) {
          cached3DShelf.node.style.setProperty('--shelf-dynamic-accent', accentHex);
          body.append(cached3DShelf.node);
        } else {
          const shelfHost = el('div', 'obs-shelf3d-mount');
          cached3DShelf = { sig, node: shelfHost };
          body.append(shelfHost);

          const render3DOrFallback = (mod) => {
            if (cached3DShelf.sig !== sig) return;
            const webglStage = mod?.mount3DAlbumStage?.(
              shelfReleases,
              catalogMaps.artists,
              locale,
              accentHex,
              shelfMode,
            );
            if (webglStage) {
              webglStage.classList.add('is-ready');
              shelfHost.replaceChildren(webglStage);
            } else {
              shelfHost.replaceChildren(build3DAlbumShelf(shelfReleases, catalogMaps.artists, locale));
            }
          };

          if (albumStage3DModule) {
            render3DOrFallback(albumStage3DModule);
          } else {
            // Matching dark obsidian skeleton (same height) prevents any jarring 2D -> 3D flash
            const skel = el('div', 'obs-shelf3d obs-shelf3d--obsidian obs-shelf3d--skeleton');
            skel.style.setProperty('--shelf-accent', accentHex);
            skel.innerHTML = `<div class="obs-shelf3d-head"><span class="obs-shelf3d-kicker">${
              locale === 'en' ? '3D RECORD SHELF' : locale === 'ja' ? '3D レコード棚' : '3D 唱片陈列展台'
            }</span></div><div class="obs-shelf3d-canvas-wrap obs-shelf3d-skeleton-stage"></div>`;
            shelfHost.append(skel);
            getAlbumStage3D()
              .then((mod) => render3DOrFallback(mod))
              .catch(() => render3DOrFallback(null));
          }
        }
      }

      // 4. Live Attendance Ticket Stubs
      if (cfg.showLives !== false && obs.attendedLiveIds?.length) {
        hasAny = true;
        const block = el('div', 'obs-subblock');
        block.append(el('span', 'obs-sublabel', copy.livesTitle));
        const grid = el('div', 'obs-tickets-grid');
        obs.attendedLiveIds.slice(0, 8).forEach((id) => {
          const info = catalogMaps.lives.get(id);
          const stub = el('a', 'obs-ticket');
          stub.href = info?.url || `/${locale}/events/`;
          const main = el('div', 'obs-ticket-main');
          main.append(el('strong', '', info?.title || id));
          const venueText = info?.venue?.name || (info?.venue?.isVirtual ? 'ONLINE / XR' : '');
          if (venueText) main.append(el('small', '', venueText));
          const dateStub = el(
            'span',
            'obs-ticket-stub',
            info?.date ? String(info.date).slice(0, 10) : 'LIVE',
          );
          stub.append(main, dateStub);
          grid.append(stub);
        });
        block.append(grid);
        body.append(block);
      }

      // 5. Origin Story
      if (cfg.showOriginStory !== false && obs.originStory) {
        hasAny = true;
        const block = el('div', 'obs-subblock');
        block.append(
          el('span', 'obs-sublabel', copy.originStoryTitle),
          el('blockquote', 'obs-origin-quote', obs.originStory),
        );
        body.append(block);
      }

      if (!hasAny) return isEditing ? emptyEditablePlaceholder('此观测名片尚未配置主推或曲目') : null;
      section.append(body);
      return section;
    }

    if (mod.moduleType === 'passport3d') {
      const initialPage = Number.isInteger(Number(cfg.initialPage)) ? Math.max(0, Math.min(8, Number(cfg.initialPage))) : 0;
      const deskTheme = cfg.deskTheme || 'auto';
      const design3dSig = JSON.stringify(profile.observerProfile?.passportSync?.design3d || {});
      const sig = `${profile.observerUid || ''}|${initialPage}|${deskTheme}|${locale}|${design3dSig}`;
      if (cachedPassport3D.sig === sig && cachedPassport3D.node) {
        section.append(cachedPassport3D.node);
        return section;
      }
      if (cachedPassport3D.node?.firstElementChild?.__obsP3dDisconnect) {
        try {
          cachedPassport3D.node.firstElementChild.__obsP3dDisconnect();
        } catch {}
      }
      const host = el('div', 'obs-p3d-mount');
      cachedPassport3D = { sig, node: host };
      section.append(host);

      const mountCard = (mod3d) => {
        if (cachedPassport3D.sig !== sig) return;
        const widget = mod3d?.mountEmbeddedPassportShowcase?.({
          profile,
          locale,
          initialPage,
          deskTheme,
          isOwner: Boolean(lastServerPayload?.isOwner),
        });
        if (widget) host.replaceChildren(widget);
      };

      if (passport3dShowcaseModule) {
        mountCard(passport3dShowcaseModule);
      } else {
        const skel = el('div', 'obs-p3d-showcase obs-p3d-showcase--skeleton');
        skel.innerHTML = `<div class="obs-p3d-head"><span class="obs-p3d-kicker">3D OBSERVER PASSPORT</span></div><div class="obs-p3d-viewport"></div>`;
        host.append(skel);
        getPassport3DShowcase()
          .then((m) => mountCard(m))
          .catch(() => {});
      }
      return section;
    }

    if (mod.moduleType === 'lists') {
      const lists = Array.isArray(mod.resolvedLists) ? mod.resolvedLists : [];
      if (!lists.length) return isEditing ? emptyEditablePlaceholder('此书库展柜暂未选择公开歌单') : null;
      const stack = el('div', 'obs-lists-stack');
      for (const list of lists) stack.append(renderPublicListCard(list));
      section.append(stack);
      return section;
    }

    if (mod.moduleType === 'contributions') {
      const items = Array.isArray(cfg.items) ? cfg.items : [];
      if (!items.length) return isEditing ? emptyEditablePlaceholder('此展柜暂未置顶站内贡献') : null;
      const grid = el('div', 'obs-pinned-grid');
      for (const item of items.slice(0, 4)) {
        const card = el('a', 'obs-pinned-card');
        card.href = safeLocalePath(item.url, locale);
        card.append(
          el('small', '', copy.catLabels?.[item.kind] || item.kind),
          el('strong', '', item.title),
        );
        if (item.summary) card.append(el('p', '', item.summary));
        grid.append(card);
      }
      section.append(grid);
      return section;
    }

    if (mod.moduleType === 'manifesto') {
      const body = String(cfg.body || '').trim();
      if (!body) return isEditing ? emptyEditablePlaceholder('点击填写你的观测站宣言或扩列笔记') : null;
      const card = el('div', 'obs-manifesto-card');
      card.append(el('p', 'obs-manifesto-body', body));
      section.append(card);
      return section;
    }

    return null;
  };

  const suspendedBannerText = () => {
    if (locale === 'en') {
      return {
        heading: 'This account has been suspended',
        permanent: 'Permanent suspension',
        until: (d) => `Expected lift: ${d}`,
        reasonLabel: 'Reason:',
        suspendedAt: (d) => `Suspended on ${d}`,
        appealPrefix: 'If you believe this was a mistake, please contact ',
        appealSuffix: ' to appeal.',
        noticeTitle: 'Profile content unavailable',
        noticeBody:
          'While this account is suspended, personal bio, showcases, contributions, and interactive features are hidden.',
        tag: 'SUSPENDED',
      };
    }
    if (locale === 'ja') {
      return {
        heading: 'このアカウントは利用停止中です',
        permanent: '無期限停止',
        until: (d) => `解除予定：${d}`,
        reasonLabel: '停止理由：',
        suspendedAt: (d) => `停止日時：${d}`,
        appealPrefix: '処分内容に異議がある場合は ',
        appealSuffix: ' までご連絡ください。',
        noticeTitle: 'プロフィール内容は非表示です',
        noticeBody:
          'アカウント利用停止期間中は、自己紹介・ショーケース・貢献履歴およびリアクション機能が非表示になります。',
        tag: '利用停止中',
      };
    }
    if (locale === 'zh-tw' || locale === 'zh-hk') {
      return {
        heading: '該帳號因違反社群規範已被封禁',
        permanent: '永久封禁',
        until: (d) => `預計解封：${d}`,
        reasonLabel: '封禁原因：',
        suspendedAt: (d) => `處置時間：${d}`,
        appealPrefix: '如對本次處置有異議，請聯絡 ',
        appealSuffix: ' 提出申訴。',
        noticeTitle: '個人主頁內容已暫停展示',
        noticeBody: '該帳號目前處於封禁狀態，個人簡介、展櫃模組、互動點讚與站內貢獻履歷已暫停公開展示。',
        tag: '已封禁',
      };
    }
    return {
      heading: '该账号因违反社区规范已被封禁',
      permanent: '永久封禁',
      until: (d) => `预计解封：${d}`,
      reasonLabel: '封禁原因：',
      suspendedAt: (d) => `处置时间：${d}`,
      appealPrefix: '如对本次处置有异议，请联系 ',
      appealSuffix: ' 申诉。',
      noticeTitle: '个人主页内容已暂停展示',
      noticeBody: '该账号目前处于封禁状态，个人简介、展柜模块、互动点赞与站内贡献履历已暂停公开展示。',
      tag: '已封禁',
    };
  };

  const renderSuspendedProfile = (payload) => {
    const profile = payload.profile || {};
    const susp = profile.suspension || {};
    const t = suspendedBannerText();

    root.dataset.profileSuspended = 'true';
    root.style.setProperty('--obs-profile-accent', '#dc2626');
    const pageBgWrap = $('[data-profile-page-bg]');
    if (pageBgWrap) pageBgWrap.hidden = true;
    document.body.classList.remove('obs-has-page-bg');
    const ownerBanner = $('[data-owner-preview-banner]');
    if (ownerBanner) ownerBanner.hidden = true;

    const readyWrap = $('[data-profile-state="ready"]');
    if (readyWrap) {
      readyWrap.querySelectorAll('.obs-suspended-banner').forEach((n) => n.remove());
      const banner = el('section', 'obs-suspended-banner');
      banner.setAttribute('role', 'alert');

      const iconBox = el('div', 'obs-suspended-banner__icon');
      iconBox.setAttribute('aria-hidden', 'true');
      iconBox.innerHTML =
        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

      const body = el('div', 'obs-suspended-banner__body');
      const head = el('div', 'obs-suspended-banner__head');
      head.append(el('strong', 'obs-suspended-banner__title', t.heading));

      const pills = el('div', 'obs-suspended-banner__pills');
      if (susp.categoryLabel) {
        pills.append(el('span', 'obs-suspended-pill obs-suspended-pill--cat', susp.categoryLabel));
      }
      const deadlineText = susp.expiresAt
        ? t.until(formatDate(susp.expiresAt, locale) || susp.expiresAt)
        : t.permanent;
      pills.append(el('span', 'obs-suspended-pill', deadlineText));
      head.append(pills);
      body.append(head);

      if (susp.reason) {
        const reasonP = el('p', 'obs-suspended-banner__reason');
        reasonP.append(el('span', 'obs-suspended-banner__label', t.reasonLabel), ` ${susp.reason}`);
        body.append(reasonP);
      }

      const meta = el('p', 'obs-suspended-banner__meta');
      const metaParts = [];
      const atStr = formatDate(susp.suspendedAt, locale);
      if (atStr) metaParts.push(t.suspendedAt(atStr));
      if (metaParts.length) {
        meta.append(document.createTextNode(`${metaParts.join(' · ')} · `));
      }
      meta.append(document.createTextNode(t.appealPrefix));
      const appealEmail = susp.appealEmail || 'support@kamitsubaki.wiki';
      const mailLink = el('a', 'obs-suspended-banner__link', appealEmail);
      mailLink.href = `mailto:${appealEmail}`;
      meta.append(mailLink, document.createTextNode(t.appealSuffix));
      body.append(meta);

      banner.append(iconBox, body);
      readyWrap.prepend(banner);
    }

    const bannerImg = $('[data-profile-banner-img]');
    if (bannerImg) bannerImg.hidden = true;
    const bannerCredit = $('[data-profile-banner-credit]');
    if (bannerCredit) bannerCredit.hidden = true;

    const avatarWrap = $('[data-profile-avatar]');
    if (avatarWrap) {
      avatarWrap.replaceChildren();
      avatarWrap.textContent = String(profile.displayName || '?').slice(0, 1).toUpperCase();
    }
    const nameEl = $('[data-profile-name]');
    if (nameEl) nameEl.textContent = profile.displayName || '';
    const sinceEl = $('[data-profile-since]');
    if (sinceEl) {
      sinceEl.textContent = t.tag;
      sinceEl.hidden = false;
    }
    const handleEl = $('[data-profile-handle]');
    const dot1 = $('[data-profile-dot-1]');
    if (handleEl) {
      if (profile.handle) {
        handleEl.textContent = `@${profile.handle}`;
        handleEl.hidden = false;
        if (dot1) dot1.hidden = false;
      } else {
        handleEl.hidden = true;
        if (dot1) dot1.hidden = true;
      }
    }
    const uidText = $('[data-profile-uid-text]');
    if (uidText) uidText.textContent = `${copy.observerIdLabel} ${profile.observerUid || ''}`;
    const joinedEl = $('[data-profile-joined]');
    const dot2 = $('[data-profile-dot-2]');
    if (joinedEl) joinedEl.hidden = true;
    if (dot2) dot2.hidden = true;

    const badgesEl = $('[data-profile-badges]');
    if (badgesEl) {
      badgesEl.replaceChildren();
      badgesEl.hidden = true;
    }
    const bioEl = $('[data-profile-bio]');
    if (bioEl) {
      bioEl.textContent = '';
      bioEl.hidden = true;
    }
    const linksEl = $('[data-profile-links]');
    if (linksEl) {
      linksEl.replaceChildren();
      linksEl.hidden = true;
    }
    const socialBar = $('[data-profile-social-bar]');
    if (socialBar) socialBar.hidden = true;

    const showcaseHost = $('[data-profile-showcases]');
    if (showcaseHost) {
      showcaseHost.replaceChildren();
      const notice = el('section', 'obs-editorial-section obs-suspended-placeholder');
      notice.append(
        el('span', 'obs-kicker', 'ACCOUNT SUSPENDED'),
        el('h2', '', t.noticeTitle),
        el('p', 'obs-side-note', t.noticeBody),
      );
      showcaseHost.append(notice);
    }

    const contribSection = $('[data-profile-contributions]');
    if (contribSection) contribSection.hidden = true;
    const dossierPanel = $('[data-profile-dossier]');
    if (dossierPanel) dossierPanel.hidden = true;
    const visitorsPanel = $('[data-profile-visitors]');
    if (visitorsPanel) visitorsPanel.hidden = true;
    const sideListsPanel = $('[data-profile-side-lists]');
    if (sideListsPanel) sideListsPanel.hidden = true;

    const siteBrand =
      locale === 'en'
        ? 'Kamitsubaki Observatory Wiki'
        : locale === 'ja'
          ? '神椿観測所 Wiki'
          : locale === 'zh-tw' || locale === 'zh-hk'
            ? '神椿觀測站 Wiki'
            : '神椿观测站 Wiki';
    document.title = `${profile.displayName || ''} (${t.tag}) · ${siteBrand}`;
    setState('ready');
  };

  const renderProfile = (payload, editHooks = null) => {
    if (!editHooks) lastServerPayload = payload;
    if (!editHooks && (payload?.suspended || payload?.profile?.status === 'suspended')) {
      renderSuspendedProfile(payload);
      return;
    }
    delete root.dataset.profileSuspended;
    $('[data-profile-state="ready"]')?.querySelectorAll('.obs-suspended-banner').forEach((n) => n.remove());
    const profile = payload.profile;
    const isOwner = Boolean(payload.isOwner);

    const primaryOshiInfo = profile.observerProfile?.primaryOshiId
      ? catalogMaps.artists.get(profile.observerProfile.primaryOshiId)
      : null;
    const accent = profile.accentColor || primaryOshiInfo?.accentColor || '';
    if (accent && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(accent)) {
      root.style.setProperty('--obs-profile-accent', accent);
    }

    const ownerBanner = $('[data-owner-preview-banner]');
    if (ownerBanner) ownerBanner.hidden = !(isOwner && !profile.profilePublic) || Boolean(editHooks);

    const ownerEditLink = $('[data-owner-edit-link]');
    if (ownerEditLink) {
      ownerEditLink.hidden = !isOwner || Boolean(liveStudioHandle);
    }

    // Full-page atmospheric background & translucent card alpha
    const pageBgWrap = $('[data-profile-page-bg]');
    const pageBgImg = $('[data-profile-page-bg-img]');
    const pageBg = profile.banner?.pageBg || null;
    const bgMode = pageBg?.mode || 'default';
    if (pageBgWrap && pageBgImg) {
      const activeGalleryBg = bgMode === 'gallery' && Boolean(pageBg?.imageUrl);
      const activeGlowBg = bgMode === 'accent-glow';
      const hasBg = activeGalleryBg || activeGlowBg;
      pageBgWrap.hidden = !hasBg;
      root.dataset.hasPageBg = String(hasBg);
      root.dataset.pageBgMode = activeGalleryBg ? 'gallery' : activeGlowBg ? 'accent-glow' : 'default';
      document.body.classList.toggle('obs-has-page-bg', hasBg);
      if (hasBg) {
        const bgOpacity = Math.max(10, Math.min(100, Number(pageBg?.opacity ?? 34))) / 100;
        const bgBlur = Math.max(0, Math.min(24, Number(pageBg?.blur ?? 6)));
        const cardAlpha = Math.max(55, Math.min(100, Number(pageBg?.cardOpacity ?? 88)));
        root.style.setProperty('--obs-page-bg-opacity', bgOpacity.toFixed(2));
        root.style.setProperty('--obs-page-bg-blur', `${bgBlur}px`);
        root.style.setProperty('--obs-card-alpha', `${cardAlpha}%`);
        if (activeGalleryBg) {
          pageBgImg.src = pageBg.imageUrl;
          pageBgImg.hidden = false;
        } else {
          pageBgImg.hidden = true;
        }
      } else {
        pageBgImg.hidden = true;
        root.style.removeProperty('--obs-page-bg-opacity');
        root.style.removeProperty('--obs-page-bg-blur');
        root.style.removeProperty('--obs-card-alpha');
      }
    }

    // Banner + In-Place Banner Edit Trigger when editing
    const bannerWrap = $('[data-profile-banner]');
    const bannerImg = $('[data-profile-banner-img]');
    const bannerCredit = $('[data-profile-banner-credit]');
    if (bannerWrap && bannerImg) {
      bannerWrap.querySelectorAll('.obs-banner-edit-trigger').forEach((n) => n.remove());
      if (editHooks) {
        const bBtn = el('button', 'obs-inline-edit-trigger obs-banner-edit-trigger');
        bBtn.type = 'button';
        bBtn.innerHTML = `${iconMarkup('images', { width: 12, height: 12 })}<span>背景 / 横幅 / 主题色</span>`;
        bBtn.addEventListener('click', () => editHooks.onEditBanner());
        bannerWrap.append(bBtn);
      }
      if (profile.banner?.mode === 'gallery' && profile.banner.imageUrl) {
        bannerImg.src = profile.banner.imageUrl;
        bannerImg.style.objectPosition = `center ${profile.banner.focusY ?? 50}%`;
        bannerImg.hidden = false;
        bannerWrap.style.setProperty('--obs-banner-dim', String((profile.banner.dim ?? 44) / 100));
        if (bannerCredit) {
          const creditParts = [profile.banner.sourceTitle, profile.banner.artistCredit].filter(Boolean);
          bannerCredit.textContent = creditParts.join(' · ');
          bannerCredit.hidden = creditParts.length === 0;
        }
      } else {
        bannerImg.hidden = true;
        if (bannerCredit) bannerCredit.hidden = true;
      }
    }

    // In-Place Identity Edit Trigger inside Hero Actions
    const heroActions = root.querySelector('.obs-hero-actions');
    if (heroActions) {
      heroActions.querySelectorAll('.obs-identity-edit-trigger').forEach((n) => n.remove());
      if (editHooks) {
        const idBtn = el('button', 'obs-inline-edit-trigger obs-identity-edit-trigger');
        idBtn.type = 'button';
        idBtn.innerHTML = `${iconMarkup('square-pen', { width: 12, height: 12 })}<span>编辑身份 / 隐私</span>`;
        idBtn.addEventListener('click', () => editHooks.onEditIdentity());
        heroActions.prepend(idBtn);
      }
    }

    // Avatar
    const avatarWrap = $('[data-profile-avatar]');
    if (avatarWrap) {
      avatarWrap.replaceChildren();
      if (profile.avatarUrl) {
        const img = el('img');
        img.src = profile.avatarUrl;
        img.alt = profile.displayName || '';
        avatarWrap.append(img);
      } else {
        avatarWrap.textContent = String(profile.displayName || '?').slice(0, 1).toUpperCase();
      }
    }

    // Name, Since, Handle, Terminal Observer ID Chip, Joined
    const nameEl = $('[data-profile-name]');
    if (nameEl) nameEl.textContent = profile.displayName || '';

    const sinceEl = $('[data-profile-since]');
    if (sinceEl) {
      if (profile.observerProfile?.fandomSinceYear) {
        sinceEl.textContent = `SINCE ${profile.observerProfile.fandomSinceYear}`;
        sinceEl.hidden = false;
      } else {
        sinceEl.hidden = true;
      }
    }

    const handleEl = $('[data-profile-handle]');
    const dot1 = $('[data-profile-dot-1]');
    if (handleEl) {
      if (profile.handle) {
        handleEl.textContent = `@${profile.handle}`;
        handleEl.hidden = false;
        if (dot1) dot1.hidden = false;
      } else {
        handleEl.hidden = true;
        if (dot1) dot1.hidden = true;
      }
    }

    const uidText = $('[data-profile-uid-text]');
    if (uidText) uidText.textContent = `${copy.observerIdLabel} ${profile.observerUid}`;

    const copyUidBtn = $('[data-copy-observer-uid]');
    const copyIconWrap = $('[data-uid-copy-icon]');
    if (copyUidBtn) {
      copyUidBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(String(profile.observerUid || ''));
          copyUidBtn.dataset.copied = 'true';
          if (copyIconWrap) copyIconWrap.innerHTML = iconMarkup('check', { width: 11, height: 11 });
          showToast(`${copy.idCopied}: ${profile.observerUid}`);
          window.setTimeout(() => {
            delete copyUidBtn.dataset.copied;
            if (copyIconWrap) copyIconWrap.innerHTML = iconMarkup('copy', { width: 11, height: 11 });
          }, 1800);
        } catch {
          showToast(String(profile.observerUid || ''));
        }
      };
    }

    const joinedEl = $('[data-profile-joined]');
    const dot2 = $('[data-profile-dot-2]');
    if (joinedEl) {
      const formatted = formatDate(profile.joinedAt, locale);
      if (formatted) {
        joinedEl.textContent = `${copy.joinedPrefix} ${formatted}`;
        joinedEl.hidden = false;
        if (dot2) dot2.hidden = false;
      } else {
        joinedEl.hidden = true;
        if (dot2) dot2.hidden = true;
      }
    }

    // Badges
    const badgesEl = $('[data-profile-badges]');
    if (badgesEl) {
      badgesEl.replaceChildren();
      const b = profile.badges;
      if (b) {
        if (b.adminRoles?.includes('superadmin')) {
          badgesEl.append(el('span', 'obs-badge obs-badge--accent', copy.badges?.superadmin));
        } else if (b.adminRoles?.includes('admin')) {
          badgesEl.append(el('span', 'obs-badge obs-badge--accent', copy.badges?.admin));
        } else if (b.adminRoles?.length) {
          badgesEl.append(el('span', 'obs-badge', copy.badges?.reviewer));
        }
        if (b.isCollaborator) {
          badgesEl.append(el('span', 'obs-badge', b.collaboratorRole || copy.badges?.collaborator));
        }
        if (b.isSupporter) {
          const tierLabel = copy.badges?.tiers?.[b.supporterTier] || copy.badges?.supporter;
          badgesEl.append(el('span', 'obs-badge obs-badge--accent', tierLabel));
        }
      }
      badgesEl.hidden = badgesEl.children.length === 0;
    }

    // Bio
    const bioEl = $('[data-profile-bio]');
    if (bioEl) {
      bioEl.textContent = profile.bio || '';
      bioEl.hidden = !profile.bio;
    }

    // External links & social IDs — clean terminal row with crisp icons (click-to-copy for QQ / Douyin ID)
    const linksEl = $('[data-profile-links]');
    if (linksEl) {
      linksEl.replaceChildren();
      const defs = [
        ['bilibili', 'Bilibili', 'play'],
        ['qq', 'QQ', 'message-circle'],
        ['douyin', locale === 'en' ? 'Douyin' : locale === 'ja' ? 'Douyin' : '抖音', 'music'],
        ['pixiv', 'Pixiv', 'images'],
        ['x', 'X', 'message-circle'],
        ['github', 'GitHub', 'git-branch'],
        ['website', locale === 'en' ? 'Website' : locale === 'ja' ? 'サイト' : '个人网站', 'globe'],
      ];
      for (const [key, label, iconName] of defs) {
        const rawVal = profile.links?.[key];
        if (!rawVal) continue;
        const isUrl = /^https:\/\//i.test(rawVal);
        if (isUrl) {
          const a = el('a', 'obs-link-item');
          a.href = rawVal;
          a.target = '_blank';
          a.rel = 'noopener noreferrer nofollow';
          a.innerHTML = `${iconMarkup(iconName, { width: 13, height: 13 })}<span>${label}</span>${iconMarkup('arrow-up-right', { width: 11, height: 11 })}`;
          linksEl.append(a);
        } else {
          const btn = el('button', 'obs-link-item obs-link-item--copy');
          btn.type = 'button';
          btn.title = locale === 'en' ? `Copy ${label}: ${rawVal}` : `点击复制 ${label}：${rawVal}`;
          btn.innerHTML = `${iconMarkup(iconName, { width: 13, height: 13 })}<span>${label} · ${rawVal}</span>${iconMarkup('copy', { width: 11, height: 11 })}`;
          btn.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(rawVal);
              showToast(locale === 'en' ? `Copied ${label}: ${rawVal}` : `已复制 ${label}：${rawVal}`);
            } catch {
              showToast(`${label}：${rawVal}`);
            }
          });
          linksEl.append(btn);
        }
      }
      linksEl.hidden = linksEl.children.length === 0;
    }

    // Copy link & Export card
    const copyLinkBtn = $('[data-copy-profile-link]');
    if (copyLinkBtn) {
      copyLinkBtn.onclick = async () => {
        const shareUrl = `${window.location.origin}/${locale}/u/${encodeURIComponent(profile.canonicalIdentifier || profile.observerUid)}/`;
        try {
          await navigator.clipboard.writeText(shareUrl);
          showToast(copy.linkCopied);
        } catch {
          showToast(shareUrl);
        }
      };
    }

    const exportBtn = $('[data-export-profile-card]');
    if (exportBtn) {
      exportBtn.onclick = () => {
        const canvas = drawShareCardCanvas(profile, catalogMaps, copy, locale);
        if (!canvas) return;
        const link = document.createElement('a');
        link.download = `observer-${profile.canonicalIdentifier || profile.observerUid}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        showToast(copy.cardExported);
      };
    }

    // Showcases
    const showcaseHost = $('[data-profile-showcases]');
    if (showcaseHost) {
      showcaseHost.replaceChildren();
      const showcases = Array.isArray(profile.showcases) ? profile.showcases : [];

      // Intuitive top-of-showcase quick dock during WYSIWYG editing (no more buried bottom-only add box)
      if (editHooks) {
        const dock = el('div', 'obs-showcase-dock');
        const dockLeft = el('div', 'obs-showcase-dock__left');
        dockLeft.append(
          el('span', 'obs-kicker', `SHOWCASE MANAGER · ${editHooks.showcaseCount} / 6`),
        );
        const pills = el('div', 'obs-showcase-dock__pills');
        showcases.forEach((mod, idx) => {
          const chip = el('button', 'obs-showcase-dock__pill');
          chip.type = 'button';
          chip.dataset.active = String(editHooks.selectedModuleIndex === idx);
          chip.dataset.hiddenMod = String(mod.enabled === false);
          chip.textContent = `${idx + 1}. ${mod.title || showcaseTitleMap.get(mod.moduleType) || mod.moduleType}`;
          chip.addEventListener('click', () => {
            editHooks.onEditModule(idx);
            const target = showcaseHost.querySelector(`[data-showcase-idx="${idx}"]`);
            target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
          pills.append(chip);
        });
        if (pills.children.length) dockLeft.append(pills);

        const addNowBtn = el('button', 'obs-studio-pill obs-studio-pill--primary obs-showcase-dock__add');
        addNowBtn.type = 'button';
        addNowBtn.disabled = editHooks.showcaseCount >= 6;
        addNowBtn.innerHTML = `${iconMarkup('plus', { width: 13, height: 13 })}<span>${
          editHooks.showcaseCount >= 6 ? '展柜槽位已满 (6/6)' : '添加新展柜'
        }</span>`;
        addNowBtn.addEventListener('click', () => editHooks.onOpenAdd?.());

        dock.append(dockLeft, addNowBtn);
        showcaseHost.append(dock);
      }

      let renderedCount = 0;
      showcases.forEach((mod, idx) => {
        const node = renderShowcaseModule(mod, profile, editHooks, idx, showcases.length);
        if (node) {
          showcaseHost.append(node);
          renderedCount++;
        }
      });
      if (
        !editHooks &&
        renderedCount === 0 &&
        profile.observerProfile &&
        (profile.observerProfile.oshiIds?.length ||
          profile.observerProfile.favoriteSongIds?.length ||
          profile.observerProfile.originStory)
      ) {
        const autoNode = renderShowcaseModule(
          {
            moduleType: 'passport',
            title: showcaseTitleMap.get('passport') || copy.oshiTitle,
            config: { showOshi: true, showSongs: true, showLives: true, showOriginStory: true },
          },
          profile,
        );
        if (autoNode) {
          showcaseHost.append(autoNode);
          renderedCount++;
        }
      }
      if (editHooks && editHooks.showcaseCount === 0) {
        const addCanvas = el('div', 'obs-add-slot-canvas');
        const headRow = el('div', 'obs-add-slot-canvas__head');
        headRow.append(
          el('strong', '', '+ 添加你的第一个主页展柜'),
          el('span', '', '支持 6 个自由排列展柜'),
        );
        const grid = el('div', 'obs-add-slot-grid');
        for (const meta of editHooks.showcaseMeta || []) {
          const btn = el('button', 'obs-add-slot-btn');
          btn.type = 'button';
          btn.append(el('strong', '', `+ ${meta.label}`), el('small', '', meta.desc || ''));
          btn.addEventListener('click', () => editHooks.onAddShowcase(meta));
          grid.append(btn);
        }
        addCanvas.append(headRow, grid);
        showcaseHost.append(addCanvas);
      } else if (!editHooks && renderedCount === 0 && (!profile.contributions || profile.contributions.total === 0)) {
        const emptySec = el('section', 'obs-editorial-section');
        emptySec.append(
          el('span', 'obs-kicker', copy.showcasesKicker),
          el('p', 'obs-side-note', copy.showcasesEmpty),
        );
        showcaseHost.append(emptySec);
      }
    }

    // Contributions & Heatmap
    const contribSection = $('[data-profile-contributions]');
    const contribs = profile.contributions;
    if (contribSection) {
      if (contribs && contribs.total > 0) {
        contribSection.hidden = false;
        const totalEl = $('[data-contrib-total]');
        if (totalEl) {
          totalEl.textContent = (copy.contributionsTotal || '{n}').replace('{n}', String(contribs.total));
        }
        renderHeatmap(contribs.heatmap || {});

        const filtersWrap = $('[data-contrib-filters]');
        const listWrap = $('[data-contrib-list]');
        const recent = Array.isArray(contribs.recent) ? contribs.recent : [];
        let activeCat = 'all';

        const renderContribList = () => {
          if (!listWrap) return;
          listWrap.replaceChildren();
          const filtered = activeCat === 'all' ? recent : recent.filter((ev) => ev.category === activeCat);
          for (const ev of filtered.slice(0, 20)) {
            const li = el('li');
            const a = el('a');
            a.href = safeLocalePath(ev.targetPath, locale);
            const arrow = el('span', 'obs-contrib-arrow');
            arrow.innerHTML = iconMarkup('arrow-up-right', { width: 13, height: 13 });
            a.append(
              el('span', 'obs-contrib-cat', copy.catLabels?.[ev.category] || ev.category),
              el('span', '', ev.title),
              el('span', 'obs-contrib-date', formatDate(ev.occurredAt, locale)),
              arrow,
            );
            li.append(a);
            listWrap.append(li);
          }
        };

        if (filtersWrap) {
          filtersWrap.replaceChildren();
          const categories = [
            'all',
            ...Object.keys(contribs.breakdown || {}).filter(
              (k) => k !== 'galleryImages' && contribs.breakdown[k] > 0,
            ),
          ];
          for (const cat of categories) {
            const label =
              cat === 'all'
                ? `${copy.filterAll} · ${contribs.total}`
                : `${copy.catLabels?.[cat] || cat} · ${contribs.breakdown[cat]}`;
            const btn = el('button', '', label);
            btn.type = 'button';
            btn.setAttribute('aria-pressed', String(cat === activeCat));
            btn.addEventListener('click', () => {
              activeCat = cat;
              filtersWrap
                .querySelectorAll('button')
                .forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
              renderContribList();
            });
            filtersWrap.append(btn);
          }
        }
        renderContribList();
      } else {
        contribSection.hidden = true;
      }
    }

    // Sidebar Dossier
    const dossierPanel = $('[data-profile-dossier]');
    const dossierBody = $('[data-dossier-body]');
    if (dossierPanel && dossierBody) {
      dossierBody.replaceChildren();
      const obs = profile.observerProfile;
      if (obs) {
        if (obs.primaryOshiId) {
          const info = catalogMaps.artists.get(obs.primaryOshiId);
          dossierBody.append(el('dt', '', copy.primaryOshiTag), el('dd', '', info?.name || obs.primaryOshiId));
        }
        if (obs.interestTags?.length) {
          dossierBody.append(el('dt', '', copy.interestsTitle));
          const dd = el('dd');
          const tags = el('div', 'obs-tags-wrap');
          for (const tagId of obs.interestTags) {
            tags.append(el('span', 'obs-tag', interestLabelMap.get(tagId) || tagId));
          }
          dd.append(tags);
          dossierBody.append(dd);
        }
        if (obs.regionCode) {
          dossierBody.append(el('dt', '', copy.regionTitle), el('dd', '', obs.regionCode));
        }
      }
      dossierPanel.hidden = dossierBody.children.length === 0;
    }

    // Sidebar Public Lists (only lists not already pinned in a 'lists' showcase)
    const sideListsPanel = $('[data-profile-side-lists]');
    const sideListsBody = $('[data-side-lists-body]');
    if (sideListsPanel && sideListsBody) {
      sideListsBody.replaceChildren();
      const showcasedListIds = new Set();
      for (const mod of profile.showcases || []) {
        if (mod.moduleType === 'lists' && Array.isArray(mod.config?.listIds)) {
          mod.config.listIds.forEach((id) => showcasedListIds.add(id));
        }
      }
      const extraLists = (profile.publicLists || []).filter((l) => !showcasedListIds.has(l.id));
      for (const list of extraLists) {
        sideListsBody.append(renderPublicListCard(list));
      }
      sideListsPanel.hidden = extraLists.length === 0;
    }

    const siteBrand = locale === 'en' ? 'Kamitsubaki Observatory Wiki' : locale === 'ja' ? '神椿観測所 Wiki' : locale === 'zh-tw' || locale === 'zh-hk' ? '神椿觀測站 Wiki' : '神椿观测站 Wiki';
    document.title = `${profile.displayName} (${copy.observerIdLabel} ${profile.observerUid}) · ${siteBrand}`;
    setState('ready');

    if (editHooks) {
      profileSocial.setEditing(true);
    } else {
      const socialId = profile.canonicalIdentifier || profile.observerUid;
      if (socialId) {
        void profileSocial.refresh(socialId, {
          profilePublic: profile.profilePublic !== false,
          isEditing: false,
        });
      }
    }

    if (
      !editHooks &&
      isOwner &&
      !liveStudioHandle &&
      !autoEditTriggered &&
      new URLSearchParams(window.location.search).get('edit') === '1'
    ) {
      autoEditTriggered = true;
      void enterLiveStudio();
    }
  };

  const load = async () => {
    const identifier = resolveIdentifierFromLocation();
    if (!identifier) {
      setState('directory');
      return;
    }

    setState('loading');
    const catalogPromise = loadCatalog();

    const ssrScript = root.querySelector('[data-ssr-profile-payload]');
    if (ssrScript && ssrScript.textContent?.trim()) {
      try {
        const ssrData = JSON.parse(ssrScript.textContent);
        ssrScript.textContent = '';
        await catalogPromise;
        if (ssrData?.private) {
          const authRes = await fetch(
            `${apiBase.replace(/\/$/, '')}/api/public/v1/profiles/${encodeURIComponent(identifier)}?locale=${encodeURIComponent(locale)}`,
            { credentials: 'include', headers: { Accept: 'application/json' } },
          );
          if (authRes.ok) {
            const authJson = await authRes.json();
            if (authJson?.data?.profile) {
              renderProfile(authJson.data);
              return;
            }
          }
          setState('private');
          return;
        }
        if (ssrData?.profile) {
          renderProfile(ssrData);
          fetch(
            `${apiBase.replace(/\/$/, '')}/api/public/v1/profiles/${encodeURIComponent(identifier)}?locale=${encodeURIComponent(locale)}`,
            { credentials: 'include', headers: { Accept: 'application/json' } },
          )
            .then((r) => (r.ok ? r.json() : null))
            .then((fresh) => {
              if (fresh?.data?.isOwner) renderProfile(fresh.data);
            })
            .catch(() => {});
          return;
        }
      } catch {
        /* fall back */
      }
    }

    try {
      const wantEdit = new URLSearchParams(window.location.search).get('edit') === '1';
      const [res] = await Promise.all([
        fetch(
          `${apiBase.replace(/\/$/, '')}/api/public/v1/profiles/${encodeURIComponent(identifier)}?locale=${encodeURIComponent(locale)}`,
          {
            credentials: 'include',
            cache: wantEdit ? 'no-store' : 'default',
            headers: { Accept: 'application/json' },
          },
        ),
        catalogPromise,
      ]);
      if (res.status === 404) {
        setState('not-found');
        return;
      }
      if (!res.ok) throw new Error('Profile fetch failed');
      const json = await res.json();
      const data = json?.data;
      if (data?.redirect && data.canonicalIdentifier) {
        const nextUrl = buildProfileNavUrl(data.canonicalIdentifier);
        window.history.replaceState(null, '', nextUrl);
        root.dataset.profileIdentifier = data.canonicalIdentifier;
        await load();
        return;
      }
      if (data?.private) {
        setState('private');
        return;
      }
      if (!data?.profile) {
        setState('not-found');
        return;
      }
      renderProfile(data);
    } catch {
      setState('error');
    }
  };

  $('[data-profile-retry]')?.addEventListener('click', () => void load());
  void load();
}
