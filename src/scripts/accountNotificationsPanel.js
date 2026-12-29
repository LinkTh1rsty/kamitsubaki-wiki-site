import { api, state } from './accountStore.js';
import { localizeSiteHref } from '../lib/contactRuntime.mjs';

const CHANNEL_NAME = 'kamitsubaki-site-notif';

const CATEGORY_META = {
  zh: [
    ['review_updates', '投稿与审核结果', '词条、文章、图库、活动与同好群审核通过或退回提醒'],
    ['discussion_replies', '审核讨论回复', '审核团队在你的投稿讨论串中发送新消息'],
    ['content_updates', '支持者权益与上新', '开发日志、专属投票、内测资格与发电权益更新'],
    ['expiry_reminders', '支持档位到期提醒', '支持有效期临近 7 天、1 天及到期状态通知'],
    ['announcements', '版本更新与重要公告', '主站重大版本更新、功能上线与站点公告'],
    ['system_notices', '站内一般提醒', '团队邀请、协作状态与其他一般站内提醒'],
  ],
  ja: [
    ['review_updates', '投稿・審査結果', '記事・項目・ギャラリー・イベント等の審査結果通知'],
    ['discussion_replies', '審査コメント返信', '審査チームからの新しいコメント返信'],
    ['content_updates', 'サポーター特典・新着', '開発ログ、限定投票、ベータテスト案内'],
    ['expiry_reminders', '支援プラン期限リマインダー', '支援有効期限の 7 日前・1 日前および終了通知'],
    ['announcements', 'バージョン更新・重要なお知らせ', 'サイトのメジャーアップデートや重要なお知らせ'],
    ['system_notices', '一般的なサイト通知', 'チーム招待やその他のシステム通知'],
  ],
  en: [
    ['review_updates', 'Submissions & reviews', 'Approvals and revision requests for articles, entries, gallery & events'],
    ['discussion_replies', 'Review discussion replies', 'New comments from reviewers on your submissions'],
    ['content_updates', 'Supporter benefits & updates', 'Dev logs, polls, beta access and supporter content'],
    ['expiry_reminders', 'Supporter expiry reminders', '7-day, 1-day, and expiry notices for supporter tiers'],
    ['announcements', 'Site updates & announcements', 'Major release notes and platform-wide announcements'],
    ['system_notices', 'General site notices', 'Team invitations and other non-security notices'],
  ],
};

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const out = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) out[i] = rawData.charCodeAt(i);
  return out;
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

function formatDate(iso, locale) {
  if (!iso) return '';
  const ts = Date.parse(String(iso).includes('T') ? String(iso) : `${String(iso).replace(' ', 'T')}Z`);
  if (!Number.isFinite(ts)) return String(iso);
  try {
    return new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : locale === 'en' ? 'en-US' : 'zh-CN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return String(iso).slice(0, 16);
  }
}

function resolveCategoryBadge(item, locale) {
  if (item.priority === 'urgent') {
    return {
      label: locale === 'en' ? 'Urgent' : locale === 'ja' ? '緊急' : '紧急',
      tone: 'urgent',
    };
  }
  const ev = String(item.event_type || '');
  const cat = String(item.category || '');
  if (cat === 'profile_social') {
    return { label: locale === 'en' ? 'Profile' : locale === 'ja' ? 'プロフィール' : '主页', tone: 'default' };
  }
  if (ev === 'discussion_reply' || cat === 'comment') {
    return { label: locale === 'en' ? 'Reply' : locale === 'ja' ? '返信' : '讨论', tone: 'default' };
  }
  if (cat === 'announcement' || item.source_type === 'broadcast') {
    return { label: locale === 'en' ? 'Announcement' : locale === 'ja' ? 'お知らせ' : '公告', tone: 'default' };
  }
  if (['approved', 'published', 'rejected', 'returned'].includes(ev)) {
    return { label: locale === 'en' ? 'Review' : locale === 'ja' ? '審査' : '审稿', tone: 'default' };
  }
  return null;
}

export function initAccountNotificationsPanel() {
  const panel = document.querySelector('[data-account-panel="notifications"]');
  if (!(panel instanceof HTMLElement) || panel.dataset.notifPanelReady === 'true') return;
  panel.dataset.notifPanelReady = 'true';

  const locale = panel.dataset.locale || document.documentElement.lang || 'zh';
  const rows = CATEGORY_META[locale] || (locale.startsWith('zh') ? CATEGORY_META.zh : CATEGORY_META.en);

  const supAlert = panel.querySelector('[data-acct-notif-suppression]');
  const statUnread = panel.querySelector('[data-acct-notif-stat="unread"]');
  const statTotal = panel.querySelector('[data-acct-notif-stat="total"]');
  const statMail = panel.querySelector('[data-acct-notif-stat="mail"]');
  const listEl = panel.querySelector('[data-acct-notif-list]');
  const statusEl = panel.querySelector('[data-acct-notif-status]');
  const readAllBtn = panel.querySelector('[data-acct-notif-readall]');
  const filterBtns = [...panel.querySelectorAll('[data-acct-notif-filter]')];
  const matrixBody = panel.querySelector('[data-acct-notif-matrix-body]');
  const digestSelect = panel.querySelector('[data-acct-notif-digest]');
  const savePrefBtn = panel.querySelector('[data-acct-notif-save-prefs]');
  const dirtyHint = panel.querySelector('[data-acct-notif-dirty]');
  const prefStatusEl = panel.querySelector('[data-acct-notif-pref-status]');
  const pushEnableBtn = panel.querySelector('[data-acct-push-enable]');
  const pushDisableBtn = panel.querySelector('[data-acct-push-disable]');
  const pushTestBtn = panel.querySelector('[data-acct-push-test]');
  const pushStatusEl = panel.querySelector('[data-acct-push-status]');

  let currentFilter = 'all';
  let currentMatrix = null;
  let loaded = false;

  function setStatus(el, text) {
    if (el instanceof HTMLElement) el.textContent = text;
  }

  function setDirty(dirty) {
    if (dirtyHint instanceof HTMLElement) {
      dirtyHint.hidden = !dirty;
    }
  }

  async function loadInbox() {
    if (!state.viewer || !(listEl instanceof HTMLElement)) return;
    listEl.innerHTML = Array.from({ length: 3 })
      .map(
        () =>
          '<div class="acct-notif-card" aria-hidden="true"><div class="acct-notif-card__copy"><div class="dui-skeleton h-4 w-44 rounded"></div><div class="dui-skeleton h-3.5 w-72 max-w-full rounded mt-2"></div><div class="dui-skeleton h-3 w-24 rounded mt-2"></div></div></div>',
      )
      .join('');
    try {
      const qs = new URLSearchParams({ limit: '40', locale });
      if (currentFilter === 'unread') qs.set('status', 'unread');
      if (currentFilter === 'archived') qs.set('status', 'archived');
      const data = await api(`/api/account/notifications?${qs.toString()}`);
      const items = Array.isArray(data?.items) ? data.items : [];
      const unreadTotal = Number(data?.unread || 0);
      if (statUnread instanceof HTMLElement) {
        statUnread.textContent = String(unreadTotal);
        statUnread.dataset.tone = unreadTotal > 0 ? 'urgent' : 'default';
      }
      if (statTotal instanceof HTMLElement && currentFilter === 'all') {
        statTotal.textContent = String(items.length);
      }
      if (readAllBtn instanceof HTMLButtonElement) {
        readAllBtn.disabled = unreadTotal <= 0;
      }

      listEl.replaceChildren();
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'site-notif-empty';
        empty.textContent =
          locale === 'en'
            ? 'No notifications in this view.'
            : locale === 'ja'
              ? '該当する通知はありません。'
              : '当前视图下没有通知记录。';
        listEl.append(empty);
        return;
      }

      for (const item of items) {
        const isUnread = !item.read_at;
        const card = document.createElement('article');
        card.className = 'acct-notif-card';
        card.dataset.unread = isUnread ? 'true' : 'false';
        if (item.priority === 'urgent') card.dataset.priority = 'urgent';

        const copyWrap = document.createElement('div');
        copyWrap.className = 'acct-notif-card__copy';

        const headRow = document.createElement('div');
        headRow.className = 'acct-notif-card__head';

        const badge = resolveCategoryBadge(item, locale);
        if (badge) {
          const chip = document.createElement('span');
          chip.className = 'site-notif-chip';
          chip.dataset.tone = badge.tone;
          chip.textContent = badge.label;
          headRow.append(chip);
        }

        const titleEl = document.createElement('strong');
        titleEl.className = 'acct-notif-card__title';
        titleEl.textContent =
          item.title ||
          (item.event_type === 'discussion_reply'
            ? '审核讨论收到新回复'
            : item.event_type === 'approved' || item.event_type === 'published'
              ? '你的投稿已通过审核'
              : item.event_type === 'rejected' || item.event_type === 'returned'
                ? '你的投稿需要修改'
                : '站内通知');
        headRow.append(titleEl);
        copyWrap.append(headRow);

        const bodyText = item.body || item.review_note || '';
        if (bodyText) {
          const p = document.createElement('p');
          p.className = 'acct-notif-card__body';
          p.textContent = String(bodyText);
          copyWrap.append(p);
        }

        const timeEl = document.createElement('time');
        timeEl.className = 'acct-notif-card__time';
        timeEl.textContent = formatDate(item.created_at, locale);
        copyWrap.append(timeEl);

        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'acct-notif-card__actions';

        const safeActionHref = item.action_url ? localizeSiteHref(String(item.action_url), locale) : '';
        if (safeActionHref) {
          const a = document.createElement('a');
          a.className = 'acct-notif-pill';
          a.href = safeActionHref;
          if (/^https?:\/\//i.test(safeActionHref)) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
          }
          a.textContent = item.action_label || (locale === 'en' ? 'Open' : locale === 'ja' ? '開く' : '查看详情');
          a.addEventListener('click', () => {
            if (isUnread) {
              void api(`/api/account/notifications/${encodeURIComponent(item.id)}/read`, {
                method: 'POST',
                body: {},
              })
                .then(() => broadcastRefresh())
                .catch(() => {});
            }
          });
          actionsWrap.append(a);
        }

        if (isUnread) {
          const readBtn = document.createElement('button');
          readBtn.type = 'button';
          readBtn.className = 'acct-notif-pill';
          readBtn.textContent = locale === 'en' ? 'Mark read' : locale === 'ja' ? '既読' : '标为已读';
          readBtn.addEventListener('click', async () => {
            await api(`/api/account/notifications/${encodeURIComponent(item.id)}/read`, { method: 'POST', body: {} });
            broadcastRefresh();
            await loadInbox();
          });
          actionsWrap.append(readBtn);
        }

        if (currentFilter !== 'archived' && item.source_type !== 'article' && item.source_type !== 'gallery') {
          const archBtn = document.createElement('button');
          archBtn.type = 'button';
          archBtn.className = 'acct-notif-pill';
          archBtn.textContent = locale === 'en' ? 'Archive' : locale === 'ja' ? 'アーカイブ' : '归档';
          archBtn.addEventListener('click', async () => {
            await api(`/api/account/notifications/${encodeURIComponent(item.id)}/archive`, {
              method: 'POST',
              body: {},
            });
            broadcastRefresh();
            await loadInbox();
          });
          actionsWrap.append(archBtn);
        }

        card.append(copyWrap, actionsWrap);
        listEl.append(card);
      }
    } catch {
      setStatus(statusEl, locale === 'en' ? 'Failed to load notifications.' : '加载通知失败，请稍后重试。');
    }
  }

  function renderMatrixTable(matrix) {
    if (!(matrixBody instanceof HTMLElement)) return;
    matrixBody.replaceChildren();
    for (const [key, title, desc] of rows) {
      const entry = matrix[key] || { inApp: true, email: true, push: true };
      const tr = document.createElement('tr');

      const tdLabel = document.createElement('td');
      const strong = document.createElement('strong');
      strong.className = 'acct-notif-cat-title';
      strong.textContent = title;
      const small = document.createElement('small');
      small.className = 'acct-notif-cat-desc';
      small.textContent = desc;
      tdLabel.append(strong, small);
      tr.append(tdLabel);

      for (const ch of ['inApp', 'email', 'push']) {
        const td = document.createElement('td');
        const wrap = document.createElement('label');
        wrap.className = 'acct-notif-switch';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'acct-notif-switch__input';
        input.setAttribute('role', 'switch');
        input.checked = Boolean(entry[ch]);
        input.dataset.cat = key;
        input.dataset.channel = ch;
        input.setAttribute('aria-label', `${title} - ${ch}`);
        input.addEventListener('change', () => {
          if (!currentMatrix) return;
          currentMatrix[key] = { ...(currentMatrix[key] || {}), [ch]: input.checked };
          setDirty(true);
        });
        const track = document.createElement('span');
        track.className = 'acct-notif-switch__track';
        track.setAttribute('aria-hidden', 'true');
        wrap.append(input, track);
        td.append(wrap);
        tr.append(td);
      }
      matrixBody.append(tr);
    }
  }

  async function refreshPushBrowserState(configured, count) {
    let subscribed = false;
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw-push.js');
        subscribed = Boolean(await reg?.pushManager?.getSubscription());
      }
    } catch {}
    if (pushEnableBtn instanceof HTMLButtonElement) pushEnableBtn.hidden = subscribed || !configured;
    if (pushDisableBtn instanceof HTMLButtonElement) pushDisableBtn.hidden = !subscribed;
    if (pushTestBtn instanceof HTMLButtonElement) pushTestBtn.hidden = !subscribed;
    if (!configured) {
      setStatus(
        pushStatusEl,
        locale === 'en'
          ? 'Desktop push service is not enabled on this server yet.'
          : '服务端暂未开启 Web Push 推送密钥。',
      );
    } else if (subscribed) {
      setStatus(
        pushStatusEl,
        locale === 'en'
          ? `Desktop notifications active on this device (${count} total device(s)).`
          : `本设备已开启浏览器桌面通知（名下共 ${count} 台订阅设备）。`,
      );
    } else {
      setStatus(
        pushStatusEl,
        locale === 'en'
          ? 'Enable browser notifications to get instant alerts for submission reviews and replies.'
          : '开启后，即使未打开网页也能及时收到投稿审核进展与回复提醒。',
      );
    }
  }

  async function loadPreferences() {
    if (!state.viewer) return;
    if (matrixBody instanceof HTMLElement && !matrixBody.childElementCount) {
      matrixBody.innerHTML = Array.from({ length: rows.length })
        .map(
          () =>
            '<tr aria-hidden="true"><td><div class="dui-skeleton h-4 w-32 rounded"></div><div class="dui-skeleton h-3 w-56 max-w-full rounded mt-1.5"></div></td><td><div class="dui-skeleton h-5 w-9 rounded-full"></div></td><td><div class="dui-skeleton h-5 w-9 rounded-full"></div></td><td><div class="dui-skeleton h-5 w-9 rounded-full"></div></td></tr>',
        )
        .join('');
    }
    try {
      const data = await api('/api/account/notification-preferences');
      currentMatrix = data.matrix;
      renderMatrixTable(currentMatrix);
      setDirty(false);
      if (digestSelect instanceof HTMLSelectElement) {
        digestSelect.value = data.digestMode === 'instant' ? 'instant' : 'batch';
      }
      const suppressed = Boolean(data?.suppression?.suppressed);
      if (supAlert instanceof HTMLElement) {
        supAlert.hidden = !suppressed;
      }
      if (statMail instanceof HTMLElement) {
        statMail.textContent = suppressed
          ? locale === 'en'
            ? 'Paused'
            : locale === 'ja'
              ? '停止中'
              : '退信暂停'
          : locale === 'en'
            ? 'Active'
            : locale === 'ja'
              ? '正常'
              : '投递正常';
        statMail.dataset.tone = suppressed ? 'urgent' : 'ok';
      }
      await refreshPushBrowserState(Boolean(data.webPushConfigured), Number(data.pushSubscriptionCount || 0));
    } catch {
      setStatus(prefStatusEl, locale === 'en' ? 'Could not load preferences.' : '读取通知偏好失败。');
    }
  }

  async function loadAll() {
    if (!state.viewer) return;
    loaded = true;
    await Promise.all([loadInbox(), loadPreferences()]);
  }

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      currentFilter = btn.getAttribute('data-acct-notif-filter') || 'all';
      filterBtns.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      void loadInbox();
    });
  });

  if (digestSelect instanceof HTMLSelectElement) {
    digestSelect.addEventListener('change', () => setDirty(true));
  }

  if (readAllBtn instanceof HTMLButtonElement) {
    readAllBtn.addEventListener('click', async () => {
      readAllBtn.disabled = true;
      try {
        await api('/api/account/notifications/read-all', { method: 'POST', body: {} });
        setStatus(statusEl, locale === 'en' ? 'All notifications marked as read.' : '已全部标为已读。');
        broadcastRefresh();
        await loadInbox();
      } catch {
        setStatus(statusEl, locale === 'en' ? 'Action failed.' : '操作失败，请稍后重试。');
      } finally {
        readAllBtn.disabled = false;
      }
    });
  }

  if (savePrefBtn instanceof HTMLButtonElement) {
    savePrefBtn.addEventListener('click', async () => {
      if (!currentMatrix) return;
      savePrefBtn.disabled = true;
      setStatus(prefStatusEl, locale === 'en' ? 'Saving…' : '正在保存…');
      try {
        const digestMode = digestSelect instanceof HTMLSelectElement ? digestSelect.value : 'batch';
        await api('/api/account/notification-preferences', {
          method: 'PUT',
          body: { matrix: currentMatrix, digestMode },
        });
        setDirty(false);
        setStatus(prefStatusEl, locale === 'en' ? 'Preferences saved.' : '通知与邮件偏好已保存生效。');
      } catch {
        setStatus(prefStatusEl, locale === 'en' ? 'Failed to save preferences.' : '保存失败，请稍后重试。');
      } finally {
        savePrefBtn.disabled = false;
      }
    });
  }

  if (pushEnableBtn instanceof HTMLButtonElement) {
    pushEnableBtn.addEventListener('click', async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        setStatus(pushStatusEl, '当前浏览器不支持桌面推送。');
        return;
      }
      pushEnableBtn.disabled = true;
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          setStatus(pushStatusEl, '未获得浏览器通知权限，请在浏览器设置中允许通知。');
          return;
        }
        const keyRes = await api('/api/account/push/vapid-key');
        if (!keyRes?.publicKey) {
          setStatus(pushStatusEl, '服务端尚未启用桌面推送。');
          return;
        }
        const reg = await navigator.serviceWorker.register('/sw-push.js', { scope: '/' });
        await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
          });
        }
        await api('/api/account/push/subscribe', {
          method: 'POST',
          body: { subscription: sub.toJSON(), locale, deviceLabel: navigator.userAgent.slice(0, 100) },
        });
        await loadPreferences();
      } catch {
        setStatus(pushStatusEl, '开启桌面推送失败，请稍后重试。');
      } finally {
        pushEnableBtn.disabled = false;
      }
    });
  }

  if (pushDisableBtn instanceof HTMLButtonElement) {
    pushDisableBtn.addEventListener('click', async () => {
      pushDisableBtn.disabled = true;
      try {
        let endpoint = '';
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration('/sw-push.js');
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) {
            endpoint = sub.endpoint;
            await sub.unsubscribe();
          }
        }
        await api(
          endpoint ? `/api/account/push/subscribe?endpoint=${encodeURIComponent(endpoint)}` : '/api/account/push/subscribe',
          { method: 'DELETE' },
        );
        await loadPreferences();
      } catch {
        setStatus(pushStatusEl, '取消订阅失败。');
      } finally {
        pushDisableBtn.disabled = false;
      }
    });
  }

  if (pushTestBtn instanceof HTMLButtonElement) {
    pushTestBtn.addEventListener('click', async () => {
      pushTestBtn.disabled = true;
      try {
        const res = await api('/api/account/push/test', { method: 'POST', body: {} });
        setStatus(
          pushStatusEl,
          res?.sent > 0 ? '已发出一条测试桌面通知，请留意系统弹窗！' : '未找到有效订阅设备。',
        );
      } catch {
        setStatus(pushStatusEl, '测试推送发送失败。');
      } finally {
        pushTestBtn.disabled = false;
      }
    });
  }

  window.addEventListener('kamitsubaki-account-panel-change', (ev) => {
    if (ev?.detail?.panel === 'notifications') void loadAll();
  });
  window.addEventListener('kamitsubaki-account-state', () => {
    if (state.viewer && !panel.hidden && !loaded) void loadAll();
  });

  if (state.viewer && !panel.hidden) void loadAll();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAccountNotificationsPanel, { once: true });
} else {
  initAccountNotificationsPanel();
}
