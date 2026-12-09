import './socialContact.js';
import './supportFloat.js';
import {claimFloatingPanel,onFloatingPanelChange} from '../lib/floatingPanels.js';

const initialize = () => {
  const dock = document.querySelector('[data-tools-dock]');
  if (dock instanceof HTMLDetailsElement && !dock.dataset.ready) {
    dock.dataset.ready = 'true';
    // Footer contact links still reach the existing contact widget in its drawer.
    document.addEventListener('click', (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link) return;
      const url = new URL(link.href, location.href);
      if (url.origin === location.origin && url.pathname === location.pathname && url.hash === '#social-contact') {
        dock.open = true;
        const toggle = dock.querySelector('[data-social-contact-toggle]');
        if (toggle?.getAttribute('aria-expanded') !== 'true') toggle?.click();
      }
    });
    const openContactHash = () => {
      if (location.hash !== '#social-contact') return;
      dock.open = true;
      const toggle = dock.querySelector('[data-social-contact-toggle]');
      if (toggle?.getAttribute('aria-expanded') !== 'true') toggle?.click();
    };
    window.addEventListener('hashchange', openContactHash);
    // Allow the existing widgets to finish binding their DOMContentLoaded handlers.
    window.setTimeout(openContactHash, 0);
  }

  const markCurrentPage=()=>document.querySelectorAll('.home-chrome__links a[href]').forEach(link=>{
    const url=new URL(link.href,location.href);
    if(url.origin===location.origin && url.pathname===location.pathname && (!url.hash || url.hash===location.hash))link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  markCurrentPage();window.addEventListener('hashchange',markCurrentPage);window.addEventListener('popstate',markCurrentPage);

  const primaryNav = document.querySelector('[data-primary-nav]');
  const primaryPill = primaryNav?.querySelector('[data-primary-nav-pill]');
  if (primaryNav instanceof HTMLElement && primaryPill instanceof HTMLElement && !primaryNav.dataset.pillInit) {
    primaryNav.dataset.pillInit = 'true';
    const links = Array.from(primaryNav.querySelectorAll('.home-chrome__primary-link'));
    const activeLink = () => links.find((item) => item.getAttribute('aria-current') === 'page') || null;
    const movePill = (target, instant = false) => {
      if (!(target instanceof HTMLElement)) {
        primaryPill.style.opacity = '0';
        return;
      }
      if (instant) primaryPill.style.transition = 'none';
      primaryPill.style.width = `${target.offsetWidth}px`;
      primaryPill.style.transform = `translate3d(${target.offsetLeft}px, 0, 0)`;
      primaryPill.style.opacity = '1';
      if (instant) {
        void primaryPill.offsetWidth;
        primaryPill.style.transition = '';
      }
    };
    const syncRest = (instant = false) => movePill(activeLink(), instant);
    primaryNav.dataset.pillReady = 'true';
    syncRest(true);
    links.forEach((link) => {
      link.addEventListener('pointerenter', () => movePill(link));
      link.addEventListener('focus', () => movePill(link));
    });
    primaryNav.addEventListener('pointerleave', () => syncRest());
    primaryNav.addEventListener('focusout', (event) => {
      if (!primaryNav.contains(event.relatedTarget)) syncRest();
    });
    window.addEventListener('resize', () => syncRest(true), { passive: true });
  }

  const chrome = document.querySelector('.home-chrome');
  if (chrome instanceof HTMLElement && !chrome.dataset.scrollChromeReady) {
    chrome.dataset.scrollChromeReady = 'true';
    const root = document.documentElement;
    const brand = chrome.querySelector('.home-chrome__brand');
    const workspaceLabels = [...document.querySelectorAll('.workspace-page .workspace-header :is(.workspace-back, .workspace-eyebrow)')];
    let lastScrollY = Math.max(0, window.scrollY);
    let downTravel = 0;
    let upTravel = 0;
    let inTopBand = false;
    let focused = false;
    let lastToggleAt = 0;
    let collapseTimer = 0;
    let rafId = 0;

    const COOLDOWN_MS = 360;
    const TOP_REVEAL_Y = 48;
    const COLLAPSE_MIN_Y = 120;
    const DOWN_THRESHOLD = 64;
    const UP_THRESHOLD = 72;

    const hasOpenMenu = () => Boolean(chrome.querySelector('details[open]'));
    const isCollapsed = () => root.dataset.chromeCollapsed === 'true';
    const workspaceHeaderCleared = () => {
      if (!brand || !workspaceLabels.length) return true;
      const anchorTop = brand.getBoundingClientRect().top;
      return workspaceLabels.every(label => label.getBoundingClientRect().bottom <= anchorTop);
    };
    const canCollapse = y => y > COLLAPSE_MIN_Y && workspaceHeaderCleared();

    const setCollapsed = (next, force = false) => {
      if (next === isCollapsed()) return;
      const now = performance.now();
      if (!force && now - lastToggleAt < COOLDOWN_MS) return;
      lastToggleAt = now;
      if (next) root.dataset.chromeCollapsed = 'true';
      else delete root.dataset.chromeCollapsed;
    };

    const scheduleCollapseCheck = (delay = 360) => {
      window.clearTimeout(collapseTimer);
      collapseTimer = window.setTimeout(() => {
        if (!inTopBand && !focused && !hasOpenMenu() && canCollapse(window.scrollY)) {
          setCollapsed(true);
        }
      }, delay);
    };

    const onScroll = () => {
      rafId = 0;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.min(maxScroll, Math.max(0, window.scrollY));
      const delta = y - lastScrollY;
      lastScrollY = y;

      const revealImmediately = y <= TOP_REVEAL_Y || (isCollapsed() && !workspaceHeaderCleared());
      if (revealImmediately || hasOpenMenu() || inTopBand || focused) {
        downTravel = 0;
        upTravel = 0;
        setCollapsed(false, revealImmediately);
        return;
      }

      // Ignore sub-pixel jitter and elastic overscroll bounce near bottom edge.
      if (Math.abs(delta) < 2) return;
      if (maxScroll > 0 && y >= maxScroll - 8 && delta < 0) return;

      if (delta > 0) {
        upTravel = 0;
        downTravel += delta;
        if (downTravel >= DOWN_THRESHOLD && canCollapse(y)) {
          downTravel = 0;
          setCollapsed(true);
        }
      } else {
        downTravel = 0;
        upTravel += -delta;
        if (upTravel >= UP_THRESHOLD) {
          upTravel = 0;
          setCollapsed(false);
        }
      }
    };

    window.addEventListener('scroll', () => {
      if (!rafId) rafId = window.requestAnimationFrame(onScroll);
    }, { passive: true });

    // Continuous top hover band keeps chrome open while moving horizontally between Logo, Nav, and Actions.
    document.addEventListener('pointermove', (event) => {
      if (event.pointerType && event.pointerType !== 'mouse') return;
      const withinBand = event.clientY <= 84;
      const farBelowBand = event.clientY > 112;
      if (withinBand) {
        if (!inTopBand) {
          inTopBand = true;
          window.clearTimeout(collapseTimer);
          setCollapsed(false, true);
        }
      } else if (inTopBand && farBelowBand) {
        inTopBand = false;
        scheduleCollapseCheck(360);
      }
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      if (!inTopBand) return;
      inTopBand = false;
      scheduleCollapseCheck(360);
    });

    chrome.addEventListener('focusin', () => {
      focused = true;
      window.clearTimeout(collapseTimer);
      setCollapsed(false, true);
    });
    chrome.addEventListener('focusout', (event) => {
      if (!chrome.contains(event.relatedTarget)) {
        focused = false;
        scheduleCollapseCheck(300);
      }
    });
    chrome.addEventListener('toggle', () => {
      if (hasOpenMenu()) {
        window.clearTimeout(collapseTimer);
        setCollapsed(false, true);
      } else {
        scheduleCollapseCheck(300);
      }
    }, true);

    if (canCollapse(window.scrollY) && !hasOpenMenu()) setCollapsed(true, true);
  }
  const menus = [...document.querySelectorAll('[data-chrome-menu]')];
  for (const menu of menus) {
    if (!(menu instanceof HTMLDetailsElement) || menu.dataset.menuReady) continue;
    menu.dataset.menuReady = 'true';
    const close = (restoreFocus = false) => {
      if (!menu.open) return;
      const focusWasInside = menu.contains(document.activeElement);
      menu.querySelectorAll('[data-support-float]').forEach(root => root.dispatchEvent(new CustomEvent('support-float:close')));
      menu.querySelectorAll('[data-social-contact-close], [data-live-events-close]').forEach(button => button.click());
      menu.open = false;
      if (restoreFocus || focusWasInside) menu.querySelector('summary')?.focus({ preventScroll: true });
    };
    menu.addEventListener('toggle', () => {
      if (menu.open) {claimFloatingPanel(menu.hasAttribute('data-tools-dock')?'tools':'navigation');menus.filter(other => other !== menu).forEach(other => { other.open = false; });}
      else {
        const focusWasInside = menu.contains(document.activeElement);
        menu.querySelectorAll('[data-support-float]').forEach(root => root.dispatchEvent(new CustomEvent('support-float:close')));
        menu.querySelectorAll('[data-social-contact-close], [data-live-events-close]').forEach(button => button.click());
        if (focusWasInside) menu.querySelector('summary')?.focus({ preventScroll: true });
      }
    });
    onFloatingPanelChange(id=>{if(id!==(menu.hasAttribute('data-tools-dock')?'tools':'navigation'))close();});
    menu.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('[data-reader-tool-open="ai"]')) {
        close();
        return;
      }
      if (event.target.closest('a[href]')) close();
      const toggle = event.target.closest('[data-social-contact-toggle], [data-live-events-toggle]');
      if (toggle?.getAttribute('aria-expanded') === 'true') {
        window.requestAnimationFrame(() => toggle.parentElement.querySelector('[data-social-contact-close], [data-live-events-close]')?.focus());
      }
      const closeButton = event.target.closest('[data-social-contact-close], [data-live-events-close]');
      if (closeButton && menu.open && closeButton.contains(document.activeElement)) {
        closeButton.closest('aside')?.querySelector('[data-social-contact-toggle], [data-live-events-toggle]')?.focus();
      }
    });
    document.addEventListener('pointerdown', event => { if (!menu.contains(event.target)) close(); });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      // Escape from a nested widget returns to its real menu entry first.
      const panel = event.target instanceof Element ? event.target.closest('[data-social-contact-panel], [data-live-events-panel]') : null;
      if (panel && menu.contains(panel)) {
        panel.closest('aside')?.querySelector('[data-social-contact-toggle], [data-live-events-toggle]')?.focus({ preventScroll: true });
        return;
      }
      close(menu.contains(document.activeElement));
    });
    document.addEventListener('focusin', event => { if (!menu.contains(event.target)) close(); });
  }
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
else initialize();
