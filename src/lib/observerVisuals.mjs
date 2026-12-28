/**
 * Shared visual craft helpers for the Kamitsubaki Observer (Rail & Full-Screen Studio).
 *
 * Exports:
 * - `createAgentAvatar` / `setAgentAvatarState`: living dual-ring orbital Kamitsubaki emblem
 *   supporting `idle | thinking | streaming | done | stopped` states.
 * - `createUserAvatar`: renders verified image avatar, single-character serif monogram seal,
 *   or Lucide `user-round` guest glyph with smooth image fade-in.
 * - `formatEntityKindLabel`: localized human-readable taxonomy pills (replaces raw `unit`, etc.).
 * - `cleanArchiveSnippet`: strips redundant leading "概述 / 简介 / Overview" prefixes cleanly.
 */

import { createIcon } from './icons.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';

const KIND_LABELS = {
  unit: { zh: '团体', ja: 'ユニット', en: 'Unit' },
  'virtual-avatar': { zh: '虚拟艺人', ja: 'バーチャルアーティスト', en: 'Virtual Artist' },
  person: { zh: '创作者', ja: 'クリエイター', en: 'Creator' },
  'software-voice': { zh: '音乐同位体', ja: '音楽的同位体', en: 'Voicebank' },
  'work-track': { zh: '歌曲', ja: '楽曲', en: 'Track' },
  'work-release': { zh: '专辑 / 发行', ja: 'アルバム', en: 'Release' },
  'live-event': { zh: '现场演出', ja: 'ライブ', en: 'Live Event' },
  project: { zh: '企划', ja: 'プロジェクト', en: 'Project' },
  'lore-concept': { zh: '世界观', ja: '世界観', en: 'Lore' },
  organization: { zh: '厂牌 / 组织', ja: 'レーベル・組織', en: 'Label' },
  article: { zh: '专栏文章', ja: '記事', en: 'Article' },
  web: { zh: '公开参考', ja: '公開資料', en: 'Reference' },
  official: { zh: '官方资料', ja: '公式資料', en: 'Official' },
};

function resolveLangBucket(locale = 'zh') {
  const lower = String(locale || 'zh').toLowerCase();
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('en')) return 'en';
  return 'zh';
}

/**
 * Map raw graph entity/source kind strings into concise localized labels.
 */
export function formatEntityKindLabel(kind, locale = 'zh') {
  const normalized = String(kind || '').trim().toLowerCase();
  if (!normalized) return '';
  const bucket = resolveLangBucket(locale);
  const hit = KIND_LABELS[normalized];
  if (hit) return hit[bucket];
  return normalized.replace(/[_-]+/gu, ' ').trim();
}

/**
 * Remove repetitive leading prose prefixes from archive excerpts so evidence cards read cleanly.
 */
export function cleanArchiveSnippet(snippet) {
  const raw = String(snippet || '').replace(/\s+/gu, ' ').trim();
  if (!raw) return '';
  return raw.replace(/^(?:概述|简介|概要|Overview)\s*[:：]?\s*/iu, '').trim();
}

function buildOrbitalRingSvg(ownerDocument) {
  const svg = ownerDocument.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('obs-avatar__orbit-svg');

  const outerDashed = ownerDocument.createElementNS(SVG_NS, 'circle');
  outerDashed.setAttribute('cx', '20');
  outerDashed.setAttribute('cy', '20');
  outerDashed.setAttribute('r', '18.5');
  outerDashed.setAttribute('stroke', 'currentColor');
  outerDashed.setAttribute('stroke-width', '1');
  outerDashed.setAttribute('stroke-dasharray', '3.5 4.5');
  outerDashed.setAttribute('opacity', '0.42');

  const innerArc = ownerDocument.createElementNS(SVG_NS, 'path');
  innerArc.setAttribute('d', 'M20 4.5 A15.5 15.5 0 0 1 35.5 20');
  innerArc.setAttribute('stroke', 'currentColor');
  innerArc.setAttribute('stroke-width', '1.35');
  innerArc.setAttribute('stroke-linecap', 'round');
  innerArc.setAttribute('opacity', '0.88');

  const satellite = ownerDocument.createElementNS(SVG_NS, 'circle');
  satellite.setAttribute('cx', '20');
  satellite.setAttribute('cy', '1.5');
  satellite.setAttribute('r', '1.55');
  satellite.setAttribute('fill', 'currentColor');

  svg.append(outerDashed, innerArc, satellite);
  return svg;
}

/**
 * Create the living orbital Kamitsubaki Observer avatar badge.
 */
export function createAgentAvatar({ size = 'md', state = 'idle', ownerDocument = document } = {}) {
  const safeSize = size === 'sm' || size === 'lg' ? size : 'md';
  const wrap = ownerDocument.createElement('span');
  wrap.className = `obs-avatar obs-avatar--agent obs-avatar--${safeSize}`;
  wrap.dataset.state = state;
  wrap.setAttribute('aria-hidden', 'true');

  const pulse = ownerDocument.createElement('span');
  pulse.className = 'obs-avatar__pulse';

  const orbit = ownerDocument.createElement('span');
  orbit.className = 'obs-avatar__orbit';
  orbit.append(buildOrbitalRingSvg(ownerDocument));

  const core = ownerDocument.createElement('span');
  core.className = 'obs-avatar__core';

  const darkLogo = ownerDocument.createElement('img');
  darkLogo.src = '/brand/main-logo-dark.svg';
  darkLogo.alt = '';
  darkLogo.className = 'obs-avatar__logo obs-avatar__logo--dark';

  const lightLogo = ownerDocument.createElement('img');
  lightLogo.src = '/brand/main-logo-light.svg';
  lightLogo.alt = '';
  lightLogo.className = 'obs-avatar__logo obs-avatar__logo--light';

  core.append(darkLogo, lightLogo);
  wrap.append(pulse, orbit, core);
  return wrap;
}

/**
 * Transition the Observer emblem state; triggers a crisp single lock pulse on `done`.
 */
export function setAgentAvatarState(el, state) {
  if (!(el instanceof HTMLElement)) return;
  const next = state || 'idle';
  el.dataset.state = next;
  if (next === 'done') {
    el.classList.remove('is-settled');
    void el.offsetWidth;
    el.classList.add('is-settled');
  } else {
    el.classList.remove('is-settled');
  }
}

function appendInitialOrGuestGlyph(wrap, viewer, size, ownerDocument) {
  const isLogged = Boolean(viewer && viewer.kind === 'user');
  const displayName = String(viewer?.displayName || '').trim();
  if (isLogged && displayName) {
    const firstChar = Array.from(displayName)[0] || 'O';
    const initial = ownerDocument.createElement('span');
    initial.className = 'obs-avatar__initial';
    initial.textContent = firstChar.toUpperCase();
    wrap.replaceChildren(initial);
    return;
  }

  const iconSize = size === 'lg' ? 18 : size === 'md' ? 13 : 11.5;
  wrap.replaceChildren(createIcon('user-round', { width: iconSize, height: iconSize }, ownerDocument));
}

/**
 * Create a circular user avatar (real image with fade-in & fallback -> serif initial -> guest glyph).
 */
export function createUserAvatar(viewer, { size = 'sm', ownerDocument = document } = {}) {
  const safeSize = size === 'md' || size === 'lg' ? size : 'sm';
  const wrap = ownerDocument.createElement('span');
  wrap.className = `obs-avatar obs-avatar--user obs-avatar--${safeSize}`;
  wrap.setAttribute('aria-hidden', 'true');

  const rawAvatar = typeof viewer?.avatarUrl === 'string' ? viewer.avatarUrl.trim() : '';
  const validUrl = rawAvatar && (/^\/[^/]/u.test(rawAvatar) || /^https?:\/\//iu.test(rawAvatar));

  if (validUrl) {
    const img = ownerDocument.createElement('img');
    img.src = rawAvatar;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.className = 'obs-avatar__photo';
    img.addEventListener('load', () => img.classList.add('is-loaded'));
    img.addEventListener('error', () => {
      appendInitialOrGuestGlyph(wrap, viewer, safeSize, ownerDocument);
    });
    wrap.append(img);
    if (img.complete && img.naturalWidth > 0) {
      img.classList.add('is-loaded');
    }
    return wrap;
  }

  appendInitialOrGuestGlyph(wrap, viewer, safeSize, ownerDocument);
  return wrap;
}
