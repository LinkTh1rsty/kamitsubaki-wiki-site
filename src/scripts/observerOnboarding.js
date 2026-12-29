import Fuse from 'fuse.js';
import { api, apiBase, locale, refreshAuth, state } from './accountStore.js';
import { loadSiteComponents } from '../lib/siteComponentRuntime.mjs';

const SESSION_DISMISS_KEY = 'kamitsubaki-onboarding-dismissed-v1';
const LINK_KEYS = ['bilibili', 'qq', 'douyin', 'pixiv', 'x', 'github', 'website'];

// Broad Traditional / Japanese Shinjitai / Kyujitai -> Simplified Chinese folding pairs
// (space-separated 2-char pairs so parity can never drift), paired with Katakana -> Hiragana
// conversion + Fuse.js fuzzy matching for Simplified, Traditional, Japanese kanji, kana & romaji.
const FOLD_PAIRS_LIST = [
  '譜谱', '緒绪', '櫻樱', '桜樱', '亞亚', '亜亚', '裏里', '姫姬', '夢梦', '愛爱',
  '過过', '鳥鸟', '観观', '觀观', '測测', '現现', '話话', '繪绘', '絵绘', '書书',
  '語语', '樂乐', '楽乐', '響响', '聲声', '黒黑', '蒼苍', '紅红', '藍蓝', '緑绿',
  '綠绿', '銀银', '鉄铁', '鐵铁', '鋼钢', '焔焰', '燒烧', '焼烧', '壞坏', '壊坏',
  '毀毁', '擊击', '撃击', '戰战', '戦战', '鬥斗', '闘斗', '絕绝', '絶绝', '對对',
  '対对', '變变', '変变', '異异', '蟲虫', '獣兽', '獸兽', '貓猫', '喰食', '飲饮',
  '歩步', '囁嗫', '聽听', '聴听', '聞闻', '見见', '視视', '讀读', '読读', '謎谜',
  '臓脏', '臟脏', '腦脑', '脳脑', '涙泪', '淚泪', '鎖锁', '鍵键', '窓窗', '陽阳',
  '闇暗', '嵐岚', '霧雾', '煙烟', '塵尘', '氷冰', '熱热', '優优', '強强', '遠远',
  '長长', '廣广', '広广', '軽轻', '遅迟', '偽伪', '醜丑', '惡恶', '悪恶', '誤误',
  '滿满', '満满', '純纯', '濁浊', '靜静', '騒骚', '繫系', '繋系', '結结', '開开',
  '閉闭', '離离', '別别', '歸归', '帰归', '進进', '墮堕', '揺摇', '砕碎', '燃燃',
  '輝辉', '滲渗', '凍冻', '飛飞', '駆驱', '創创', '築筑', '紡纺', '織织', '願愿',
  '覺觉', '覚觉', '戀恋', '許许', '導导', '觸触', '捨舍', '奪夺', '與与', '贈赠',
  '殘残', '残残', '續续', '続续', '終终', '實实', '実实', '構构', '設设', '滅灭',
  '復复', '興兴', '動动', '亂乱', '爭争', '勝胜', '負负', '驚惊', '謝谢', '運运',
  '縁缘', '絆绊', '約约', '跡迹', '呪咒', '詞词', '韻韵', '調调', '無无', '幾几',
  '萬万', '億亿', '個个', '種种', '類类', '組组', '団团', '團团', '隊队', '員员',
  '達达', '們们', '誰谁', '處处', '処处', '鄉乡', '郷乡', '島岛', '葉叶', '藥药',
  '薬药', '糸丝', '線线', '網网', '針针', '鐘钟', '鈴铃', '劍剑', '剣剑', '槍枪',
  '鎧铠', '輪轮', '環环', '紋纹', '車车', '駅站', '橋桥', '宮宫', '館馆', '劇剧',
  '畫画', '図图', '寫写', '録录', '謡谣', '節节', '躍跃', '廻回', '鏡镜', '雛雏',
  'ヰ井', '時时', '鳴鸣', '華华', '麗丽', '關关', '國国', '国国', '風风', '雲云',
  '電电', '氣气', '気气', '體体', '体体', '學学', '学学', '會会', '会会', '機机',
  '邊边', '辺边', '傳传', '伝传', '轉转', '転转', '點点', '点点', '燈灯', '灯灯',
  '龍龙', '竜龙', '靈灵', '霊灵', '聖圣', '経经', '經经', '總总', '総总', '獨独',
  '独独', '單单', '単单', '雙双', '双双', '齊齐', '斉齐', '歳岁', '歲岁',
];

const CHAR_FOLD_MAP = new Map();
for (const pair of FOLD_PAIRS_LIST) {
  if (pair.length === 2 && pair[0] !== pair[1]) {
    CHAR_FOLD_MAP.set(pair[0], pair[1]);
  }
}

function normalizeSearch(raw) {
  const lower = String(raw || '').normalize('NFKC').toLowerCase().trim();
  if (!lower) return '';
  let out = '';
  for (const ch of lower) {
    const code = ch.charCodeAt(0);
    // Fold Katakana (ァ-ヶ) -> Hiragana (ぁ-ゖ)
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += CHAR_FOLD_MAP.get(ch) || ch;
    }
  }
  return out.replace(/[\s・\-_.()（）「」『』【】/]+/g, ' ').trim();
}

const ARTIST_SYNONYMS = {
  kaf: '花谱 花譜 kaf かふ 小花 花宝',
  rim: '理芽 rim りめ',
  harusaruhi: '春猿火 harusaruhi はるさるひ 春哥',
  isekaijoucho: 'ヰ世界情绪 ヰ世界情緒 情绪 异世界情绪 isekaijoucho いせかいじょうちょ',
  koko: '幸祜 koko ここ',
  vwp: 'v.w.p vwp 魔女 现象 virtual witch phenomenon 五魔女',
  kafu: '可不 kafu かふ 同位体 音乐的同位体',
  sekai: '星界 sekai せかい 同位体 音乐的同位体',
  rime: '裏命 里命 rime りめ 同位体 音乐的同位体',
  coko: '狐子 coko ここ 同位体 音乐的同位体',
  haru: '羽累 haru はる 同位体 音乐的同位体',
  asu: '明透 asu あす albemuth',
  aru: '存流 aru ある albemuth',
  ciel: 'ciel シエル しえる',
  kaika: '廻花 回花 kaika かいか',
  valis: 'valis 瓦利斯',
  dustcell: 'dustcell ema misumi',
  guiano: 'guiano ぐいあの',
  'kanzaki-iori': '神崎伊织 カンザキイオリ kanzaki iori',
};

const VWP_IDS = new Set(['kaf', 'rim', 'harusaruhi', 'isekaijoucho', 'koko', 'vwp', 'kaika']);
const ISOTOPE_IDS = new Set(['kafu', 'sekai', 'rime', 'coko', 'haru']);
const PRIORITY_COUNTRIES = ['CN', 'HK', 'MO', 'TW', 'JP', 'SG', 'MY', 'KR', 'US', 'CA', 'GB', 'AU'];
const REGION_OVERRIDES = {
  HK: { zh: '中国香港特别行政区', 'zh-tw': '中國香港特別行政區', ja: '中国香港特別行政区', en: 'Hong Kong SAR, China' },
  MO: { zh: '中国澳门特别行政区', 'zh-tw': '中國澳門特別行政區', ja: '中国マカオ特別行政区', en: 'Macao SAR, China' },
  TW: { zh: '中国台湾省', 'zh-tw': '中國台灣省', ja: '中国台湾省', en: 'Taiwan Province, China' },
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function cropAvatarFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('invalid_image'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read_failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode_failed'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('canvas_unavailable'));
        const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
        const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - side) / 2));
        const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - side) / 2));
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        let dataUrl = canvas.toDataURL('image/webp', 0.88);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/png');
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function initObserverOnboarding() {
  const dialog = document.querySelector('[data-observer-onboarding]');
  if (!(dialog instanceof HTMLDialogElement) || dialog.dataset.obReady) return;
  dialog.dataset.obReady = 'true';

  const config = JSON.parse(dialog.dataset.onboardingConfig || '{}');
  const c = config.copy || {};
  const $ = (sel) => dialog.querySelector(sel);

  let step = 1;
  let catalog = { artists: [], songs: [] };
  let artistMap = new Map();
  let songMap = new Map();
  let artistFuse = null;
  let songFuse = null;
  let catalogLoaded = false;

  let selectedAvatar = 'keep';
  let uploadedAvatarData = '';
  let lastAvatarFile = null;
  let shareProfileUrl = '';
  let copyFeedbackTimer = null;
  let selectedOshi = [];
  let selectedSongs = [];
  let selectedInterests = [];

  let artistCategory = 'all';
  let artistQuery = '';
  let artistLimit = 18;
  let artistFullPool = [];

  let songQuery = '';
  let songLimit = 16;
  let songFullPool = [];

  let handleTimer = null;
  let previewMode = false;
  let queryTriggered = false;

  // Location picker state (reuses /api/community-activities/locations catalog from map/community)
  const locCache = new Map();
  let countriesLoaded = false;
  let countryRows = [];
  let areaRows = [];
  let cityRows = [];

  const clearOnboardingQuery = () => {
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has('onboarding')) {
        u.searchParams.delete('onboarding');
        window.history.replaceState({}, '', `${u.pathname}${u.search}${u.hash}`);
      }
    } catch {}
  };

  const setStatus = (msg) => {
    const s = $('[data-ob-status]');
    if (s) s.textContent = msg || '';
  };

  const countryLabel = (row) => {
    const ov = REGION_OVERRIDES[row.code];
    if (ov) {
      const loc = String(locale || 'zh').toLowerCase();
      if (ov[loc]) return ov[loc];
      if (loc.startsWith('ja')) return ov.ja;
      if (loc.startsWith('en')) return ov.en;
      return ov.zh;
    }
    try {
      return new Intl.DisplayNames([locale], { type: 'region' }).of(row.code) || row.name;
    } catch {
      return row.name;
    }
  };

  const locLabel = (row) =>
    row?.translations?.[locale] ||
    (locale.startsWith('zh') && /[\u3400-\u9fff]/u.test(row?.native || '') ? row.native : row?.name) ||
    '';

  const fetchLocations = async (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    if (locCache.has(qs)) return locCache.get(qs);
    const res = await fetch(`${apiBase}/api/community-activities/locations${qs ? `?${qs}` : ''}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error('loc_unavailable');
    const data = await res.json();
    locCache.set(qs, data);
    return data;
  };

  const syncRegionHiddenFromSelects = () => {
    const cSel = $('[data-ob-loc-country]');
    const aSel = $('[data-ob-loc-area]');
    const ciSel = $('[data-ob-loc-city]');
    const hiddenInput = $('[data-ob-region]');
    const previewEl = $('[data-ob-region-preview]');
    if (!cSel || !hiddenInput) return;

    const cCode = cSel.value;
    const cName = countryRows.find((r) => r.code === cCode)?.label || '';
    const aName = areaRows.find((r) => r.code === aSel?.value)?.label || '';
    const ciName = cityRows.find((r) => r.id === ciSel?.value)?.label || '';

    let text = '';
    if (ciName && aName && ciName !== aName) {
      text = `${ciName} · ${cCode}`;
    } else if (ciName) {
      text = cCode ? `${ciName} · ${cCode}` : ciName;
    } else if (aName) {
      text = cCode ? `${aName} · ${cCode}` : aName;
    } else if (cName) {
      text = cName;
    }
    text = text.slice(0, 32);
    hiddenInput.value = text;
    if (previewEl) previewEl.textContent = text ? `已选：${text}` : '';
  };

  const makePlaceholderOption = (label) => {
    const op = el('option', '', label);
    op.value = '';
    return op;
  };

  const loadCountries = async () => {
    if (countriesLoaded) return;
    const cSel = $('[data-ob-loc-country]');
    if (!cSel) return;
    try {
      const data = await fetchLocations({});
      countriesLoaded = true;
      countryRows = (data.countries || [])
        .map((row) => ({ code: row.code, label: countryLabel(row), raw: row }))
        .sort((a, b) => {
          const ra = PRIORITY_COUNTRIES.indexOf(a.code);
          const rb = PRIORITY_COUNTRIES.indexOf(b.code);
          const pa = ra === -1 ? 999 : ra;
          const pb = rb === -1 ? 999 : rb;
          return pa - pb || a.label.localeCompare(b.label, locale);
        });
      const prev = cSel.value;
      cSel.replaceChildren(
        makePlaceholderOption(locale === 'en' ? 'Country / Region' : locale === 'ja' ? '国・地域を選択' : '选择国家 / 地区'),
      );
      for (const row of countryRows) {
        const op = el('option', '', row.label);
        op.value = row.code;
        cSel.append(op);
      }
      if (prev && countryRows.some((r) => r.code === prev)) cSel.value = prev;
    } catch {
      /* keep silent if offline */
    }
  };

  const loadCitiesOnly = async (countryCode, areaCode, fallbackData = null) => {
    const ciSel = $('[data-ob-loc-city]');
    if (!ciSel) return;
    cityRows = [];
    ciSel.replaceChildren(
      makePlaceholderOption(locale === 'en' ? 'City' : locale === 'ja' ? '都市' : '选择城市'),
    );
    if (!countryCode) {
      ciSel.disabled = true;
      syncRegionHiddenFromSelects();
      return;
    }
    try {
      const citiesData = areaCode
        ? await fetchLocations({ country: countryCode, subdivisionCode: areaCode })
        : fallbackData || (await fetchLocations({ country: countryCode }));
      cityRows = (citiesData.cities || []).slice(0, 200).map((row) => ({ id: row.id, label: locLabel(row) }));
      for (const row of cityRows) {
        const op = el('option', '', row.label);
        op.value = row.id;
        ciSel.append(op);
      }
      ciSel.disabled = cityRows.length === 0;
    } catch {
      ciSel.disabled = true;
    }
    syncRegionHiddenFromSelects();
  };

  const loadSubdivisionsAndCities = async (countryCode, selectedArea = '') => {
    const aSel = $('[data-ob-loc-area]');
    const ciSel = $('[data-ob-loc-city]');
    if (!aSel || !ciSel) return;
    areaRows = [];
    cityRows = [];
    aSel.replaceChildren(
      makePlaceholderOption(locale === 'en' ? 'State / Province' : locale === 'ja' ? '都道府県・州' : '选择省 / 州'),
    );
    ciSel.replaceChildren(
      makePlaceholderOption(locale === 'en' ? 'City' : locale === 'ja' ? '都市' : '选择城市'),
    );
    if (!countryCode) {
      aSel.disabled = true;
      ciSel.disabled = true;
      syncRegionHiddenFromSelects();
      return;
    }
    try {
      const data = await fetchLocations({ country: countryCode });
      areaRows = (data.subdivisions || []).map((row) => ({ code: row.code, label: locLabel(row) }));
      for (const row of areaRows) {
        const op = el('option', '', row.label);
        op.value = row.code;
        aSel.append(op);
      }
      aSel.disabled = areaRows.length === 0;
      if (selectedArea && areaRows.some((r) => r.code === selectedArea)) {
        aSel.value = selectedArea;
      }
      await loadCitiesOnly(countryCode, aSel.value || '', data);
    } catch {
      aSel.disabled = true;
      ciSel.disabled = true;
      syncRegionHiddenFromSelects();
    }
  };

  const loadCatalog = async () => {
    if (catalogLoaded) return;
    catalogLoaded = true;
    try {
      const [catRes, mediaRes] = await Promise.all([
        fetch(`/${locale}/labs/passport-catalog.json`),
        fetch('/u-media-index.json').catch(() => null),
      ]);
      const data = catRes.ok ? await catRes.json() : { artists: [], songs: [] };
      const covers = mediaRes && mediaRes.ok ? await mediaRes.json().catch(() => ({})) : {};

      const artists = (data.artists || []).map((a) => {
        const syn = ARTIST_SYNONYMS[a.id] || '';
        const cat = VWP_IDS.has(a.id)
          ? 'vwp'
          : ISOTOPE_IDS.has(a.id) || a.entityType === 'software-voice'
            ? 'isotope'
            : 'other';
        return {
          ...a,
          cover: a.cover || covers[a.id] || '',
          groupCat: cat,
          _normName: normalizeSearch(a.name),
          _normRom: normalizeSearch(a.romanized || ''),
          _normSyn: normalizeSearch(`${a.id} ${syn}`),
          _normBlob: normalizeSearch(`${a.name} ${a.romanized || ''} ${a.id} ${syn}`),
        };
      });
      artistMap = new Map(artists.map((a) => [a.id, a]));

      const songs = (data.songs || []).map((s) => {
        const artistNames = (s.artistIds || [])
          .map((aid) => {
            const info = artistMap.get(aid);
            return info ? `${info.name} ${info.romanized || ''} ${ARTIST_SYNONYMS[aid] || ''}` : aid;
          })
          .join(' ');
        const primaryArtistName = s.artistIds?.[0] ? artistMap.get(s.artistIds[0])?.name || '' : '';
        return {
          ...s,
          cover: s.cover || covers[s.id] || '',
          primaryArtistName,
          _normTitle: normalizeSearch(s.title),
          _normRom: normalizeSearch(s.romanized || ''),
          _normArtist: normalizeSearch(artistNames),
          _normBlob: normalizeSearch(
            `${s.title} ${s.romanized || ''} ${artistNames} ${s.releaseDate ? String(s.releaseDate).slice(0, 4) : ''}`,
          ),
        };
      });
      songMap = new Map(songs.map((s) => [s.id, s]));
      catalog = { ...data, artists, songs };

      artistFuse = new Fuse(artists, {
        keys: [
          { name: '_normName', weight: 0.45 },
          { name: '_normRom', weight: 0.28 },
          { name: '_normSyn', weight: 0.27 },
        ],
        threshold: 0.38,
        ignoreLocation: true,
        minMatchCharLength: 1,
        includeScore: true,
      });

      songFuse = new Fuse(songs, {
        keys: [
          { name: '_normTitle', weight: 0.5 },
          { name: '_normRom', weight: 0.24 },
          { name: '_normArtist', weight: 0.26 },
        ],
        threshold: 0.36,
        ignoreLocation: true,
        minMatchCharLength: 1,
        includeScore: true,
      });
    } catch {}
  };

  const renderStep = () => {
    const titles = { 1: c.step1Title, 2: c.step2Title, 3: c.step3Title, done: c.doneTitle };
    const subs = { 1: c.step1Sub, 2: c.step2Sub, 3: c.step3Sub, done: '' };
    const titleEl = $('[data-ob-title]');
    const subEl = $('[data-ob-sub]');
    if (titleEl) titleEl.textContent = titles[step] || '';
    if (subEl) {
      subEl.textContent = subs[step] || '';
      subEl.hidden = !subs[step];
    }
    const liveCard = $('[data-ob-live-card]');
    if (liveCard) liveCard.hidden = step === 'done';

    dialog.querySelectorAll('[data-ob-dot]').forEach((dot) => {
      const n = Number(dot.dataset.obDot);
      dot.dataset.active = String(step !== 'done' && n === Number(step));
      dot.dataset.completed = String(step === 'done' || n < Number(step));
    });
    dialog.querySelectorAll('[data-ob-step]').forEach((pane) => {
      const isActive = pane.dataset.obStep === String(step);
      pane.hidden = !isActive;
      if (isActive) {
        pane.classList.remove('is-entering');
        void pane.offsetWidth;
        pane.classList.add('is-entering');
      }
    });
    $('[data-ob-prev]').hidden = step === 1 || step === 'done';
    $('[data-ob-next]').hidden = step === 3 || step === 'done';
    $('[data-ob-finish]').hidden = step !== 3;
    $('[data-ob-close]').hidden = step !== 'done';
    $('[data-ob-skip]').hidden = step === 'done';
    const bodyEl = dialog.querySelector('.obs-onboard-body');
    if (bodyEl) bodyEl.scrollTo({ top: 0, behavior: 'smooth' });
    setStatus('');
  };

  const updateLiveCard = () => {
    const primaryArtist = selectedOshi[0] ? artistMap.get(selectedOshi[0]) : null;
    const card = $('[data-ob-live-card]');
    const accentHex = primaryArtist?.accentColor || '#9bb2dc';
    if (card) card.style.setProperty('--ob-accent', accentHex);
    dialog.style.setProperty('--ob-accent', accentHex);

    const nameVal = String($('[data-ob-name]')?.value || '').trim() || state.viewer?.displayName || 'Observer';
    const nameEl = $('[data-ob-preview-name]');
    if (nameEl) nameEl.textContent = nameVal;

    const uidText = String($('[data-ob-uid]')?.textContent || '').trim() || state.viewer?.observerUid || '------';
    const handleVal = String($('[data-ob-handle]')?.value || '').trim().replace(/^@+/, '');
    const routeEl = $('[data-ob-preview-route]');
    if (routeEl) {
      routeEl.textContent = `/${locale}/u/${handleVal || uidText}/ · ${config.baseCopy?.observerIdLabel || '观测号'} ${uidText}`;
    }

    const yearVal = $('[data-ob-year]')?.value || '';
    const sinceEl = $('[data-ob-preview-since]');
    if (sinceEl) {
      sinceEl.textContent = yearVal ? `SINCE ${yearVal}` : '';
      sinceEl.hidden = !yearVal;
    }

    const avEl = $('[data-ob-preview-avatar]');
    if (avEl) {
      avEl.replaceChildren();
      const src =
        selectedAvatar === 'upload' && uploadedAvatarData
          ? uploadedAvatarData
          : selectedAvatar && selectedAvatar !== 'keep'
            ? `/account-avatars/${selectedAvatar}.svg`
            : state.viewer?.avatarUrl || '';
      if (src) {
        const img = el('img');
        img.src = src;
        img.alt = '';
        avEl.append(img);
      } else {
        avEl.textContent = nameVal.slice(0, 1).toUpperCase();
      }
    }

    const tagsEl = $('[data-ob-preview-tags]');
    if (tagsEl) {
      tagsEl.replaceChildren();
      if (selectedOshi.length) {
        selectedOshi.slice(0, 3).forEach((id, i) => {
          tagsEl.append(
            el('span', i === 0 ? 'obs-onb-live-tag is-primary' : 'obs-onb-live-tag', artistMap.get(id)?.name || id),
          );
        });
      }
      if (selectedSongs.length) {
        const firstSong = songMap.get(selectedSongs[0]);
        if (firstSong) tagsEl.append(el('span', 'obs-onb-live-tag', `♪ ${firstSong.title}`));
      }
      if (!tagsEl.children.length) {
        tagsEl.append(el('span', 'obs-onb-live-tag', '选择主推后将实时点亮专属名片主题色'));
      }
    }
  };

  const renderPickers = () => {
    const oshiCount = $('[data-ob-oshi-count]');
    if (oshiCount) {
      oshiCount.textContent =
        locale === 'en'
          ? `${selectedOshi.length} / 5 · Click selected to set primary`
          : locale === 'ja'
            ? `${selectedOshi.length} / 5 · タップで最推しに設定`
            : `${selectedOshi.length} / 5 · 点击已选可设为主推`;
    }
    const songCount = $('[data-ob-songs-count]');
    if (songCount) {
      songCount.textContent =
        locale === 'en'
          ? `${selectedSongs.length} / 3 · Fuzzy search by title / artist`
          : locale === 'ja'
            ? `${selectedSongs.length} / 3 · 曲名・歌手名であいまい検索`
            : `${selectedSongs.length} / 3 · 支持繁简日汉字与歌手模糊搜`;
    }

    const oshiSel = $('[data-ob-oshi-selected]');
    if (oshiSel) {
      oshiSel.replaceChildren();
      selectedOshi.forEach((id, i) => {
        const info = artistMap.get(id);
        const chip = el('span', i === 0 ? 'pps-chip obs-ob-chip--primary' : 'pps-chip');
        const labelBtn = el('button', 'obs-ob-chip-promote', i === 0 ? `★ ${info?.name || id}` : info?.name || id);
        labelBtn.type = 'button';
        labelBtn.title = i === 0 ? '当前主推' : '点击设为首位主推';
        labelBtn.addEventListener('click', () => {
          if (i === 0) return;
          selectedOshi = [id, ...selectedOshi.filter((x) => x !== id)];
          renderPickers();
          renderArtistQuickList();
          renderSongQuickList();
        });
        const rm = el('button', '', '×');
        rm.type = 'button';
        rm.addEventListener('click', () => {
          selectedOshi = selectedOshi.filter((x) => x !== id);
          renderPickers();
          renderArtistQuickList();
          renderSongQuickList();
        });
        chip.append(labelBtn, rm);
        oshiSel.append(chip);
      });
    }

    const songSel = $('[data-ob-songs-selected]');
    if (songSel) {
      songSel.replaceChildren();
      selectedSongs.forEach((id) => {
        const info = songMap.get(id);
        const chip = el('span', 'pps-chip');
        chip.append(el('span', '', info ? `♪ ${info.title}` : id));
        const rm = el('button', '', '×');
        rm.type = 'button';
        rm.addEventListener('click', () => {
          selectedSongs = selectedSongs.filter((x) => x !== id);
          renderPickers();
          renderSongQuickList();
        });
        chip.append(rm);
        songSel.append(chip);
      });
    }

    const intWrap = $('[data-ob-interests]');
    if (intWrap) {
      intWrap.replaceChildren();
      for (const tag of config.interestTags || []) {
        const active = selectedInterests.includes(tag.id);
        const btn = el('button', 'pps-picker-btn', tag.label);
        btn.type = 'button';
        btn.setAttribute('aria-pressed', String(active));
        btn.addEventListener('click', () => {
          if (active) selectedInterests = selectedInterests.filter((t) => t !== tag.id);
          else if (selectedInterests.length < 8) selectedInterests.push(tag.id);
          renderPickers();
        });
        intWrap.append(btn);
      }
    }
    updateLiveCard();
  };

  const ARTIST_CATS = [
    { id: 'all', zh: '全部', ja: 'すべて', en: 'All' },
    { id: 'vwp', zh: 'V.W.P 魔女', ja: 'V.W.P', en: 'V.W.P' },
    { id: 'isotope', zh: '音乐的同位体', ja: '音楽的同位体', en: 'Isotopes' },
    { id: 'other', zh: 'SOLO 与其他', ja: 'ソロ・その他', en: 'Solo & Units' },
  ];

  const renderArtistCats = () => {
    const wrap = $('[data-ob-oshi-cats]');
    if (!wrap) return;
    wrap.replaceChildren();
    for (const cat of ARTIST_CATS) {
      const lbl = locale === 'ja' ? cat.ja : locale === 'en' ? cat.en : cat.zh;
      const btn = el('button', 'obs-ob-filter-tab', lbl);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(artistCategory === cat.id));
      btn.addEventListener('click', () => {
        artistCategory = cat.id;
        artistLimit = 18;
        renderArtistCats();
        renderArtistQuickList();
      });
      wrap.append(btn);
    }
  };

  const searchArtists = (queryStr) => {
    const qNorm = normalizeSearch(queryStr);
    const basePool = (catalog.artists || []).filter((a) => artistCategory === 'all' || a.groupCat === artistCategory);
    if (!qNorm) {
      const featuredIds = [
        'kaf', 'rim', 'harusaruhi', 'isekaijoucho', 'koko', 'vwp',
        'kafu', 'sekai', 'rime', 'coko', 'haru', 'asu', 'aru', 'ciel', 'kaika',
      ];
      const rank = new Map(featuredIds.map((id, i) => [id, i]));
      return [...basePool].sort((a, b) => {
        const ra = rank.has(a.id) ? rank.get(a.id) : 999;
        const rb = rank.has(b.id) ? rank.get(b.id) : 999;
        return ra - rb || a.name.localeCompare(b.name, locale);
      });
    }

    const tokens = qNorm.split(' ').filter(Boolean);
    const scored = new Map();
    for (const a of basePool) {
      let s = 0;
      if (a._normName === qNorm || a.id === qNorm) s = 140;
      else if (a._normName.startsWith(qNorm) || a._normRom.startsWith(qNorm)) s = 110;
      else if (a._normName.includes(qNorm)) s = 90;
      else if (a._normRom.includes(qNorm) || a._normSyn.includes(qNorm)) s = 75;
      else if (tokens.every((t) => a._normBlob.includes(t))) s = 65;
      if (s > 0) scored.set(a.id, { item: a, score: s });
    }
    if (artistFuse) {
      for (const hit of artistFuse.search(qNorm, { limit: 40 })) {
        if (artistCategory !== 'all' && hit.item.groupCat !== artistCategory) continue;
        const fuzzyScore = Math.round((1 - (hit.score ?? 0.5)) * 60);
        const existing = scored.get(hit.item.id);
        if (!existing || fuzzyScore > existing.score) {
          scored.set(hit.item.id, { item: hit.item, score: Math.max(fuzzyScore, existing?.score || 0) });
        }
      }
    }
    return [...scored.values()]
      .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, locale))
      .map((x) => x.item);
  };

  const renderArtistQuickList = () => {
    const box = $('[data-ob-oshi-results]');
    const foot = $('[data-ob-oshi-foot]');
    if (!box) return;
    box.replaceChildren();

    artistFullPool = searchArtists(artistQuery);
    if (!artistFullPool.length) {
      box.append(el('p', 'obs-ob-empty', '未找到匹配艺人，支持简体、繁体、日文汉字、假名与罗马音模糊搜索。'));
      if (foot) foot.hidden = true;
      return;
    }

    const slice = artistFullPool.slice(0, artistLimit);
    slice.forEach((artist) => {
      const isSelected = selectedOshi.includes(artist.id);
      const isPrimary = selectedOshi[0] === artist.id;
      const btn = el('button', 'obs-ob-artist-card');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(isSelected));
      if (artist.accentColor) btn.style.setProperty('--artist-accent', artist.accentColor);

      const av = el('span', 'obs-ob-artist-av');
      if (artist.cover) {
        const img = el('img');
        img.src = artist.cover;
        img.alt = '';
        img.loading = 'lazy';
        av.append(img);
      } else {
        av.textContent = (artist.name || '?').slice(0, 1);
      }
      const meta = el('span', 'obs-ob-artist-meta');
      meta.append(el('strong', '', isPrimary ? `★ ${artist.name}` : artist.name));
      if (artist.romanized && artist.romanized.toLowerCase() !== artist.name.toLowerCase()) {
        meta.append(el('small', '', artist.romanized));
      }
      btn.append(av, meta);
      btn.addEventListener('click', () => {
        if (selectedOshi.includes(artist.id)) {
          selectedOshi = selectedOshi.filter((x) => x !== artist.id);
        } else {
          if (selectedOshi.length >= 5) {
            setStatus('最多可选择 5 位艺人，点击已选芯片可移除或设为主推。');
            return;
          }
          selectedOshi.push(artist.id);
        }
        setStatus('');
        renderPickers();
        renderArtistQuickList();
        renderSongQuickList();
      });
      box.append(btn);
    });

    if (foot) {
      if (artistFullPool.length > artistLimit) {
        foot.textContent = `下滑自动加载更多艺人（${slice.length} / ${artistFullPool.length}）`;
        foot.hidden = false;
      } else {
        foot.hidden = true;
      }
    }
  };

  const searchSongs = (queryStr) => {
    const qNorm = normalizeSearch(queryStr);
    const oshiSet = new Set(selectedOshi);
    const featuredIds = [
      'kaf-kako-wo-kurau', 'kaf-majo', 'kaf-hinadori', 'kaf-fukakai',
      'rim-shokuchuu-shokubutsu', 'isekaijoucho-sirius-no-shinzou',
      'harusaruhi-gyakuten', 'koko-the-last-bullet',
    ];
    const featuredRank = new Map(featuredIds.map((id, i) => [id, i]));
    const isVariant = (title) => /(?:instrumental|off vocal|inst\.?|karaoke|tv size|short ver|remix|\blive\b)/i.test(title || '');
    const stripFeat = (normTitle) => normTitle.replace(/\bfeat\b.*$/u, '').trim();

    if (!qNorm) {
      if (selectedOshi.length > 0) {
        const primaryId = selectedOshi[0];
        const oshiSongs = (catalog.songs || []).filter((s) => (s.artistIds || []).some((id) => oshiSet.has(id)));
        oshiSongs.sort((a, b) => {
          const aFeat = featuredRank.has(a.id) ? 0 : 1;
          const bFeat = featuredRank.has(b.id) ? 0 : 1;
          const aPrim = (a.artistIds || []).includes(primaryId) ? 0 : 1;
          const bPrim = (b.artistIds || []).includes(primaryId) ? 0 : 1;
          const aVar = isVariant(a.title) ? 1 : 0;
          const bVar = isVariant(b.title) ? 1 : 0;
          const aSolo = (a.artistIds || []).length === 1 ? 0 : 1;
          const bSolo = (b.artistIds || []).length === 1 ? 0 : 1;
          return (
            aPrim - bPrim ||
            aVar - bVar ||
            aFeat - bFeat ||
            aSolo - bSolo ||
            (b.releaseDate || '').localeCompare(a.releaseDate || '')
          );
        });
        const seen = new Set(oshiSongs.map((s) => s.id));
        const fallback = featuredIds.map((id) => songMap.get(id)).filter((s) => s && !seen.has(s.id));
        return [...oshiSongs, ...fallback];
      }
      const feat = featuredIds.map((id) => songMap.get(id)).filter(Boolean);
      const featSet = new Set(feat.map((s) => s.id));
      return [...feat, ...(catalog.songs || []).filter((s) => !featSet.has(s.id))];
    }

    const tokens = qNorm.split(' ').filter(Boolean);
    const scored = new Map();
    for (const s of catalog.songs || []) {
      let score = 0;
      const artistCount = (s.artistIds || []).length;
      const primaryArtist = s.artistIds?.[0] ? artistMap.get(s.artistIds[0]) : null;
      const primaryArtistNorm = primaryArtist?._normBlob || '';
      const coreTitle = stripFeat(s._normTitle);
      if (coreTitle === qNorm || s._normTitle === qNorm) score = 165;
      else if (coreTitle.startsWith(qNorm) || s._normRom.startsWith(qNorm)) score = 135;
      else if (coreTitle.includes(qNorm)) score = 112;
      else if (s._normRom.includes(qNorm)) score = 96;
      else if (tokens.length > 1 && tokens.every((t) => s._normBlob.includes(t))) {
        const hasTitleHit = tokens.some((t) => coreTitle.includes(t) || s._normRom.includes(t));
        score = hasTitleHit ? 142 : 76;
      } else if (s._normArtist.includes(qNorm)) {
        score = 88;
        if (artistCount === 1) score += 32;
        else if (primaryArtistNorm.includes(qNorm)) score += 16;
      } else if (s._normTitle.includes(qNorm)) {
        score = 78;
      }
      if (score > 0) {
        if (isVariant(s.title)) score -= 32;
        if (featuredRank.has(s.id)) score += 10;
        if ((s.artistIds || []).some((id) => oshiSet.has(id))) score += 6;
        scored.set(s.id, { item: s, score });
      }
    }
    if (songFuse && (tokens.length === 1 || scored.size === 0)) {
      for (const hit of songFuse.search(qNorm, { limit: 60 })) {
        let fuzzyScore = Math.round((1 - (hit.score ?? 0.5)) * 68);
        if (isVariant(hit.item.title)) fuzzyScore -= 28;
        if ((hit.item.artistIds || []).length === 1) fuzzyScore += 8;
        if ((hit.item.artistIds || []).some((id) => oshiSet.has(id))) fuzzyScore += 6;
        const existing = scored.get(hit.item.id);
        if (!existing || fuzzyScore > existing.score) {
          scored.set(hit.item.id, { item: hit.item, score: Math.max(fuzzyScore, existing?.score || 0) });
        }
      }
    }
    return [...scored.values()]
      .sort((a, b) => b.score - a.score || (b.item.releaseDate || '').localeCompare(a.item.releaseDate || ''))
      .map((x) => x.item);
  };

  const renderSongQuickList = () => {
    const box = $('[data-ob-songs-results]');
    const foot = $('[data-ob-songs-foot]');
    const hintEl = $('[data-ob-songs-hint]');
    if (!box) return;
    box.replaceChildren();

    songFullPool = searchSongs(songQuery);
    const qNorm = normalizeSearch(songQuery);
    if (hintEl) {
      if (qNorm) {
        hintEl.textContent = `模糊匹配到 ${songFullPool.length} 首曲目（回车可快选第一首）`;
        hintEl.hidden = songFullPool.length === 0;
      } else if (selectedOshi.length > 0) {
        const primaryName = artistMap.get(selectedOshi[0])?.name || '';
        hintEl.textContent = primaryName ? `已根据你选择的主推「${primaryName}」智能推荐代表曲` : '';
        hintEl.hidden = !primaryName;
      } else {
        hintEl.textContent = '站内经典入门曲 · 支持搜歌名、歌手、繁简日汉字或罗马音';
        hintEl.hidden = false;
      }
    }

    if (!songFullPool.length) {
      box.append(el('p', 'obs-ob-empty', '未找到匹配曲目，可试试模糊搜索“花谱 不可解”“理芽 食虫”或罗马音。'));
      if (foot) foot.hidden = true;
      return;
    }

    const slice = songFullPool.slice(0, songLimit);
    slice.forEach((song) => {
      const isSelected = selectedSongs.includes(song.id);
      const btn = el('button', 'obs-ob-song-row');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(isSelected));
      const main = el('span', 'obs-ob-song-row__main');
      main.append(el('strong', '', song.title));
      const subParts = [
        song.primaryArtistName,
        song.releaseDate ? String(song.releaseDate).slice(0, 4) : '',
      ].filter(Boolean);
      if (subParts.length) main.append(el('small', '', subParts.join(' · ')));
      const stateTag = el('span', 'obs-ob-song-row__badge', isSelected ? '已选 ✓' : '+ 选入');
      btn.append(main, stateTag);
      btn.addEventListener('click', () => {
        if (selectedSongs.includes(song.id)) {
          selectedSongs = selectedSongs.filter((x) => x !== song.id);
        } else {
          if (selectedSongs.length >= 3) {
            setStatus('最多可选择 3 首代表曲，先取消一首再选吧。');
            return;
          }
          selectedSongs.push(song.id);
        }
        setStatus('');
        renderPickers();
        renderSongQuickList();
      });
      box.append(btn);
    });

    if (foot) {
      if (songFullPool.length > songLimit) {
        foot.textContent = `下滑自动加载更多曲目（${slice.length} / ${songFullPool.length}）`;
        foot.hidden = false;
      } else {
        foot.hidden = true;
      }
    }
  };

  // Auto-load on scroll for both Artist grid and Song list (no ugly load-more buttons)
  $('[data-ob-oshi-results]')?.addEventListener(
    'scroll',
    (e) => {
      const box = e.currentTarget;
      if (artistLimit >= artistFullPool.length) return;
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 72) {
        artistLimit += 24;
        renderArtistQuickList();
      }
    },
    { passive: true },
  );

  $('[data-ob-songs-results]')?.addEventListener(
    'scroll',
    (e) => {
      const box = e.currentTarget;
      if (songLimit >= songFullPool.length) return;
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 72) {
        songLimit += 24;
        renderSongQuickList();
      }
    },
    { passive: true },
  );

  // Location cascading selects
  $('[data-ob-loc-country]')?.addEventListener('change', (e) => {
    void loadSubdivisionsAndCities(e.target.value, '');
  });
  $('[data-ob-loc-area]')?.addEventListener('change', (e) => {
    const cCode = $('[data-ob-loc-country]')?.value || '';
    void loadCitiesOnly(cCode, e.target.value);
  });
  $('[data-ob-loc-city]')?.addEventListener('change', syncRegionHiddenFromSelects);

  const openWizard = async ({ forcePreview = false } = {}) => {
    if (dialog.open) return;
    if (!forcePreview && state.auth === 'checking') {
      await refreshAuth().catch(() => {});
    }
    previewMode = forcePreview || !state.viewer;
    await Promise.all([loadCatalog(), loadCountries()]);

    artistCategory = 'all';
    artistQuery = '';
    artistLimit = 18;
    songQuery = '';
    songLimit = 16;
    uploadedAvatarData = '';
    lastAvatarFile = null;
    const recropBtn = $('[data-ob-avatar-recrop]');
    if (recropBtn) recropBtn.hidden = true;
    const avatarTip = $('[data-ob-avatar-tip]');
    if (avatarTip) avatarTip.hidden = true;
    const oshiInput = $('[data-ob-oshi-search]');
    const songInput = $('[data-ob-songs-search]');
    if (oshiInput) oshiInput.value = '';
    if (songInput) songInput.value = '';
    if ($('[data-ob-oshi-clear]')) $('[data-ob-oshi-clear]').hidden = true;
    if ($('[data-ob-songs-clear]')) $('[data-ob-songs-clear]').hidden = true;

    const setLinkField = (k, val) => {
      const inp = dialog.querySelector(`[data-ob-link="${k}"]`);
      if (inp) inp.value = val || '';
    };

    if (previewMode) {
      $('[data-ob-uid]').textContent = state.viewer?.observerUid || '202618';
      $('[data-ob-name]').value = state.viewer?.displayName || '新晋观测者';
      $('[data-ob-handle]').value = '';
      $('[data-ob-bio]').value = '';
      $('[data-ob-public]').checked = true;
      selectedOshi = [];
      selectedSongs = [];
      selectedInterests = ['music_lyrics', 'lore_research'];
      $('[data-ob-year]').value = '2024';
      $('[data-ob-source]').value = 'bilibili';
      $('[data-ob-region]').value = '';
      if ($('[data-ob-region-preview]')) $('[data-ob-region-preview]').textContent = '';
      for (const k of LINK_KEYS) setLinkField(k, '');
      selectedAvatar = 'preset-1';
    } else {
      try {
        const current = await api('/api/account/public-profile');
        $('[data-ob-uid]').textContent = current.observerUid || state.viewer.observerUid || '------';
        $('[data-ob-name]').value = current.displayName || state.viewer.displayName || '';
        $('[data-ob-handle]').value = current.handle || '';
        $('[data-ob-bio]').value = current.bio || '';
        $('[data-ob-public]').checked = current.profilePublic !== false;
        selectedOshi = [...(current.observerProfile?.oshiIds || [])];
        selectedSongs = [...(current.observerProfile?.favoriteSongIds || [])];
        selectedInterests = [...(current.observerProfile?.interestTags || [])];
        $('[data-ob-year]').value = current.observerProfile?.fandomSinceYear
          ? String(current.observerProfile.fandomSinceYear)
          : '';
        $('[data-ob-source]').value = current.observerProfile?.discoverySource || '';
        const existingRegion = current.observerProfile?.regionCode || '';
        $('[data-ob-region]').value = existingRegion;
        if ($('[data-ob-region-preview]')) {
          $('[data-ob-region-preview]').textContent = existingRegion ? `当前：${existingRegion}` : '';
        }
        for (const k of LINK_KEYS) setLinkField(k, current.links?.[k] || '');
      } catch {
        $('[data-ob-uid]').textContent = state.viewer.observerUid || '------';
        $('[data-ob-name]').value = state.viewer.displayName || '';
      }
      selectedAvatar = 'keep';
    }
    dialog.querySelectorAll('[data-ob-avatar]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.obAvatar === selectedAvatar));
    });
    const uploadLabel = $('[data-ob-avatar-upload-label]');
    if (uploadLabel) uploadLabel.dataset.active = 'false';

    step = 1;
    renderArtistCats();
    renderPickers();
    renderArtistQuickList();
    renderSongQuickList();
    renderStep();
    if (typeof dialog.showModal === 'function') dialog.showModal();
  };

  // Click step pills to jump between 1..3
  dialog.querySelectorAll('[data-ob-dot]').forEach((dot) => {
    dot.addEventListener('click', () => {
      if (step === 'done') return;
      const target = Number(dot.dataset.obDot);
      if (target >= 1 && target <= 3) {
        step = target;
        renderStep();
      }
    });
  });

  // Avatar preset buttons
  dialog.querySelectorAll('[data-ob-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedAvatar = btn.dataset.obAvatar || 'keep';
      uploadedAvatarData = '';
      lastAvatarFile = null;
      dialog.querySelectorAll('[data-ob-avatar]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      const uploadLabel = $('[data-ob-avatar-upload-label]');
      if (uploadLabel) uploadLabel.dataset.active = 'false';
      const recropBtn = $('[data-ob-avatar-recrop]');
      if (recropBtn) recropBtn.hidden = true;
      const tip = $('[data-ob-avatar-tip]');
      if (tip) tip.hidden = true;
      updateLiveCard();
    });
  });

  // Custom avatar file upload — uses the exact same interactive circular cropper as Account Profile
  const openInteractiveAvatarCrop = async (file) => {
    if (!file) return;
    const tip = $('[data-ob-avatar-tip]');
    const recropBtn = $('[data-ob-avatar-recrop]');
    try {
      let dataUrl = null;
      try {
        const runtime = await loadSiteComponents();
        if (typeof runtime?.openAvatarCropDialog === 'function') {
          dataUrl = await runtime.openAvatarCropDialog(file, { locale, container: dialog });
          if (!dataUrl) return; // user cancelled cropper
        } else {
          dataUrl = await cropAvatarFileToDataUrl(file);
        }
      } catch (err) {
        if (err?.message === 'invalid_image') throw err;
        dataUrl = await cropAvatarFileToDataUrl(file);
      }
      if (!dataUrl) return;
      lastAvatarFile = file;
      selectedAvatar = 'upload';
      uploadedAvatarData = dataUrl;
      dialog.querySelectorAll('[data-ob-avatar]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      const uploadLabel = $('[data-ob-avatar-upload-label]');
      if (uploadLabel) uploadLabel.dataset.active = 'true';
      if (recropBtn) recropBtn.hidden = false;
      if (tip) {
        tip.textContent = `✓ 已裁切并应用自定义头像「${file.name}」`;
        tip.hidden = false;
      }
      updateLiveCard();
    } catch {
      if (tip) {
        tip.textContent = '无法读取该图片，请选择 5 MB 以内的 PNG / JPG / WebP 格式。';
        tip.hidden = false;
      }
    }
  };

  $('[data-ob-avatar-file]')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await openInteractiveAvatarCrop(file);
  });

  $('[data-ob-avatar-recrop]')?.addEventListener('click', () => {
    if (lastAvatarFile) void openInteractiveAvatarCrop(lastAvatarFile);
  });

  // Live handle check
  $('[data-ob-handle]')?.addEventListener('input', (e) => {
    const val = String(e.target.value || '').trim().replace(/^@+/, '');
    const hint = $('[data-ob-handle-hint]');
    window.clearTimeout(handleTimer);
    if (!val) {
      if (hint) hint.textContent = '';
      return;
    }
    if (previewMode) {
      const valid = /^[a-z0-9][a-z0-9_-]{1,22}[a-z0-9]$/.test(val.toLowerCase());
      if (hint) {
        hint.textContent = valid
          ? '✓ 格式合规，预览模式可用'
          : '需为 3–24 位小写字母/数字/_/-，首尾不可为符号';
      }
      return;
    }
    handleTimer = window.setTimeout(async () => {
      try {
        const res = await api(`/api/account/public-profile/handle-check?handle=${encodeURIComponent(val)}`);
        if (hint) hint.textContent = res.available ? '✓ 用户名可用' : `不可用 (${res.code})`;
      } catch {}
    }, 280);
  });

  const oshiSearchInput = $('[data-ob-oshi-search]');
  const oshiClearBtn = $('[data-ob-oshi-clear]');
  oshiSearchInput?.addEventListener('input', (e) => {
    artistQuery = e.target.value || '';
    artistLimit = 24;
    if (oshiClearBtn) oshiClearBtn.hidden = !artistQuery;
    renderArtistQuickList();
  });
  oshiClearBtn?.addEventListener('click', () => {
    artistQuery = '';
    artistLimit = 18;
    if (oshiSearchInput) oshiSearchInput.value = '';
    oshiClearBtn.hidden = true;
    renderArtistQuickList();
    oshiSearchInput?.focus();
  });

  const songSearchInput = $('[data-ob-songs-search]');
  const songClearBtn = $('[data-ob-songs-clear]');
  songSearchInput?.addEventListener('input', (e) => {
    songQuery = e.target.value || '';
    songLimit = 18;
    if (songClearBtn) songClearBtn.hidden = !songQuery;
    renderSongQuickList();
  });
  songSearchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && songFullPool.length > 0) {
      e.preventDefault();
      const first = songFullPool[0];
      if (!selectedSongs.includes(first.id) && selectedSongs.length < 3) {
        selectedSongs.push(first.id);
        renderPickers();
        renderSongQuickList();
      }
    }
  });
  songClearBtn?.addEventListener('click', () => {
    songQuery = '';
    songLimit = 16;
    if (songSearchInput) songSearchInput.value = '';
    songClearBtn.hidden = true;
    renderSongQuickList();
    songSearchInput?.focus();
  });

  $('[data-ob-prev]')?.addEventListener('click', () => {
    if (typeof step === 'number' && step > 1) {
      step -= 1;
      renderStep();
    }
  });
  $('[data-ob-next]')?.addEventListener('click', () => {
    if (typeof step === 'number' && step < 3) {
      step += 1;
      renderStep();
    }
  });

  $('[data-ob-skip]')?.addEventListener('click', async () => {
    clearOnboardingQuery();
    if (!previewMode) {
      try {
        sessionStorage.setItem(SESSION_DISMISS_KEY, state.viewer?.userId || '1');
        await api('/api/account/public-profile/onboarding', { method: 'POST', body: { action: 'skip' } });
        await refreshAuth(true);
      } catch {}
    }
    dialog.close();
  });

  $('[data-ob-close]')?.addEventListener('click', () => {
    clearOnboardingQuery();
    dialog.close();
  });

  const readLinksPayload = () => {
    const out = {};
    let hasAny = false;
    for (const k of LINK_KEYS) {
      const val = String(dialog.querySelector(`[data-ob-link="${k}"]`)?.value || '').trim();
      if (val) {
        out[k] = val;
        hasAny = true;
      }
    }
    return hasAny ? out : undefined;
  };

  const renderDoneMeta = (canonical, uid) => {
    const cleanPath = `/${locale}/u/${encodeURIComponent(canonical)}/`;
    const isLocalHost = /^(?:127\.0\.0\.1|localhost)$/i.test(window.location.hostname);
    shareProfileUrl = isLocalHost ? `${window.location.origin}${cleanPath}` : `https://kamitsubaki.wiki${cleanPath}`;
    const routeEl = $('[data-ob-done-route]');
    if (routeEl) {
      routeEl.textContent = `kamitsubaki.wiki/${locale}/u/${canonical}/ · 观测号 ${uid || '------'}`;
    }
    const copyBtn = $('[data-ob-copy-route]');
    const copyLabel = $('[data-ob-copy-label]');
    if (copyBtn) copyBtn.dataset.copied = 'false';
    if (copyLabel) {
      copyLabel.textContent = locale === 'en' ? 'Copy URL' : locale === 'ja' ? 'URLコピー' : '复制网址';
    }
    const viewLink = $('[data-ob-view-link]');
    if (viewLink) viewLink.href = cleanPath;
    const studioLink = $('[data-ob-studio-link]');
    if (studioLink) studioLink.href = `${cleanPath}?edit=1`;
  };

  $('[data-ob-copy-route]')?.addEventListener('click', async () => {
    if (!shareProfileUrl) return;
    const copyBtn = $('[data-ob-copy-route]');
    const copyLabel = $('[data-ob-copy-label]');
    try {
      await navigator.clipboard.writeText(shareProfileUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareProfileUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      dialog.append(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }
    if (copyBtn) copyBtn.dataset.copied = 'true';
    if (copyLabel) {
      copyLabel.textContent = locale === 'en' ? 'Copied!' : locale === 'ja' ? 'コピー済み' : '已复制，快去分享！';
    }
    setStatus(
      locale === 'en'
        ? `Copied link: ${shareProfileUrl}`
        : locale === 'ja'
          ? `URLをコピーしました：${shareProfileUrl}`
          : `已复制主页网址：${shareProfileUrl}`,
    );
    window.clearTimeout(copyFeedbackTimer);
    copyFeedbackTimer = window.setTimeout(() => {
      if (copyBtn) copyBtn.dataset.copied = 'false';
      if (copyLabel) {
        copyLabel.textContent = locale === 'en' ? 'Copy URL' : locale === 'ja' ? 'URLコピー' : '复制网址';
      }
    }, 2200);
  });

  $('[data-ob-finish]')?.addEventListener('click', async () => {
    if (previewMode) {
      const previewHandle =
        String($('[data-ob-handle]')?.value || '').trim().replace(/^@+/, '') || 'link_kaf';
      renderDoneMeta(previewHandle, $('[data-ob-uid]')?.textContent || '202618');
      clearOnboardingQuery();
      step = 'done';
      renderStep();
      setStatus('预览演示完成（未改写任何真实账号数据）');
      return;
    }
    setStatus(c.saving);
    try {
      const primaryArtist = artistMap.get(selectedOshi[0]);
      const yearRaw = $('[data-ob-year]')?.value || '';
      const links = readLinksPayload();
      const updated = await api('/api/account/public-profile/onboarding', {
        method: 'POST',
        body: {
          action: 'complete',
          displayName: String($('[data-ob-name]')?.value || '').trim() || undefined,
          avatar: selectedAvatar,
          ...(selectedAvatar === 'upload' && uploadedAvatarData ? { avatarData: uploadedAvatarData } : {}),
          handle: String($('[data-ob-handle]')?.value || '').trim() || undefined,
          bio: String($('[data-ob-bio]')?.value || '').trim(),
          ...(links ? { links } : {}),
          profilePublic: Boolean($('[data-ob-public]')?.checked),
          accentColor: primaryArtist?.accentColor || undefined,
          observerProfile: {
            primaryOshiId: selectedOshi[0] || '',
            oshiIds: selectedOshi,
            favoriteSongIds: selectedSongs,
            fandomSinceYear: yearRaw ? Number(yearRaw) : null,
            discoverySource: $('[data-ob-source]')?.value || '',
            interestTags: selectedInterests,
            regionCode: String($('[data-ob-region]')?.value || '').trim(),
          },
        },
      });
      const canonical = updated?.canonicalIdentifier || updated?.observerUid || '';
      if (canonical) renderDoneMeta(canonical, updated?.observerUid || $('[data-ob-uid]')?.textContent || '');
      sessionStorage.setItem(SESSION_DISMISS_KEY, state.viewer?.userId || '1');
      clearOnboardingQuery();
      await refreshAuth(true);
      window.dispatchEvent(new CustomEvent('kamitsubaki-onboarding-completed'));
      step = 'done';
      renderStep();
    } catch (err) {
      setStatus(`保存失败：${err?.message || '请检查输入格式（如外链链接或用户名）'}`);
    }
  });

  $('[data-ob-name]')?.addEventListener('input', updateLiveCard);
  $('[data-ob-year]')?.addEventListener('change', updateLiveCard);
  $('[data-ob-handle]')?.addEventListener('input', updateLiveCard);

  const maybeAutoTrigger = () => {
    const obParam = (new URLSearchParams(window.location.search).get('onboarding') || '').toLowerCase();
    if (!queryTriggered && ['1', 'true', 'preview', 'demo'].includes(obParam)) {
      const explicitPreview = obParam === 'preview' || obParam === 'demo';
      if (!explicitPreview && state.auth === 'checking') return;
      queryTriggered = true;
      void openWizard({ forcePreview: explicitPreview });
      return;
    }
    if (!state.viewer || state.viewer.onboardingStatus !== 'pending') return;
    if (sessionStorage.getItem(SESSION_DISMISS_KEY) === state.viewer.userId) return;
    if (window.location.pathname.includes('/auth/')) return;
    void openWizard();
  };

  window.addEventListener('kamitsubaki-account-state', maybeAutoTrigger);
  window.addEventListener('kamitsubaki-open-onboarding', (ev) => {
    const forcePreview = Boolean(ev?.detail?.preview);
    void openWizard({ forcePreview });
  });
  maybeAutoTrigger();
  if (['1', 'true'].includes((new URLSearchParams(window.location.search).get('onboarding') || '').toLowerCase())) {
    window.setTimeout(() => {
      if (!queryTriggered) {
        queryTriggered = true;
        void openWizard({ forcePreview: !state.viewer });
      }
    }, 1000);
  }
}
