import christmasCssUrl from '../../styles/occasions/christmas.css?url';
import showcaseCssUrl from '../../styles/occasions/christmasShowcase.css?url';
import { CHRISTMAS_LAUNCHER_COPY, normalizeLocaleKey } from '../../lib/occasions/launcherCopy.mjs';
import { matchesOccasionKeyword } from '../../lib/occasions/resolver.mjs';
import { resolveSnowProfile } from '../../lib/occasions/snowProfile.mjs';
import { ensureStylesheet } from '../../lib/lazyAsset.js';

const FIR_TREE_ICON_SVG = `
<svg class="occasion-xmas-launcher__icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path class="occasion-xmas-launcher__star" d="M12 1.5L12.75 3.6L14.85 4.35L12.75 5.1L12 7.2L11.25 5.1L9.15 4.35L11.25 3.6L12 1.5Z" fill="currentColor"/>
  <path d="M12 6.8L7.4 12.6H10.3L6 18.2H18L13.7 12.6H16.6L12 6.8Z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
  <line x1="12" y1="18.2" x2="12" y2="21.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>
</svg>
`;

function isLightTheme() {
  return document.documentElement.dataset.theme === 'light';
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function buildSnowSprites(lightMode) {
  // 1. Soft depth snow puff sprite (32x32)
  const puff = document.createElement('canvas');
  puff.width = 32;
  puff.height = 32;
  const pCtx = puff.getContext('2d');
  const grad = pCtx.createRadialGradient(16, 16, 0, 16, 16, 15);
  if (lightMode) {
    grad.addColorStop(0, 'rgba(128, 154, 190, 0.95)');
    grad.addColorStop(0.42, 'rgba(142, 168, 204, 0.62)');
    grad.addColorStop(1, 'rgba(142, 168, 204, 0)');
  } else {
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.45, 'rgba(236, 244, 255, 0.68)');
    grad.addColorStop(1, 'rgba(236, 244, 255, 0)');
  }
  pCtx.fillStyle = grad;
  pCtx.fillRect(0, 0, 32, 32);

  // 2. Delicate 6-arm ice crystal snowflake sprite (48x48)
  const crystal = document.createElement('canvas');
  crystal.width = 48;
  crystal.height = 48;
  const cCtx = crystal.getContext('2d');
  cCtx.translate(24, 24);

  const glow = cCtx.createRadialGradient(0, 0, 0, 0, 0, 20);
  if (lightMode) {
    glow.addColorStop(0, 'rgba(116, 145, 184, 0.45)');
    glow.addColorStop(1, 'rgba(116, 145, 184, 0)');
  } else {
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  }
  cCtx.fillStyle = glow;
  cCtx.fillRect(-24, -24, 48, 48);

  cCtx.strokeStyle = lightMode ? 'rgba(104, 134, 174, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  cCtx.lineCap = 'round';
  for (let arm = 0; arm < 6; arm += 1) {
    cCtx.save();
    cCtx.rotate((arm * Math.PI) / 3);
    cCtx.lineWidth = 1.9;
    cCtx.beginPath();
    cCtx.moveTo(0, 0);
    cCtx.lineTo(0, -17);
    cCtx.stroke();

    cCtx.lineWidth = 1.35;
    for (const [by, bl] of [[-7, 4.2], [-12.2, 5.2]]) {
      cCtx.beginPath();
      cCtx.moveTo(-bl, by - bl * 0.72);
      cCtx.lineTo(0, by);
      cCtx.lineTo(bl, by - bl * 0.72);
      cCtx.stroke();
    }
    cCtx.restore();
  }

  return { puff, crystal };
}

const SNOW_IDLE_MS = 60_000;
const SNOW_COVER_CHECK_MS = 1000;
// :is() is forgiving, so browsers without :modal still match the rest.
const SNOW_COVERS = ':is(dialog:modal, .pswp--open, .ve-workbench, html.site-intro-enabled)';
const ACTIVITY_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'];

function readSnowProfile() {
  return resolveSnowProfile({
    width: window.innerWidth,
    devicePixelRatio: window.devicePixelRatio,
    cores: navigator.hardwareConcurrency,
    memory: navigator.deviceMemory,
    saveData: navigator.connection?.saveData,
    reducedMotion: prefersReducedMotion(),
  });
}

function createAmbientSnowfall({ defaultEnabled, profile }) {
  if (!defaultEnabled) {
    return {
      setPaused() {},
      destroy() {},
    };
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'occasion-xmas-snow';
  canvas.setAttribute('aria-hidden', 'true');
  // Lock fixed viewport geometry BEFORE DOM insertion so async stylesheet arrival never triggers a full-viewport CLS.
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:38;opacity:0;';
  document.body.append(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return {
      setPaused() {},
      destroy() {},
    };
  }

  // Sleep out most of each interval in a timer: a bare rAF loop would wake every display frame.
  const frameGap = 1000 / profile.fps - 12;
  let paused = false;
  let asleep = false;
  let scrolling = false;
  let width = 0;
  let height = 0;
  let flakes = [];
  let rafId = 0;
  let timerId = 0;
  let resizeId = 0;
  let scrollId = 0;
  let lastTime = 0;
  let lastActivity = performance.now();
  let lastCoverCheck = 0;
  let cachedLight = null;
  let sprites = null;

  function ensureSprites() {
    const light = isLightTheme();
    if (!sprites || cachedLight !== light) {
      cachedLight = light;
      sprites = buildSnowSprites(light);
    }
    return sprites;
  }

  function buildFlakes() {
    flakes = Array.from({ length: profile.count }, (_, i) => {
      const depth = 0.18 + ((i * 29) % 37) / 37 * 0.82;
      const isCrystal = i % 4 === 0 && depth > 0.45;
      const size = isCrystal
        ? 9.5 + depth * 7.5
        : 3.4 + depth * 6.4;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        size,
        isCrystal,
        vy: 18 + depth * 32,
        phase: Math.random() * Math.PI * 2,
        swayFreq: 0.45 + Math.random() * 0.55,
        swayAmp: 12 + depth * 18,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.9,
        alpha: isCrystal ? 0.58 + depth * 0.34 : 0.42 + depth * 0.46,
      };
    });
  }

  function resize() {
    const nextWidth = window.innerWidth;
    const nextHeight = window.innerHeight;
    // Mobile toolbars change only the height, on every scroll direction change.
    if (nextWidth === width && Math.abs(nextHeight - height) < 160) return;
    for (const f of flakes) {
      f.x *= nextWidth / width;
      f.y *= nextHeight / height;
    }
    width = nextWidth;
    height = nextHeight;
    canvas.width = Math.max(1, Math.floor(width * profile.dpr));
    canvas.height = Math.max(1, Math.floor(height * profile.dpr));
    if (!flakes.length) buildFlakes();
  }

  function draw(ts) {
    const dt = lastTime ? Math.min((ts - lastTime) / 1000, 0.1) : 0.016;
    lastTime = ts;
    const { dpr } = profile;
    const { puff, crystal } = ensureSprites();
    const breeze = Math.sin(ts * 0.00032) * 11;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (let i = 0; i < flakes.length; i += 1) {
      const f = flakes[i];
      f.phase += f.swayFreq * dt;
      f.y += f.vy * dt;
      f.x += (Math.sin(f.phase) * f.swayAmp + breeze) * dt;
      if (f.y > height + 18) {
        f.y = -18;
        f.x = Math.random() * width;
      }
      if (f.x > width + 18) f.x = -18;
      else if (f.x < -18) f.x = width + 18;

      ctx.globalAlpha = f.alpha;
      const half = f.size * 0.5;
      if (f.isCrystal) {
        f.angle += f.spin * dt;
        const cos = Math.cos(f.angle) * dpr;
        const sin = Math.sin(f.angle) * dpr;
        ctx.setTransform(cos, sin, -sin, cos, f.x * dpr, f.y * dpr);
        ctx.drawImage(crystal, -half, -half, f.size, f.size);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        ctx.drawImage(puff, f.x - half, f.y - half, f.size, f.size);
      }
    }
    ctx.globalAlpha = 1;
  }

  function schedule(delay) {
    timerId = window.setTimeout(() => {
      timerId = 0;
      rafId = window.requestAnimationFrame(step);
    }, delay);
  }

  function step(ts) {
    rafId = 0;
    if (ts - lastActivity > SNOW_IDLE_MS) {
      asleep = true;
      canvas.classList.remove('is-active');
      return;
    }
    // Checked once a second from the loop itself, so no observer has to watch the whole body.
    if (!lastCoverCheck || ts - lastCoverCheck >= SNOW_COVER_CHECK_MS) {
      if (document.querySelector(SNOW_COVERS)) {
        lastCoverCheck = 0;
        lastTime = 0;
        schedule(SNOW_COVER_CHECK_MS);
        return;
      }
      lastCoverCheck = ts;
    }
    draw(ts);
    schedule(frameGap);
  }

  function start() {
    if (rafId || timerId || paused || asleep || scrolling || document.hidden) return;
    canvas.style.opacity = '';
    canvas.classList.add('is-active');
    lastTime = 0;
    rafId = window.requestAnimationFrame(step);
  }

  function stop() {
    window.cancelAnimationFrame(rafId);
    window.clearTimeout(timerId);
    rafId = 0;
    timerId = 0;
  }

  function onActivity() {
    lastActivity = performance.now();
    if (!asleep) return;
    asleep = false;
    start();
  }

  function onScroll() {
    onActivity();
    if (!profile.pauseOnScroll) return;
    if (!scrolling) {
      scrolling = true;
      stop();
    }
    window.clearTimeout(scrollId);
    scrollId = window.setTimeout(() => {
      scrolling = false;
      start();
    }, 180);
  }

  function onResize() {
    window.clearTimeout(resizeId);
    resizeId = window.setTimeout(resize, 150);
  }

  function onVis() {
    if (document.hidden) stop();
    else {
      onActivity();
      start();
    }
  }

  const passive = { passive: true };
  resize();
  window.addEventListener('resize', onResize, passive);
  window.addEventListener('scroll', onScroll, passive);
  for (const type of ACTIVITY_EVENTS) window.addEventListener(type, onActivity, passive);
  document.addEventListener('visibilitychange', onVis);
  start();

  return {
    setPaused(nextPaused) {
      paused = Boolean(nextPaused);
      if (paused) stop();
      else start();
    },
    destroy() {
      paused = true;
      stop();
      window.clearTimeout(resizeId);
      window.clearTimeout(scrollId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, onActivity);
      document.removeEventListener('visibilitychange', onVis);
      canvas.remove();
    },
  };
}

export function mountChristmasOccasion({ occasion, locale, isPreview, exitPreview }) {
  const localeKey = normalizeLocaleKey(locale);
  const copy = CHRISTMAS_LAUNCHER_COPY[localeKey];

  const stylesheetReady = ensureStylesheet(christmasCssUrl, 'christmas');

  const profile = readSnowProfile();
  const isReadingPage = document.body.classList.contains('wiki-reading-page');
  const snow = createAmbientSnowfall({ defaultEnabled: Boolean(profile) && !isReadingPage, profile });

  // Native Observatory Bottom-Left Entry
  const floatWrap = document.createElement('aside');
  floatWrap.className = 'occasion-xmas-float';
  floatWrap.setAttribute('aria-label', copy.launcherLabel);
  // Pre-apply fixed coordinates before insertion to avoid CLS/FOUC while christmas.css is loading.
  floatWrap.style.cssText = 'position:fixed;z-index:42;left:max(var(--floating-action-edge,24px),env(safe-area-inset-left));bottom:max(var(--floating-action-edge,24px),env(safe-area-inset-bottom));display:flex;align-items:center;gap:8px;opacity:0;pointer-events:none;';

  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'occasion-xmas-launcher';
  launcher.setAttribute('aria-label', copy.launcherAria);
  launcher.setAttribute('aria-haspopup', 'dialog');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.innerHTML = `
    <span class="occasion-xmas-launcher__badge" aria-hidden="true">${FIR_TREE_ICON_SVG}</span>
    <span class="occasion-xmas-launcher__label"></span>
  `;
  launcher.querySelector('.occasion-xmas-launcher__label').textContent = copy.launcherLabel;
  floatWrap.append(launcher);

  if (isPreview) {
    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'occasion-xmas-exit-preview';
    exitBtn.textContent = copy.exitPreview;
    exitBtn.addEventListener('click', () => exitPreview?.());
    floatWrap.append(exitBtn);
  }

  document.body.append(floatWrap);
  let unmounted = false;
  void stylesheetReady.then(() => {
    if (unmounted) return;
    floatWrap.style.cssText = '';
  });

  // The dialog, its artwork list and three.js are fetched only when the visitor opens the tree.
  let showcase = null;
  let showcaseLoading = null;

  function loadShowcase() {
    showcaseLoading ??= Promise.all([
      import('./christmasShowcase.js'),
      ensureStylesheet(showcaseCssUrl, 'christmas-showcase'),
    ]).then(([{ createChristmasShowcase }]) => {
      if (unmounted) return null;
      showcase = createChristmasShowcase({
        localeKey,
        reducedMotion: prefersReducedMotion(),
        onOpenChange(open) {
          launcher.setAttribute('aria-expanded', String(open));
          snow.setPaused(open);
        },
      });
      return showcase;
    }).catch((error) => {
      showcaseLoading = null;
      throw error;
    });
    return showcaseLoading;
  }

  async function openShowcase() {
    launcher.setAttribute('aria-busy', 'true');
    try {
      const instance = await loadShowcase();
      if (!unmounted) await instance?.open();
      return true;
    } catch {
      // Offline or blocked: the launcher stays usable and the next click retries.
      return false;
    } finally {
      launcher.removeAttribute('aria-busy');
    }
  }

  // Intent is a good enough reason to fetch the dialog; the tree itself still waits for the click.
  const warmShowcase = () => { loadShowcase().catch(() => {}); };
  launcher.addEventListener('pointerenter', warmShowcase, { once: true });
  launcher.addEventListener('focus', warmShowcase, { once: true });
  launcher.addEventListener('click', () => {
    void openShowcase();
  });

  function onCommandSubmit(event) {
    const detail = event?.detail;
    if (!detail || detail.mode !== 'search') return;
    if (!matchesOccasionKeyword(occasion, detail.query)) return;
    event.preventDefault();
    void openShowcase().then((opened) => {
      if (!opened) window.dispatchEvent(new CustomEvent('wiki:open-search', { detail: { query: detail.query } }));
    });
  }
  window.addEventListener('wiki:command-submit', onCommandSubmit);

  return function unmountChristmas() {
    unmounted = true;
    window.removeEventListener('wiki:command-submit', onCommandSubmit);
    showcase?.destroy();
    snow.destroy();
    floatWrap.remove();
  };
}
