// Stateless URL-hash snapshot encoder/decoder & share link builder for the 3D Observer Passport.
// Uses native deflate-raw CompressionStream when available (with plain UTF-8 Base64URL fallback)
// so anyone (signed-in or guest) can share a direct link that opens their custom 3D passport in any browser.

import { PASSPORT_LIMITS, PASSPORT_MAX_OSHI, PASSPORT_MAX_SONGS, isPassportDate } from './observerPassport.mjs';
import {
  MAX_PLACED_STICKERS,
  STICKER_FRAME_KEYS,
  STICKER_SURFACES,
  defaultDesignConfig,
  normalizeDesignConfig,
} from './observerPassport3dData.mjs';

const MAX_TOKEN_LEN = 20_000;
const MAX_DECOMPRESSED_BYTES = 65_536;
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function cleanText(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim().slice(0, limit);
}

function bytesToBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const b64 = typeof btoa === 'function'
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('invalid_base64url');
  }
  const padLen = (4 - (str.length % 4)) % 4;
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

async function compressRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const res = new Response(cs.readable);
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function decompressRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('decompression_unavailable');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_DECOMPRESSED_BYTES) {
      throw new Error('payload_too_large');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

/**
 * Strips default values and private/large fields (such as customAvatarDataUrl) to keep URLs short & safe.
 */
export function packPassportSharePayload({ card, design }) {
  const def = defaultDesignConfig();
  const d = normalizeDesignConfig(design);
  const compactDesign = {};
  if (d.coverColor !== def.coverColor) compactDesign.cc = d.coverColor;
  if (d.foilStyle !== def.foilStyle) compactDesign.fs = d.foilStyle;
  if (d.deskTheme !== def.deskTheme) compactDesign.dt = d.deskTheme;
  if (d.portraitStyle !== def.portraitStyle) compactDesign.ps = d.portraitStyle;
  if (d.coverEmblem !== def.coverEmblem) compactDesign.ce = d.coverEmblem;
  if (d.cornerHardware !== def.cornerHardware) compactDesign.ch = d.cornerHardware;
  if (d.elasticBand !== def.elasticBand) compactDesign.eb = d.elasticBand;
  if (d.bookmarkRibbon !== def.bookmarkRibbon) compactDesign.br = d.bookmarkRibbon;
  if (d.paperStyle !== def.paperStyle) compactDesign.pp = d.paperStyle;
  if (d.polaroidFrame !== def.polaroidFrame) compactDesign.pf = d.polaroidFrame;
  if (d.washiStyle !== def.washiStyle) compactDesign.ws = d.washiStyle;
  if (d.stampInk !== def.stampInk) compactDesign.si = d.stampInk;
  if (JSON.stringify(d.placedStickers) !== JSON.stringify(def.placedStickers)) {
    compactDesign.pl = d.placedStickers.slice(0, MAX_PLACED_STICKERS).map((s) => {
      const sIdx = Math.max(0, STICKER_SURFACES.indexOf(s.surface));
      const fIdx = Math.max(0, STICKER_FRAME_KEYS.indexOf(s.frame || 'diecut'));
      const row = [
        sIdx,
        s.kind === 'image' ? 1 : 0,
        s.kind === 'image' ? s.src : s.key,
        fIdx,
        Math.round(s.x * 1000),
        Math.round(s.y * 1000),
        Math.round(s.scale * 100),
        Math.round(s.rot),
        s.flipX ? 1 : 0,
      ];
      if (s.kind === 'image' && s.label) row.push(s.label);
      return row;
    });
  }
  if (d.coverMotto !== def.coverMotto) compactDesign.cm = d.coverMotto;
  if (d.customUid) compactDesign.u = d.customUid;
  if (d.helloName) compactDesign.hn = d.helloName;
  if (d.polaroidCaption !== def.polaroidCaption) compactDesign.pc = d.polaroidCaption;
  if (d.showPeekingStickers === false) compactDesign.sp = 0;
  if (JSON.stringify(d.selectedStamps) !== JSON.stringify(def.selectedStamps)) {
    compactDesign.ss = d.selectedStamps;
  }
  if (d.discoverySource !== def.discoverySource) compactDesign.ds = d.discoverySource;
  if (d.collageStyle !== def.collageStyle) compactDesign.cs2 = d.collageStyle;
  if (d.pageBgImage) compactDesign.pbi = d.pageBgImage;
  if (d.pageBgOpacity !== def.pageBgOpacity) compactDesign.pbo = d.pageBgOpacity;
  if (d.collageAccent) compactDesign.ca = d.collageAccent;

  const payload = { v: 1 };
  const nick = cleanText(card?.nickname, PASSPORT_LIMITS.nickname);
  if (nick) payload.n = nick;
  const sd = typeof card?.sinceDate === 'string' && isPassportDate(card.sinceDate) ? card.sinceDate : '';
  if (sd) payload.sd = sd;
  const rg = cleanText(card?.region, PASSPORT_LIMITS.region);
  if (rg) payload.rg = rg;
  const fc = cleanText(card?.faction, PASSPORT_LIMITS.faction);
  if (fc) payload.fc = fc;
  const fp = cleanText(card?.favoriteProject, PASSPORT_LIMITS.favoriteProject);
  if (fp) payload.fp = fp;
  const st = cleanText(card?.note || card?.originStory, PASSPORT_LIMITS.note);
  if (st) payload.st = st;

  const oshiIds = [...new Set((card?.oshiIds || []).filter((id) => typeof id === 'string' && ID_RE.test(id)))].slice(
    0,
    PASSPORT_MAX_OSHI,
  );
  if (oshiIds.length) payload.o = oshiIds;

  const songs = (card?.signatureSongs || [])
    .slice(0, PASSPORT_MAX_SONGS)
    .map((s) => [
      typeof s?.songId === 'string' && ID_RE.test(s.songId) ? s.songId : '',
      cleanText(s?.title, 120),
      cleanText(s?.artist, 80),
    ])
    .filter((entry) => entry[1]);
  if (songs.length) payload.sg = songs;

  const releases = [...new Set((card?.checkedReleases || []).filter((id) => typeof id === 'string' && ID_RE.test(id)))].slice(
    0,
    120,
  );
  if (releases.length) payload.rl = releases;

  const lives = Object.entries(card?.attendedLives || {})
    .filter(([id, mode]) => ID_RE.test(id) && (mode === 'onsite' || mode === 'online'))
    .slice(0, 100)
    .map(([id, mode]) => [id, mode === 'onsite' ? 1 : 0]);
  if (lives.length) payload.lv = lives;

  if (Object.keys(compactDesign).length) payload.d = compactDesign;
  return payload;
}

export function unpackPassportSharePayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1) return null;

  const d = raw.d && typeof raw.d === 'object' ? raw.d : {};
  const design = normalizeDesignConfig({
    ...defaultDesignConfig(),
    ...(typeof d.cc === 'string' ? { coverColor: d.cc } : {}),
    ...(typeof d.fs === 'string' ? { foilStyle: d.fs } : {}),
    ...(typeof d.dt === 'string' ? { deskTheme: d.dt } : {}),
    ...(typeof d.ps === 'string' ? { portraitStyle: d.ps } : {}),
    ...(typeof d.ce === 'string' ? { coverEmblem: d.ce } : {}),
    ...(typeof d.ch === 'string' ? { cornerHardware: d.ch } : {}),
    ...(typeof d.eb === 'string' ? { elasticBand: d.eb } : {}),
    ...(typeof d.br === 'string' ? { bookmarkRibbon: d.br } : {}),
    ...(typeof d.pp === 'string' ? { paperStyle: d.pp } : {}),
    ...(typeof d.pf === 'string' ? { polaroidFrame: d.pf } : {}),
    ...(typeof d.ws === 'string' ? { washiStyle: d.ws } : {}),
    ...(typeof d.si === 'string' ? { stampInk: d.si } : {}),
    ...(Array.isArray(d.pl)
      ? {
          placedStickers: d.pl
            .filter((row) => Array.isArray(row) && row.length >= 8)
            .map((row, idx) => ({
              id: `sh_${idx}`,
              surface: STICKER_SURFACES[row[0]] || 'cover',
              kind: row[1] === 1 ? 'image' : 'art',
              key: row[1] === 1 ? '' : String(row[2] || ''),
              src: row[1] === 1 ? String(row[2] || '') : '',
              frame: STICKER_FRAME_KEYS[row[3]] || 'diecut',
              x: Number(row[4]) / 1000,
              y: Number(row[5]) / 1000,
              scale: Number(row[6]) / 100,
              rot: Number(row[7]) || 0,
              flipX: row[8] === 1,
              label: typeof row[9] === 'string' ? row[9] : '',
            })),
        }
      : Array.isArray(d.cs)
        ? { coverStickers: d.cs }
        : {}),
    ...(typeof d.cm === 'string' ? { coverMotto: d.cm } : {}),
    ...(typeof d.u === 'string' ? { customUid: d.u } : {}),
    ...(typeof d.hn === 'string' ? { helloName: d.hn } : {}),
    ...(typeof d.pc === 'string' ? { polaroidCaption: d.pc } : {}),
    ...(d.sp === 0 ? { showPeekingStickers: false } : {}),
    ...(Array.isArray(d.ss) ? { selectedStamps: d.ss } : {}),
    ...(typeof d.ds === 'string' ? { discoverySource: d.ds } : {}),
    ...(typeof d.cs2 === 'string' ? { collageStyle: d.cs2 } : {}),
    ...(typeof d.pbi === 'string' ? { pageBgImage: d.pbi } : {}),
    ...(typeof d.pbo === 'number' ? { pageBgOpacity: d.pbo } : {}),
    ...(typeof d.ca === 'string' ? { collageAccent: d.ca } : {}),
    customAvatarDataUrl: '', // Never accept external data URLs via shared links
  });

  const oshiIds = Array.isArray(raw.o)
    ? [...new Set(raw.o.filter((id) => typeof id === 'string' && ID_RE.test(id)))].slice(0, PASSPORT_MAX_OSHI)
    : [];

  const signatureSongs = Array.isArray(raw.sg)
    ? raw.sg
        .slice(0, PASSPORT_MAX_SONGS)
        .filter((entry) => Array.isArray(entry) && typeof entry[1] === 'string' && entry[1].trim())
        .map(([songId, title, artist]) => ({
          songId: typeof songId === 'string' && ID_RE.test(songId) ? songId : null,
          title: cleanText(title, 120),
          artist: cleanText(artist || '', 80),
        }))
    : [];

  const checkedReleases = Array.isArray(raw.rl)
    ? [...new Set(raw.rl.filter((id) => typeof id === 'string' && ID_RE.test(id)))].slice(0, 200)
    : [];

  const attendedLives = {};
  if (Array.isArray(raw.lv)) {
    for (const entry of raw.lv.slice(0, 200)) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && ID_RE.test(entry[0])) {
        attendedLives[entry[0]] = entry[1] === 1 ? 'onsite' : 'online';
      }
    }
  }

  const story = cleanText(raw.st, PASSPORT_LIMITS.note);
  const sinceDate = typeof raw.sd === 'string' && isPassportDate(raw.sd) ? raw.sd : '';

  const card = {
    nickname: cleanText(raw.n, PASSPORT_LIMITS.nickname),
    sinceDate,
    region: cleanText(raw.rg, PASSPORT_LIMITS.region),
    faction: cleanText(raw.fc, PASSPORT_LIMITS.faction),
    favoriteProject: cleanText(raw.fp, PASSPORT_LIMITS.favoriteProject),
    originStory: story.slice(0, PASSPORT_LIMITS.originStory),
    note: story,
    oshiIds,
    signatureSongs,
    checkedReleases,
    attendedLives,
  };

  return { card, design };
}

export async function encodePassportShareToken({ card, design }) {
  const payload = packPassportSharePayload({ card, design });
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const compressed = await compressRaw(jsonBytes);
  if (compressed && compressed.byteLength < jsonBytes.byteLength) {
    return `z.${bytesToBase64Url(compressed)}`;
  }
  return `u.${bytesToBase64Url(jsonBytes)}`;
}

export async function decodePassportShareToken(token) {
  if (typeof token !== 'string' || token.length < 4 || token.length > MAX_TOKEN_LEN) return null;
  try {
    const mode = token.slice(0, 2);
    const body = token.slice(2);
    const rawBytes = base64UrlToBytes(body);
    let jsonBytes;
    if (mode === 'z.') {
      jsonBytes = await decompressRaw(rawBytes);
    } else if (mode === 'u.') {
      if (rawBytes.byteLength > MAX_DECOMPRESSED_BYTES) return null;
      jsonBytes = rawBytes;
    } else {
      return null;
    }
    const parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
    return unpackPassportSharePayload(parsed);
  } catch {
    return null;
  }
}

export function extractShareTokenFromHash(hashStr) {
  if (typeof hashStr !== 'string' || !hashStr) return '';
  const cleaned = hashStr.startsWith('#') ? hashStr.slice(1) : hashStr;
  const params = new URLSearchParams(cleaned);
  return params.get('s') || '';
}
