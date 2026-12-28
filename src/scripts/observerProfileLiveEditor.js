import { iconMarkup } from '../lib/icons.mjs';
import { PASSPORT_KEY } from '../lib/observerPassport.mjs';
import '../styles/observerProfileLiveEditor.css';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

const PRESET_ACCENTS = [
  { hex: '#d9778b', name: '花譜玫瑰' },
  { hex: '#8aa4d6', name: '情緒幽蓝' },
  { hex: '#e06b6b', name: '理芽赤霞' },
  { hex: '#f0945d', name: '春猿火橙' },
  { hex: '#a48ae0', name: '幸祜紫曜' },
  { hex: '#5fc4b2', name: '神椿翡翠' },
];

const VIS_LABELS_ZH = {
  showBioAndLinks: '简介与社交外链',
  showBadges: '身份徽章（站长/协力/赞助）',
  showPassportOshi: '主推、本命曲与 3D 唱片架',
  showShowcases: '全部展示架模块',
  showContributions: '全站共建履历',
  showHeatmap: '近 52 周活跃热力图',
  showPublicLists: '公开书库歌单',
  showJoinedAt: '加入观测站日期',
  showRegion: '在侧栏展示常驻地区',
  allowSearchIndexing: '允许搜索引擎收录主页',
};

const HANDLE_FEEDBACK_ZH = {
  available: '✓ 用户名可用',
  owned_by_self: '当前使用中',
  reclaimable_by_self: '✓ 你的历史用户名，可直接切回',
  handle_taken: '已被其他观测者占用',
  handle_recently_used: '处于 90 天防抢注保护期',
  handle_reserved: '系统或官方艺人保留词',
  handle_needs_letter: '须含至少 1 个英文字母',
  handle_too_short: '至少需要 3 个字符',
  handle_too_long: '最多 24 个字符',
  invalid_handle_format: '仅限小写字母/数字/_/-',
  handle_cooldown_active: '用户名修改冷却中（每 30 天 1 次）',
};

/**
 * Mounts the 대厂-style WYSIWYG In-Place Live Profile Studio directly on /{locale}/u/{id}.
 */
export async function startLiveProfileStudio({
  root,
  apiBase,
  locale,
  config,
  catalogMaps,
  basePayload,
  renderLive,
  showToast,
  onExit,
}) {
  const apiFetch = async (path, options = {}) => {
    const res = await fetch(`${apiBase.replace(/\/$/, '')}${path}`, {
      method: options.method || 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error?.code || json?.error?.message || `HTTP ${res.status}`);
    }
    return json?.data ?? json;
  };

  // Fetch full owner studio state + full catalog backgrounds for instant in-place picking
  const [studioData, rawCatalog, galleryExtra] = await Promise.all([
    apiFetch('/api/account/public-profile'),
    fetch(`/${locale}/labs/passport-catalog.json`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})),
    fetch(`${apiBase.replace(/\/$/, '')}/api/gallery/items?offset=0`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .catch(() => ({ items: [] })),
  ]);

  const backgrounds = [...(rawCatalog.backgrounds || [])];
  const seenSrc = new Set(backgrounds.map((b) => b.src));
  for (const item of galleryExtra.items || []) {
    const src = item.src || item.thumb || '';
    if (src && !seenSrc.has(src)) {
      seenSrc.add(src);
      backgrounds.unshift({
        id: item.id,
        src,
        title: item.title || item.character || '图库作品',
        credit: item.sourceTitle || item.author || '',
      });
    }
  }

  const allArtists = [...catalogMaps.artists.values()];
  const allSongs = [...catalogMaps.songs.values()];
  const allReleases = catalogMaps.releaseList || [...catalogMaps.releases.values()];
  const allLives = [...catalogMaps.lives.values()];
  const allSearchableEntities = [
    ...allArtists.map((a) => ({ entityId: a.id, path: a.url, title: a.name, category: a.entityType || 'ARTIST', cover: a.cover || '' })),
    ...allSongs.map((s) => ({ entityId: s.id, path: s.url, title: s.title, category: 'SONG', cover: s.cover || '' })),
    ...allReleases.map((r) => ({ entityId: r.id, path: r.url, title: r.title, category: 'RELEASE', cover: r.cover || '' })),
    ...allLives.map((l) => ({ entityId: l.id, path: l.url, title: l.title, category: 'LIVE', cover: l.cover || '' })),
  ];

  // Live working draft cloned from server owner state
  const draft = {
    observerUid: studioData.observerUid,
    handle: studioData.handle || '',
    profilePublic: Boolean(studioData.profilePublic),
    accentColor: studioData.accentColor || '',
    banner: {
      mode: 'clean',
      galleryItemId: '',
      imageUrl: '',
      sourceTitle: '',
      artistCredit: '',
      focusY: 50,
      dim: 42,
      ...(studioData.banner || {}),
    },
    visibility: { ...(studioData.visibility || {}) },
    observerProfile: {
      primaryOshiId: '',
      oshiIds: [],
      favoriteSongIds: [],
      attendedLiveIds: [],
      fandomSinceYear: null,
      discoverySource: '',
      interestTags: [],
      regionCode: '',
      originStory: '',
      passportSync: {},
      ...(studioData.observerProfile || {}),
    },
    showcases: Array.isArray(studioData.showcases) ? structuredClone(studioData.showcases) : [],
    libraryLists: Array.isArray(studioData.libraryLists) ? structuredClone(studioData.libraryLists) : [],
  };
  if (!draft.observerProfile.passportSync || typeof draft.observerProfile.passportSync !== 'object') {
    draft.observerProfile.passportSync = {};
  }
  if (!Array.isArray(draft.observerProfile.passportSync.featuredReleaseIds)) {
    draft.observerProfile.passportSync.featuredReleaseIds = [];
  }

  let dirty = false;
  let saving = false;
  let visitorPreview = false;
  let deviceMode = 'desktop';
  /** @type {null | { kind: 'identity' | 'banner' | 'observer' | 'module' | 'add', moduleIndex?: number }} */
  let activeInspector = null;
  let handleTimer = null;

  const markDirty = () => {
    dirty = true;
    syncTopBar();
    pushPreviewToCanvas();
  };

  /**
   * Project live draft into the exact public-profile payload shape so the real page
   * re-renders 1:1 with zero latency!
   */
  const buildLivePayload = () => {
    const base = structuredClone(basePayload);
    const p = base.profile;
    const vis = draft.visibility;

    p.observerUid = draft.observerUid;
    p.handle = draft.handle || null;
    p.canonicalIdentifier = draft.handle || draft.observerUid;
    p.profilePublic = draft.profilePublic;
    p.accentColor = draft.accentColor || '';
    p.banner = { ...draft.banner };

    if (!vis.showBioAndLinks) {
      p.bio = '';
      p.links = {};
    }
    if (!vis.showBadges) p.badges = null;
    if (!vis.showJoinedAt) p.joinedAt = null;
    if (!vis.showContributions) p.contributions = null;
    else if (p.contributions && !vis.showHeatmap) p.contributions.heatmap = {};

    const obs = draft.observerProfile;
    p.observerProfile =
      vis.showPassportOshi !== false
        ? {
            primaryOshiId: obs.primaryOshiId || obs.oshiIds?.[0] || '',
            oshiIds: obs.oshiIds || [],
            favoriteSongIds: obs.favoriteSongIds || [],
            featuredReleaseIds: obs.passportSync?.featuredReleaseIds || [],
            attendedLiveIds: obs.attendedLiveIds || [],
            fandomSinceYear: obs.fandomSinceYear || null,
            interestTags: obs.interestTags || [],
            regionCode: vis.showRegion ? obs.regionCode || '' : '',
            originStory: obs.originStory || '',
          }
        : null;

    // Resolve public lists for live preview
    const existingListMap = new Map((basePayload.profile.publicLists || []).map((l) => [l.id, l]));
    const resolvedPublicLists = draft.libraryLists
      .filter((l) => l.isPublic)
      .map((l) => existingListMap.get(l.id) || { id: l.id, name: l.name, description: l.description || '', itemCount: l.itemCount || 0, items: [] });
    p.publicLists = vis.showPublicLists !== false ? resolvedPublicLists : [];

    const visibleModules = vis.showShowcases === false
      ? []
      : draft.showcases
          .map((mod, idx) => ({
            ...mod,
            __studioIdx: idx,
            resolvedLists:
              mod.moduleType === 'lists'
                ? (mod.config?.listIds || []).map((id) => resolvedPublicLists.find((l) => l.id === id)).filter(Boolean)
                : undefined,
          }))
          .filter((mod) => (!visitorPreview ? true : mod.enabled !== false));

    p.showcases = visibleModules;
    base.isOwner = true;
    return base;
  };

  // =========================================================================
  // Top Floating Studio Bar + Right Inspector Drawer
  // =========================================================================
  const bar = el('div', 'obs-studio-bar');
  bar.setAttribute('data-ui-custom', '');

  const leftGroup = el('div', 'obs-studio-bar__group');
  const brand = el('span', 'obs-studio-bar__brand');
  brand.innerHTML = `<i class="obs-studio-dot" aria-hidden="true"></i><span>所见即所得装修</span>`;
  const scoreBadge = el('span', 'obs-studio-bar__score', `档案 ${Number(studioData.completeness?.score || 0)}%`);
  const dirtyBadge = el('span', 'obs-studio-dirty', '有未保存更改');
  dirtyBadge.hidden = true;
  leftGroup.append(brand, scoreBadge, dirtyBadge);

  const midGroup = el('div', 'obs-studio-bar__group');
  const btnIdentity = el('button', 'obs-studio-pill');
  btnIdentity.type = 'button';
  btnIdentity.innerHTML = `${iconMarkup('user-round', { width: 13, height: 13 })}<span>身份与隐私</span>`;
  const btnBanner = el('button', 'obs-studio-pill');
  btnBanner.type = 'button';
  btnBanner.innerHTML = `${iconMarkup('images', { width: 13, height: 13 })}<span>横幅与主题色</span>`;
  const btnObserver = el('button', 'obs-studio-pill');
  btnObserver.type = 'button';
  btnObserver.innerHTML = `${iconMarkup('music', { width: 13, height: 13 })}<span>主推与 3D 唱片</span>`;
  const btnAdd = el('button', 'obs-studio-pill');
  btnAdd.type = 'button';
  btnAdd.innerHTML = `${iconMarkup('plus', { width: 13, height: 13 })}<span>添加展柜</span>`;
  midGroup.append(btnIdentity, btnBanner, btnObserver, btnAdd);

  const rightGroup = el('div', 'obs-studio-bar__group');
  const deviceSeg = el('div', 'obs-studio-seg');
  const btnDesktop = el('button', '', '桌面');
  btnDesktop.type = 'button';
  const btnMobile = el('button', '', '手机');
  btnMobile.type = 'button';
  deviceSeg.append(btnDesktop, btnMobile);

  const btnVisitor = el('button', 'obs-studio-pill');
  btnVisitor.type = 'button';
  btnVisitor.innerHTML = `${iconMarkup('globe', { width: 13, height: 13 })}<span>访客视角</span>`;

  const btnExit = el('button', 'obs-studio-pill', '退出');
  btnExit.type = 'button';

  const btnSave = el('button', 'obs-studio-pill obs-studio-pill--primary');
  btnSave.type = 'button';
  btnSave.innerHTML = `${iconMarkup('check', { width: 13, height: 13 })}<span>保存发布</span>`;

  rightGroup.append(deviceSeg, btnVisitor, btnExit, btnSave);
  bar.append(leftGroup, midGroup, rightGroup);

  const inspector = el('aside', 'obs-inspector');
  inspector.setAttribute('data-ui-custom', '');
  inspector.hidden = true;
  const inspHead = el('div', 'obs-inspector__head');
  const inspTitleWrap = el('div');
  const inspKicker = el('span', 'obs-kicker', 'LIVE INSPECTOR');
  const inspTitle = el('h3', '', '');
  inspTitleWrap.append(inspKicker, inspTitle);
  const inspClose = el('button', 'obs-inspector__close');
  inspClose.type = 'button';
  inspClose.setAttribute('aria-label', '关闭属性面板');
  inspClose.innerHTML = iconMarkup('x', { width: 14, height: 14 });
  inspHead.append(inspTitleWrap, inspClose);

  const inspBody = el('div', 'obs-inspector__body');
  const inspFoot = el('div', 'obs-inspector__foot');
  inspFoot.append(el('span', '', '所有改动在左侧主页实时生效'));
  const inspDoneBtn = el('button', 'obs-studio-pill', '完成收起');
  inspDoneBtn.type = 'button';
  inspFoot.append(inspDoneBtn);
  inspector.append(inspHead, inspBody, inspFoot);

  document.body.append(bar, inspector);
  document.body.classList.add('obs-studio-open');
  root.classList.add('obs-live-editing');

  const syncTopBar = () => {
    dirtyBadge.hidden = !dirty;
    btnSave.disabled = saving;
    btnIdentity.setAttribute('aria-pressed', String(activeInspector?.kind === 'identity'));
    btnBanner.setAttribute('aria-pressed', String(activeInspector?.kind === 'banner'));
    btnObserver.setAttribute('aria-pressed', String(activeInspector?.kind === 'observer'));
    btnAdd.setAttribute('aria-pressed', String(activeInspector?.kind === 'add'));
    btnDesktop.setAttribute('aria-pressed', String(deviceMode === 'desktop'));
    btnMobile.setAttribute('aria-pressed', String(deviceMode === 'mobile'));
    btnVisitor.setAttribute('aria-pressed', String(visitorPreview));
    root.classList.toggle('obs-preview-mobile', deviceMode === 'mobile');
    root.classList.toggle('obs-inspector-open', Boolean(activeInspector && !visitorPreview));
  };

  const closeInspector = () => {
    activeInspector = null;
    inspector.hidden = true;
    syncTopBar();
    pushPreviewToCanvas();
  };

  const openInspector = (next) => {
    if (visitorPreview) visitorPreview = false;
    activeInspector = next;
    inspector.hidden = false;
    renderInspectorContent();
    syncTopBar();
    pushPreviewToCanvas();
  };

  // =========================================================================
  // Inspector Builders (Every edit immediately updates the live page!)
  // =========================================================================
  const buildChipList = (ids, labelFn, onRemove, markFirstStar = false) => {
    const wrap = el('div', 'obs-insp-chips');
    ids.forEach((id, idx) => {
      const chip = el('span', 'obs-insp-chip');
      chip.append(el('span', '', markFirstStar && idx === 0 ? `★ ${labelFn(id)}` : labelFn(id)));
      const rm = el('button', '', '×');
      rm.type = 'button';
      rm.addEventListener('click', () => onRemove(id));
      chip.append(rm);
      wrap.append(chip);
    });
    return wrap;
  };

  const renderInspectorContent = () => {
    inspBody.replaceChildren();
    if (!activeInspector) return;

    // 1. Identity, Handle & Granular Privacy
    if (activeInspector.kind === 'identity') {
      inspKicker.textContent = 'IDENTITY & PRIVACY';
      inspTitle.textContent = '身份标识与隐私控制';

      const uidField = el('div', 'obs-insp-field');
      uidField.append(el('label', '', '6 位永久观测号'));
      const uidBox = el('div', 'obs-insp-row');
      uidBox.append(el('code', '', draft.observerUid), el('small', '', '系统永久编号 · 报号直达'));
      uidField.append(uidBox);
      inspBody.append(uidField);

      const handleField = el('div', 'obs-insp-field');
      handleField.append(el('label', '', '自定义用户名 (@username)'));
      const hInput = el('input');
      hInput.type = 'text';
      hInput.maxLength = 24;
      hInput.value = draft.handle;
      hInput.placeholder = '例如 link_kaf（3–24位小写字母/数字/_/-）';
      const hFb = el('small', '', '30 天可改 1 次，旧用户名 90 天防抢注并自动 302 跳转。');
      hInput.addEventListener('input', () => {
        draft.handle = hInput.value.trim();
        markDirty();
        window.clearTimeout(handleTimer);
        if (!draft.handle) {
          hFb.textContent = '已清空用户名，将使用 6 位观测号作为短链。';
          return;
        }
        handleTimer = window.setTimeout(async () => {
          try {
            const res = await apiFetch(
              `/api/account/public-profile/handle-check?handle=${encodeURIComponent(draft.handle)}`,
            );
            hFb.textContent = HANDLE_FEEDBACK_ZH[res.code] || res.code;
          } catch {}
        }, 280);
      });
      handleField.append(hInput, hFb);
      inspBody.append(handleField);

      const pubRow = el('label', 'obs-insp-row');
      pubRow.append(el('span', '', '开放我的公开观测者主页'));
      const pubCb = el('input');
      pubCb.type = 'checkbox';
      pubCb.checked = draft.profilePublic;
      pubCb.addEventListener('change', () => {
        draft.profilePublic = pubCb.checked;
        markDirty();
      });
      pubRow.append(pubCb);
      inspBody.append(pubRow);

      const privSection = el('div', 'obs-insp-field');
      privSection.append(el('label', '', '分模块可见性（勾选即在左侧实时显隐）'));
      for (const [key, label] of Object.entries(VIS_LABELS_ZH)) {
        const r = el('label', 'obs-insp-row');
        r.append(el('span', '', label));
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = draft.visibility[key] !== false;
        cb.addEventListener('change', () => {
          draft.visibility[key] = cb.checked;
          markDirty();
        });
        r.append(cb);
        privSection.append(r);
      }
      inspBody.append(privSection);
      return;
    }

    // 2. Banner & Accent Color
    if (activeInspector.kind === 'banner') {
      inspKicker.textContent = 'HERO VISUAL & THEME';
      inspTitle.textContent = '氛围横幅与主题色';

      const modeField = el('div', 'obs-insp-field');
      modeField.append(el('label', '', '横幅样式'));
      const seg = el('div', 'obs-studio-seg');
      for (const [m, txt] of [
        ['clean', '纯净黑曜石网格'],
        ['gallery', '站内官图视觉'],
      ]) {
        const b = el('button', '', txt);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(draft.banner.mode === m));
        b.addEventListener('click', () => {
          draft.banner.mode = m;
          markDirty();
          renderInspectorContent();
        });
        seg.append(b);
      }
      modeField.append(seg);
      inspBody.append(modeField);

      // Accent swatches + color input
      const accField = el('div', 'obs-insp-field');
      accField.append(el('label', '', '主页主题强调色（实时联动 3D 展台与热力图）'));
      const swWrap = el('div', 'obs-insp-swatches');
      for (const preset of PRESET_ACCENTS) {
        const sw = el('button', 'obs-insp-swatch');
        sw.type = 'button';
        sw.title = preset.name;
        sw.style.background = preset.hex;
        sw.dataset.active = String(draft.accentColor.toLowerCase() === preset.hex.toLowerCase());
        sw.addEventListener('click', () => {
          draft.accentColor = preset.hex;
          markDirty();
          renderInspectorContent();
        });
        swWrap.append(sw);
      }
      const colorInput = el('input');
      colorInput.type = 'color';
      colorInput.value = /^#[\da-f]{6}$/i.test(draft.accentColor) ? draft.accentColor : '#d9778b';
      colorInput.addEventListener('input', () => {
        draft.accentColor = colorInput.value;
        markDirty();
      });
      const oshiColorBtn = el('button', 'obs-insp-pick', '套用主推色');
      oshiColorBtn.type = 'button';
      oshiColorBtn.addEventListener('click', () => {
        const primary = catalogMaps.artists.get(draft.observerProfile.primaryOshiId || draft.observerProfile.oshiIds?.[0]);
        if (primary?.accentColor) {
          draft.accentColor = primary.accentColor;
          markDirty();
          renderInspectorContent();
        }
      });
      swWrap.append(colorInput, oshiColorBtn);
      accField.append(swWrap);
      inspBody.append(accField);

      if (draft.banner.mode === 'gallery') {
        const focusField = el('div', 'obs-insp-field');
        focusField.append(el('label', '', `纵向构图焦点：${draft.banner.focusY ?? 50}%`));
        const fRange = el('input');
        fRange.type = 'range';
        fRange.min = '0';
        fRange.max = '100';
        fRange.value = String(draft.banner.focusY ?? 50);
        fRange.addEventListener('input', () => {
          draft.banner.focusY = Number(fRange.value);
          focusField.querySelector('label').textContent = `纵向构图焦点：${draft.banner.focusY}%`;
          markDirty();
        });
        focusField.append(fRange);

        const dimField = el('div', 'obs-insp-field');
        dimField.append(el('label', '', `暗幕遮罩浓度：${draft.banner.dim ?? 44}%`));
        const dRange = el('input');
        dRange.type = 'range';
        dRange.min = '0';
        dRange.max = '85';
        dRange.value = String(draft.banner.dim ?? 44);
        dRange.addEventListener('input', () => {
          draft.banner.dim = Number(dRange.value);
          dimField.querySelector('label').textContent = `暗幕遮罩浓度：${draft.banner.dim}%`;
          markDirty();
        });
        dimField.append(dRange);
        inspBody.append(focusField, dimField);

        const pickField = el('div', 'obs-insp-field');
        pickField.append(el('label', '', '点选站内官方视觉（即点即换）'));
        const qInput = el('input');
        qInput.type = 'search';
        qInput.placeholder = '搜索艺人或专辑视觉…';
        const thumbGrid = el('div', 'obs-insp-thumbs');
        const drawBgs = (q = '') => {
          thumbGrid.replaceChildren();
          const ql = q.trim().toLowerCase();
          backgrounds
            .filter((b) => !ql || String(b.title || '').toLowerCase().includes(ql))
            .slice(0, 24)
            .forEach((bg) => {
              const btn = el('button', 'obs-insp-thumb');
              btn.type = 'button';
              const im = el('img');
              im.src = bg.src;
              im.loading = 'lazy';
              btn.append(im, el('span', '', bg.title || ''));
              btn.addEventListener('click', () => {
                draft.banner = {
                  ...draft.banner,
                  mode: 'gallery',
                  galleryItemId: bg.id || '',
                  imageUrl: bg.src,
                  sourceTitle: bg.title || '',
                  artistCredit: bg.credit || bg.sourceTitle || '',
                };
                markDirty();
              });
              thumbGrid.append(btn);
            });
        };
        qInput.addEventListener('input', () => drawBgs(qInput.value));
        drawBgs('');
        pickField.append(qInput, thumbGrid);
        inspBody.append(pickField);
      }
      return;
    }

    // 3. Observer Profile & 3D Album Shelf Picker
    if (activeInspector.kind === 'observer') {
      inspKicker.textContent = 'OBSERVER DOSSIER & 3D SHELF';
      inspTitle.textContent = '主推、代表曲与 3D 唱片架';

      const obs = draft.observerProfile;

      // Sync from local Observer Passport
      const syncBtn = el('button', 'obs-studio-pill', '从本机「观测者证」一键导入');
      syncBtn.type = 'button';
      syncBtn.addEventListener('click', () => {
        try {
          const raw = window.localStorage.getItem(PASSPORT_KEY);
          if (!raw) return showToast('本机尚未填写「观测者证」记录');
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.oshi) && parsed.oshi.length) {
            obs.oshiIds = parsed.oshi.slice(0, 5);
            obs.primaryOshiId = obs.oshiIds[0] || '';
          }
          if (typeof parsed.originStory === 'string' && parsed.originStory.trim()) {
            obs.originStory = parsed.originStory.trim().slice(0, 160);
          }
          markDirty();
          renderInspectorContent();
          showToast('已同步本机观测者证到预览');
        } catch {}
      });
      inspBody.append(syncBtn);

      // Oshi
      const oshiField = el('div', 'obs-insp-field');
      oshiField.append(el('label', '', '主推与喜爱艺人（最多 5 位，首位为主推）'));
      oshiField.append(
        buildChipList(
          obs.oshiIds,
          (id) => catalogMaps.artists.get(id)?.name || id,
          (id) => {
            obs.oshiIds = obs.oshiIds.filter((x) => x !== id);
            obs.primaryOshiId = obs.oshiIds[0] || '';
            markDirty();
            renderInspectorContent();
          },
          true,
        ),
      );
      const oSearch = el('input');
      oSearch.type = 'search';
      oSearch.placeholder = '搜索艺人或团体…';
      const oRes = el('div', 'obs-insp-chips');
      const drawOshi = (q = '') => {
        oRes.replaceChildren();
        const ql = q.trim().toLowerCase();
        allArtists
          .filter((a) => !ql || a.name.toLowerCase().includes(ql) || (a.romanized || '').toLowerCase().includes(ql))
          .slice(0, 10)
          .forEach((a) => {
            const b = el('button', 'obs-insp-pick', a.name);
            b.type = 'button';
            b.setAttribute('aria-pressed', String(obs.oshiIds.includes(a.id)));
            b.addEventListener('click', () => {
              if (obs.oshiIds.includes(a.id) || obs.oshiIds.length >= 5) return;
              obs.oshiIds.push(a.id);
              if (!obs.primaryOshiId) obs.primaryOshiId = a.id;
              markDirty();
              renderInspectorContent();
            });
            oRes.append(b);
          });
      };
      oSearch.addEventListener('input', () => drawOshi(oSearch.value));
      drawOshi('');
      oshiField.append(oSearch, oRes);
      inspBody.append(oshiField);

      // 3D Album Shelf Releases
      const relField = el('div', 'obs-insp-field');
      relField.append(el('label', '', '3D 唱片展台陈列专辑（最多 12 张，实时换碟）'));
      relField.append(
        buildChipList(
          obs.passportSync.featuredReleaseIds,
          (id) => catalogMaps.releases.get(id)?.title || id,
          (id) => {
            obs.passportSync.featuredReleaseIds = obs.passportSync.featuredReleaseIds.filter((x) => x !== id);
            markDirty();
            renderInspectorContent();
          },
        ),
      );
      const rSearch = el('input');
      rSearch.type = 'search';
      rSearch.placeholder = '搜专辑名加入 3D 唱片架（如 寓話 / 色彩 / 魔法）…';
      const rRes = el('div', 'obs-insp-chips');
      rSearch.addEventListener('input', () => {
        rRes.replaceChildren();
        const ql = rSearch.value.trim().toLowerCase();
        if (!ql) return;
        allReleases
          .filter((r) => r.cover && (r.title.toLowerCase().includes(ql) || (r.id || '').toLowerCase().includes(ql)))
          .slice(0, 10)
          .forEach((r) => {
            const b = el('button', 'obs-insp-pick', r.title);
            b.type = 'button';
            b.setAttribute('aria-pressed', String(obs.passportSync.featuredReleaseIds.includes(r.id)));
            b.addEventListener('click', () => {
              if (obs.passportSync.featuredReleaseIds.includes(r.id) || obs.passportSync.featuredReleaseIds.length >= 12) return;
              obs.passportSync.featuredReleaseIds.push(r.id);
              markDirty();
              renderInspectorContent();
            });
            rRes.append(b);
          });
      });
      relField.append(rSearch, rRes);
      inspBody.append(relField);

      // Signature Tracks
      const songField = el('div', 'obs-insp-field');
      songField.append(el('label', '', '本命代表曲（最多 3 首）'));
      songField.append(
        buildChipList(
          obs.favoriteSongIds,
          (id) => catalogMaps.songs.get(id)?.title || id,
          (id) => {
            obs.favoriteSongIds = obs.favoriteSongIds.filter((x) => x !== id);
            markDirty();
            renderInspectorContent();
          },
        ),
      );
      const sSearch = el('input');
      sSearch.type = 'search';
      sSearch.placeholder = '搜索站内曲目…';
      const sRes = el('div', 'obs-insp-chips');
      sSearch.addEventListener('input', () => {
        sRes.replaceChildren();
        const ql = sSearch.value.trim().toLowerCase();
        if (!ql) return;
        allSongs
          .filter((s) => s.title.toLowerCase().includes(ql) || (s.romanized || '').toLowerCase().includes(ql))
          .slice(0, 10)
          .forEach((s) => {
            const b = el('button', 'obs-insp-pick', s.title);
            b.type = 'button';
            b.setAttribute('aria-pressed', String(obs.favoriteSongIds.includes(s.id)));
            b.addEventListener('click', () => {
              if (obs.favoriteSongIds.includes(s.id) || obs.favoriteSongIds.length >= 3) return;
              obs.favoriteSongIds.push(s.id);
              markDirty();
              renderInspectorContent();
            });
            sRes.append(b);
          });
      });
      songField.append(sSearch, sRes);
      inspBody.append(songField);

      // Year & Discovery Source
      const yearField = el('div', 'obs-insp-field');
      yearField.append(el('label', '', '入坑年份'));
      const ySel = el('select');
      ySel.append(el('option', '', '—'));
      for (let y = 2018; y <= 2026; y++) {
        const op = el('option', '', String(y));
        op.value = String(y);
        if (Number(obs.fandomSinceYear) === y) op.selected = true;
        ySel.append(op);
      }
      ySel.addEventListener('change', () => {
        obs.fandomSinceYear = ySel.value ? Number(ySel.value) : null;
        markDirty();
      });
      yearField.append(ySel);

      const srcField = el('div', 'obs-insp-field');
      srcField.append(el('label', '', '入坑契机（用于来年年度报告）'));
      const srcSel = el('select');
      srcSel.append(el('option', '', '—'));
      for (const opt of config.discoverySources || []) {
        const op = el('option', '', opt.label);
        op.value = opt.id;
        if (obs.discoverySource === opt.id) op.selected = true;
        srcSel.append(op);
      }
      srcSel.addEventListener('change', () => {
        obs.discoverySource = srcSel.value;
        markDirty();
      });
      srcField.append(srcSel);
      inspBody.append(yearField, srcField);

      // Interest tags
      const intField = el('div', 'obs-insp-field');
      intField.append(el('label', '', '关注方向（多选）'));
      const intWrap = el('div', 'obs-insp-chips');
      for (const tag of config.interestTags || []) {
        const active = (obs.interestTags || []).includes(tag.id);
        const b = el('button', 'obs-insp-pick', tag.label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(active));
        b.addEventListener('click', () => {
          if (obs.interestTags.includes(tag.id)) obs.interestTags = obs.interestTags.filter((x) => x !== tag.id);
          else if (obs.interestTags.length < 8) obs.interestTags.push(tag.id);
          markDirty();
          renderInspectorContent();
        });
        intWrap.append(b);
      }
      intField.append(intWrap);
      inspBody.append(intField);

      // Region & Origin story
      const regField = el('div', 'obs-insp-field');
      regField.append(el('label', '', '观测坐标 / 常驻地区（选填）'));
      const regIn = el('input');
      regIn.type = 'text';
      regIn.maxLength = 32;
      regIn.value = obs.regionCode || '';
      regIn.placeholder = '例如 上海 · SH / Tokyo';
      regIn.addEventListener('input', () => {
        obs.regionCode = regIn.value.trim();
        markDirty();
      });
      regField.append(regIn);

      const storyField = el('div', 'obs-insp-field');
      storyField.append(el('label', '', '入坑故事（≤ 160 字）'));
      const storyTa = el('textarea');
      storyTa.maxLength = 160;
      storyTa.value = obs.originStory || '';
      storyTa.addEventListener('input', () => {
        obs.originStory = storyTa.value;
        markDirty();
      });
      storyField.append(storyTa);
      inspBody.append(regField, storyField);
      return;
    }

    // 4. Add New Showcase Module Picker
    if (activeInspector.kind === 'add') {
      inspKicker.textContent = 'ADD SHOWCASE MODULE';
      inspTitle.textContent = `添加新展柜 (${draft.showcases.length}/6)`;
      const list = el('div', 'obs-insp-field');
      for (const meta of config.showcaseMeta || []) {
        const btn = el('button', 'obs-add-slot-btn');
        btn.type = 'button';
        btn.disabled = draft.showcases.length >= 6;
        btn.append(el('strong', '', `+ ${meta.label}`), el('small', '', meta.desc || ''));
        btn.addEventListener('click', () => addNewShowcase(meta));
        list.append(btn);
      }
      inspBody.append(list);
      return;
    }

    // 5. Edit Specific Showcase Module
    if (activeInspector.kind === 'module') {
      const idx = activeInspector.moduleIndex;
      const mod = draft.showcases[idx];
      if (!mod) return closeInspector();
      const meta = (config.showcaseMeta || []).find((m) => m.type === mod.moduleType);
      inspKicker.textContent = `SHOWCASE #${idx + 1} · ${String(mod.moduleType).toUpperCase()}`;
      inspTitle.textContent = meta?.label || mod.moduleType;

      const titleField = el('div', 'obs-insp-field');
      titleField.append(el('label', '', '展柜标题（实时更新左侧标题）'));
      const tIn = el('input');
      tIn.type = 'text';
      tIn.maxLength = 40;
      tIn.value = mod.title || '';
      tIn.addEventListener('input', () => {
        mod.title = tIn.value;
        markDirty();
      });
      titleField.append(tIn);
      inspBody.append(titleField);

      if (mod.moduleType === 'gallery') {
        mod.config.items = Array.isArray(mod.config.items) ? mod.config.items : [];
        const layField = el('div', 'obs-insp-field');
        layField.append(el('label', '', '画廊拼贴模式'));
        const seg = el('div', 'obs-studio-seg');
        for (const [val, txt] of [
          ['hero-grid', '无缝自适应拼贴'],
          ['grid-4', '双列等宽网格'],
        ]) {
          const b = el('button', '', txt);
          b.type = 'button';
          b.setAttribute('aria-pressed', String((mod.config.layout || 'hero-grid') === val));
          b.addEventListener('click', () => {
            mod.config.layout = val;
            markDirty();
            renderInspectorContent();
          });
          seg.append(b);
        }
        layField.append(seg);
        inspBody.append(layField);

        const curField = el('div', 'obs-insp-field');
        curField.append(el('label', '', `已选作品 (${mod.config.items.length}/6)`));
        mod.config.items.forEach((item, i) => {
          const row = el('div', 'obs-insp-subitem');
          const im = el('img');
          im.src = item.src;
          const m = el('div', 'obs-insp-subitem__meta');
          m.append(el('strong', '', item.title || `作品 ${i + 1}`));
          const capIn = el('input');
          capIn.type = 'text';
          capIn.maxLength = 60;
          capIn.value = item.caption || '';
          capIn.placeholder = '输入图注…';
          capIn.addEventListener('input', () => {
            item.caption = capIn.value;
            markDirty();
          });
          m.append(capIn);
          const rm = el('button', 'obs-insp-pick', '×');
          rm.type = 'button';
          rm.addEventListener('click', () => {
            mod.config.items.splice(i, 1);
            markDirty();
            renderInspectorContent();
          });
          row.append(im, m, rm);
          curField.append(row);
        });
        inspBody.append(curField);

        if (mod.config.items.length < 6) {
          const addField = el('div', 'obs-insp-field');
          addField.append(el('label', '', '点击添加站内作品'));
          const qIn = el('input');
          qIn.type = 'search';
          qIn.placeholder = '搜索站内官图 / 专辑封面…';
          const grid = el('div', 'obs-insp-thumbs');
          const draw = (q = '') => {
            grid.replaceChildren();
            const ql = q.trim().toLowerCase();
            backgrounds
              .filter((b) => !ql || String(b.title || '').toLowerCase().includes(ql))
              .slice(0, 18)
              .forEach((bg) => {
                const tb = el('button', 'obs-insp-thumb');
                tb.type = 'button';
                const im = el('img');
                im.src = bg.src;
                im.loading = 'lazy';
                tb.append(im, el('span', '', bg.title || ''));
                tb.addEventListener('click', () => {
                  if (mod.config.items.length >= 6) return;
                  mod.config.items.push({
                    galleryItemId: bg.id || '',
                    src: bg.src,
                    title: bg.title || '',
                    credit: bg.credit || bg.sourceTitle || '',
                    caption: '',
                  });
                  markDirty();
                  renderInspectorContent();
                });
                grid.append(tb);
              });
          };
          qIn.addEventListener('input', () => draw(qIn.value));
          draw('');
          addField.append(qIn, grid);
          inspBody.append(addField);
        }
      } else if (mod.moduleType === 'entities') {
        mod.config.items = Array.isArray(mod.config.items) ? mod.config.items : [];
        const curField = el('div', 'obs-insp-field');
        curField.append(el('label', '', `已陈列词条 (${mod.config.items.length}/6)`));
        mod.config.items.forEach((item, i) => {
          const row = el('div', 'obs-insp-subitem');
          const im = el('img');
          im.src = item.cover || '/images/artists/kaf.jpg';
          const m = el('div', 'obs-insp-subitem__meta');
          m.append(el('strong', '', item.title));
          const nIn = el('input');
          nIn.type = 'text';
          nIn.maxLength = 60;
          nIn.value = item.note || '';
          nIn.placeholder = '写一句安利推荐语…';
          nIn.addEventListener('input', () => {
            item.note = nIn.value;
            markDirty();
          });
          m.append(nIn);
          const rm = el('button', 'obs-insp-pick', '×');
          rm.type = 'button';
          rm.addEventListener('click', () => {
            mod.config.items.splice(i, 1);
            markDirty();
            renderInspectorContent();
          });
          row.append(im, m, rm);
          curField.append(row);
        });
        inspBody.append(curField);

        if (mod.config.items.length < 6) {
          const addField = el('div', 'obs-insp-field');
          addField.append(el('label', '', '搜索站内词条加入'));
          const qIn = el('input');
          qIn.type = 'search';
          qIn.placeholder = '输入艺人 / 歌曲 / 专辑 / Live…';
          const box = el('div', 'obs-insp-chips');
          qIn.addEventListener('input', () => {
            box.replaceChildren();
            const ql = qIn.value.trim().toLowerCase();
            if (!ql) return;
            allSearchableEntities
              .filter((e) => e.title.toLowerCase().includes(ql) || e.entityId.toLowerCase().includes(ql))
              .slice(0, 10)
              .forEach((ent) => {
                const b = el('button', 'obs-insp-pick', `${ent.title} (${ent.category})`);
                b.type = 'button';
                b.addEventListener('click', () => {
                  if (mod.config.items.length >= 6 || mod.config.items.some((x) => x.path === ent.path)) return;
                  mod.config.items.push({ ...ent, note: '' });
                  markDirty();
                  renderInspectorContent();
                });
                box.append(b);
              });
          });
          addField.append(qIn, box);
          inspBody.append(addField);
        }
      } else if (mod.moduleType === 'passport') {
        const opts = el('div', 'obs-insp-field');
        opts.append(el('label', '', '名片显示开关'));
        for (const [k, lbl] of [
          ['showOshi', '展示主推与推活艺人'],
          ['showSongs', '展示带封面的本命代表曲'],
          ['showLives', '展示参战 Live 票根'],
          ['showOriginStory', '展示入坑故事'],
        ]) {
          const r = el('label', 'obs-insp-row');
          r.append(el('span', '', lbl));
          const cb = el('input');
          cb.type = 'checkbox';
          cb.checked = mod.config[k] !== false;
          cb.addEventListener('change', () => {
            mod.config[k] = cb.checked;
            markDirty();
          });
          r.append(cb);
          opts.append(r);
        }
        const jumpObs = el('button', 'obs-studio-pill obs-studio-pill--primary', '编辑主推、代表曲与 3D 唱片架 →');
        jumpObs.type = 'button';
        jumpObs.addEventListener('click', () => openInspector({ kind: 'observer' }));
        inspBody.append(opts, jumpObs);
      } else if (mod.moduleType === 'lists') {
        mod.config.listIds = Array.isArray(mod.config.listIds) ? mod.config.listIds : [];
        const f = el('div', 'obs-insp-field');
        f.append(el('label', '', '选择要在该展柜置顶的公开清单（最多 3 个）'));
        const pubLists = draft.libraryLists.filter((l) => l.isPublic);
        if (!pubLists.length) {
          f.append(el('small', '', '暂无公开清单，可在「个人中心 → 我的收藏」创建清单后开启公开。'));
        } else {
          const wrap = el('div', 'obs-insp-chips');
          for (const l of pubLists) {
            const active = mod.config.listIds.includes(l.id);
            const b = el('button', 'obs-insp-pick', `${l.name} (${l.itemCount})`);
            b.type = 'button';
            b.setAttribute('aria-pressed', String(active));
            b.addEventListener('click', () => {
              if (active) mod.config.listIds = mod.config.listIds.filter((x) => x !== l.id);
              else if (mod.config.listIds.length < 3) mod.config.listIds.push(l.id);
              markDirty();
              renderInspectorContent();
            });
            wrap.append(b);
          }
          f.append(wrap);
        }
        inspBody.append(f);
      } else if (mod.moduleType === 'manifesto') {
        const f = el('div', 'obs-insp-field');
        f.append(el('label', '', '自由宣言 / 扩列笔记（≤ 400 字，实时更新左侧）'));
        const ta = el('textarea');
        ta.maxLength = 400;
        ta.value = String(mod.config.body || '');
        ta.addEventListener('input', () => {
          mod.config.body = ta.value;
          markDirty();
        });
        f.append(ta);
        inspBody.append(f);
      }
    }
  };

  const addNewShowcase = (meta) => {
    if (draft.showcases.length >= 6) return;
    const defaults = {
      gallery: { layout: 'hero-grid', items: [] },
      entities: { items: [] },
      passport: { showOshi: true, showSongs: true, showLives: true, showOriginStory: true },
      lists: { listIds: [] },
      contributions: { items: [] },
      manifesto: { body: '欢迎来到我的神椿观测站主页！' },
    };
    const nextIdx = draft.showcases.length;
    draft.showcases.push({
      id: `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      slotOrder: nextIdx,
      moduleType: meta.type,
      title: meta.label,
      config: defaults[meta.type] || {},
      enabled: true,
    });
    markDirty();
    openInspector({ kind: 'module', moduleIndex: nextIdx });
  };

  // Hooks passed into renderProfile() so every block gets real-time WYSIWYG controls
  const buildEditHooks = () => {
    if (visitorPreview) return null;
    return {
      selectedModuleIndex: activeInspector?.kind === 'module' ? activeInspector.moduleIndex : -1,
      onEditBanner: () => openInspector({ kind: 'banner' }),
      onEditIdentity: () => openInspector({ kind: 'identity' }),
      onEditModule: (idx) => openInspector({ kind: 'module', moduleIndex: idx }),
      onMoveModule: (idx, delta) => {
        const target = idx + delta;
        if (target < 0 || target >= draft.showcases.length) return;
        [draft.showcases[idx], draft.showcases[target]] = [draft.showcases[target], draft.showcases[idx]];
        if (activeInspector?.kind === 'module' && activeInspector.moduleIndex === idx) {
          activeInspector.moduleIndex = target;
        }
        markDirty();
      },
      onToggleModule: (idx) => {
        const mod = draft.showcases[idx];
        if (!mod) return;
        mod.enabled = !mod.enabled;
        markDirty();
      },
      onDeleteModule: (idx) => {
        draft.showcases.splice(idx, 1);
        if (activeInspector?.kind === 'module') closeInspector();
        markDirty();
      },
      onAddShowcase: (meta) => addNewShowcase(meta),
      showcaseMeta: config.showcaseMeta || [],
      showcaseCount: draft.showcases.length,
    };
  };

  const pushPreviewToCanvas = () => {
    renderLive(buildLivePayload(), buildEditHooks());
  };

  // Save all changes in one atomic click
  const saveAll = async () => {
    if (saving) return;
    saving = true;
    btnSave.textContent = '正在发布…';
    syncTopBar();
    try {
      await apiFetch('/api/account/public-profile', {
        method: 'PATCH',
        body: {
          handle: draft.handle || null,
          profilePublic: draft.profilePublic,
          banner: draft.banner,
          accentColor: draft.accentColor,
          visibility: draft.visibility,
        },
      });
      await apiFetch('/api/account/public-profile/observer-profile', {
        method: 'PUT',
        body: draft.observerProfile,
      });
      const updated = await apiFetch('/api/account/public-profile/showcases', {
        method: 'PUT',
        body: {
          modules: draft.showcases.map((m, i) => ({ ...m, slotOrder: i })),
        },
      });
      dirty = false;
      if (updated?.completeness?.score !== undefined) {
        scoreBadge.textContent = `档案 ${updated.completeness.score}%`;
      }
      const nextCanonical = draft.handle || draft.observerUid;
      if (nextCanonical) {
        const nextUrl = `/${locale}/u/${encodeURIComponent(nextCanonical)}/?edit=1`;
        if (window.location.pathname !== `/${locale}/u/${encodeURIComponent(nextCanonical)}/`) {
          window.history.replaceState(null, '', nextUrl);
          root.dataset.profileIdentifier = nextCanonical;
        }
      }
      showToast('✓ 已发布保存，所有人现在看到的就是最新主页！');
    } catch (err) {
      const code = err?.message || '';
      showToast(HANDLE_FEEDBACK_ZH[code] || `保存失败：${code || '请检查输入'}`);
    } finally {
      saving = false;
      btnSave.innerHTML = `${iconMarkup('check', { width: 13, height: 13 })}<span>保存发布</span>`;
      syncTopBar();
    }
  };

  const teardown = () => {
    bar.remove();
    inspector.remove();
    document.body.classList.remove('obs-studio-open');
    root.classList.remove('obs-live-editing', 'obs-inspector-open', 'obs-preview-mobile');
    // Remove ?edit=1 from URL cleanly
    const u = new URL(window.location.href);
    if (u.searchParams.has('edit')) {
      u.searchParams.delete('edit');
      window.history.replaceState(null, '', u.pathname + u.search + u.hash);
    }
    onExit();
  };

  btnIdentity.addEventListener('click', () =>
    activeInspector?.kind === 'identity' ? closeInspector() : openInspector({ kind: 'identity' }),
  );
  btnBanner.addEventListener('click', () =>
    activeInspector?.kind === 'banner' ? closeInspector() : openInspector({ kind: 'banner' }),
  );
  btnObserver.addEventListener('click', () =>
    activeInspector?.kind === 'observer' ? closeInspector() : openInspector({ kind: 'observer' }),
  );
  btnAdd.addEventListener('click', () =>
    activeInspector?.kind === 'add' ? closeInspector() : openInspector({ kind: 'add' }),
  );
  btnDesktop.addEventListener('click', () => {
    deviceMode = 'desktop';
    syncTopBar();
  });
  btnMobile.addEventListener('click', () => {
    deviceMode = 'mobile';
    syncTopBar();
  });
  btnVisitor.addEventListener('click', () => {
    visitorPreview = !visitorPreview;
    if (visitorPreview) inspector.hidden = true;
    else if (activeInspector) inspector.hidden = false;
    syncTopBar();
    pushPreviewToCanvas();
  });
  inspClose.addEventListener('click', closeInspector);
  inspDoneBtn.addEventListener('click', closeInspector);
  btnSave.addEventListener('click', () => void saveAll());
  btnExit.addEventListener('click', () => {
    if (dirty && !window.confirm('还有未发布的装修改动，确定直接退出吗？')) return;
    teardown();
  });

  syncTopBar();
  pushPreviewToCanvas();
  // Open banner/theme inspector gently only when explicitly clicking; keep canvas clean on entry
  return { teardown, openInspector };
}
