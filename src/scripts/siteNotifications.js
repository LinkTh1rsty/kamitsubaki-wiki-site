import { api, state } from './accountStore.js';
import { localizeSiteHref } from '../lib/contactRuntime.mjs';

const CHANNEL_NAME = 'kamitsubaki-site-notif';
const POLL_INTERVAL_MS = 75000;

function formatRelativeTime(iso, locale) {
  if (!iso) return '';
  const ts = Date.parse(String(iso).includes('T') ? String(iso) : `${String(iso).replace(' ', 'T')}Z`);
  if (!Number.isFinite(ts)) return String(iso);
  try {
    return new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : locale === 'en' ? 'en-US' : 'zh-CN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return String(iso).slice(0, 16);
  }
}

function broadcastRefresh() {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'refresh', at: Date.now() });
      ch.close();
    }
  } catch {}
}

function copyFor(locale) {
  if (locale === 'ja') {
    return {
      title: '通知センター',
      markAll: 'すべて既読',
      openCenter: '通知センターを開く →',
      announcements: 'お知らせ一覧',
      empty: '新しい通知はありません。',
      emptyUnread: '未読の通知はありません。',
      guestTip: 'ログインすると投稿審査や返信通知を受け取れます。',
      loading: '読み込み中…',
      urgent: '緊急',
      announcement: 'お知らせ',
      review: '審査',
      reply: '返信',
      profileSocial: 'プロフィール',
    };
  }
  if (locale === 'en') {
    return {
      title: 'Notifications',
      markAll: 'Mark all read',
      openCenter: 'Notification center →',
      announcements: 'Announcements',
      empty: 'No notifications yet.',
      emptyUnread: 'All caught up — no unread notifications.',
      guestTip: 'Sign in to receive submission reviews & discussion alerts.',
      loading: 'Loading…',
      urgent: 'Urgent',
      announcement: 'Update',
      review: 'Review',
      reply: 'Reply',
      profileSocial: 'Profile',
    };
  }
  return {
    title: '通知中心',
    markAll: '全部已读',
    openCenter: '进入通知中心 →',
    announcements: '全部公告',
    empty: '暂无站内通知。',
    emptyUnread: '太棒了，当前没有未读通知。',
    guestTip: '登录后可实时接收投稿审稿进展、回复与权益通知。',
    loading: '正在加载…',
    urgent: '紧急',
    announcement: '公告',
    review: '审稿',
    reply: '讨论',
    profileSocial: '主页',
  };
}

function resolveItemChip(item, t) {
  if (item.priority === 'urgent') return { label: t.urgent, tone: 'urgent' };
  const ev = String(item.event_type || '');
  const cat = String(item.category || '');
  if (cat === 'profile_social') return { label: t.profileSocial, tone: 'default' };
  if (ev === 'discussion_reply' || cat === 'comment') return { label: t.reply, tone: 'default' };
  if (cat === 'announcement' || item.source_type === 'broadcast') return { label: t.announcement, tone: 'default' };
  if (['approved', 'published', 'rejected', 'returned'].includes(ev)) return { label: t.review, tone: 'default' };
  return null;
}

function resolveItemTitle(item, locale) {
  if (item.title) return String(item.title);
  const type = String(item.source_type || 'submission');
  const ev = String(item.event_type || '');
  if (locale === 'en') {
    if (ev === 'discussion_reply') return `New review reply (${type})`;
    if (ev === 'approved' || ev === 'published') return `Submission approved (${type})`;
    if (ev === 'rejected' || ev === 'returned') return `Changes requested (${type})`;
    return `Notification (${type})`;
  }
  if (locale === 'ja') {
    if (ev === 'discussion_reply') return `審査コメントに返信がありました（${type}）`;
    if (ev === 'approved' || ev === 'published') return `投稿が承認されました（${type}）`;
    if (ev === 'rejected' || ev === 'returned') return `修正依頼があります（${type}）`;
    return `通知（${type}）`;
  }
  if (ev === 'discussion_reply') return `审核讨论收到新回复（${type}）`;
  if (ev === 'approved' || ev === 'published') return `你的投稿已通过审核（${type}）`;
  if (ev === 'rejected' || ev === 'returned') return `你的投稿需要修改（${type}）`;
  return `站内通知（${type}）`;
}

function resolveItemHref(item, locale) {
  const raw = String(item.action_url || '').trim();
  const safe = localizeSiteHref(raw, locale);
  if (safe && ((safe.startsWith('/') && !safe.startsWith('//')) || /^https?:\/\//i.test(safe))) {
    return safe;
  }
  return `/${locale}/account/#notifications`;
}

function syncSidebarUnread(count) {
  document.querySelectorAll('[data-notifications-unread]').forEach((el) => {
    if (!(el instanceof HTMLElement)) return;
    if (count > 0) {
      el.textContent = count > 99 ? '99+' : String(count);
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  });
}

export function initSiteNotifications() {
  const root = document.querySelector('[data-site-notif-root]');
  if (!(root instanceof HTMLElement) || root.dataset.siteNotifReady === 'true') return;
  root.dataset.siteNotifReady = 'true';

  const locale = root.dataset.locale || document.documentElement.lang || 'zh';
  const t = copyFor(locale);
  const btn = root.querySelector('[data-site-notif-trigger]');
  const badge = root.querySelector('[data-site-notif-badge]');
  const headCount = root.querySelector('[data-site-notif-head-count]');
  const tabsWrap = root.querySelector('[data-site-notif-tabs]');
  const tabBtns = [...root.querySelectorAll('[data-site-notif-tab]')];
  const popover = root.querySelector('[data-site-notif-popover]');
  const listEl = root.querySelector('[data-site-notif-list]');
  const markAllBtn = root.querySelector('[data-site-notif-readall]');
  if (!(btn instanceof HTMLButtonElement) || !(popover instanceof HTMLElement) || !(listEl instanceof HTMLElement)) {
    return;
  }

  let open = false;
  let activeTab = 'all';
  let pollTimer = 0;
  let summaryInFlight = null;
  let lastSummaryFetchedAt = 0;
  let lastSummaryOwner = '__unset__';
  const SUMMARY_COOLDOWN_MS = 10_000;

  function setBadge(count, urgentCount = 0) {
    const text = count > 99 ? '99+' : String(count);
    if (badge instanceof HTMLElement) {
      if (count > 0) {
        badge.textContent = text;
        badge.hidden = false;
        badge.dataset.urgent = urgentCount > 0 ? 'true' : 'false';
      } else {
        badge.hidden = true;
        badge.dataset.urgent = 'false';
      }
    }
    if (headCount instanceof HTMLElement) {
      if (count > 0) {
        headCount.textContent = text;
        headCount.hidden = false;
      } else {
        headCount.hidden = true;
      }
    }
    if (markAllBtn instanceof HTMLButtonElement) {
      markAllBtn.hidden = !state.viewer;
      markAllBtn.disabled = count <= 0;
    }
    if (tabsWrap instanceof HTMLElement) {
      tabsWrap.hidden = !state.viewer;
    }
    syncSidebarUnread(state.viewer ? count : 0);
  }

  async function refreshSummary({ force = false } = {}) {
    const owner = state.viewer?.userId || null;
    if (!owner) {
      lastSummaryOwner = null;
      const boot = window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__;
      const urgent = Array.isArray(boot?.urgentBroadcasts) ? boot.urgentBroadcasts.length : 0;
      setBadge(urgent, urgent);
      return;
    }
    const now = Date.now();
    if (!force && summaryInFlight && lastSummaryOwner === owner) {
      return summaryInFlight;
    }
    if (!force && lastSummaryOwner === owner && now - lastSummaryFetchedAt < SUMMARY_COOLDOWN_MS) {
      return;
    }
    lastSummaryOwner = owner;
    const req = (async () => {
      try {
        const data = await api(`/api/account/notifications/summary?locale=${encodeURIComponent(locale)}`);
        if ((state.viewer?.userId || null) !== owner) return;
        lastSummaryFetchedAt = Date.now();
        setBadge(Number(data?.unread || 0), Number(data?.urgentCount || 0));
      } catch {
        // Keep quiet on offline / unauthenticated
      } finally {
        if (summaryInFlight === req) summaryInFlight = null;
      }
    })();
    summaryInFlight = req;
    return req;
  }

  function renderGuestList() {
    const boot = window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__;
    const urgent = Array.isArray(boot?.urgentBroadcasts) ? boot.urgentBroadcasts : [];
    const announcements = Array.isArray(boot?.announcements?.items) ? boot.announcements.items : [];
    const items = [
      ...urgent.map((u) => ({
        title: u.title,
        body: u.body,
        href: localizeSiteHref(u.actionUrl, locale) || `/${locale}/announcements/`,
        time: u.createdAt,
        urgent: u.priority === 'urgent',
      })),
      ...announcements.slice(0, 5).map((a) => ({
        title: a.title,
        body: a.summary,
        href: localizeSiteHref(a.ctaUrl, locale) || `/${locale}/announcements/?highlight=${encodeURIComponent(a.slug || a.id)}`,
        time: a.date || a.updatedAt,
        urgent: false,
      })),
    ];

    listEl.replaceChildren();
    const tip = document.createElement('div');
    tip.className = 'site-notif-guest-tip';
    tip.textContent = t.guestTip;
    listEl.append(tip);

    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'site-notif-empty';
      empty.textContent = t.empty;
      listEl.append(empty);
      return;
    }

    for (const item of items) {
      const a = document.createElement('a');
      a.className = 'site-notif-item';
      a.href = item.href;
      if (item.urgent) a.dataset.priority = 'urgent';

      const head = document.createElement('span');
      head.className = 'site-notif-item-head';
      const titleEl = document.createElement('span');
      titleEl.className = 'site-notif-item-title';
      titleEl.textContent = item.title;
      head.append(titleEl);
      a.append(head);

      if (item.body) {
        const bodyEl = document.createElement('span');
        bodyEl.className = 'site-notif-item-body';
        bodyEl.textContent = item.body;
        a.append(bodyEl);
      }

      const meta = document.createElement('span');
      meta.className = 'site-notif-item-meta';
      const chip = document.createElement('span');
      chip.className = 'site-notif-chip';
      chip.dataset.tone = item.urgent ? 'urgent' : 'default';
      chip.textContent = item.urgent ? t.urgent : t.announcement;
      meta.append(chip);
      if (item.time) {
        meta.append(document.createTextNode(formatRelativeTime(item.time, locale)));
      }
      a.append(meta);
      listEl.append(a);
    }
  }

  async function loadDropdownItems() {
    if (!state.viewer) {
      renderGuestList();
      return;
    }
    listEl.innerHTML = Array.from({ length: 3 })
      .map(
        () =>
          '<div class="site-notif-item" aria-hidden="true" style="pointer-events:none"><div class="dui-skeleton h-3.5 w-40 rounded"></div><div class="dui-skeleton h-3 w-56 max-w-full rounded mt-1.5"></div></div>',
      )
      .join('');
    try {
      const qs = new URLSearchParams({ limit: '18', locale });
      if (activeTab === 'unread') qs.set('status', 'unread');
      const data = await api(`/api/account/notifications?${qs.toString()}`);
      const items = Array.isArray(data?.items) ? data.items : [];
      if (activeTab === 'all') {
        setBadge(Number(data?.unread || 0), items.filter((i) => !i.read_at && i.priority === 'urgent').length);
      }
      listEl.replaceChildren();
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'site-notif-empty';
        empty.textContent = activeTab === 'unread' ? t.emptyUnread : t.empty;
        listEl.append(empty);
        return;
      }
      for (const item of items) {
        const isUnread = !item.read_at;
        const rowBtn = document.createElement('button');
        rowBtn.type = 'button';
        rowBtn.className = 'site-notif-item';
        rowBtn.dataset.unread = isUnread ? 'true' : 'false';
        if (item.priority === 'urgent') rowBtn.dataset.priority = 'urgent';

        const head = document.createElement('span');
        head.className = 'site-notif-item-head';
        const titleEl = document.createElement('span');
        titleEl.className = 'site-notif-item-title';
        titleEl.textContent = resolveItemTitle(item, locale);
        head.append(titleEl);
        if (isUnread) {
          const dot = document.createElement('span');
          dot.className = 'site-notif-unread-dot';
          dot.setAttribute('aria-hidden', 'true');
          head.append(dot);
        }
        rowBtn.append(head);

        const bodyText = item.body || item.review_note || '';
        if (bodyText) {
          const bodyEl = document.createElement('span');
          bodyEl.className = 'site-notif-item-body';
          bodyEl.textContent = String(bodyText);
          rowBtn.append(bodyEl);
        }

        const meta = document.createElement('span');
        meta.className = 'site-notif-item-meta';
        const chipInfo = resolveItemChip(item, t);
        if (chipInfo) {
          const chip = document.createElement('span');
          chip.className = 'site-notif-chip';
          chip.dataset.tone = chipInfo.tone;
          chip.textContent = chipInfo.label;
          meta.append(chip);
        }
        meta.append(document.createTextNode(formatRelativeTime(item.created_at, locale)));
        rowBtn.append(meta);

        rowBtn.addEventListener('click', async () => {
          if (isUnread) {
            try {
              await api(`/api/account/notifications/${encodeURIComponent(item.id)}/read`, { method: 'POST', body: {} });
              broadcastRefresh();
            } catch {}
          }
          closePopover();
          const href = resolveItemHref(item, locale);
          if (/^https?:\/\//i.test(href)) {
            window.open(href, '_blank', 'noopener,noreferrer');
          } else {
            window.location.href = href;
          }
        });
        listEl.append(rowBtn);
      }
    } catch {
      renderGuestList();
    }
  }

  function closePopover() {
    open = false;
    popover.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }

  function togglePopover() {
    open = !open;
    if (open) {
      // Close sibling chrome menu if open so two popovers never overlap
      document.querySelectorAll('details[data-chrome-menu][open]').forEach((d) => {
        if (d instanceof HTMLDetailsElement) d.open = false;
      });
    }
    popover.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) void loadDropdownItems();
  }

  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    togglePopover();
  });

  // Close notification popover when chrome menu opens
  document.querySelectorAll('details[data-chrome-menu]').forEach((details) => {
    details.addEventListener('toggle', () => {
      if (details instanceof HTMLDetailsElement && details.open && open) {
        closePopover();
      }
    });
  });

  tabBtns.forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const next = tabBtn.getAttribute('data-site-notif-tab') || 'all';
      if (next === activeTab) return;
      activeTab = next;
      tabBtns.forEach((b) => b.setAttribute('aria-pressed', b === tabBtn ? 'true' : 'false'));
      void loadDropdownItems();
    });
  });

  if (markAllBtn instanceof HTMLButtonElement) {
    markAllBtn.addEventListener('click', async () => {
      if (!state.viewer) return;
      markAllBtn.disabled = true;
      try {
        await api('/api/account/notifications/read-all', { method: 'POST', body: {} });
        setBadge(0, 0);
        broadcastRefresh();
        await loadDropdownItems();
      } catch {}
    });
  }

  document.addEventListener('click', (event) => {
    if (open && event.target instanceof Node && !root.contains(event.target)) {
      closePopover();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (open && event.key === 'Escape') closePopover();
  });

  let lastKnownViewerId = state.viewer?.userId || null;
  window.addEventListener('kamitsubaki-account-state', () => {
    const nextViewerId = state.viewer?.userId || null;
    if (nextViewerId === lastKnownViewerId) return;
    lastKnownViewerId = nextViewerId;
    void refreshSummary({ force: true });
  });
  window.addEventListener('wiki-public-bootstrap-ready', () => {
    if (!state.viewer) void refreshSummary();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refreshSummary();
  });

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = () => {
        void refreshSummary({ force: true });
        if (open) void loadDropdownItems();
      };
    }
  } catch {}

  pollTimer = window.setInterval(() => {
    if (!document.hidden) void refreshSummary({ force: true });
  }, POLL_INTERVAL_MS);
  window.addEventListener('beforeunload', () => window.clearInterval(pollTimer), { once: true });

  void refreshSummary();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initSiteNotifications, { once: true });
} else {
  initSiteNotifications();
}
