import { api, state } from './accountStore.js';
const badge = document.querySelector('[data-account-page] [data-creator-unread]');
if (badge) {
  let owner = null;
  let serial = 0;
  async function update() {
    const next = state.viewer?.userId || null;
    if (next === owner) return;
    owner = next;
    const current = ++serial;
    badge.hidden = true;
    if (!next) return;
    try {
      const data = await api('/api/account/notifications/summary');
      if (current !== serial) return;
      const count = Number(data?.contributionUnread ?? 0);
      badge.textContent = count > 99 ? '99+' : count > 0 ? String(count) : '';
      badge.hidden = count <= 0;
    } catch {
      badge.hidden = true;
    }
  }
  window.addEventListener('kamitsubaki-account-state', update);
  void update();
}
