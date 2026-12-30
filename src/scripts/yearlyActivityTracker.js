// Compatibility bridge: unified telemetry in siteAnalytics.js now handles
// authenticated pageviews, accurate 3-metric dwell heartbeats, and domain events
// in one pipeline (and mirrors them into user_yearly_activity_stats server-side).

import { state } from './accountStore.js';

export function initYearlyActivityTracker() {
  if (typeof window === 'undefined') return;
  if (window.__kamitsubakiActivityTracked) return;
  window.__kamitsubakiActivityTracked = true;

  const notifyIdentity = () => {
    if (!state.viewer?.userId) return;
    window.dispatchEvent(
      new CustomEvent('kamitsubaki-account-state', {
        detail: { viewer: state.viewer, userId: state.viewer.userId },
      }),
    );
  };

  if (state.viewer?.userId) {
    window.setTimeout(notifyIdentity, 300);
  }
}
