import { api, locale, refreshAuth, state } from './accountStore.js';

const SESSION_DISMISS_KEY = 'kamitsubaki-onboarding-dismissed-v1';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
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
  let catalogLoaded = false;
  let selectedAvatar = 'keep';
  let selectedOshi = [];
  let selectedSongs = [];
  let selectedInterests = [];
  let handleTimer = null;
  let previewMode = false;
  let queryTriggered = false;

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

  const loadCatalog = async () => {
    if (catalogLoaded) return;
    catalogLoaded = true;
    try {
      const res = await fetch(`/${locale}/labs/passport-catalog.json`);
      if (res.ok) catalog = await res.json();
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
    dialog.querySelectorAll('[data-ob-dot]').forEach((dot) => {
      const n = Number(dot.dataset.obDot);
      dot.dataset.active = String(step === 'done' || n <= Number(step));
    });
    dialog.querySelectorAll('[data-ob-step]').forEach((pane) => {
      pane.hidden = pane.dataset.obStep !== String(step);
    });
    $('[data-ob-prev]').hidden = step === 1 || step === 'done';
    $('[data-ob-next]').hidden = step === 3 || step === 'done';
    $('[data-ob-finish]').hidden = step !== 3;
    $('[data-ob-close]').hidden = step !== 'done';
    $('[data-ob-skip]').hidden = step === 'done';
    setStatus('');
  };

  const updateLiveCard = () => {
    const artistMap = new Map((catalog.artists || []).map((a) => [a.id, a]));
    const primaryArtist = selectedOshi[0] ? artistMap.get(selectedOshi[0]) : null;
    const card = $('[data-ob-live-card]');
    if (card) {
      card.style.setProperty('--ob-accent', primaryArtist?.accentColor || '#9bb2dc');
    }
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
        selectedAvatar && selectedAvatar !== 'keep'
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
      } else {
        tagsEl.append(el('span', 'obs-onb-live-tag', '选择主推后将实时点亮专属名片主题色'));
      }
    }
  };

  const renderPickers = () => {
    const artistMap = new Map((catalog.artists || []).map((a) => [a.id, a]));
    const songMap = new Map((catalog.songs || []).map((s) => [s.id, s]));

    const oshiSel = $('[data-ob-oshi-selected]');
    if (oshiSel) {
      oshiSel.replaceChildren();
      selectedOshi.forEach((id, i) => {
        const chip = el('span', 'pps-chip');
        chip.append(el('span', '', i === 0 ? `★ ${artistMap.get(id)?.name || id}` : artistMap.get(id)?.name || id));
        const rm = el('button', '', '×');
        rm.type = 'button';
        rm.addEventListener('click', () => {
          selectedOshi = selectedOshi.filter((x) => x !== id);
          renderPickers();
        });
        chip.append(rm);
        oshiSel.append(chip);
      });
    }

    const songSel = $('[data-ob-songs-selected]');
    if (songSel) {
      songSel.replaceChildren();
      selectedSongs.forEach((id) => {
        const chip = el('span', 'pps-chip');
        chip.append(el('span', '', songMap.get(id)?.title || id));
        const rm = el('button', '', '×');
        rm.type = 'button';
        rm.addEventListener('click', () => {
          selectedSongs = selectedSongs.filter((x) => x !== id);
          renderPickers();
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

  const renderArtistQuickList = (query = '') => {
    const box = $('[data-ob-oshi-results]');
    if (!box) return;
    box.replaceChildren();
    const q = query.trim().toLowerCase();
    const featuredArtistIds = [
      'kaf',
      'rim',
      'harusaruhi',
      'isekaijoucho',
      'koko',
      'vwp',
      'kafu',
      'sekai',
      'coko',
      'rime',
      'haru',
      'asu',
      'aru',
      'ciel',
    ];
    const artists = catalog.artists || [];
    const pool = q
      ? artists.filter(
          (a) => a.name.toLowerCase().includes(q) || (a.romanized || '').toLowerCase().includes(q),
        )
      : [
          ...featuredArtistIds.map((id) => artists.find((a) => a.id === id)).filter(Boolean),
          ...artists.filter((a) => !featuredArtistIds.includes(a.id)),
        ];
    pool
      .slice(0, 12)
      .forEach((artist) => {
        const isSelected = selectedOshi.includes(artist.id);
        const b = el('button', 'pps-picker-btn', artist.name);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(isSelected));
        b.addEventListener('click', () => {
          if (selectedOshi.includes(artist.id)) {
            selectedOshi = selectedOshi.filter((x) => x !== artist.id);
          } else {
            if (selectedOshi.length >= 5) return;
            selectedOshi.push(artist.id);
          }
          renderPickers();
          renderArtistQuickList(q);
        });
        box.append(b);
      });
  };

  const renderSongQuickList = (query = '') => {
    const box = $('[data-ob-songs-results]');
    if (!box) return;
    box.replaceChildren();
    const q = query.trim().toLowerCase();
    const featuredIds = [
      'kaf-kako-wo-kurau',
      'kaf-majo',
      'kaf-hinadori',
      'kaf-fukakai',
      'rim-shokuchuu-shokubutsu',
      'isekaijoucho-sirius-no-shinzou',
      'harusaruhi-gyakuten',
      'koko-the-last-bullet',
    ];
    const pool = q
      ? (catalog.songs || []).filter(
          (s) => s.title.toLowerCase().includes(q) || (s.romanized || '').toLowerCase().includes(q),
        )
      : [
          ...featuredIds
            .map((id) => (catalog.songs || []).find((s) => s.id === id))
            .filter(Boolean),
          ...(catalog.songs || []).filter((s) => !featuredIds.includes(s.id)),
        ];
    pool.slice(0, 10).forEach((song) => {
      const isSelected = selectedSongs.includes(song.id);
      const b = el('button', 'pps-picker-btn', song.title);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(isSelected));
      b.addEventListener('click', () => {
        if (selectedSongs.includes(song.id)) {
          selectedSongs = selectedSongs.filter((x) => x !== song.id);
        } else {
          if (selectedSongs.length >= 3) return;
          selectedSongs.push(song.id);
        }
        renderPickers();
        renderSongQuickList(q);
      });
      box.append(b);
    });
  };

  const openWizard = async ({ forcePreview = false } = {}) => {
    if (dialog.open) return;
    previewMode = forcePreview || !state.viewer;
    await loadCatalog();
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
        $('[data-ob-region]').value = current.observerProfile?.regionCode || '';
      } catch {
        $('[data-ob-uid]').textContent = state.viewer.observerUid || '------';
        $('[data-ob-name]').value = state.viewer.displayName || '';
      }
      selectedAvatar = 'keep';
    }
    dialog.querySelectorAll('[data-ob-avatar]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.obAvatar === selectedAvatar));
    });
    step = 1;
    renderPickers();
    renderArtistQuickList('');
    renderSongQuickList('');
    renderStep();
    if (typeof dialog.showModal === 'function') dialog.showModal();
  };

  // Avatar preset buttons
  dialog.querySelectorAll('[data-ob-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedAvatar = btn.dataset.obAvatar || 'keep';
      dialog.querySelectorAll('[data-ob-avatar]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
    });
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
        if (hint) hint.textContent = res.available ? '✓ 可用' : `不可用 (${res.code})`;
      } catch {}
    }, 280);
  });

  $('[data-ob-oshi-search]')?.addEventListener('input', (e) => {
    renderArtistQuickList(e.target.value || '');
  });

  $('[data-ob-songs-search]')?.addEventListener('input', (e) => {
    renderSongQuickList(e.target.value || '');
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

  $('[data-ob-finish]')?.addEventListener('click', async () => {
    if (previewMode) {
      const previewHandle =
        String($('[data-ob-handle]')?.value || '').trim().replace(/^@+/, '') || 'link_kaf';
      const viewLink = $('[data-ob-view-link]');
      if (viewLink) viewLink.href = `/${locale}/u/link_kaf/`;
      const studioLink = dialog.querySelector('a[href$="#showcase"]');
      if (studioLink) studioLink.href = `/${locale}/u/link_kaf/?edit=1`;
      clearOnboardingQuery();
      step = 'done';
      renderStep();
      setStatus(`预览演示完成（示例短链：/${locale}/u/${previewHandle}/ · 未改写任何真实账号数据）`);
      return;
    }
    setStatus(c.saving);
    try {
      const primaryArtist = (catalog.artists || []).find((a) => a.id === selectedOshi[0]);
      const yearRaw = $('[data-ob-year]')?.value || '';
      const updated = await api('/api/account/public-profile/onboarding', {
        method: 'POST',
        body: {
          action: 'complete',
          displayName: String($('[data-ob-name]')?.value || '').trim() || undefined,
          avatar: selectedAvatar,
          handle: String($('[data-ob-handle]')?.value || '').trim() || undefined,
          bio: String($('[data-ob-bio]')?.value || '').trim(),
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
      const viewLink = $('[data-ob-view-link]');
      if (viewLink && canonical) {
        viewLink.href = `/${locale}/u/${encodeURIComponent(canonical)}/`;
      }
      const studioLink = dialog.querySelector('a[href$="#showcase"]');
      if (studioLink && canonical) {
        studioLink.href = `/${locale}/u/${encodeURIComponent(canonical)}/?edit=1`;
      }
      sessionStorage.setItem(SESSION_DISMISS_KEY, state.viewer?.userId || '1');
      clearOnboardingQuery();
      await refreshAuth(true);
      window.dispatchEvent(new CustomEvent('kamitsubaki-onboarding-completed'));
      step = 'done';
      renderStep();
    } catch (err) {
      setStatus(`保存失败：${err?.message || '请检查用户名或昵称格式'}`);
    }
  });

  $('[data-ob-name]')?.addEventListener('input', updateLiveCard);
  $('[data-ob-year]')?.addEventListener('change', updateLiveCard);
  $('[data-ob-handle]')?.addEventListener('input', updateLiveCard);
  dialog.querySelectorAll('[data-ob-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => window.setTimeout(updateLiveCard, 0));
  });

  // Auto-open for newly registered users with onboardingStatus === 'pending'
  // Or direct preview via URL query (?onboarding=1 / ?onboarding=preview)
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
  window.addEventListener('kamitsubaki-open-onboarding', () => void openWizard());
  maybeAutoTrigger();
  // Fallback if auth check takes too long while ?onboarding=1 is explicitly requested
  if (['1', 'true'].includes((new URLSearchParams(window.location.search).get('onboarding') || '').toLowerCase())) {
    window.setTimeout(() => {
      if (!queryTriggered) {
        queryTriggered = true;
        void openWizard({ forcePreview: !state.viewer });
      }
    }, 1200);
  }
}
