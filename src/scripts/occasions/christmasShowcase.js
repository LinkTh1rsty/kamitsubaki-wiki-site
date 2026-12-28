import { iconMarkup } from '../../lib/icons.mjs';
import {
  CHRISTMAS_TREE_PHOTOS,
  findOccasionById,
  getOccasionCopy,
} from '../../lib/occasions/registry.mjs';

const SILENT_NIGHT_SCORE = [
  [392.00, 261.63, 1.5], [440.00, 0, 0.5], [392.00, 329.63, 1.0], [329.63, 196.00, 3.0],
  [392.00, 261.63, 1.5], [440.00, 0, 0.5], [392.00, 329.63, 1.0], [329.63, 196.00, 3.0],
  [587.33, 293.66, 2.0], [587.33, 392.00, 1.0], [493.88, 246.94, 3.0],
  [523.25, 261.63, 2.0], [523.25, 329.63, 1.0], [392.00, 196.00, 3.0],
  [440.00, 261.63, 2.0], [440.00, 349.23, 1.0], [523.25, 261.63, 1.5], [493.88, 0, 0.5], [440.00, 349.23, 1.0],
  [392.00, 261.63, 1.5], [440.00, 0, 0.5], [392.00, 329.63, 1.0], [329.63, 196.00, 3.0],
  [587.33, 293.66, 2.0], [587.33, 392.00, 1.0], [698.46, 246.94, 1.5], [587.33, 0, 0.5], [493.88, 392.00, 1.0],
  [523.25, 261.63, 3.0], [659.25, 329.63, 3.0],
  [523.25, 261.63, 1.0], [392.00, 329.63, 1.0], [329.63, 261.63, 1.0],
  [392.00, 246.94, 1.5], [349.23, 0, 0.5], [293.66, 196.00, 1.0],
  [261.63, 130.81, 4.5],
];

function createMusicBoxPlayer() {
  let ctx = null;
  let playing = false;
  let cursor = 0;
  let timerId = 0;

  function ensureContext() {
    const AudioCtx = window.AudioContext || Reflect.get(window, 'webkitAudioContext');
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function playTine(frequency, delaySec = 0, durationSec = 1.45, peakGain = 0.044) {
    if (!frequency) return;
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime + delaySec;

    const fund = audio.createOscillator();
    const over = audio.createOscillator();
    const master = audio.createGain();
    const overGain = audio.createGain();

    fund.type = 'sine';
    fund.frequency.setValueAtTime(frequency, now);

    over.type = 'triangle';
    over.frequency.setValueAtTime(frequency * 2, now);
    overGain.gain.setValueAtTime(0.11, now);

    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    master.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    fund.connect(master);
    over.connect(overGain);
    overGain.connect(master);
    master.connect(audio.destination);

    fund.start(now);
    over.start(now);
    fund.stop(now + durationSec + 0.05);
    over.stop(now + durationSec + 0.05);
  }

  function stepScore() {
    if (!playing) return;
    const [melody, bass, beats] = SILENT_NIGHT_SCORE[cursor % SILENT_NIGHT_SCORE.length];
    cursor += 1;
    const beatMs = 410;
    const sustain = Math.max(1.15, (beats * beatMs) / 1000 * 1.3);

    playTine(melody, 0, sustain, 0.044);
    if (bass) playTine(bass, 0.02, sustain * 1.12, 0.024);

    timerId = window.setTimeout(stepScore, beats * beatMs);
  }

  return {
    setPlaying(next) {
      const target = Boolean(next);
      if (target === playing) return;
      playing = target;
      window.clearTimeout(timerId);
      if (playing) stepScore();
    },
    destroy() {
      playing = false;
      window.clearTimeout(timerId);
      if (ctx && typeof ctx.close === 'function') ctx.close().catch(() => {});
      ctx = null;
    },
  };
}

function detectNativeFileShareSupport() {
  try {
    if (typeof navigator === 'undefined' || typeof File !== 'function') return false;
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
    const probe = new File([new Uint8Array([137, 80, 78, 71])], 'probe.png', { type: 'image/png' });
    return Boolean(navigator.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

async function writeTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea fallback
    }
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

// Built only when the visitor opens the tree: dialog, postcard studio and music box.
export function createChristmasShowcase({ localeKey, reducedMotion, onOpenChange }) {
  const copy = getOccasionCopy(findOccasionById('christmas'), localeKey);
  const artistLocale = localeKey.startsWith('zh') ? 'zh' : (localeKey === 'ja' ? 'ja' : 'en');
  const photos = CHRISTMAS_TREE_PHOTOS.map((item) => ({
    ...item,
    artistLabel: item.artist[artistLocale] || item.artist.zh,
  }));

  // Default-muted Silent Night music box
  let soundEnabled = false;
  const musicBox = createMusicBoxPlayer();

  // Floating Non-Fullscreen 3D Showcase Window
  const dialog = document.createElement('dialog');
  dialog.className = 'occasion-glx-dialog';
  dialog.dataset.surface = 'dark';
  dialog.setAttribute('aria-label', copy.launcherLabel);

  const stage = document.createElement('div');
  stage.className = 'occasion-glx-stage';

  const canvasHost = document.createElement('div');
  canvasHost.className = 'occasion-glx-canvas-host';

  const uiLayer = document.createElement('div');
  uiLayer.className = 'occasion-glx-ui';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'occasion-glx-close';
  closeBtn.title = copy.close;
  closeBtn.setAttribute('aria-label', copy.close);
  closeBtn.innerHTML = iconMarkup('x', { width: 16, height: 16 });

  // Focused Polaroid Minimalist Title Bar
  const focusBar = document.createElement('div');
  focusBar.className = 'occasion-glx-focus-bar';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'occasion-glx-focus-nav';
  prevBtn.setAttribute('aria-label', 'Previous');
  prevBtn.innerHTML = iconMarkup('chevron-left', { width: 15, height: 15 });

  const focusEntryLink = document.createElement('a');
  focusEntryLink.className = 'occasion-glx-focus-link';
  focusEntryLink.innerHTML = `<strong></strong><span></span>${iconMarkup('arrow-up-right', { width: 12, height: 12 })}`;

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'occasion-glx-focus-nav';
  nextBtn.setAttribute('aria-label', 'Next');
  nextBtn.innerHTML = iconMarkup('chevron-right', { width: 15, height: 15 });

  focusBar.append(prevBtn, focusEntryLink, nextBtn);

  // Monochrome Segmented Bottom Control Bar
  const dock = document.createElement('div');
  dock.className = 'occasion-glx-dock';

  const treeBtn = document.createElement('button');
  treeBtn.type = 'button';
  treeBtn.className = 'occasion-glx-btn is-active';
  treeBtn.textContent = copy.modeTree;

  const scatterBtn = document.createElement('button');
  scatterBtn.type = 'button';
  scatterBtn.className = 'occasion-glx-btn';
  scatterBtn.textContent = copy.modeScatter;

  const sep = document.createElement('span');
  sep.className = 'occasion-glx-sep';

  const chimeBtn = document.createElement('button');
  chimeBtn.type = 'button';
  chimeBtn.className = 'occasion-glx-btn occasion-glx-btn--icon';
  chimeBtn.setAttribute('aria-pressed', 'false');

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'occasion-glx-btn';
  saveBtn.innerHTML = `${iconMarkup('share', { width: 13, height: 13 })}<span></span>`;
  saveBtn.querySelector('span').textContent = copy.saveCard;

  dock.append(treeBtn, scatterBtn, sep, chimeBtn, saveBtn);
  uiLayer.append(closeBtn, focusBar, dock);

  // In-Window Postcard Preview & Share Studio Overlay
  const studio = document.createElement('div');
  studio.className = 'occasion-glx-studio';
  studio.setAttribute('aria-hidden', 'true');

  const previewPane = document.createElement('div');
  previewPane.className = 'occasion-glx-studio__preview';

  const previewImg = document.createElement('img');
  previewImg.className = 'occasion-glx-studio__img';
  previewImg.alt = copy.studioTitle;
  previewPane.append(previewImg);

  const sidebar = document.createElement('div');
  sidebar.className = 'occasion-glx-studio__sidebar';

  // Top bar inside studio sidebar
  const studioTop = document.createElement('div');
  studioTop.className = 'occasion-glx-studio__top';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'occasion-glx-studio__back';
  backBtn.innerHTML = `${iconMarkup('arrow-left', { width: 14, height: 14 })}<span></span>`;
  backBtn.querySelector('span').textContent = copy.backToTree;

  const studioCloseBtn = document.createElement('button');
  studioCloseBtn.type = 'button';
  studioCloseBtn.className = 'occasion-glx-close';
  studioCloseBtn.style.position = 'static';
  studioCloseBtn.title = copy.close;
  studioCloseBtn.setAttribute('aria-label', copy.close);
  studioCloseBtn.innerHTML = iconMarkup('x', { width: 15, height: 15 });

  studioTop.append(backBtn, studioCloseBtn);

  // Customization controls
  const controlsWrap = document.createElement('div');
  controlsWrap.className = 'occasion-glx-studio__controls';

  // 1. Format Switcher (Portrait Poster vs Landscape Card)
  const formatField = document.createElement('div');
  formatField.className = 'occasion-glx-field';
  const formatLabel = document.createElement('span');
  formatLabel.className = 'occasion-glx-field__label';
  formatLabel.textContent = copy.layoutLabel;

  const formatSeg = document.createElement('div');
  formatSeg.className = 'occasion-glx-seg';

  const portraitBtn = document.createElement('button');
  portraitBtn.type = 'button';
  portraitBtn.className = 'occasion-glx-seg__btn is-active';
  portraitBtn.textContent = copy.layoutPortrait;

  const landscapeBtn = document.createElement('button');
  landscapeBtn.type = 'button';
  landscapeBtn.className = 'occasion-glx-seg__btn';
  landscapeBtn.textContent = copy.layoutLandscape;

  formatSeg.append(portraitBtn, landscapeBtn);
  formatField.append(formatLabel, formatSeg);

  // 2. Featured Album Pick Selector
  const pickField = document.createElement('div');
  pickField.className = 'occasion-glx-field';

  const pickHead = document.createElement('div');
  pickHead.className = 'occasion-glx-field__head';

  const pickLabel = document.createElement('span');
  pickLabel.className = 'occasion-glx-field__label';
  pickLabel.textContent = copy.pickLabel;

  const pickMiniActions = document.createElement('div');
  pickMiniActions.className = 'occasion-glx-mini-actions';

  const shufflePickBtn = document.createElement('button');
  shufflePickBtn.type = 'button';
  shufflePickBtn.className = 'occasion-glx-mini-btn';
  shufflePickBtn.innerHTML = `${iconMarkup('refresh-cw', { width: 11, height: 11 })}<span></span>`;
  shufflePickBtn.querySelector('span').textContent = copy.pickShuffle;

  const togglePickBtn = document.createElement('button');
  togglePickBtn.type = 'button';
  togglePickBtn.className = 'occasion-glx-mini-btn';
  togglePickBtn.textContent = copy.pickClear;

  pickMiniActions.append(shufflePickBtn, togglePickBtn);
  pickHead.append(pickLabel, pickMiniActions);

  const pickCard = document.createElement('div');
  pickCard.className = 'occasion-glx-pick-card';
  const pickThumb = document.createElement('img');
  pickThumb.className = 'occasion-glx-pick-card__thumb';
  pickThumb.alt = '';
  const pickMeta = document.createElement('div');
  pickMeta.className = 'occasion-glx-pick-card__meta';
  pickMeta.innerHTML = '<strong></strong><span></span>';
  pickCard.append(pickThumb, pickMeta);

  pickField.append(pickHead, pickCard);

  // 3. Optional Sender Signature Input
  const sigField = document.createElement('div');
  sigField.className = 'occasion-glx-field';
  const sigLabel = document.createElement('label');
  sigLabel.className = 'occasion-glx-field__label';
  sigLabel.htmlFor = 'occasion-glx-sig-input';
  sigLabel.textContent = copy.signatureLabel;

  const sigInput = document.createElement('input');
  sigInput.id = 'occasion-glx-sig-input';
  sigInput.type = 'text';
  sigInput.maxLength = 22;
  sigInput.autocomplete = 'off';
  sigInput.className = 'occasion-glx-input';
  sigInput.placeholder = copy.signaturePlaceholder;

  sigField.append(sigLabel, sigInput);
  controlsWrap.append( studioTop, formatField, pickField, sigField);

  // Share & Export Action Group
  const actionsWrap = document.createElement('div');
  actionsWrap.className = 'occasion-glx-studio__actions';

  const copyImgBtn = document.createElement('button');
  copyImgBtn.type = 'button';
  copyImgBtn.className = 'occasion-glx-action-primary';
  copyImgBtn.innerHTML = `${iconMarkup('copy', { width: 14, height: 14 })}<span></span>`;
  copyImgBtn.querySelector('span').textContent = copy.copyImage;

  const primarySecRow = document.createElement('div');
  primarySecRow.className = 'occasion-glx-action-row';

  const downloadImgBtn = document.createElement('button');
  downloadImgBtn.type = 'button';
  downloadImgBtn.className = 'occasion-glx-action-sec';
  downloadImgBtn.innerHTML = `${iconMarkup('download', { width: 13.5, height: 13.5 })}<span></span>`;
  downloadImgBtn.querySelector('span').textContent = copy.downloadImage;
  primarySecRow.append(downloadImgBtn);

  const canNativeShare = detectNativeFileShareSupport();
  let nativeShareBtn = null;
  if (canNativeShare) {
    nativeShareBtn = document.createElement('button');
    nativeShareBtn.type = 'button';
    nativeShareBtn.className = 'occasion-glx-action-sec';
    nativeShareBtn.innerHTML = `${iconMarkup('share', { width: 13.5, height: 13.5 })}<span></span>`;
    nativeShareBtn.querySelector('span').textContent = copy.nativeShare;
    primarySecRow.append(nativeShareBtn);
  }

  const socialRow = document.createElement('div');
  socialRow.className = 'occasion-glx-action-row';

  const copyLinkBtn = document.createElement('button');
  copyLinkBtn.type = 'button';
  copyLinkBtn.className = 'occasion-glx-action-sec';
  copyLinkBtn.innerHTML = `${iconMarkup('link', { width: 13, height: 13 })}<span></span>`;
  copyLinkBtn.querySelector('span').textContent = copy.copyLink;

  const shareXBtn = document.createElement('button');
  shareXBtn.type = 'button';
  shareXBtn.className = 'occasion-glx-action-sec';
  shareXBtn.innerHTML = `${iconMarkup('arrow-up-right', { width: 13, height: 13 })}<span></span>`;
  shareXBtn.querySelector('span').textContent = copy.shareX;

  socialRow.append(copyLinkBtn, shareXBtn);

  const studioHint = document.createElement('p');
  studioHint.className = 'occasion-glx-studio__hint';
  studioHint.textContent = copy.longPressHint;

  actionsWrap.append(copyImgBtn, primarySecRow, socialRow, studioHint);
  sidebar.append(controlsWrap, actionsWrap);
  studio.append(previewPane, sidebar);

  stage.append(canvasHost, uiLayer, studio);
  dialog.append(stage);
  document.body.append(dialog);

  let threeStage = null;
  let threeStageLoading = null;
  let lastFocusedIndex = -1;

  const studioState = {
    open: false,
    orientation: 'portrait',
    includePick: true,
    pickIndex: 0,
    senderName: '',
    currentBlob: null,
    currentUrl: '',
    currentFilename: 'kamitsubaki-wiki-christmas.png',
    renderToken: 0,
  };

  function revokePreviewUrl() {
    if (studioState.currentUrl) {
      URL.revokeObjectURL(studioState.currentUrl);
      studioState.currentUrl = '';
    }
  }

  function activePickedPhoto() {
    if (!studioState.includePick || !photos.length) return null;
    return photos[((studioState.pickIndex % photos.length) + photos.length) % photos.length];
  }

  function syncPickUi() {
    const current = photos[((studioState.pickIndex % photos.length) + photos.length) % photos.length];
    if (current) {
      pickThumb.onerror = () => {
        pickThumb.onerror = null;
        if (current.image && pickThumb.src !== current.image) pickThumb.src = current.image;
      };
      pickThumb.src = current.thumb || current.image;
      pickMeta.querySelector('strong').textContent = current.title;
      pickMeta.querySelector('span').textContent = current.artistLabel || '';
    }
    pickCard.classList.toggle('is-muted', !studioState.includePick);
    shufflePickBtn.disabled = !studioState.includePick;
    togglePickBtn.textContent = studioState.includePick ? copy.pickClear : copy.pickRestore;
  }
  syncPickUi();

  function syncChimeBtn() {
    chimeBtn.setAttribute('aria-pressed', String(soundEnabled));
    const label = soundEnabled ? copy.chimeAriaOn : copy.chimeAriaOff;
    chimeBtn.title = label;
    chimeBtn.setAttribute('aria-label', label);
    chimeBtn.innerHTML = iconMarkup(soundEnabled ? 'volume-2' : 'volume-x', { width: 14, height: 14 });
  }
  syncChimeBtn();

  async function ensureThreeStage() {
    if (threeStage) return threeStage;
    if (!threeStageLoading) {
      threeStageLoading = import('./grandLuxuryTree.js').then(({ createGrandLuxuryTreeStage }) => {
        threeStage = createGrandLuxuryTreeStage(canvasHost, {
          initialPhotos: photos,
          reducedMotion,
          onModeChange(nextMode) {
            treeBtn.classList.toggle('is-active', nextMode === 'TREE');
            scatterBtn.classList.toggle('is-active', nextMode === 'SCATTER');
          },
          onFocusChange(meta, idx) {
            if (!meta) {
              focusBar.classList.remove('is-visible');
              return;
            }
            if (typeof idx === 'number' && idx >= 0) {
              lastFocusedIndex = idx;
            }
            focusEntryLink.href = `/${localeKey}/database/music/albums/${meta.albumSlug}/`;
            focusEntryLink.querySelector('strong').textContent = meta.title;
            focusEntryLink.querySelector('span').textContent = meta.artistLabel || '';
            focusBar.classList.add('is-visible');
          },
        });
        return threeStage;
      });
    }
    return threeStageLoading;
  }

  async function refreshStudioPostcard() {
    if (!threeStage || !studioState.open) return;
    const token = ++studioState.renderToken;
    previewImg.classList.add('is-rendering');
    try {
      const result = await threeStage.renderPostcard({
        orientation: studioState.orientation,
        featuredPhoto: activePickedPhoto(),
        senderName: studioState.senderName,
        brandName: copy.cardBrandName,
        brandSub: copy.cardBrandSub,
        tagline: copy.cardTagline,
        features: copy.cardFeatures,
        scanHint: copy.cardScanHint,
      });
      if (token !== studioState.renderToken || !result?.blob) return;
      revokePreviewUrl();
      studioState.currentBlob = result.blob;
      studioState.currentFilename = result.filename;
      studioState.currentUrl = URL.createObjectURL(result.blob);
      previewImg.src = studioState.currentUrl;
    } finally {
      if (token === studioState.renderToken) {
        previewImg.classList.remove('is-rendering');
      }
    }
  }

  async function openStudio() {
    if (!threeStage) return;
    if (lastFocusedIndex >= 0) {
      studioState.pickIndex = lastFocusedIndex;
      studioState.includePick = true;
    }
    syncPickUi();
    studioState.open = true;
    studio.classList.add('is-open');
    studio.setAttribute('aria-hidden', 'false');
    await refreshStudioPostcard();
  }

  function closeStudio() {
    if (!studioState.open) return;
    studioState.open = false;
    studio.classList.remove('is-open');
    studio.setAttribute('aria-hidden', 'true');
  }

  function buildSharePayload() {
    const pick = activePickedPhoto();
    const url = pick
      ? `https://kamitsubaki.wiki/${localeKey}/database/music/albums/${pick.albumSlug}/`
      : `https://kamitsubaki.wiki/${localeKey}/`;
    let text;
    if (pick) {
      if (localeKey === 'ja') {
        text = `${copy.cardBrandName} · WINTER PICK「${pick.title} — ${pick.artistLabel}」｜${copy.cardTagline}`;
      } else if (localeKey === 'en') {
        text = `${copy.cardBrandName} · Winter Pick "${pick.title} — ${pick.artistLabel}" | ${copy.cardTagline}`;
      } else {
        text = `${copy.cardBrandName} · 冬日拾音「${pick.title} — ${pick.artistLabel}」｜${copy.cardTagline}`;
      }
    } else {
      text = `${copy.cardBrandName}｜${copy.cardTagline}`;
    }
    return { title: copy.cardBrandName, text, url };
  }

  async function tryCopyImageBlobToClipboard(silent = false) {
    if (!studioState.currentBlob) return false;
    const labelSpan = copyImgBtn.querySelector('span');
    if (!navigator.clipboard?.write || typeof ClipboardItem !== 'function') {
      if (!silent) {
        labelSpan.textContent = copy.copyImageUnsupported;
        window.setTimeout(() => {
          labelSpan.textContent = copy.copyImage;
        }, 1800);
      }
      return false;
    }
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': studioState.currentBlob }),
      ]);
      if (!silent) {
        copyImgBtn.innerHTML = `${iconMarkup('check', { width: 14, height: 14 })}<span></span>`;
        copyImgBtn.querySelector('span').textContent = copy.copiedImage;
        window.setTimeout(() => {
          copyImgBtn.innerHTML = `${iconMarkup('copy', { width: 14, height: 14 })}<span></span>`;
          copyImgBtn.querySelector('span').textContent = copy.copyImage;
        }, 1900);
      }
      return true;
    } catch {
      if (!silent) {
        labelSpan.textContent = copy.copyImageUnsupported;
        window.setTimeout(() => {
          labelSpan.textContent = copy.copyImage;
        }, 1800);
      }
      return false;
    }
  }

  async function openStage() {
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      onOpenChange(true);
    }
    const instance = await ensureThreeStage();
    if (!dialog.open) return;
    instance.start();
  }

  function closeStage() {
    closeStudio();
    if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    onOpenChange(false);
    threeStage?.stop();
    if (soundEnabled) {
      soundEnabled = false;
      musicBox.setPlaying(false);
      syncChimeBtn();
    }
  }

  closeBtn.addEventListener('click', () => closeStage());
  studioCloseBtn.addEventListener('click', () => closeStage());
  backBtn.addEventListener('click', () => closeStudio());

  dialog.addEventListener('cancel', (event) => {
    if (studioState.open) {
      event.preventDefault();
      closeStudio();
    }
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeStage();
  });

  dialog.addEventListener('close', () => {
    closeStudio();
    onOpenChange(false);
    threeStage?.stop();
    if (soundEnabled) {
      soundEnabled = false;
      musicBox.setPlaying(false);
      syncChimeBtn();
    }
  });

  treeBtn.addEventListener('click', () => threeStage?.setMode('TREE'));
  scatterBtn.addEventListener('click', () => threeStage?.setMode('SCATTER'));
  prevBtn.addEventListener('click', () => threeStage?.stepFocus(-1));
  nextBtn.addEventListener('click', () => threeStage?.stepFocus(1));

  chimeBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    musicBox.setPlaying(soundEnabled);
    syncChimeBtn();
  });

  saveBtn.addEventListener('click', () => {
    void openStudio();
  });

  portraitBtn.addEventListener('click', () => {
    if (studioState.orientation === 'portrait') return;
    studioState.orientation = 'portrait';
    portraitBtn.classList.add('is-active');
    landscapeBtn.classList.remove('is-active');
    void refreshStudioPostcard();
  });

  landscapeBtn.addEventListener('click', () => {
    if (studioState.orientation === 'landscape') return;
    studioState.orientation = 'landscape';
    landscapeBtn.classList.add('is-active');
    portraitBtn.classList.remove('is-active');
    void refreshStudioPostcard();
  });

  shufflePickBtn.addEventListener('click', () => {
    if (!photos.length) return;
    const step = 1 + Math.floor(Math.random() * Math.max(1, photos.length - 1));
    studioState.pickIndex = (studioState.pickIndex + step) % photos.length;
    studioState.includePick = true;
    syncPickUi();
    void refreshStudioPostcard();
  });

  togglePickBtn.addEventListener('click', () => {
    studioState.includePick = !studioState.includePick;
    syncPickUi();
    void refreshStudioPostcard();
  });

  let sigDebounce = 0;
  sigInput.addEventListener('input', () => {
    studioState.senderName = sigInput.value;
    window.clearTimeout(sigDebounce);
    sigDebounce = window.setTimeout(() => {
      void refreshStudioPostcard();
    }, 240);
  });

  copyImgBtn.addEventListener('click', () => {
    void tryCopyImageBlobToClipboard(false);
  });

  downloadImgBtn.addEventListener('click', () => {
    if (!studioState.currentUrl) return;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (isIOS) {
      window.open(studioState.currentUrl, '_blank');
    } else {
      const a = document.createElement('a');
      a.download = studioState.currentFilename;
      a.href = studioState.currentUrl;
      a.click();
    }
    const span = downloadImgBtn.querySelector('span');
    span.textContent = copy.downloadedImage;
    window.setTimeout(() => {
      span.textContent = copy.downloadImage;
    }, 1600);
  });

  nativeShareBtn?.addEventListener('click', async () => {
    if (!studioState.currentBlob) return;
    try {
      const file = new File([studioState.currentBlob], studioState.currentFilename, { type: 'image/png' });
      const payload = buildSharePayload();
      await navigator.share({
        files: [file],
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
    } catch {
      // User cancelled share sheet
    }
  });

  copyLinkBtn.addEventListener('click', async () => {
    const payload = buildSharePayload();
    const ok = await writeTextToClipboard(`${payload.text}\n${payload.url}`);
    if (ok) {
      const span = copyLinkBtn.querySelector('span');
      span.textContent = copy.copiedLink;
      window.setTimeout(() => {
        span.textContent = copy.copyLink;
      }, 1700);
    }
  });

  shareXBtn.addEventListener('click', () => {
    const payload = buildSharePayload();
    void tryCopyImageBlobToClipboard(true);
    const intent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(payload.text)}&url=${encodeURIComponent(payload.url)}`;
    window.open(intent, '_blank', 'noopener,noreferrer');
  });

  function onWindowKeyDown(event) {
    if (!dialog.open || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof HTMLInputElement) {
      if (event.key === 'Escape' && studioState.open) {
        event.preventDefault();
        event.stopPropagation();
        sigInput.blur();
      }
      return;
    }
    if (event.key === 'Escape' && studioState.open) {
      event.preventDefault();
      event.stopPropagation();
      closeStudio();
      return;
    }
    if (studioState.open) return;
    if (event.key === 'ArrowLeft' && threeStage?.getMode() === 'FOCUS') {
      event.preventDefault();
      threeStage.stepFocus(-1);
    } else if (event.key === 'ArrowRight' && threeStage?.getMode() === 'FOCUS') {
      event.preventDefault();
      threeStage.stepFocus(1);
    }
  }
  window.addEventListener('keydown', onWindowKeyDown);

  return {
    open: openStage,
    destroy() {
      window.clearTimeout(sigDebounce);
      window.removeEventListener('keydown', onWindowKeyDown);
      closeStage();
      revokePreviewUrl();
      threeStage?.destroy();
      threeStage = null;
      musicBox.destroy();
      dialog.remove();
    },
  };
}
