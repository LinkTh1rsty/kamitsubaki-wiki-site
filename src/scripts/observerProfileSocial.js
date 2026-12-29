import { iconMarkup } from '../lib/icons.mjs';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function formatRelativeTime(iso, socialCopy, locale) {
  if (!iso) return '';
  const raw = String(iso);
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const ts = Date.parse(normalized);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return socialCopy.justNow || '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return (socialCopy.minutesAgo || '{n}m ago').replace('{n}', String(diffMin));
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return (socialCopy.hoursAgo || '{n}h ago').replace('{n}', String(diffHour));
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return (socialCopy.daysAgo || '{n}d ago').replace('{n}', String(diffDay));
  return new Date(ts).toLocaleDateString(
    locale === 'ja' ? 'ja-JP' : locale === 'en' ? 'en-US' : 'zh-CN',
    { month: 'short', day: 'numeric' },
  );
}

/**
 * Mounts QQ-style combo likes, preset emoji reactions, like-back modal, and
 * owner-only recent visitors on the public observer profile page.
 */
export function createObserverProfileSocial({ root, apiBase, locale, config, showToast }) {
  const normalizedBase = apiBase.replace(/\/$/, '');
  const socialCopy = config.copy?.social || {};
  const presets = Array.isArray(config.reactionPresets) ? config.reactionPresets : [];
  const presetMap = new Map(presets.map((p) => [p.key, p]));
  const presetOrder = new Map(presets.map((p, idx) => [p.key, idx]));

  const $ = (sel) => root.querySelector(sel);
  const likeBtn = $('[data-profile-like-btn]');
  const likeCountEl = $('[data-profile-like-count]');
  const likeBurstEl = $('[data-profile-like-burst]');
  const socialBar = $('[data-profile-social-bar]');
  const reactionsList = $('[data-profile-reactions]');
  const pickerWrap = $('[data-reaction-picker-wrap]');
  const pickerTrigger = $('[data-reaction-picker-trigger]');
  const pickerPanel = $('[data-reaction-picker]');
  const pickerGrid = $('[data-reaction-picker-grid]');
  const socialHintEl = $('[data-profile-social-hint]');
  const socialMetaEl = $('[data-profile-social-meta]');

  const visitorsCard = $('[data-profile-visitors]');
  const visitorsStatsEl = $('[data-visitors-stats]');
  const visitorsClearBtn = $('[data-visitors-clear]');
  const visitorsListEl = $('[data-visitors-list]');
  const visitorsEmptyEl = $('[data-visitors-empty]');

  const likersDialog = $('[data-likers-dialog]');
  const likersListEl = $('[data-likers-list]');
  const likersEmptyEl = $('[data-likers-empty]');

  let currentIdentifier = '';
  let currentProfilePublic = true;
  let isEditingMode = false;
  let socialState = null;
  let loadToken = 0;
  let visitedIdentifiers = new Set();

  // Combo like batching state
  let pendingLikeDelta = 0;
  let comboDisplayCount = 0;
  let comboResetTimer = null;
  let likeFlushTimer = null;
  let likeFlushing = false;

  // Per-peer like-back batching state
  const peerPending = new Map();
  const peerTimers = new Map();
  const peerFlushing = new Set();
  const reactionInFlight = new Set();

  const buildProfileUrl = (id) => `/${locale}/u/${encodeURIComponent(id)}/`;

  let pickerCloseTimer = null;

  const positionPicker = () => {
    if (!pickerPanel || !pickerTrigger || pickerPanel.hidden) return;
    if (window.innerWidth <= 640) {
      pickerPanel.style.left = '';
      pickerPanel.style.top = '';
      pickerPanel.style.removeProperty('--picker-origin-x');
      pickerPanel.style.removeProperty('--picker-origin-y');
      pickerPanel.dataset.placement = 'bottom';
      return;
    }

    const triggerRect = pickerTrigger.getBoundingClientRect();
    if (triggerRect.bottom < 0 || triggerRect.top > window.innerHeight) {
      closePicker();
      return;
    }

    const margin = 12;
    const gap = 10;
    const panelWidth = pickerPanel.offsetWidth || 272;
    const panelHeight = pickerPanel.offsetHeight || 196;

    const spaceBelow = window.innerHeight - triggerRect.bottom;
    const spaceAbove = triggerRect.top;
    const placeTop = spaceBelow < panelHeight + gap + margin && spaceAbove > spaceBelow;

    let left = triggerRect.left;
    if (left + panelWidth > window.innerWidth - margin) {
      left = triggerRect.right - panelWidth;
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - panelWidth - margin));

    const top = placeTop
      ? Math.max(margin, triggerRect.top - panelHeight - gap)
      : Math.min(window.innerHeight - panelHeight - margin, triggerRect.bottom + gap);

    const anchorCenterX = triggerRect.left + triggerRect.width / 2;
    const originX = Math.max(16, Math.min(panelWidth - 16, Math.round(anchorCenterX - left)));

    pickerPanel.style.left = `${Math.round(left)}px`;
    pickerPanel.style.top = `${Math.round(top)}px`;
    pickerPanel.style.setProperty('--picker-origin-x', `${originX}px`);
    pickerPanel.style.setProperty('--picker-origin-y', placeTop ? 'bottom' : 'top');
    pickerPanel.dataset.placement = placeTop ? 'top' : 'bottom';
  };

  const closePicker = () => {
    if (!pickerPanel || !pickerTrigger) return;
    pickerTrigger.setAttribute('aria-expanded', 'false');
    if (pickerPanel.hidden) return;
    pickerPanel.dataset.open = 'false';
    window.clearTimeout(pickerCloseTimer);
    pickerCloseTimer = window.setTimeout(() => {
      if (pickerPanel.dataset.open !== 'true') pickerPanel.hidden = true;
    }, 180);
  };

  const openPicker = () => {
    if (!pickerPanel || !pickerTrigger) return;
    window.clearTimeout(pickerCloseTimer);
    renderPickerGrid();
    pickerPanel.hidden = false;
    pickerPanel.dataset.open = 'false';
    positionPicker();
    void pickerPanel.offsetWidth;
    requestAnimationFrame(() => {
      positionPicker();
      pickerPanel.dataset.open = 'true';
    });
    pickerTrigger.setAttribute('aria-expanded', 'true');
  };

  const closeLikersDialog = () => {
    if (!likersDialog) return;
    likersDialog.hidden = true;
    document.body.classList.remove('obs-modal-open');
  };

  const openLikersDialog = () => {
    if (!likersDialog || !socialState?.ownerInsights) return;
    renderLikersList();
    likersDialog.hidden = false;
    document.body.classList.add('obs-modal-open');
  };

  const spawnBurst = (label) => {
    if (!likeBurstEl) return;
    const spark = el('span', 'obs-like-spark', label);
    likeBurstEl.append(spark);
    window.setTimeout(() => spark.remove(), 700);
  };

  const pulseLikeButton = () => {
    if (!likeBtn) return;
    likeBtn.classList.remove('is-popping');
    void likeBtn.offsetWidth;
    likeBtn.classList.add('is-popping');
  };

  const renderLikeButton = () => {
    if (!likeBtn || !likeCountEl || !socialState) return;
    const { totalLikes, viewer, dailyLimit } = socialState;
    likeBtn.hidden = false;
    likeBtn.dataset.owner = String(Boolean(viewer.isOwner));
    likeBtn.dataset.liked = String(viewer.likedToday > 0);
    likeBtn.dataset.maxed = String(!viewer.isOwner && viewer.authenticated && viewer.remainingToday <= 0);
    if (viewer.isOwner) {
      const likersCount = socialState.ownerInsights?.recentLikers?.length || 0;
      likeCountEl.textContent =
        likersCount > 0 ? `${totalLikes || 0} · ${socialCopy.likersTitle || '谁赞过我'}` : String(totalLikes || 0);
      likeBtn.title = socialCopy.likeOwnerTooltip || '';
      likeBtn.setAttribute('aria-label', `${socialCopy.ownerLikesCount?.replace('{n}', String(totalLikes || 0)) || totalLikes}`);
    } else {
      likeCountEl.textContent = String(totalLikes || 0);
      likeBtn.title =
        viewer.authenticated && viewer.remainingToday <= 0
          ? socialCopy.likeLimitReached || ''
          : socialCopy.likeTooltip || '';
      likeBtn.setAttribute('aria-label', `${socialCopy.likeLabel || 'Like'} ${totalLikes || 0}`);
    }

    if (socialMetaEl) {
      socialMetaEl.replaceChildren();
      if (!viewer.isOwner && viewer.authenticated && viewer.likedToday > 0) {
        const badgeText =
          viewer.remainingToday > 0
            ? (socialCopy.likedTodayBadge || '{n}/10').replace('{n}', String(viewer.likedToday))
            : socialCopy.likeLimitReached || `${dailyLimit}/${dailyLimit}`;
        socialMetaEl.append(el('span', 'obs-social-quota', badgeText));
        socialMetaEl.hidden = false;
      } else {
        socialMetaEl.hidden = true;
      }
    }
  };

  const renderPickerGrid = () => {
    if (!pickerGrid || !socialState) return;
    const mySet = new Set(socialState.viewer?.myReactions || []);
    const countMap = new Map((socialState.reactions || []).map((r) => [r.key, r.count]));
    pickerGrid.replaceChildren();
    presets.forEach((preset, idx) => {
      const btn = el('button', 'obs-reaction-option');
      btn.type = 'button';
      btn.style.setProperty('--opt-idx', String(idx));
      const cnt = countMap.get(preset.key) || 0;
      btn.title = cnt > 0 ? `${preset.label} · ${cnt}` : preset.label;
      btn.setAttribute('aria-label', preset.label);
      btn.setAttribute('aria-pressed', String(mySet.has(preset.key)));
      btn.append(el('span', 'obs-reaction-option__emoji', preset.emoji));
      if (cnt > 0) {
        btn.append(el('span', 'obs-reaction-option__badge', String(cnt)));
      }
      btn.addEventListener('click', () => {
        closePicker();
        void handleReactionToggle(preset.key);
      });
      pickerGrid.append(btn);
    });
  };

  const renderReactions = () => {
    if (!socialBar || !reactionsList || !socialState) return;
    socialBar.hidden = false;
    reactionsList.replaceChildren();
    const list = Array.isArray(socialState.reactions) ? socialState.reactions : [];
    const linksEl = $('[data-profile-links]');
    const hasLinks = Boolean(linksEl && !linksEl.hidden && linksEl.children.length > 0);
    const isDesktop = window.matchMedia('(min-width: 769px)').matches;
    const maxVisible = isDesktop ? (hasLinks ? 4 : 6) : 5;
    const visibleItems = list.slice(0, maxVisible);
    const overflowCount = Math.max(0, list.length - visibleItems.length);

    for (const item of visibleItems) {
      const preset = presetMap.get(item.key);
      const pill = el('button', 'obs-reaction-pill');
      pill.type = 'button';
      pill.dataset.key = item.key;
      pill.setAttribute('aria-pressed', String(Boolean(item.reactedByMe)));
      pill.title = preset?.label || item.emoji;
      pill.append(
        el('span', 'obs-reaction-pill__emoji', item.emoji),
        el('span', 'obs-reaction-pill__count', String(item.count)),
      );
      pill.addEventListener('click', () => void handleReactionToggle(item.key));
      reactionsList.append(pill);
    }

    if (overflowCount > 0) {
      const morePill = el('button', 'obs-reaction-pill obs-reaction-pill--overflow', `+${overflowCount}`);
      morePill.type = 'button';
      morePill.title = socialCopy.reactPickerTitle || '';
      morePill.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pickerPanel?.hidden) openPicker();
        else closePicker();
      });
      reactionsList.append(morePill);
    }

    if (socialHintEl) {
      socialHintEl.textContent = socialCopy.reactEmptyHint || '';
      socialHintEl.hidden = list.length > 0;
    }
    if (pickerPanel && !pickerPanel.hidden) {
      renderPickerGrid();
    }
  };

  const createAvatarNode = (peer) => {
    const av = el('span', 'obs-peer-avatar');
    if (peer.avatarUrl) {
      const img = el('img');
      img.src = peer.avatarUrl;
      img.alt = '';
      img.loading = 'lazy';
      av.append(img);
    } else {
      av.textContent = String(peer.displayName || '?').slice(0, 1).toUpperCase();
    }
    return av;
  };

  const syncPeerLikeBackInState = (peerUserId, likedToday, remainingToday) => {
    if (!socialState?.ownerInsights) return;
    for (const list of [socialState.ownerInsights.recentVisitors, socialState.ownerInsights.recentLikers]) {
      for (const item of list || []) {
        if (item.userId === peerUserId) {
          item.likedBackToday = likedToday;
          item.remainingLikeBackToday = remainingToday;
        }
      }
    }
    renderVisitorsCard();
    if (likersDialog && !likersDialog.hidden) renderLikersList();
  };

  const flushPeerLikeBack = async (peer) => {
    const key = peer.userId;
    if (peerFlushing.has(key)) return;
    const batch = peerPending.get(key) || 0;
    if (batch <= 0) return;
    peerPending.set(key, 0);
    peerFlushing.add(key);

    try {
      const res = await fetch(
        `${normalizedBase}/api/account/profiles/${encodeURIComponent(peer.canonicalIdentifier)}/likes`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ count: batch }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok) {
        syncPeerLikeBackInState(key, Number(json.likedToday || 0), Number(json.remainingToday || 0));
      } else {
        showToast(json?.error?.code === 'profile_private' ? socialCopy.privatePeerHint : socialCopy.likeLimitReached);
      }
    } catch {
      /* keep best-effort UI */
    } finally {
      peerFlushing.delete(key);
      if ((peerPending.get(key) || 0) > 0) {
        void flushPeerLikeBack(peer);
      }
    }
  };

  const buildLikeBackButton = (peer) => {
    const btn = el('button', 'obs-likeback-btn');
    btn.type = 'button';
    if (!peer.canLikeBack) {
      btn.disabled = true;
      btn.textContent = socialCopy.privatePeerHint || 'Private';
      return btn;
    }
    const maxed = peer.remainingLikeBackToday <= 0;
    btn.disabled = maxed;
    btn.dataset.liked = String(peer.likedBackToday > 0);
    const label = maxed
      ? socialCopy.likeBackFull || '今日已回满'
      : peer.likedBackToday > 0
        ? (socialCopy.likeBackMore || '+{n}').replace('{n}', String(peer.likedBackToday))
        : socialCopy.likeBack || '回赞';
    btn.innerHTML = `${iconMarkup('thumbs-up', { width: 11, height: 11 })}<span>${label}</span>`;
    btn.addEventListener('click', () => {
      if (peer.remainingLikeBackToday <= 0) {
        showToast(socialCopy.likeLimitReached);
        return;
      }
      const nextLiked = peer.likedBackToday + 1;
      const nextRem = Math.max(0, peer.remainingLikeBackToday - 1);
      syncPeerLikeBackInState(peer.userId, nextLiked, nextRem);
      peerPending.set(peer.userId, (peerPending.get(peer.userId) || 0) + 1);
      window.clearTimeout(peerTimers.get(peer.userId));
      peerTimers.set(
        peer.userId,
        window.setTimeout(() => void flushPeerLikeBack(peer), 320),
      );
    });
    return btn;
  };

  const renderVisitorsCard = () => {
    if (!visitorsCard || !visitorsListEl || !visitorsStatsEl || !visitorsEmptyEl) return;
    const insights = socialState?.ownerInsights;
    if (!insights || isEditingMode) {
      visitorsCard.hidden = true;
      visitorsListEl.replaceChildren();
      return;
    }
    visitorsCard.hidden = false;

    visitorsStatsEl.replaceChildren(
      el('span', '', (socialCopy.totalVisitsStat || '{n}').replace('{n}', String(insights.totalVisits || 0))),
      el('span', 'obs-meta-dot', '·'),
      el('span', '', (socialCopy.todayVisitsStat || '{n}').replace('{n}', String(insights.todayVisits || 0))),
    );

    const list = Array.isArray(insights.recentVisitors) ? insights.recentVisitors : [];
    if (visitorsClearBtn) visitorsClearBtn.hidden = list.length === 0;
    visitorsEmptyEl.hidden = list.length > 0;
    visitorsListEl.replaceChildren();

    for (const peer of list) {
      const li = el('li', 'obs-peer-row');
      const identityWrap = peer.profilePublic && peer.canonicalIdentifier ? el('a', 'obs-peer-main') : el('div', 'obs-peer-main');
      if (identityWrap.tagName === 'A') {
        identityWrap.href = buildProfileUrl(peer.canonicalIdentifier);
      }
      identityWrap.append(createAvatarNode(peer));
      const meta = el('div', 'obs-peer-meta');
      meta.append(el('strong', '', peer.displayName));
      const subParts = [formatRelativeTime(peer.lastVisitedAt, socialCopy, locale)];
      if (peer.visitCount > 1) {
        subParts.push((socialCopy.visitCountBadge || '×{n}').replace('{n}', String(peer.visitCount)));
      }
      meta.append(el('small', '', subParts.filter(Boolean).join(' · ')));
      identityWrap.append(meta);

      const actions = el('div', 'obs-peer-actions');
      if (peer.canLikeBack) {
        actions.append(buildLikeBackButton(peer));
      }
      const rmBtn = el('button', 'obs-peer-remove');
      rmBtn.type = 'button';
      rmBtn.title = socialCopy.removeVisitor || '移除记录';
      rmBtn.setAttribute('aria-label', socialCopy.removeVisitor || '移除记录');
      rmBtn.innerHTML = iconMarkup('x', { width: 12, height: 12 });
      rmBtn.addEventListener('click', () => void handleRemoveVisitor(peer.userId));
      actions.append(rmBtn);

      li.append(identityWrap, actions);
      visitorsListEl.append(li);
    }
  };

  const renderLikersList = () => {
    if (!likersListEl || !likersEmptyEl || !socialState?.ownerInsights) return;
    const list = Array.isArray(socialState.ownerInsights.recentLikers)
      ? socialState.ownerInsights.recentLikers
      : [];
    likersEmptyEl.hidden = list.length > 0;
    likersListEl.replaceChildren();

    for (const peer of list) {
      const li = el('li', 'obs-peer-row obs-peer-row--modal');
      const identityWrap = peer.profilePublic && peer.canonicalIdentifier ? el('a', 'obs-peer-main') : el('div', 'obs-peer-main');
      if (identityWrap.tagName === 'A') {
        identityWrap.href = buildProfileUrl(peer.canonicalIdentifier);
      }
      identityWrap.append(createAvatarNode(peer));
      const meta = el('div', 'obs-peer-meta');
      const nameRow = el('div', 'obs-peer-name-row');
      nameRow.append(el('strong', '', peer.displayName));
      if (peer.todayLikes > 0) {
        nameRow.append(
          el(
            'span',
            'obs-peer-pill',
            (socialCopy.todayLikesFromPeer || '+{n}').replace('{n}', String(peer.todayLikes)),
          ),
        );
      }
      meta.append(nameRow);
      const subParts = [
        (socialCopy.totalLikesFromPeer || '{n}').replace('{n}', String(peer.totalLikes)),
        formatRelativeTime(peer.lastLikedAt, socialCopy, locale),
      ];
      meta.append(el('small', '', subParts.filter(Boolean).join(' · ')));
      identityWrap.append(meta);

      const actions = el('div', 'obs-peer-actions');
      actions.append(buildLikeBackButton(peer));
      li.append(identityWrap, actions);
      likersListEl.append(li);
    }
  };

  const flushLikes = async (keepalive = false) => {
    if (likeFlushing || pendingLikeDelta <= 0 || !currentIdentifier) return;
    const batch = pendingLikeDelta;
    pendingLikeDelta = 0;
    likeFlushing = true;
    const targetId = currentIdentifier;
    try {
      const res = await fetch(
        `${normalizedBase}/api/account/profiles/${encodeURIComponent(targetId)}/likes`,
        {
          method: 'POST',
          credentials: 'include',
          keepalive,
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ count: batch }),
        },
      );
      if (keepalive) return;
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok && socialState && targetId === currentIdentifier) {
        socialState.totalLikes = Number(json.totalLikes ?? socialState.totalLikes) + pendingLikeDelta;
        socialState.viewer.likedToday = Math.min(
          socialState.dailyLimit,
          Number(json.likedToday ?? socialState.viewer.likedToday) + pendingLikeDelta,
        );
        socialState.viewer.remainingToday = Math.max(
          0,
          socialState.dailyLimit - socialState.viewer.likedToday,
        );
        renderLikeButton();
      } else if (!res.ok && targetId === currentIdentifier) {
        if (json?.error?.code === 'login_required') showToast(socialCopy.likeLoginRequired);
        await refresh(targetId, { profilePublic: currentProfilePublic, isEditing: isEditingMode });
      }
    } catch {
      if (!keepalive && targetId === currentIdentifier) {
        await refresh(targetId, { profilePublic: currentProfilePublic, isEditing: isEditingMode });
      }
    } finally {
      likeFlushing = false;
      if (!keepalive && pendingLikeDelta > 0) {
        void flushLikes(false);
      }
    }
  };

  const handleLikeClick = () => {
    if (!socialState || isEditingMode) return;
    if (socialState.viewer.isOwner) {
      openLikersDialog();
      return;
    }
    if (!socialState.viewer.authenticated) {
      showToast(socialCopy.likeLoginRequired);
      return;
    }
    if (!socialState.viewer.canLike) return;
    if (socialState.viewer.remainingToday <= 0) {
      showToast(socialCopy.likeLimitReached);
      return;
    }

    socialState.totalLikes += 1;
    socialState.viewer.likedToday += 1;
    socialState.viewer.remainingToday = Math.max(0, socialState.viewer.remainingToday - 1);
    pendingLikeDelta += 1;
    comboDisplayCount += 1;
    window.clearTimeout(comboResetTimer);
    comboResetTimer = window.setTimeout(() => {
      comboDisplayCount = 0;
    }, 1100);

    pulseLikeButton();
    spawnBurst(comboDisplayCount > 1 ? `+${comboDisplayCount}` : '+1');
    renderLikeButton();

    if (socialState.viewer.remainingToday === 0) {
      showToast(socialCopy.likeLimitReached);
    }

    window.clearTimeout(likeFlushTimer);
    likeFlushTimer = window.setTimeout(() => void flushLikes(false), 320);
  };

  const handleReactionToggle = async (emojiKey) => {
    if (!socialState || isEditingMode || !currentIdentifier) return;
    if (!socialState.viewer.authenticated) {
      showToast(socialCopy.reactLoginRequired);
      return;
    }
    if (reactionInFlight.has(emojiKey)) return;

    const mySet = new Set(socialState.viewer.myReactions || []);
    const willAdd = !mySet.has(emojiKey);
    if (willAdd && mySet.size >= (socialState.maxReactionsPerUser || 5)) {
      showToast(socialCopy.reactLimitReached);
      return;
    }

    // Optimistic update
    const prevReactions = structuredClone(socialState.reactions);
    const prevMyReactions = [...socialState.viewer.myReactions];
    if (willAdd) {
      mySet.add(emojiKey);
      const existing = socialState.reactions.find((r) => r.key === emojiKey);
      if (existing) {
        existing.count += 1;
        existing.reactedByMe = true;
      } else {
        const preset = presetMap.get(emojiKey);
        if (preset) {
          socialState.reactions.push({
            key: emojiKey,
            emoji: preset.emoji,
            count: 1,
            reactedByMe: true,
          });
        }
      }
    } else {
      mySet.delete(emojiKey);
      const existing = socialState.reactions.find((r) => r.key === emojiKey);
      if (existing) {
        existing.count = Math.max(0, existing.count - 1);
        existing.reactedByMe = false;
      }
      socialState.reactions = socialState.reactions.filter((r) => r.count > 0);
    }
    socialState.reactions.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return (presetOrder.get(a.key) ?? 999) - (presetOrder.get(b.key) ?? 999);
    });
    socialState.viewer.myReactions = [...mySet];
    renderReactions();

    reactionInFlight.add(emojiKey);
    const targetId = currentIdentifier;
    try {
      const res = await fetch(
        `${normalizedBase}/api/account/profiles/${encodeURIComponent(targetId)}/reactions`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ emojiKey }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok && targetId === currentIdentifier && socialState) {
        socialState.reactions = Array.isArray(json.reactions) ? json.reactions : [];
        socialState.viewer.myReactions = Array.isArray(json.myReactions) ? json.myReactions : [];
        renderReactions();
      } else if (targetId === currentIdentifier && socialState) {
        socialState.reactions = prevReactions;
        socialState.viewer.myReactions = prevMyReactions;
        renderReactions();
        if (json?.error?.code === 'reaction_limit_reached') showToast(socialCopy.reactLimitReached);
        else if (json?.error?.code === 'login_required') showToast(socialCopy.reactLoginRequired);
      }
    } catch {
      if (targetId === currentIdentifier && socialState) {
        socialState.reactions = prevReactions;
        socialState.viewer.myReactions = prevMyReactions;
        renderReactions();
      }
    } finally {
      reactionInFlight.delete(emojiKey);
    }
  };

  const handleRemoveVisitor = async (visitorUserId) => {
    if (!socialState?.ownerInsights) return;
    const prev = [...socialState.ownerInsights.recentVisitors];
    socialState.ownerInsights.recentVisitors = prev.filter((item) => item.userId !== visitorUserId);
    renderVisitorsCard();
    try {
      const res = await fetch(
        `${normalizedBase}/api/account/public-profile/visitors/${encodeURIComponent(visitorUserId)}`,
        { method: 'DELETE', credentials: 'include', headers: { Accept: 'application/json' } },
      );
      if (!res.ok) throw new Error('delete_failed');
    } catch {
      socialState.ownerInsights.recentVisitors = prev;
      renderVisitorsCard();
    }
  };

  const handleClearVisitors = async () => {
    if (!socialState?.ownerInsights?.recentVisitors?.length) return;
    if (!window.confirm(socialCopy.clearVisitorsConfirm || '确定清空所有最近访客记录吗？')) return;
    const prev = [...socialState.ownerInsights.recentVisitors];
    socialState.ownerInsights.recentVisitors = [];
    renderVisitorsCard();
    try {
      const res = await fetch(`${normalizedBase}/api/account/public-profile/visitors`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error('clear_failed');
    } catch {
      socialState.ownerInsights.recentVisitors = prev;
      renderVisitorsCard();
    }
  };

  const recordVisitIfEligible = (identifier, snapshot) => {
    if (isEditingMode || !currentProfilePublic) return;
    if (!snapshot?.viewer?.authenticated || snapshot.viewer.isOwner) return;
    const key = identifier.toLowerCase();
    if (visitedIdentifiers.has(key)) return;
    visitedIdentifiers.add(key);
    void fetch(`${normalizedBase}/api/account/profiles/${encodeURIComponent(identifier)}/visit`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    }).catch(() => {});
  };

  // Wire static controls once
  likeBtn?.addEventListener('click', handleLikeClick);
  pickerTrigger?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pickerPanel?.hidden) openPicker();
    else closePicker();
  });
  root.querySelector('[data-reaction-picker-close]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closePicker();
  });
  visitorsClearBtn?.addEventListener('click', () => void handleClearVisitors());
  root.querySelectorAll('[data-likers-close]').forEach((node) => {
    node.addEventListener('click', closeLikersDialog);
  });

  document.addEventListener('click', (e) => {
    if (
      pickerPanel &&
      !pickerPanel.hidden &&
      !pickerWrap?.contains(e.target) &&
      !pickerPanel.contains(e.target)
    ) {
      closePicker();
    }
  });
  window.addEventListener(
    'scroll',
    () => {
      if (pickerPanel && !pickerPanel.hidden) positionPicker();
    },
    { passive: true, capture: true },
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePicker();
      closeLikersDialog();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && pendingLikeDelta > 0) {
      void flushLikes(true);
    }
  });
  window.addEventListener('pagehide', () => {
    if (pendingLikeDelta > 0) void flushLikes(true);
  });
  let resizeTimer = null;
  window.addEventListener(
    'resize',
    () => {
      if (pickerPanel && !pickerPanel.hidden) positionPicker();
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (socialState) renderReactions();
      }, 150);
    },
    { passive: true },
  );

  const setEditing = (editing) => {
    isEditingMode = Boolean(editing);
    closePicker();
    closeLikersDialog();
    if (likeBtn) likeBtn.hidden = isEditingMode || !socialState;
    if (socialBar) socialBar.hidden = isEditingMode || !socialState;
    renderVisitorsCard();
  };

  const refresh = async (identifier, options = {}) => {
    currentIdentifier = String(identifier || '').trim();
    currentProfilePublic = options.profilePublic !== false;
    isEditingMode = Boolean(options.isEditing);

    if (!currentIdentifier || isEditingMode) {
      setEditing(isEditingMode);
      return;
    }

    const token = ++loadToken;
    try {
      const res = await fetch(
        `${normalizedBase}/api/public/v1/profiles/${encodeURIComponent(currentIdentifier)}/social?locale=${encodeURIComponent(locale)}`,
        {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        },
      );
      if (token !== loadToken) return;
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      const snapshot = json?.data?.social;
      if (!snapshot) return;
      socialState = snapshot;
      renderLikeButton();
      renderReactions();
      renderVisitorsCard();
      recordVisitIfEligible(currentIdentifier, snapshot);
    } catch {
      /* keep profile usable even if social fetch fails */
    }
  };

  return { refresh, setEditing };
}
