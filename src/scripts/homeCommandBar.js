import { markObserverTransition } from '../lib/observerSession.mjs';

/**
 * Unified Home Command Bar controller:
 * - Search mode opens the Pagefind + Identity global `SiteSearch` dialog (`wiki:open-search`).
 * - Observer mode routes directly into the single site-wide `ObserverSidebar` agent (`wiki:open-observer`)
 *   or launches the Full-Screen Research Studio (`/[locale]/observer/`).
 */
function openUnifiedObserver(promptText = '', trigger = null) {
  window.dispatchEvent(
    new CustomEvent('wiki:open-observer', {
      detail: {
        ...(promptText ? { prompt: promptText } : {}),
        ...(trigger ? { trigger } : {}),
      },
    }),
  );
}

function initHomeCommandBar(root) {
  if (!(root instanceof HTMLElement) || root.dataset.commandReady === 'true') return;
  root.dataset.commandReady = 'true';

  const form = root.querySelector('[data-command-form]');
  const input = root.querySelector('[data-command-input]');
  const submitLabel = root.querySelector('[data-command-submit] span');
  const modesTrack = root.querySelector('[data-command-modes]');
  const indicator = root.querySelector('[data-command-indicator]');
  const modeButtons = Array.from(root.querySelectorAll('[data-command-mode]'));
  const chipGroups = Array.from(root.querySelectorAll('[data-command-chips]'));
  const resumeBtn = root.querySelector('[data-command-resume]');
  const studioLink = root.querySelector('[data-command-studio-link]');
  if (!(form instanceof HTMLFormElement) || !(input instanceof HTMLInputElement)) return;

  let mode = root.dataset.mode === 'ai' ? 'ai' : 'search';
  let sweepTimer = 0;
  let launchTimer = 0;

  const triggerSweep = () => {
    if (sweepTimer) window.clearTimeout(sweepTimer);
    root.classList.remove('is-sweeping');
    void root.offsetWidth;
    root.classList.add('is-sweeping');
    sweepTimer = window.setTimeout(() => {
      root.classList.remove('is-sweeping');
      sweepTimer = 0;
    }, 560);
  };

  const triggerLaunchPulse = () => {
    if (launchTimer) window.clearTimeout(launchTimer);
    root.classList.remove('is-launching');
    void root.offsetWidth;
    root.classList.add('is-launching');
    document.documentElement.dataset.observerLaunching = 'true';
    launchTimer = window.setTimeout(() => {
      root.classList.remove('is-launching');
      delete document.documentElement.dataset.observerLaunching;
      launchTimer = 0;
    }, 460);
  };

  window.addEventListener('wiki:observer-history-state', (event) => {
    const hasHistory = Boolean(event instanceof CustomEvent && event.detail?.hasHistory);
    if (resumeBtn instanceof HTMLElement) {
      resumeBtn.hidden = !hasHistory;
    }
  });

  const syncChipTabIndex = () => {
    chipGroups.forEach((group) => {
      if (!(group instanceof HTMLElement)) return;
      const visible = group.dataset.commandChips === mode;
      group.classList.toggle('is-visible', visible);
      group.setAttribute('aria-hidden', String(!visible));
      group.querySelectorAll('button, a').forEach((el) => {
        if (visible) el.removeAttribute('tabindex');
        else el.setAttribute('tabindex', '-1');
      });
    });
  };

  const syncIndicator = (instant = false) => {
    if (!(modesTrack instanceof HTMLElement) || !(indicator instanceof HTMLElement)) return;
    const active = modeButtons.find((button) => button.dataset.commandMode === mode);
    if (!(active instanceof HTMLElement)) return;
    const width = active.offsetWidth;
    const left = active.offsetLeft;
    if (instant) indicator.style.transition = 'none';
    indicator.style.width = `${width}px`;
    indicator.style.transform = `translate3d(${left}px, 0, 0)`;
    modesTrack.dataset.indicatorReady = 'true';
    if (instant) {
      void indicator.offsetWidth;
      indicator.style.transition = '';
    }
  };

  const applyMode = (nextMode) => {
    const resolved = nextMode === 'ai' ? 'ai' : 'search';
    if (resolved === mode) return;
    mode = resolved;
    root.dataset.mode = mode;
    modeButtons.forEach((button) => {
      const selected = button.dataset.commandMode === mode;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    syncChipTabIndex();
    syncIndicator(false);

    const placeholder = mode === 'ai' ? root.dataset.aiPlaceholder : root.dataset.searchPlaceholder;
    const submitText = mode === 'ai' ? root.dataset.aiSubmit : root.dataset.searchSubmit;
    if (placeholder) {
      input.placeholder = placeholder;
      input.setAttribute('aria-label', placeholder);
    }
    if (submitLabel && submitText) submitLabel.textContent = submitText;
    if (mode === 'ai') triggerSweep();
  };

  syncIndicator(true);
  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(() => syncIndicator(true)).catch(() => {});
  }
  window.addEventListener('resize', () => syncIndicator(true), { passive: true });

  input.addEventListener('input', () => {
    root.classList.toggle('has-input', input.value.trim().length > 0);
  });

  const submit = (rawQuery, triggerEl = input) => {
    const query = String(rawQuery ?? input.value).trim();
    const event = new CustomEvent('wiki:command-submit', {
      cancelable: true,
      detail: { mode, query, locale: root.dataset.locale || 'zh' },
    });
    if (!window.dispatchEvent(event)) return;

    if (mode === 'ai') {
      input.value = '';
      root.classList.remove('has-input');
      triggerLaunchPulse();
      openUnifiedObserver(query, triggerEl);
      return;
    }

    window.dispatchEvent(
      new CustomEvent('wiki:open-search', {
        detail: { query },
      }),
    );
  };

  modeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      applyMode(button.dataset.commandMode || 'search');
    });
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(input.value, input);
  });

  root.querySelectorAll('[data-command-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const term = chip.getAttribute('data-command-chip') || '';
      if (mode === 'search') input.value = term;
      submit(term, chip);
    });
  });

  resumeBtn?.addEventListener('click', () => {
    triggerLaunchPulse();
    openUnifiedObserver('', resumeBtn);
  });

  studioLink?.addEventListener('click', () => {
    const locale = root.dataset.locale || 'zh';
    const queryText = mode === 'ai' ? input.value.trim() : '';
    const targetUrl = new URL(`/${locale}/observer/`, window.location.origin);
    targetUrl.searchParams.set('from', 'home');
    if (queryText) {
      targetUrl.searchParams.set('q', queryText);
      input.value = '';
      root.classList.remove('has-input');
    }
    if (studioLink instanceof HTMLAnchorElement) {
      studioLink.href = `${targetUrl.pathname}${targetUrl.search}`;
    }
    triggerLaunchPulse();
    markObserverTransition('home-to-studio');
  });
}

document.querySelectorAll('[data-home-command-bar]').forEach(initHomeCommandBar);
