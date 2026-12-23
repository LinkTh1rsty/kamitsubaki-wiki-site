// Copyright/provenance presets, per-draft memory, completeness checks & public gallery dedup lookup.

const PRESET_COPY = {
  zh: {
    originalPhoto: { label: '本人原创 / 现场拍摄', sourceTitle: '本人拍摄 / 原创', rightsBasis: 'original' },
    officialMv: { label: '官方 MV / 直播截图', sourceTitle: '官方 MV / 直播画面', rightsBasis: 'official' },
    officialArt: { label: '官方立绘 / 宣传图', sourceTitle: '官方公开宣传图', rightsBasis: 'official' },
    authorized: { label: '获作者授权转载', sourceTitle: '同人创作（已获授权）', rightsBasis: 'authorized' },
    missing: {
      alt: '图片说明（alt）',
      author: '作者 / 权利人',
      sourceTitle: '来源名称',
      rightsBasis: '使用依据',
      sourceUrl: '官方来源链接',
      rightsEvidence: '授权说明',
    },
  },
  ja: {
    originalPhoto: { label: '自作・現地撮影', sourceTitle: '本人撮影・自作', rightsBasis: 'original' },
    officialMv: { label: '公式 MV・配信キャプチャ', sourceTitle: '公式 MV・配信画面', rightsBasis: 'official' },
    officialArt: { label: '公式イラスト・宣材', sourceTitle: '公式公開素材', rightsBasis: 'official' },
    authorized: { label: '許諾済み転載', sourceTitle: '許諾済み作品', rightsBasis: 'authorized' },
    missing: {
      alt: '代替テキスト',
      author: '作者・権利者',
      sourceTitle: '出典名',
      rightsBasis: '使用根拠',
      sourceUrl: '公式出典 URL',
      rightsEvidence: '許諾の説明',
    },
  },
  en: {
    originalPhoto: { label: 'My original / live photo', sourceTitle: 'Original work / photo', rightsBasis: 'original' },
    officialMv: { label: 'Official MV / stream still', sourceTitle: 'Official MV / livestream', rightsBasis: 'official' },
    officialArt: { label: 'Official key visual / art', sourceTitle: 'Official promotional artwork', rightsBasis: 'official' },
    authorized: { label: 'Used with permission', sourceTitle: 'Authorized repost', rightsBasis: 'authorized' },
    missing: {
      alt: 'Alt text',
      author: 'Creator / rights holder',
      sourceTitle: 'Source title',
      rightsBasis: 'Rights basis',
      sourceUrl: 'Official source URL',
      rightsEvidence: 'Permission details',
    },
  },
};

export function mediaPresetCopy(locale = 'zh') {
  if (locale === 'ja') return PRESET_COPY.ja;
  if (locale === 'en') return PRESET_COPY.en;
  return PRESET_COPY.zh;
}

export function buildMediaRightsPreset(presetId, { locale = 'zh', authorName = '', documentTitle = '' } = {}) {
  const copy = mediaPresetCopy(locale);
  if (presetId === 'originalPhoto') {
    return {
      author: authorName || '',
      sourceTitle: copy.originalPhoto.sourceTitle,
      rightsBasis: 'original',
      sourceUrl: '',
      rightsEvidence: '',
    };
  }
  if (presetId === 'officialMv') {
    return {
      author: 'KAMITSUBAKI STUDIO',
      sourceTitle: documentTitle ? `${documentTitle} · ${copy.officialMv.sourceTitle}` : copy.officialMv.sourceTitle,
      rightsBasis: 'official',
      rightsEvidence: '',
    };
  }
  if (presetId === 'officialArt') {
    return {
      author: 'KAMITSUBAKI STUDIO',
      sourceTitle: documentTitle ? `${documentTitle} · ${copy.officialArt.sourceTitle}` : copy.officialArt.sourceTitle,
      rightsBasis: 'official',
      rightsEvidence: '',
    };
  }
  if (presetId === 'authorized') {
    return {
      sourceTitle: copy.authorized.sourceTitle,
      rightsBasis: 'authorized',
    };
  }
  return {};
}

export function missingMediaRefFields(ref, { locale = 'zh' } = {}) {
  if (!ref || typeof ref !== 'object') return ['alt'];
  const missing = [];
  if (!String(ref.alt || '').trim()) missing.push('alt');
  // Reused public gallery images or already published refs inherit reviewed rights
  if (ref.galleryId || ref.src) return missing;
  if (!String(ref.author || '').trim()) missing.push('author');
  if (!String(ref.sourceTitle || '').trim()) missing.push('sourceTitle');
  const basis = String(ref.rightsBasis || '').trim();
  if (!['official', 'original', 'authorized'].includes(basis)) {
    missing.push('rightsBasis');
  } else {
    if (basis === 'official' && !String(ref.sourceUrl || '').trim()) missing.push('sourceUrl');
    if (basis === 'authorized' && !String(ref.rightsEvidence || '').trim()) missing.push('rightsEvidence');
  }
  return missing;
}

export function isMediaRefComplete(ref) {
  return missingMediaRefFields(ref).length === 0;
}

export function formatMissingMediaFields(fields, locale = 'zh') {
  const dict = mediaPresetCopy(locale).missing;
  return fields.map((key) => dict[key] || key);
}

const MEMORY_PREFIX = 'kamitsubaki-media-rights-memory:v1:';

export function rememberLastMediaRights(scopeKey, ref) {
  if (!scopeKey || !ref || typeof globalThis.localStorage === 'undefined') return;
  const payload = {
    author: String(ref.author || '').trim(),
    sourceTitle: String(ref.sourceTitle || '').trim(),
    sourceUrl: String(ref.sourceUrl || '').trim(),
    rightsBasis: String(ref.rightsBasis || '').trim(),
    rightsEvidence: String(ref.rightsEvidence || '').trim(),
    syncToGallery: Boolean(ref.syncToGallery),
    savedAt: Date.now(),
  };
  if (!payload.author && !payload.sourceTitle && !payload.rightsBasis) return;
  try {
    localStorage.setItem(MEMORY_PREFIX + scopeKey, JSON.stringify(payload));
  } catch {
    /* Ignore storage quota issues. */
  }
}

export function loadLastMediaRights(scopeKey) {
  if (!scopeKey || typeof globalThis.localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(MEMORY_PREFIX + scopeKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function lookupPublicGalleryByHashes(apiBase, hashes, { signal } = {}) {
  const clean = [...new Set((hashes || []).filter((h) => /^[a-f0-9]{64}$/i.test(String(h || ''))).map((h) => h.toLowerCase()))];
  if (!clean.length || !apiBase) return new Map();
  try {
    const response = await fetch(`${String(apiBase).replace(/\/$/, '')}/api/gallery/assets/lookup`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes: clean.slice(0, 100), includeMetadata: true }),
      signal: signal || AbortSignal.timeout(8000),
    });
    if (!response.ok) return new Map();
    const data = await response.json();
    const map = new Map();
    for (const match of data?.matches || []) {
      if (match?.sha256) map.set(match.sha256.toLowerCase(), match);
    }
    return map;
  } catch {
    return new Map();
  }
}
