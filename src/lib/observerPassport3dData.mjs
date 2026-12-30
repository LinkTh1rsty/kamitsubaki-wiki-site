// Pure customizable 3D Observer Passport data model, presets, storage schema & MRZ builder.
// Evergreen customizable passport (yearly Wrapped stats intentionally deferred to next year).
// Seamlessly interoperates with classic /labs/passport/ (kamitsubaki-observer-passport-v1)
// and authenticated cloud profiles (user_observer_profiles.passport_sync_json).

const HEX_COLOR_RE = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

export const PASSPORT_3D_DESIGN_KEY = 'kamitsubaki-observer-passport-3d-v1';

export const COVER_COLOR_KEYS = Object.freeze([
  'navy',
  'obsidian',
  'crimson',
  'forest',
  'plum',
  'oshi',
  'velvet',
  'aurora',
]);

export const ACCOUNT_ONLY_COVER_COLORS = Object.freeze([
  'velvet',
  'aurora',
]);

export const FOIL_STYLE_KEYS = Object.freeze([
  'silver',
  'gold',
  'rose',
  'oshi',
  'holo',
]);

export const ACCOUNT_ONLY_FOIL_STYLES = Object.freeze([
  'holo',
]);

export const DESK_THEME_KEYS = Object.freeze([
  'mat',
  'obsidian',
  'wood',
]);

export const PORTRAIT_STYLE_KEYS = Object.freeze([
  'halftone',
  'color',
  'mono',
]);

export const COVER_EMBLEM_KEYS = Object.freeze([
  'seal',
  'star',
  'prism',
  'minimal',
]);

export const CORNER_HARDWARE_KEYS = Object.freeze([
  'none',
  'brass',
  'silver',
  'dark',
]);

export const ELASTIC_BAND_KEYS = Object.freeze([
  'none',
  'black',
  'crimson',
  'cream',
  'oshi',
]);

export const BOOKMARK_RIBBON_KEYS = Object.freeze([
  'none',
  'crimson',
  'gold',
  'navy',
  'oshi',
]);

export const PAPER_STYLE_KEYS = Object.freeze([
  'cream',
  'grid',
  'dot',
  'vintage',
]);

export const POLAROID_FRAME_KEYS = Object.freeze([
  'classic',
  'black',
  'washi',
  'holo',
]);

export const WASHI_STYLE_KEYS = Object.freeze([
  'grid',
  'stars',
  'stripe',
  'oshi',
]);

export const STAMP_INK_KEYS = Object.freeze([
  'vivid',
  'vermilion',
  'indigo',
  'oshi',
]);

export const COLLAGE_STYLE_KEYS = Object.freeze([
  'editorial',
  'y2k',
  'botanical',
  'noir',
]);

export const COLLAGE_THEMES = Object.freeze({
  editorial: {
    oshiBg: '#1c1821',
    oshiSlash: '#f19c90',
    tracksBg: '#151824',
    releasesBg: '#f2c75c',
    releasesBand: '#171920',
    livesBg: '#14161f',
    livesSlash: '#d93854',
    stampsBg: '#f4efe2',
    stampsInk: '#b92b42',
    manifestoBg: '#ece4d2',
    paperLight: '#f6f1e6',
    paperAlt: '#f5f0e5',
    darkPaper: false,
  },
  y2k: {
    oshiBg: '#0b1024',
    oshiSlash: '#38bdf8',
    tracksBg: '#090f26',
    releasesBg: '#d7e8ff',
    releasesBand: '#0f172a',
    livesBg: '#0c1026',
    livesSlash: '#6366f1',
    stampsBg: '#eef3fc',
    stampsInk: '#2563eb',
    manifestoBg: '#e2ebf8',
    paperLight: '#f2f6ff',
    paperAlt: '#ebf1fd',
    darkPaper: false,
  },
  botanical: {
    oshiBg: '#1c2a24',
    oshiSlash: '#d98a7c',
    tracksBg: '#182621',
    releasesBg: '#e8d8b9',
    releasesBand: '#1e332a',
    livesBg: '#1d2722',
    livesSlash: '#c2414e',
    stampsBg: '#f5efe1',
    stampsInk: '#9f2a3b',
    manifestoBg: '#ece3cf',
    paperLight: '#f7f2e7',
    paperAlt: '#f3ebd8',
    darkPaper: false,
  },
  noir: {
    oshiBg: '#0e0f14',
    oshiSlash: '#e11d48',
    tracksBg: '#0b0c12',
    releasesBg: '#1b1d28',
    releasesBand: '#e11d48',
    livesBg: '#0a0b10',
    livesSlash: '#f43f5e',
    stampsBg: '#161822',
    stampsInk: '#f472b6',
    manifestoBg: '#151720',
    paperLight: '#1c1f2b',
    paperAlt: '#191c26',
    darkPaper: true,
  },
});

export const CYBER_EVENT_STAMPS = Object.freeze([
  {
    id: 'tsubaki-only-2026',
    codes: ['TSUBAKIO', 'TSUBAKIO2026', '椿O', 'TSUBAKI-ONLY'],
    title: '椿O · 观测者集结',
    sub: 'TSUBAKI ONLY',
    location: 'OFFLINE / CYBER STAMP',
    shape: 'octagon',
    color: '#d93854',
    edition: 'LIMITED',
  },
  {
    id: 'kamitsubaki-founding',
    codes: ['KAMITSUBAKI', '191018', 'OBSERVATORY'],
    title: '神椿观测站',
    sub: 'FOUNDING SEAL',
    location: 'KAMITSUBAKI.WIKI',
    shape: 'circle',
    color: '#3649e0',
    edition: 'OFFICIAL',
  },
  {
    id: 'fukakai-resonance',
    codes: ['FUKAKAI', '不可解', 'KAF'],
    title: '不可解 · 共鸣纪念',
    sub: 'FUKAKAI RESONANCE',
    location: 'SHIBUYA / ARCHIVE',
    shape: 'wave',
    color: '#e85d75',
    edition: 'ARCHIVE',
  },
  {
    id: 'vwp-phenomenon',
    codes: ['VWP', 'PHENOMENON', '现象'],
    title: 'V.W.P 魔女集会',
    sub: 'FIVE WITCHES',
    location: 'PHENOMENON',
    shape: 'diamond',
    color: '#7c3aed',
    edition: 'SPECIAL',
  },
  {
    id: 'city-builder',
    codes: ['CITY', 'SHINSEKAI', '神椿市'],
    title: '神椿市建设中',
    sub: 'CITIZEN VISA',
    location: 'KAMITSUBAKI CITY',
    shape: 'rect',
    color: '#0284c7',
    edition: 'CITIZEN',
  },
  {
    id: 'isotope-synth',
    codes: ['ISOTOPE', 'KAFU', '同位体'],
    title: '音乐的同位体',
    sub: 'VOICE CALIBRATED',
    location: 'SYNTH STUDIO',
    shape: 'hex',
    color: '#0d9488',
    edition: 'AUDIO',
  },
  {
    id: 'wiki-contributor',
    codes: ['WIKI', 'CONTRIB', '共建'],
    title: '百科共建者印',
    sub: 'WIKI ARCHITECT',
    location: 'OPEN ARCHIVE',
    shape: 'circle',
    color: '#b45309',
    edition: 'HONOR',
  },
  {
    id: 'shibuya-pilgrim',
    codes: ['SHIBUYA', 'PILGRIM', '圣地巡礼'],
    title: '涩谷圣地巡礼',
    sub: 'PILGRIMAGE LOG',
    location: 'TOKYO · SHIBUYA',
    shape: 'wave',
    color: '#db2777',
    edition: 'TRAVEL',
  },
]);

export function lookupCyberEventStampByCode(rawCode) {
  const norm = String(rawCode || '').trim().toUpperCase().replace(/[\s_]+/g, '');
  if (!norm) return null;
  for (const def of CYBER_EVENT_STAMPS) {
    if (def.id.toUpperCase() === norm) return def;
    if (def.codes.some((c) => c.toUpperCase().replace(/[\s_-]+/g, '') === norm.replace(/-/g, ''))) {
      return def;
    }
  }
  return null;
}

export const STICKER_SURFACES = Object.freeze([
  'cover',
  'identity:L',
  'identity:R',
  'oshi:L',
  'oshi:R',
  'tracks:L',
  'tracks:R',
  'releases:L',
  'releases:R',
  'lives:L',
  'lives:R',
  'stamps:L',
  'stamps:R',
  'manifesto:L',
  'manifesto:R',
  'back',
]);

export const STICKER_FRAME_KEYS = Object.freeze([
  'diecut',
  'badge',
  'polaroid',
  'stamp',
  'vinyl',
  'tape',
]);

export const GUEST_MAX_TOTAL_STICKERS = 16;
export const GUEST_MAX_PER_SURFACE = 8;
export const ACCOUNT_MAX_TOTAL_STICKERS = 100;
export const ACCOUNT_MAX_PER_SURFACE = 24;
export const MAX_PLACED_STICKERS = ACCOUNT_MAX_TOTAL_STICKERS;
export const MAX_STICKERS_PER_SURFACE = ACCOUNT_MAX_PER_SURFACE;

export function getStickerQuota(isSignedIn = false, { guestMaxTotal } = {}) {
  if (isSignedIn) {
    return { maxTotal: ACCOUNT_MAX_TOTAL_STICKERS, maxPerSurface: ACCOUNT_MAX_PER_SURFACE };
  }
  const safeGuestTotal =
    typeof guestMaxTotal === 'number' && Number.isInteger(guestMaxTotal)
      ? Math.max(0, Math.min(ACCOUNT_MAX_TOTAL_STICKERS, guestMaxTotal))
      : GUEST_MAX_TOTAL_STICKERS;
  return {
    maxTotal: safeGuestTotal,
    maxPerSurface: Math.min(GUEST_MAX_PER_SURFACE, safeGuestTotal),
  };
}

export function canPlaceStickerOnSurface(
  placedStickers,
  surface,
  isSignedIn = false,
  { ignoreId = null, guestMaxTotal } = {},
) {
  const list = Array.isArray(placedStickers) ? placedStickers : [];
  const { maxTotal, maxPerSurface } = getStickerQuota(isSignedIn, { guestMaxTotal });
  const filtered = ignoreId ? list.filter((s) => s.id !== ignoreId) : list;
  const totalCount = filtered.length;
  const surfaceCount = filtered.filter((s) => s.surface === surface).length;
  if (!ignoreId && totalCount >= maxTotal) {
    return { ok: false, reason: 'total', totalCount, surfaceCount, maxTotal, maxPerSurface };
  }
  if (surfaceCount >= maxPerSurface) {
    return { ok: false, reason: 'surface', totalCount, surfaceCount, maxTotal, maxPerSurface };
  }
  return { ok: true, reason: null, totalCount, surfaceCount, maxTotal, maxPerSurface };
}

export const COVER_STICKER_KEYS = Object.freeze([
  'kamitsubaki-oct',
  'vwp-witches',
  'kaf-bloom',
  'hello-tag',
  'city-ticket',
  'cassette',
  'star-chart',
  'live-pass',
  'vinyl-disc',
  'washi-tape',
  'wax-mini',
  'cat-signal',
  'isotope-wave',
  'observatory-eye',
  'witch-crest',
  'pick-guitar',
  'ticket-stub',
  'earphone-tag',
  'equalizer',
  'airmail-seal',
  'barcode-id',
  'fragile-tag',
  'moon-phase',
  'sparkle-cluster',
  'gold-oct-seal',
  'rim-butterfly',
  'haru-flame',
  'joucho-feather',
  'koko-cross',
  'kaf-ribbon',
  'station-sign',
  'minidisc-silver',
  'cd-prism',
  'penlight-duo',
  'film-strip',
  'oshi-heart',
  'midnight-coffee',
  'brass-clip',
  'obs-verified',
  'lace-bow',
]);

export const DEFAULT_STICKER_SLOTS = Object.freeze({
  'kamitsubaki-oct': { x: 0.80, y: 0.28, scale: 1.0, rot: 9 },
  'kaf-bloom': { x: 0.21, y: 0.29, scale: 1.0, rot: -10 },
  'vwp-witches': { x: 0.22, y: 0.79, scale: 1.0, rot: -8 },
  'hello-tag': { x: 0.75, y: 0.77, scale: 1.0, rot: -7 },
  'city-ticket': { x: 0.20, y: 0.62, scale: 1.0, rot: 8 },
  cassette: { x: 0.81, y: 0.43, scale: 1.0, rot: -7 },
  'star-chart': { x: 0.19, y: 0.45, scale: 1.0, rot: 6 },
  'live-pass': { x: 0.38, y: 0.84, scale: 1.0, rot: 4 },
  'vinyl-disc': { x: 0.80, y: 0.61, scale: 1.0, rot: 10 },
  'washi-tape': { x: 0.24, y: 0.18, scale: 1.0, rot: -14 },
  'wax-mini': { x: 0.64, y: 0.84, scale: 1.0, rot: -5 },
  'cat-signal': { x: 0.77, y: 0.18, scale: 1.0, rot: 6 },
  'isotope-wave': { x: 0.22, y: 0.72, scale: 0.95, rot: -5 },
  'observatory-eye': { x: 0.82, y: 0.74, scale: 0.95, rot: 8 },
  'witch-crest': { x: 0.20, y: 0.37, scale: 0.95, rot: -12 },
  'pick-guitar': { x: 0.76, y: 0.35, scale: 0.95, rot: 14 },
  'ticket-stub': { x: 0.26, y: 0.86, scale: 0.95, rot: -4 },
  'earphone-tag': { x: 0.78, y: 0.52, scale: 0.95, rot: -9 },
  equalizer: { x: 0.22, y: 0.53, scale: 0.95, rot: 5 },
  'airmail-seal': { x: 0.74, y: 0.23, scale: 0.95, rot: -11 },
  'barcode-id': { x: 0.24, y: 0.90, scale: 0.95, rot: 0 },
  'fragile-tag': { x: 0.74, y: 0.86, scale: 0.95, rot: 5 },
  'moon-phase': { x: 0.52, y: 0.26, scale: 1.0, rot: 0 },
  'sparkle-cluster': { x: 0.72, y: 0.38, scale: 1.0, rot: -8 },
  'gold-oct-seal': { x: 0.78, y: 0.29, scale: 1.0, rot: 7 },
  'rim-butterfly': { x: 0.24, y: 0.34, scale: 0.98, rot: -12 },
  'haru-flame': { x: 0.76, y: 0.66, scale: 0.96, rot: 8 },
  'joucho-feather': { x: 0.26, y: 0.64, scale: 0.98, rot: -16 },
  'koko-cross': { x: 0.74, y: 0.44, scale: 0.95, rot: 11 },
  'kaf-ribbon': { x: 0.25, y: 0.25, scale: 0.96, rot: -8 },
  'station-sign': { x: 0.52, y: 0.84, scale: 0.95, rot: -2 },
  'minidisc-silver': { x: 0.76, y: 0.54, scale: 0.95, rot: 10 },
  'cd-prism': { x: 0.22, y: 0.52, scale: 0.96, rot: -9 },
  'penlight-duo': { x: 0.75, y: 0.76, scale: 0.96, rot: 12 },
  'film-strip': { x: 0.50, y: 0.78, scale: 0.95, rot: -4 },
  'oshi-heart': { x: 0.32, y: 0.34, scale: 0.95, rot: -10 },
  'midnight-coffee': { x: 0.24, y: 0.74, scale: 0.95, rot: 6 },
  'brass-clip': { x: 0.82, y: 0.16, scale: 0.95, rot: 14 },
  'obs-verified': { x: 0.72, y: 0.82, scale: 0.95, rot: -9 },
  'lace-bow': { x: 0.24, y: 0.42, scale: 0.96, rot: -7 },
});

const SAFE_RASTER_EXT_RE = /\.(?:png|jpe?g|webp|gif|avif)$/i;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f]/u;
const SAFE_GALLERY_IMAGE_RE = /^https:\/\/images\.kamitsubaki\.wiki\/gallery\/[^\s\\?#]+$/i;

/**
 * Strictly validates that an image URL comes from audited official site assets (/images/*)
 * or audited site gallery storage (https://images.kamitsubaki.wiki/gallery/*).
 * Rejects all data: URLs, external domains, SVGs, placeholders, and path traversal.
 */
export function isSafeOfficialImageUrl(src) {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (trimmed.length < 10 || trimmed.length > 512) return false;
  if (CONTROL_CHAR_RE.test(trimmed) || /[\\?#]/.test(trimmed) || /placehold\.co/i.test(trimmed)) return false;
  const isLocal = trimmed.startsWith('/images/') && !trimmed.startsWith('//');
  const isAuditedGallery = SAFE_GALLERY_IMAGE_RE.test(trimmed);
  if (!isLocal && !isAuditedGallery) return false;
  try {
    const decoded = decodeURIComponent(trimmed);
    if (CONTROL_CHAR_RE.test(decoded) || /[\\?#]/.test(decoded)) return false;
    const pathname = isLocal ? decoded : new URL(decoded).pathname;
    if (pathname.split('/').some((seg) => seg === '.' || seg === '..')) return false;
    return SAFE_RASTER_EXT_RE.test(pathname);
  } catch {
    return false;
  }
}

export function isSafeStickerImageSrc(src) {
  return isSafeOfficialImageUrl(src);
}

export function createPlacedArtSticker(key, surface = 'cover', overrides = {}) {
  const slot = DEFAULT_STICKER_SLOTS[key] || { x: 0.5, y: 0.5, scale: 1.0, rot: 0 };
  return {
    id: overrides.id || `art_${key}_${Math.random().toString(36).slice(2, 7)}`,
    surface: STICKER_SURFACES.includes(surface) ? surface : 'cover',
    kind: 'art',
    key,
    src: '',
    label: '',
    frame: 'diecut',
    x: typeof overrides.x === 'number' ? overrides.x : slot.x,
    y: typeof overrides.y === 'number' ? overrides.y : slot.y,
    scale: typeof overrides.scale === 'number' ? overrides.scale : slot.scale,
    rot: typeof overrides.rot === 'number' ? overrides.rot : slot.rot,
    flipX: Boolean(overrides.flipX),
  };
}

export function createPlacedImageSticker({ src, label = '', frame = 'badge', surface = 'cover', x = 0.5, y = 0.5, scale = 1.0, rot = -6, id } = {}) {
  if (!isSafeStickerImageSrc(src)) return null;
  return {
    id: id || `img_${Math.random().toString(36).slice(2, 9)}`,
    surface: STICKER_SURFACES.includes(surface) ? surface : 'cover',
    kind: 'image',
    key: '',
    src,
    label: cleanStr(label, 28),
    frame: STICKER_FRAME_KEYS.includes(frame) ? frame : 'badge',
    x: Math.max(0.06, Math.min(0.94, Number(x) || 0.5)),
    y: Math.max(0.06, Math.min(0.94, Number(y) || 0.5)),
    scale: Math.max(0.45, Math.min(1.85, Number(scale) || 1.0)),
    rot: Math.max(-180, Math.min(180, Math.round(Number(rot) || 0))),
    flipX: false,
  };
}

export function normalizePlacedStickers(rawList, legacyCoverStickers = null) {
  if (!Array.isArray(rawList)) {
    if (Array.isArray(legacyCoverStickers)) {
      return [...new Set(legacyCoverStickers.filter((k) => COVER_STICKER_KEYS.includes(k)))]
        .slice(0, MAX_PLACED_STICKERS)
        .map((k, idx) => createPlacedArtSticker(k, 'cover', { id: `stk_${idx}_${k}` }));
    }
    return null;
  }
  const out = [];
  const seenIds = new Set();
  const perSurfaceCount = new Map();
  const legacySurfaceMap = {
    'archive:L': 'releases:L',
    'archive:R': 'lives:R',
  };
  for (let i = 0; i < rawList.length && out.length < MAX_PLACED_STICKERS; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const mappedSurface = legacySurfaceMap[item.surface] || item.surface;
    const surface = STICKER_SURFACES.includes(mappedSurface) ? mappedSurface : 'cover';
    const curSurfCount = perSurfaceCount.get(surface) || 0;
    if (curSurfCount >= MAX_STICKERS_PER_SURFACE) continue;
    const kind = item.kind === 'image' ? 'image' : 'art';
    const x = Math.max(0.06, Math.min(0.94, Number.isFinite(Number(item.x)) ? Number(item.x) : 0.5));
    const y = Math.max(0.06, Math.min(0.94, Number.isFinite(Number(item.y)) ? Number(item.y) : 0.5));
    const scale = Math.max(0.45, Math.min(1.85, Number.isFinite(Number(item.scale)) ? Number(item.scale) : 1.0));
    const rot = Math.max(-180, Math.min(180, Math.round(Number.isFinite(Number(item.rot)) ? Number(item.rot) : 0)));
    const flipX = item.flipX === true;

    let id = typeof item.id === 'string' && /^[A-Za-z0-9_-]{2,40}$/.test(item.id) ? item.id : `stk_${i}_${out.length}`;
    if (seenIds.has(id)) id = `${id}_${i}`;
    seenIds.add(id);

    if (kind === 'image') {
      if (!isSafeStickerImageSrc(item.src)) continue;
      const frame = STICKER_FRAME_KEYS.includes(item.frame) ? item.frame : 'badge';
      perSurfaceCount.set(surface, curSurfCount + 1);
      out.push({
        id,
        surface,
        kind: 'image',
        key: '',
        src: item.src,
        label: cleanStr(item.label, 28),
        frame,
        x: Math.round(x * 1000) / 1000,
        y: Math.round(y * 1000) / 1000,
        scale: Math.round(scale * 100) / 100,
        rot,
        flipX,
      });
    } else {
      if (!COVER_STICKER_KEYS.includes(item.key)) continue;
      perSurfaceCount.set(surface, curSurfCount + 1);
      out.push({
        id,
        surface,
        kind: 'art',
        key: item.key,
        src: '',
        label: '',
        frame: 'diecut',
        x: Math.round(x * 1000) / 1000,
        y: Math.round(y * 1000) / 1000,
        scale: Math.round(scale * 100) / 100,
        rot,
        flipX,
      });
    }
  }
  return out;
}

export const DESIGN_PRESETS = Object.freeze({
  classic: {
    coverColor: 'navy',
    foilStyle: 'silver',
    deskTheme: 'mat',
    coverEmblem: 'seal',
    cornerHardware: 'silver',
    elasticBand: 'none',
    bookmarkRibbon: 'crimson',
    paperStyle: 'cream',
    polaroidFrame: 'classic',
    washiStyle: 'stripe',
    stampInk: 'vivid',
    showPeekingStickers: true,
    placedStickers: [
      { id: 'pre_c1', surface: 'cover', kind: 'art', key: 'kamitsubaki-oct', x: 0.80, y: 0.28, scale: 1.0, rot: 9 },
      { id: 'pre_c2', surface: 'cover', kind: 'art', key: 'washi-tape', x: 0.24, y: 0.18, scale: 1.0, rot: -14 },
      { id: 'pre_c3', surface: 'cover', kind: 'art', key: 'sparkle-cluster', x: 0.72, y: 0.37, scale: 0.9, rot: -6 },
    ],
  },
  journal: {
    coverColor: 'crimson',
    foilStyle: 'gold',
    deskTheme: 'wood',
    coverEmblem: 'seal',
    cornerHardware: 'brass',
    elasticBand: 'black',
    bookmarkRibbon: 'gold',
    paperStyle: 'grid',
    polaroidFrame: 'washi',
    washiStyle: 'grid',
    stampInk: 'vermilion',
    showPeekingStickers: true,
    placedStickers: [
      { id: 'pre_j1', surface: 'cover', kind: 'art', key: 'washi-tape', x: 0.24, y: 0.18, scale: 1.0, rot: -14 },
      { id: 'pre_j2', surface: 'cover', kind: 'art', key: 'kaf-bloom', x: 0.20, y: 0.30, scale: 1.02, rot: -11 },
      { id: 'pre_j3', surface: 'cover', kind: 'art', key: 'city-ticket', x: 0.21, y: 0.64, scale: 0.96, rot: 8 },
      { id: 'pre_j4', surface: 'cover', kind: 'art', key: 'cassette', x: 0.74, y: 0.43, scale: 0.92, rot: -7 },
      { id: 'pre_j5', surface: 'cover', kind: 'art', key: 'wax-mini', x: 0.64, y: 0.84, scale: 1.0, rot: -5 },
      { id: 'pre_j6', surface: 'cover', kind: 'art', key: 'airmail-seal', x: 0.73, y: 0.26, scale: 0.92, rot: 9 },
      { id: 'pre_j7', surface: 'identity:L', kind: 'art', key: 'sparkle-cluster', x: 0.82, y: 0.68, scale: 0.9, rot: 12 },
    ],
  },
  starlight: {
    coverColor: 'obsidian',
    foilStyle: 'rose',
    deskTheme: 'obsidian',
    coverEmblem: 'star',
    cornerHardware: 'dark',
    elasticBand: 'cream',
    bookmarkRibbon: 'navy',
    paperStyle: 'dot',
    polaroidFrame: 'black',
    washiStyle: 'stars',
    stampInk: 'indigo',
    showPeekingStickers: true,
    placedStickers: [
      { id: 'pre_s1', surface: 'cover', kind: 'art', key: 'star-chart', x: 0.20, y: 0.44, scale: 1.0, rot: 6 },
      { id: 'pre_s2', surface: 'cover', kind: 'art', key: 'moon-phase', x: 0.53, y: 0.26, scale: 1.0, rot: 0 },
      { id: 'pre_s3', surface: 'cover', kind: 'art', key: 'vinyl-disc', x: 0.74, y: 0.62, scale: 0.96, rot: 11 },
      { id: 'pre_s4', surface: 'cover', kind: 'art', key: 'cat-signal', x: 0.72, y: 0.20, scale: 0.92, rot: 6 },
      { id: 'pre_s5', surface: 'cover', kind: 'art', key: 'live-pass', x: 0.34, y: 0.83, scale: 0.95, rot: -5 },
      { id: 'pre_s6', surface: 'cover', kind: 'art', key: 'observatory-eye', x: 0.22, y: 0.72, scale: 0.88, rot: -10 },
    ],
  },
  oshiBox: {
    coverColor: 'oshi',
    foilStyle: 'oshi',
    deskTheme: 'mat',
    coverEmblem: 'prism',
    cornerHardware: 'brass',
    elasticBand: 'oshi',
    bookmarkRibbon: 'oshi',
    paperStyle: 'vintage',
    polaroidFrame: 'holo',
    washiStyle: 'oshi',
    stampInk: 'oshi',
    showPeekingStickers: true,
    placedStickers: [
      { id: 'pre_o1', surface: 'cover', kind: 'image', src: '/images/artists/kaf.jpg', label: '花譜', frame: 'badge', x: 0.21, y: 0.32, scale: 1.05, rot: -9 },
      { id: 'pre_o2', surface: 'cover', kind: 'image', src: '/images/artists/rim.png', label: '理芽', frame: 'badge', x: 0.75, y: 0.32, scale: 0.95, rot: 10 },
      { id: 'pre_o3', surface: 'cover', kind: 'art', key: 'vwp-witches', x: 0.24, y: 0.79, scale: 1.0, rot: -8 },
      { id: 'pre_o4', surface: 'cover', kind: 'art', key: 'hello-tag', x: 0.72, y: 0.77, scale: 0.94, rot: -6 },
      { id: 'pre_o5', surface: 'cover', kind: 'art', key: 'pick-guitar', x: 0.21, y: 0.56, scale: 0.95, rot: 14 },
      { id: 'pre_o6', surface: 'cover', kind: 'art', key: 'sparkle-cluster', x: 0.76, y: 0.56, scale: 1.0, rot: -10 },
    ],
  },
});

export function resolveRibbonHex(ribbonKey, accentHex) {
  switch (ribbonKey) {
    case 'crimson':
      return '#b93146';
    case 'gold':
      return '#c89b3c';
    case 'navy':
      return '#243a74';
    case 'oshi':
      return normalizeAccentHex(accentHex, '#e85d75');
    default:
      return null;
  }
}

export function resolveBandHex(bandKey, accentHex) {
  switch (bandKey) {
    case 'black':
      return '#17191f';
    case 'crimson':
      return '#9f263a';
    case 'cream':
      return '#e7dfd0';
    case 'oshi':
      return normalizeAccentHex(accentHex, '#e85d75');
    default:
      return null;
  }
}

export const STAMP_KEYS = Object.freeze([
  'kaf',
  'rim',
  'harusaruhi',
  'isekaijoucho',
  'koko',
  'vwp',
  'isotope',
  'city',
  'live',
  'collector',
  'lore',
  'creator',
]);

export const COVER_PALETTES = Object.freeze({
  navy: { top: '#2b3c72', mid: '#21305e', bot: '#182348', stitch: 'rgba(164, 186, 232, 0.34)', bezel: '#1d2d59', bezelStroke: '#314582', spine: 0x1d2d59 },
  obsidian: { top: '#232836', mid: '#181c26', bot: '#10131b', stitch: 'rgba(198, 208, 228, 0.25)', bezel: '#151923', bezelStroke: '#2a3245', spine: 0x151923 },
  crimson: { top: '#6d2334', mid: '#561a28', bot: '#3c111b', stitch: 'rgba(244, 186, 198, 0.32)', bezel: '#4a1622', bezelStroke: '#7d2d40', spine: 0x4a1622 },
  forest: { top: '#1f473a', mid: '#17382d', bot: '#102820', stitch: 'rgba(176, 226, 204, 0.30)', bezel: '#153329', bezelStroke: '#2a5a4a', spine: 0x153329 },
  plum: { top: '#3c2a59', mid: '#2e1f47', bot: '#201533', stitch: 'rgba(206, 188, 238, 0.32)', bezel: '#291c3f', bezelStroke: '#4c3670', spine: 0x291c3f },
  velvet: { top: '#531328', mid: '#3b0b1c', bot: '#240511', stitch: 'rgba(247, 211, 148, 0.38)', bezel: '#310917', bezelStroke: '#76213c', spine: 0x310917 },
  aurora: { top: '#182b47', mid: '#101c31', bot: '#090e1c', stitch: 'rgba(147, 213, 255, 0.38)', bezel: '#0f1a2d', bezelStroke: '#2e5186', spine: 0x0f1a2d },
});

export const FOIL_PALETTES = Object.freeze({
  silver: { light: '#f1f5fd', mid: '#c6d1e5', dark: '#9aaac7', dot: ['#eef3fc', '#bcc8de', '#8e9db9', '#dce5f5'] },
  gold: { light: '#fff3c4', mid: '#e2bd64', dark: '#b3892d', dot: ['#fff5cc', '#e5c168', '#b58a2e', '#f6db8f'] },
  rose: { light: '#ffe8e2', mid: '#e6b1a5', dark: '#b87c70', dot: ['#ffede8', '#e8b5aa', '#bc7f73', '#f7cfc5'] },
  holo: { light: '#f0f9ff', mid: '#9fd8ff', dark: '#c084fc', dot: ['#fef08a', '#93c5fd', '#c4b5fd', '#f9a8d4'] },
});

export function normalizeAccentHex(value, fallback = '#e85d75') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return fallback;
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function darkenHex(hex, factor = 0.42) {
  const clean = normalizeAccentHex(hex, '#2b3c72').slice(1);
  const n = Number.parseInt(clean, 16);
  const r = Math.max(8, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(8, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(10, Math.min(255, Math.round((n & 255) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function lightenHex(hex, mix = 0.45) {
  const clean = normalizeAccentHex(hex, '#7ba8e8').slice(1);
  const n = Number.parseInt(clean, 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * mix));
  const g = Math.min(255, Math.round(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * mix));
  const b = Math.min(255, Math.round((n & 255) + (255 - (n & 255)) * mix));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function resolveCoverPalette(coverColor, accentHex) {
  if (coverColor === 'oshi') {
    const top = darkenHex(accentHex, 0.56);
    const mid = darkenHex(accentHex, 0.42);
    const bot = darkenHex(accentHex, 0.28);
    const bezel = darkenHex(accentHex, 0.36);
    const bezelStroke = darkenHex(accentHex, 0.62);
    const spine = Number.parseInt(bezel.slice(1), 16);
    return { top, mid, bot, stitch: 'rgba(255, 255, 255, 0.30)', bezel, bezelStroke, spine };
  }
  return COVER_PALETTES[coverColor] || COVER_PALETTES.navy;
}

export function resolveFoilPalette(foilStyle, accentHex) {
  if (foilStyle === 'oshi') {
    const light = lightenHex(accentHex, 0.68);
    const mid = lightenHex(accentHex, 0.34);
    const dark = normalizeAccentHex(accentHex);
    return { light, mid, dark, dot: [light, mid, dark, lightenHex(accentHex, 0.52)] };
  }
  return FOIL_PALETTES[foilStyle] || FOIL_PALETTES.silver;
}

export function defaultDesignConfig() {
  return {
    version: 3,
    coverColor: 'navy',
    foilStyle: 'silver',
    deskTheme: 'mat',
    portraitStyle: 'halftone',
    coverEmblem: 'seal',
    cornerHardware: 'silver',
    elasticBand: 'none',
    bookmarkRibbon: 'crimson',
    paperStyle: 'cream',
    polaroidFrame: 'classic',
    washiStyle: 'stripe',
    stampInk: 'vivid',
    placedStickers: [
      { id: 'def_1', surface: 'cover', kind: 'art', key: 'kamitsubaki-oct', src: '', label: '', frame: 'diecut', x: 0.80, y: 0.28, scale: 1.0, rot: 9, flipX: false },
      { id: 'def_2', surface: 'cover', kind: 'art', key: 'washi-tape', src: '', label: '', frame: 'diecut', x: 0.24, y: 0.18, scale: 1.0, rot: -14, flipX: false },
      { id: 'def_3', surface: 'cover', kind: 'art', key: 'sparkle-cluster', src: '', label: '', frame: 'diecut', x: 0.72, y: 0.37, scale: 0.9, rot: -6, flipX: false },
    ],
    coverMotto: 'OBSERVER. FOREVER.',
    customUid: '',
    helloName: '',
    polaroidCaption: 'CLICK ONE TO OPEN IT ↘',
    showPeekingStickers: true,
    selectedStamps: ['kaf', 'vwp', 'city', 'live', 'collector', 'lore'],
    discoverySource: 'bilibili',
    customAvatarDataUrl: '',
    collageStyle: 'editorial',
    pageBgImage: '',
    pageBgOpacity: 18,
    collageAccent: '',
    eventStamps: [
      {
        id: 'kamitsubaki-founding',
        title: '神椿观测站',
        sub: 'FOUNDING SEAL',
        location: 'KAMITSUBAKI.WIKI',
        shape: 'circle',
        color: '#3649e0',
        date: '2026-10-18',
        serial: 'NO.191018',
        isCustom: false,
      },
    ],
    customLives: [],
  };
}

function normalizeEventStamps(rawList, fallbackList) {
  if (!Array.isArray(rawList)) return fallbackList;
  const shapes = new Set(['circle', 'octagon', 'diamond', 'rect', 'hex', 'wave']);
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const id = cleanStr(item.id, 48).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id || seen.has(id)) continue;
    const preset = CYBER_EVENT_STAMPS.find((s) => s.id === id);
    const title = cleanStr(item.title, 28) || preset?.title || '';
    if (!title) continue;
    seen.add(id);
    out.push({
      id,
      title,
      sub: cleanStr(item.sub, 28) || preset?.sub || 'EVENT STAMP',
      location: cleanStr(item.location, 32) || preset?.location || 'CYBER STAMP',
      shape: shapes.has(item.shape) ? item.shape : preset?.shape || 'octagon',
      color: HEX_COLOR_RE.test(String(item.color || ''))
        ? normalizeAccentHex(item.color)
        : preset?.color || '#d93854',
      date: cleanStr(item.date, 16) || new Date().toISOString().slice(0, 10),
      serial: cleanStr(item.serial, 18) || `NO.${String(out.length + 1).padStart(4, '0')}`,
      isCustom: Boolean(item.isCustom && !preset),
    });
    if (out.length >= 16) break;
  }
  return out;
}

function normalizeCustomLives(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const title = cleanStr(item.title, 72);
    if (!title) continue;
    const id =
      cleanStr(item.id, 48).replace(/[^a-zA-Z0-9_-]/g, '') ||
      `clive_${out.length}_${title.slice(0, 8).replace(/[^a-zA-Z0-9]/g, '')}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const mode = item.mode === 'online' ? 'online' : 'onsite';
    out.push({
      id,
      title,
      date: cleanStr(item.date, 16),
      venue: cleanStr(item.venue, 48) || (mode === 'online' ? 'ONLINE STREAM' : 'ONSITE VENUE'),
      mode,
    });
    if (out.length >= 20) break;
  }
  return out;
}

function normalizePageBgImage(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return isSafeOfficialImageUrl(trimmed) ? trimmed : '';
}

function cleanStr(val, maxLen) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim().slice(0, maxLen);
}

export function normalizeDesignConfig(raw) {
  const base = defaultDesignConfig();
  if (!raw || typeof raw !== 'object') return base;
  const coverColor = COVER_COLOR_KEYS.includes(raw.coverColor) ? raw.coverColor : base.coverColor;
  const foilStyle = FOIL_STYLE_KEYS.includes(raw.foilStyle) ? raw.foilStyle : base.foilStyle;
  const deskTheme = DESK_THEME_KEYS.includes(raw.deskTheme) ? raw.deskTheme : base.deskTheme;
  const portraitStyle = PORTRAIT_STYLE_KEYS.includes(raw.portraitStyle) ? raw.portraitStyle : base.portraitStyle;
  const coverEmblem = COVER_EMBLEM_KEYS.includes(raw.coverEmblem) ? raw.coverEmblem : base.coverEmblem;
  const cornerHardware = CORNER_HARDWARE_KEYS.includes(raw.cornerHardware) ? raw.cornerHardware : base.cornerHardware;
  const elasticBand = ELASTIC_BAND_KEYS.includes(raw.elasticBand) ? raw.elasticBand : base.elasticBand;
  const bookmarkRibbon = BOOKMARK_RIBBON_KEYS.includes(raw.bookmarkRibbon) ? raw.bookmarkRibbon : base.bookmarkRibbon;
  const paperStyle = PAPER_STYLE_KEYS.includes(raw.paperStyle) ? raw.paperStyle : base.paperStyle;
  const polaroidFrame = POLAROID_FRAME_KEYS.includes(raw.polaroidFrame) ? raw.polaroidFrame : base.polaroidFrame;
  const washiStyle = WASHI_STYLE_KEYS.includes(raw.washiStyle) ? raw.washiStyle : base.washiStyle;
  const stampInk = STAMP_INK_KEYS.includes(raw.stampInk) ? raw.stampInk : base.stampInk;
  const normalizedPlaced = normalizePlacedStickers(raw.placedStickers, raw.coverStickers);
  const placedStickers = normalizedPlaced !== null ? normalizedPlaced : base.placedStickers;
  const selectedStamps = Array.isArray(raw.selectedStamps)
    ? [...new Set(raw.selectedStamps.filter((k) => STAMP_KEYS.includes(k)))].slice(0, 12)
    : base.selectedStamps;
  // Unaudited local base64 image uploads are permanently disabled; portraits sync exclusively from account avatar.
  const customAvatarDataUrl = '';
  const collageStyle = COLLAGE_STYLE_KEYS.includes(raw.collageStyle) ? raw.collageStyle : base.collageStyle;
  const pageBgImage = normalizePageBgImage(raw.pageBgImage);
  const rawOp = Number(raw.pageBgOpacity);
  const normalizedOp = Number.isFinite(rawOp)
    ? rawOp > 0 && rawOp <= 1
      ? Math.round(rawOp * 100)
      : Math.round(rawOp)
    : base.pageBgOpacity;
  const pageBgOpacity = Math.max(0, Math.min(45, normalizedOp));
  const collageAccent =
    typeof raw.collageAccent === 'string' && HEX_COLOR_RE.test(raw.collageAccent.trim())
      ? normalizeAccentHex(raw.collageAccent)
      : typeof raw.pageAccentColor === 'string' && HEX_COLOR_RE.test(raw.pageAccentColor.trim())
        ? normalizeAccentHex(raw.pageAccentColor)
        : '';
  const eventStamps = normalizeEventStamps(raw.eventStamps, base.eventStamps);
  const customLives = normalizeCustomLives(raw.customLives);

  return {
    version: 3,
    coverColor,
    foilStyle,
    deskTheme,
    portraitStyle,
    coverEmblem,
    cornerHardware,
    elasticBand,
    bookmarkRibbon,
    paperStyle,
    polaroidFrame,
    washiStyle,
    stampInk,
    placedStickers,
    coverMotto: cleanStr(raw.coverMotto, 44) || base.coverMotto,
    customUid: cleanStr(raw.customUid, 12).replace(/[^A-Za-z0-9-]/g, ''),
    helloName: cleanStr(raw.helloName, 24),
    polaroidCaption: cleanStr(raw.polaroidCaption, 36) || base.polaroidCaption,
    showPeekingStickers: raw.showPeekingStickers !== false,
    selectedStamps,
    discoverySource: cleanStr(raw.discoverySource, 32),
    customAvatarDataUrl,
    collageStyle,
    pageBgImage,
    pageBgOpacity,
    collageAccent,
    eventStamps,
    customLives,
  };
}

export function computeMonthsObserving(sinceValue, now = new Date()) {
  if (!sinceValue) return 0;
  let y = 0;
  let m = 1;
  if (typeof sinceValue === 'number' && sinceValue >= 2018 && sinceValue <= 2100) {
    y = sinceValue;
    m = 1;
  } else if (typeof sinceValue === 'string') {
    const match = sinceValue.trim().match(/^(\d{4})(?:-(\d{2}))?/);
    if (!match) return 0;
    y = Number.parseInt(match[1], 10);
    m = match[2] ? Math.max(1, Math.min(12, Number.parseInt(match[2], 10))) : 1;
  }
  if (!y || y < 2018 || y > 2100) return 0;
  const diff = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
  return Math.max(1, diff + 1);
}

/**
 * Generates a 2-line x 44-char ICAO-inspired Kamitsubaki Observatory MRZ code.
 */
export function buildMrzLines({ handle, displayName, observerUid, sinceYear }) {
  const sanitize = (input) =>
    String(input || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '<')
      .replace(/^<+|<+$/g, '');

  const primary = sanitize(handle) || sanitize(displayName) || 'OBSERVER';
  const uidPart = sanitize(observerUid || '191018').slice(0, 9).padEnd(9, '<');
  const since2 = String(sinceYear || 2019).slice(-2);

  const line1 = `P<KMTB${primary}<<OBSERVER`.slice(0, 44).padEnd(44, '<');
  const rawLine2 = `${uidPart}6KMB${since2}10184O9912318KAMITSUBAKI<<<08`;
  const line2 = rawLine2.slice(0, 44).padEnd(44, '<');
  return [line1, line2];
}

const MEDIA_ARTIST_TYPES = new Set(['person', 'virtual-avatar', 'unit', 'software-voice']);

function isValidPassportMediaUrl(src) {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (CONTROL_CHAR_RE.test(trimmed) || /placehold\.co/i.test(trimmed) || trimmed.includes('..')) return false;
  if (trimmed.startsWith('/images/') && !trimmed.startsWith('//')) return true;
  if (/^https:\/\/images\.kamitsubaki\.wiki\/[^\s]+$/i.test(trimmed)) return true;
  return false;
}

/**
 * Builds a compact, deduplicated exact-match media lookup table for 3D Observer Passports:
 *   - artists[id]: exact portrait belonging to that entity (never overwritten by related entities)
 *   - releases[id]: exact album/single cover belonging to that release
 *   - songs[id]: exact track cover belonging to that track (or its containing release only)
 * @param {{ list: (locale: string) => Array<{ data: any }> }} registry
 * @param {{ galleryEntities?: Array<{ id: string, image?: string | null }> }} [sources]
 */
export function buildPassportMediaMap(registry, { galleryEntities = [] } = {}) {
  const images = [];
  const imageIndex = new Map();
  const intern = (rawSrc) => {
    if (!isValidPassportMediaUrl(rawSrc)) return -1;
    const src = rawSrc.trim();
    if (imageIndex.has(src)) return imageIndex.get(src);
    const idx = images.length;
    images.push(src);
    imageIndex.set(src, idx);
    return idx;
  };

  const artists = {};
  const releases = {};
  const songs = {};
  const releaseTrackFallback = new Map();
  const trackIds = [];

  for (const { data } of registry.list('zh')) {
    const id = data?.id;
    const entityType = data?.entityType;
    if (!id) continue;
    const ownImage = data?.presentation?.image;
    if (MEDIA_ARTIST_TYPES.has(entityType)) {
      const idx = intern(ownImage);
      if (idx >= 0) artists[id] = idx;
    } else if (entityType === 'work-release') {
      const idx = intern(ownImage);
      if (idx >= 0) {
        releases[id] = idx;
        for (const track of data.tracks || []) {
          const songId = typeof track?.songId === 'string' ? track.songId.trim() : '';
          if (songId && !releaseTrackFallback.has(songId)) {
            releaseTrackFallback.set(songId, idx);
          }
        }
      }
    } else if (entityType === 'work-track') {
      trackIds.push(id);
      const idx = intern(ownImage);
      if (idx >= 0) songs[id] = idx;
    }
  }

  // Only fill missing artist portraits by exact entity.id match from galleryEntities
  for (const entity of galleryEntities || []) {
    const id = entity?.id;
    if (!id || Object.hasOwn(artists, id)) continue;
    const idx = intern(entity.image);
    if (idx >= 0) artists[id] = idx;
  }

  // Only fill missing track covers from the release that explicitly lists that songId
  for (const songId of trackIds) {
    if (Object.hasOwn(songs, songId)) continue;
    const relIdx = releaseTrackFallback.get(songId);
    if (typeof relIdx === 'number' && relIdx >= 0) {
      songs[songId] = relIdx;
    }
  }

  return { version: 1, images, artists, releases, songs };
}

export function resolvePassportMediaEntry(mediaMap, bucket, id) {
  if (!mediaMap || !id || typeof id !== 'string') return null;
  const table = mediaMap[bucket];
  if (!table || !Object.hasOwn(table, id)) return null;
  const raw = table[id];
  if (typeof raw === 'number' && Array.isArray(mediaMap.images)) {
    const src = mediaMap.images[raw];
    return isValidPassportMediaUrl(src) ? src : null;
  }
  if (typeof raw === 'string' && isValidPassportMediaUrl(raw)) {
    return raw.trim();
  }
  return null;
}

function buildPortraitLookup(catalog, mediaMap = null) {
  const map = new Map();

  // 1. Highest priority: exact entity-owned portrait from /passport-media-map.json
  if (mediaMap?.artists && typeof mediaMap.artists === 'object') {
    for (const id of Object.keys(mediaMap.artists)) {
      const src = resolvePassportMediaEntry(mediaMap, 'artists', id);
      if (src) map.set(id, src);
    }
  }

  // 2. Fallback from catalog.backgrounds: strictly match entity's OWN portrait only.
  //    Never allow secondary related entityIds (e.g. RIME ["rime", "rim"]) to overwrite RIM!
  const bgs = catalog?.backgrounds || [];
  for (const bg of bgs) {
    if (!bg?.src || !isValidPassportMediaUrl(bg.src)) continue;
    if (typeof bg.id === 'string' && bg.id.startsWith('entity-')) {
      const exactId = bg.id.slice('entity-'.length);
      if (exactId && !map.has(exactId)) {
        map.set(exactId, bg.src);
      }
    }
  }
  for (const bg of bgs) {
    if (!bg?.src || !isValidPassportMediaUrl(bg.src) || bg.mediaType !== 'portrait') continue;
    const primaryId = Array.isArray(bg.entityIds) ? bg.entityIds[0] : '';
    if (primaryId && !map.has(primaryId)) {
      map.set(primaryId, bg.src);
    }
  }
  return map;
}

export function hasLocalCardContent(localCard) {
  if (!localCard || typeof localCard !== 'object') return false;
  return Boolean(
    String(localCard.nickname || '').trim() ||
    (Array.isArray(localCard.oshiIds) && localCard.oshiIds.length > 0) ||
    (Array.isArray(localCard.signatureSongs) && localCard.signatureSongs.length > 0) ||
    (Array.isArray(localCard.checkedReleases) && localCard.checkedReleases.length > 0) ||
    (localCard.attendedLives && Object.keys(localCard.attendedLives).length > 0) ||
    String(localCard.originStory || '').trim() ||
    String(localCard.note || '').trim(),
  );
}

export function buildDemoDraft(catalog, locale = 'zh') {
  const preferredArtists = ['kaf', 'isekaijoucho', 'rim'];
  const artistMap = new Map((catalog?.artists || []).map((a) => [a.id, a]));
  const pickedArtists = preferredArtists.map((id) => artistMap.get(id)).filter(Boolean);
  if (!pickedArtists.length && Array.isArray(catalog?.artists)) {
    pickedArtists.push(...catalog.artists.slice(0, 3));
  }
  const primary = pickedArtists[0] || { id: 'kaf', name: '花譜', accentColor: '#e85d75' };
  const pickedSongs = (catalog?.songs || [])
    .filter((s) => (s.artistIds || []).includes(primary.id))
    .slice(0, 3);
  const pickedReleases = (catalog?.releases || [])
    .filter((r) => r.primaryArtist === primary.id || !primary.id)
    .slice(0, 6);
  const pickedLives = (catalog?.lives || []).slice(0, 4);
  const attendedLives = {};
  pickedLives.forEach((live, idx) => {
    attendedLives[live.id] = idx % 2 === 0 ? 'onsite' : 'online';
  });

  const nickname =
    locale === 'en' ? 'OBSERVER' : locale === 'ja' ? '見習い観測者' : '见习观测员';
  const originStory =
    locale === 'en'
      ? 'Caught a midnight broadcast from Kamitsubaki City and stayed for the voices.'
      : locale === 'ja'
        ? '深夜に流れてきた一曲から、神椿という星海を観測し始めました。'
        : '在某个深夜偶遇神椿的歌声，从此成为记录旋律与故事的观测者。';

  return {
    nickname,
    sinceDate: '2021-10',
    region: locale === 'en' ? 'Starfield' : locale === 'ja' ? '神椿市' : '星海坐标',
    faction: locale === 'en' ? 'Witch Observer' : locale === 'ja' ? '魔女観測者' : '魔女观测者',
    oshiIds: pickedArtists.map((a) => a.id),
    signatureSongs: pickedSongs.map((s) => ({
      songId: s.id,
      title: s.title,
      artist: primary.name || '',
    })),
    checkedReleases: pickedReleases.map((r) => r.id),
    attendedLives,
    favoriteProject: catalog?.projects?.[0]?.title || '',
    originStory,
    note: originStory,
  };
}

/**
 * Produces the evergreen 6-state Physical Customizable Passport Model:
 *   0: Cover
 *   1: Spread 01 — Identity Biodata & Customizable 12-Stamp Sheet
 *   2: Spread 02 — Oshi Polaroid Gallery & Signature Tracks
 *   3: Spread 03 — Release Check-ins & Live Attendance Visas
 *   4: Spread 04 — Observer Summary & Origin Manifesto + Certified Gold Seal
 *   5: Back Cover
 */
export function composePassportModel({
  accountProfile = null,
  localCard = null,
  designConfig = null,
  catalog = null,
  mediaMap = null,
  locale = 'zh',
  now = new Date(),
}) {
  const validLocal = hasLocalCardContent(localCard) ? localCard : null;
  const remoteObs = accountProfile?.observerProfile || null;
  const remoteSync = remoteObs?.passportSync || {};
  const effectiveMediaMap = mediaMap || catalog?.mediaMap || null;

  let sourceMode = 'demo';
  if (accountProfile?.observerUid) sourceMode = 'account';
  else if (validLocal) sourceMode = 'local';

  // Design config merges local design > remote synced design3d > defaults
  const design = normalizeDesignConfig({
    ...defaultDesignConfig(),
    ...(remoteSync?.design3d && typeof remoteSync.design3d === 'object' ? remoteSync.design3d : {}),
    ...(designConfig && typeof designConfig === 'object' ? designConfig : {}),
  });

  // Base content draft: when user has neither account nor local edits, pre-fill sample draft so every spread shines
  const demo = sourceMode === 'demo' ? buildDemoDraft(catalog, locale) : null;

  const artistMap = new Map((catalog?.artists || []).map((a) => [a.id, a]));
  const songMap = new Map((catalog?.songs || []).map((s) => [s.id, s]));
  const songByExactTitle = new Map();
  for (const s of catalog?.songs || []) {
    const key = String(s?.title || '').trim().toLowerCase();
    if (key && !songByExactTitle.has(key)) songByExactTitle.set(key, s);
  }
  const releaseMap = new Map((catalog?.releases || []).map((r) => [r.id, r]));
  const liveMap = new Map((catalog?.lives || []).map((l) => [l.id, l]));
  const portraitMap = buildPortraitLookup(catalog, effectiveMediaMap);

  // Resolve Oshi list (local edits take priority when present, else remote, else demo)
  const rawOshiIds = validLocal?.oshiIds?.length
    ? validLocal.oshiIds
    : remoteObs?.oshiIds?.length
      ? [remoteObs.primaryOshiId, ...remoteObs.oshiIds].filter(Boolean)
      : demo?.oshiIds || [];

  const oshiIds = [...new Set(rawOshiIds.filter(Boolean))].slice(0, 5);
  const oshiList = oshiIds.map((id) => {
    const meta = artistMap.get(id);
    return {
      id,
      name: meta?.name || id,
      romanized: meta?.romanized || '',
      accentColor: normalizeAccentHex(meta?.accentColor, '#e85d75'),
      url: meta?.url || `/${locale}/database/people/${id}/`,
      image: portraitMap.get(id) || null,
    };
  });

  const primaryOshi = oshiList[0] || null;
  const accentColor = normalizeAccentHex(
    design.collageAccent || primaryOshi?.accentColor || accountProfile?.accentColor,
    '#e85d75',
  );

  // Resolve Signature Songs with exact per-track artwork only (order-independent, never mismatched).
  const signatureSongs = [];
  const seenSong = new Set();
  const srcSongs = validLocal?.signatureSongs?.length
    ? validLocal.signatureSongs
    : remoteObs?.favoriteSongIds?.length
      ? remoteObs.favoriteSongIds.map((id) => {
          const meta = songMap.get(id);
          const artist = meta?.artistIds?.[0] ? artistMap.get(meta.artistIds[0])?.name || '' : '';
          return { songId: id, title: meta?.title || id, artist };
        })
      : demo?.signatureSongs || [];

  for (const item of srcSongs) {
    const title = String(item?.title || '').trim();
    if (!title || seenSong.has(title)) continue;
    seenSong.add(title);
    const meta =
      (item.songId ? songMap.get(item.songId) : null) ||
      songByExactTitle.get(title.toLowerCase()) ||
      null;
    const resolvedSongId = meta?.id || item.songId || null;
    const cover =
      (isValidPassportMediaUrl(meta?.cover) ? meta.cover.trim() : null) ||
      resolvePassportMediaEntry(effectiveMediaMap, 'songs', resolvedSongId) ||
      null;
    signatureSongs.push({
      songId: resolvedSongId,
      title,
      artist: String(item.artist || '').trim(),
      url: meta?.url || null,
      cover,
    });
  }

  // Resolve Releases with exact per-release artwork only (order-independent, never mismatched).
  const rawReleases = validLocal?.checkedReleases
    ? validLocal.checkedReleases
    : Array.isArray(remoteSync?.checkedReleases)
      ? remoteSync.checkedReleases
      : demo?.checkedReleases || [];
  const checkedReleaseIds = [...new Set(rawReleases.filter(Boolean))];
  const releases = checkedReleaseIds.map((id) => {
    const meta = releaseMap.get(id);
    const exactCover =
      (isValidPassportMediaUrl(meta?.cover) ? meta.cover.trim() : null) ||
      resolvePassportMediaEntry(effectiveMediaMap, 'releases', id) ||
      null;
    return meta
      ? {
          id,
          title: meta.title,
          releaseType: meta.releaseType,
          releaseDate: meta.releaseDate,
          primaryArtist: meta.primaryArtist,
          url: meta.url,
          cover: exactCover,
        }
      : { id, title: id, releaseType: 'album', releaseDate: null, primaryArtist: null, url: null, cover: exactCover };
  });

  // Resolve Lives (merged with custom user-added non-catalog concerts!)
  const attendedLivesMap = validLocal?.attendedLives && Object.keys(validLocal.attendedLives).length
    ? validLocal.attendedLives
    : remoteSync?.attendedLives && Object.keys(remoteSync.attendedLives).length
      ? remoteSync.attendedLives
      : remoteObs?.attendedLiveIds?.length
        ? Object.fromEntries(remoteObs.attendedLiveIds.map((id) => [id, 'online']))
        : demo?.attendedLives || {};

  const catalogLives = Object.entries(attendedLivesMap).map(([id, modeRaw]) => {
    const meta = liveMap.get(id);
    const mode = modeRaw === 'onsite' ? 'onsite' : 'online';
    return {
      id,
      title: meta?.title || id,
      date: meta?.date || null,
      venue: meta?.venue?.city || meta?.venue?.name || (mode === 'online' ? 'STREAM' : 'VENUE'),
      mode,
      url: meta?.url || null,
      isCustom: false,
    };
  });
  const customLivesList = (design.customLives || []).map((cl) => ({
    id: cl.id,
    title: cl.title,
    date: cl.date || null,
    venue: cl.venue || (cl.mode === 'online' ? 'STREAM' : 'VENUE'),
    mode: cl.mode === 'online' ? 'online' : 'onsite',
    url: null,
    isCustom: true,
  }));
  const lives = [...customLivesList, ...catalogLives];
  lives.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
  const onsiteCount = lives.filter((l) => l.mode === 'onsite').length;
  const onlineCount = lives.length - onsiteCount;

  // Identity fields
  const displayName =
    String(validLocal?.nickname || '').trim() ||
    String(accountProfile?.displayName || '').trim() ||
    demo?.nickname ||
    (locale === 'en' ? 'OBSERVER' : locale === 'ja' ? '観測者' : '未署名观测者');

  const observerUid =
    accountProfile?.observerUid ||
    design.customUid ||
    '191018';
  const handle = accountProfile?.handle || null;

  const sinceDate =
    String(validLocal?.sinceDate || '').trim() ||
    (remoteObs?.fandomSinceYear ? String(remoteObs.fandomSinceYear) : '') ||
    demo?.sinceDate ||
    '';
  const sinceYear = sinceDate ? Number.parseInt(sinceDate.slice(0, 4), 10) || now.getFullYear() : now.getFullYear();
  const monthsObserving = computeMonthsObserving(sinceDate, now);

  const region =
    String(validLocal?.region || '').trim() ||
    String(remoteObs?.regionCode || '').trim() ||
    demo?.region ||
    '';
  const faction =
    String(validLocal?.faction || '').trim() ||
    demo?.faction ||
    '';
  const favoriteProject =
    String(validLocal?.favoriteProject || '').trim() ||
    demo?.favoriteProject ||
    '';
  const originStory =
    String(validLocal?.originStory || validLocal?.note || '').trim() ||
    String(remoteObs?.originStory || '').trim() ||
    String(accountProfile?.bio || '').trim() ||
    demo?.originStory ||
    '';

  const accountAvatarUrl = accountProfile?.avatarUrl || null;
  const avatarUrl = accountAvatarUrl || null;
  const avatarSource = accountAvatarUrl ? 'account' : 'none';

  const mrz = buildMrzLines({
    handle,
    displayName,
    observerUid,
    sinceYear,
  });

  const spreads = [
    { id: 'cover', kind: 'cover', number: null },
    { id: 'identity', kind: 'spread', number: '01' },
    { id: 'oshi', kind: 'spread', number: '02' },
    { id: 'tracks', kind: 'spread', number: '03' },
    { id: 'releases', kind: 'spread', number: '04' },
    { id: 'lives', kind: 'spread', number: '05' },
    { id: 'stamps', kind: 'spread', number: '06' },
    { id: 'manifesto', kind: 'spread', number: '07' },
    { id: 'back', kind: 'back', number: null },
  ];

  return {
    sourceMode,
    design,
    eventStamps: design.eventStamps || [],
    identity: {
      observerUid,
      handle,
      canonicalIdentifier: accountProfile?.canonicalIdentifier || handle || observerUid,
      displayName,
      helloName: design.helloName || displayName,
      avatarUrl,
      accountAvatarUrl,
      avatarSource,
      accentColor,
      sinceDate,
      sinceYear,
      monthsObserving,
      region,
      faction,
      favoriteProject,
      discoverySource: design.discoverySource || remoteObs?.discoverySource || '',
      originStory,
      mrz,
    },
    oshiIds,
    oshiList,
    primaryOshi,
    signatureSongs: signatureSongs.slice(0, 3),
    checkedReleaseIds,
    releases,
    attendedLivesMap,
    lives,
    liveSplit: { total: lives.length, onsite: onsiteCount, online: onlineCount },
    spreads,
  };
}
