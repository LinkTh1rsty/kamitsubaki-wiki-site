import { api, locale, refreshAuth, state } from './accountStore.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function buildPublicHref(canonical, edit = false) {
  if (!canonical) return `/${locale}/u/`;
  return `/${locale}/u/${encodeURIComponent(canonical)}/${edit ? '?edit=1' : ''}`;
}

export function initPublicProfileStudio() {
  const root = document.querySelector('[data-public-profile-studio]');
  if (!root || root.dataset.studioReady) return;
  root.dataset.studioReady = 'true';

  const config = JSON.parse(root.dataset.studioConfig || '{}');
  const c = config.copy || {};
  const baseCopy = config.baseCopy || {};
  const showcaseMetaMap = new Map((config.showcaseMeta || []).map((m) => [m.type, m]));
  const $ = (sel) => root.querySelector(sel);

  let studioData = null;
  let loadedForUser = null;

  const setStatus = (msg) => {
    const elStatus = $('[data-pps-status]');
    if (elStatus) elStatus.textContent = msg || '';
  };

  const renderPublicListsManager = () => {
    const box = $('[data-pps-public-lists-mgr]');
    if (!box) return;
    box.replaceChildren();
    const lists = studioData?.libraryLists || [];
    if (!lists.length) {
      box.append(el('small', '', c.noLibraryLists));
      return;
    }
    for (const list of lists) {
      const row = el('div', 'pps-list-mgr-row');
      const left = el('div');
      left.append(el('strong', '', `${list.name} (${list.itemCount})`));
      const descInput = el('input');
      descInput.type = 'text';
      descInput.maxLength = 160;
      descInput.value = list.description || '';
      descInput.placeholder = locale === 'en' ? 'Short list description…' : '给公开清单写一句简介…';

      const toggleLabel = el('label', 'pps-chip');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(list.isPublic);
      toggleLabel.append(cb, el('span', '', locale === 'en' ? 'Public' : '公开'));

      const persistListMeta = async () => {
        try {
          setStatus(c.saving);
          const libResp = await api('/api/account/library');
          const lib = libResp.library;
          const target = (lib.lists || []).find((l) => l.id === list.id);
          if (!target) return;
          const before = { ...target };
          const after = { ...target, isPublic: cb.checked, description: descInput.value.trim() };
          if (!after.isPublic) delete after.isPublic;
          if (!after.description) delete after.description;
          await api('/api/account/library', {
            method: 'PATCH',
            body: {
              accountId: state.viewer.userId,
              revision: libResp.revision,
              operations: [{ collection: 'lists', key: list.id, before, after }],
            },
          });
          list.isPublic = cb.checked;
          list.description = descInput.value.trim();
          setStatus(c.saved);
        } catch {
          cb.checked = Boolean(list.isPublic);
          setStatus('保存清单公开状态失败，请刷新重试。');
        }
      };

      cb.addEventListener('change', () => void persistListMeta());
      descInput.addEventListener('blur', () => {
        if (descInput.value.trim() !== (list.description || '')) void persistListMeta();
      });

      row.append(left, descInput, toggleLabel);
      box.append(row);
    }
  };

  const hydrateFromServer = (data) => {
    studioData = data;
    const canonical = data.canonicalIdentifier || data.observerUid;

    const liveLink = $('[data-pps-enter-live]');
    if (liveLink) liveLink.href = buildPublicHref(canonical, true);

    const openLink = $('[data-pps-open-public]');
    if (openLink) openLink.href = buildPublicHref(canonical, false);

    const uidEl = $('[data-pps-observer-uid]');
    if (uidEl) uidEl.textContent = data.observerUid || '------';

    const handleEl = $('[data-pps-mini-handle]');
    if (handleEl) {
      if (data.handle) {
        handleEl.textContent = `@${data.handle}`;
        handleEl.hidden = false;
      } else {
        handleEl.hidden = true;
      }
    }

    const nameEl = $('[data-pps-mini-name]');
    if (nameEl) nameEl.textContent = state.viewer?.displayName || state.account?.profile?.displayName || c.title;

    const avatarEl = $('[data-pps-mini-avatar]');
    const avatarUrl = state.account?.profile?.avatarUrl || state.viewer?.avatarUrl || '';
    if (avatarEl) {
      avatarEl.replaceChildren();
      if (avatarUrl) {
        const img = el('img');
        img.src = avatarUrl;
        img.alt = '';
        avatarEl.append(img);
      } else {
        avatarEl.textContent = String(state.viewer?.displayName || '?').slice(0, 1).toUpperCase();
      }
    }

    const bannerWrap = $('[data-pps-mini-banner]');
    const bannerImg = $('[data-pps-mini-banner-img]');
    if (bannerWrap && bannerImg) {
      if (data.accentColor && /^#[\da-f]{3,6}$/i.test(data.accentColor)) {
        root.style.setProperty('--pps-accent', data.accentColor);
      }
      if (data.banner?.mode === 'gallery' && data.banner.imageUrl) {
        bannerImg.src = data.banner.imageUrl;
        bannerImg.style.objectPosition = `center ${data.banner.focusY ?? 50}%`;
        bannerImg.hidden = false;
      } else {
        bannerImg.hidden = true;
      }
    }

    const visBadge = $('[data-pps-vis-badge]');
    if (visBadge) {
      visBadge.textContent = data.profilePublic ? c.publicOn : c.publicOff;
      visBadge.dataset.public = String(Boolean(data.profilePublic));
    }

    const pubToggle = $('[data-pps-public-toggle]');
    if (pubToggle) pubToggle.checked = Boolean(data.profilePublic);

    const score = Number(data.completeness?.score || 0);
    const scoreEl = $('[data-pps-completeness-score]');
    const barEl = $('[data-pps-completeness-bar]');
    if (scoreEl) scoreEl.textContent = `${score}%`;
    if (barEl) barEl.style.width = `${score}%`;

    const summaryWrap = $('[data-pps-showcase-summary]');
    const chipsWrap = $('[data-pps-showcase-chips]');
    const activeShowcases = (data.showcases || []).filter((m) => m.enabled !== false);
    const p3dStickers = Array.isArray(data.observerProfile?.passportSync?.design3d?.placedStickers)
      ? data.observerProfile.passportSync.design3d.placedStickers.length
      : 0;
    if (summaryWrap && chipsWrap) {
      chipsWrap.replaceChildren();
      for (const mod of activeShowcases) {
        const meta = showcaseMetaMap.get(mod.moduleType);
        const baseLabel = mod.title || meta?.label || mod.moduleType;
        const label =
          mod.moduleType === 'passport3d' && p3dStickers > 0
            ? `${baseLabel} · ${p3dStickers}${locale === 'en' ? ' stickers' : locale === 'ja' ? '枚' : '贴'}`
            : baseLabel;
        const chip = el('span', mod.moduleType === 'passport3d' ? 'pps-chip pps-chip--highlight' : 'pps-chip', label);
        chipsWrap.append(chip);
      }
      summaryWrap.hidden = activeShowcases.length === 0;
    }

    renderPublicListsManager();
  };

  const loadStudio = async () => {
    if (!state.viewer) return;
    loadedForUser = state.viewer.userId;
    try {
      const data = await api('/api/account/public-profile');
      hydrateFromServer(data);
    } catch {
      setStatus('暂时无法加载公开主页概览，请稍后重试。');
    }
  };

  $('[data-pps-copy-uid]')?.addEventListener('click', async () => {
    if (!studioData?.observerUid) return;
    try {
      await navigator.clipboard.writeText(studioData.observerUid);
      setStatus(`${baseCopy.idCopied}: ${studioData.observerUid}`);
    } catch {}
  });

  $('[data-pps-copy-url]')?.addEventListener('click', async () => {
    if (!studioData) return;
    const canonical = studioData.canonicalIdentifier || studioData.observerUid;
    const url = `${window.location.origin}${buildPublicHref(canonical, false)}`;
    try {
      await navigator.clipboard.writeText(url);
      setStatus(`${baseCopy.linkCopied}: ${url}`);
    } catch {}
  });

  $('[data-pps-copy-passport-url]')?.addEventListener('click', async () => {
    if (!studioData) return;
    const canonical = studioData.canonicalIdentifier || studioData.observerUid;
    const url = canonical
      ? `${window.location.origin}/${locale}/passport/${encodeURIComponent(canonical)}/`
      : `${window.location.origin}/${locale}/passport/`;
    try {
      await navigator.clipboard.writeText(url);
      const copiedLabel =
        locale === 'en'
          ? 'Passport link copied'
          : locale === 'ja'
            ? 'パスポートURLをコピーしました'
            : '已复制护照短链';
      setStatus(`${copiedLabel}: ${url}`);
    } catch {}
  });

  $('[data-pps-open-onboarding]')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('kamitsubaki-open-onboarding'));
  });

  $('[data-pps-public-toggle]')?.addEventListener('change', async (e) => {
    const nextPublic = Boolean(e.target.checked);
    setStatus(c.saving);
    try {
      const updated = await api('/api/account/public-profile', {
        method: 'PATCH',
        body: { profilePublic: nextPublic },
      });
      hydrateFromServer(updated);
      await refreshAuth(true);
      setStatus(c.saved);
    } catch {
      e.target.checked = Boolean(studioData?.profilePublic);
      setStatus('更新公开状态失败，请稍后重试。');
    }
  });

  const isProfilePanelHash = () => ['#profile', '#showcase'].includes(location.hash);

  window.addEventListener('kamitsubaki-account-panel-change', (ev) => {
    if ((ev.detail?.panel === 'profile' || ev.detail?.panel === 'showcase') && state.viewer && loadedForUser !== state.viewer.userId) {
      void loadStudio();
    }
  });
  window.addEventListener('kamitsubaki-account-state', () => {
    if (isProfilePanelHash() && state.viewer && loadedForUser !== state.viewer.userId) {
      void loadStudio();
    }
  });
  window.addEventListener('kamitsubaki-onboarding-completed', () => {
    loadedForUser = null;
    if (isProfilePanelHash() && state.viewer) void loadStudio();
  });
  if (isProfilePanelHash() && state.viewer) void loadStudio();
}
