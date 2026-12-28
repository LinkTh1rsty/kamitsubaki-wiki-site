import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

import { getEntityRegistry } from '../src/lib/entityRegistry.mjs';
import { buildEntityMusicCatalog } from '../src/lib/entityViews.mjs';
import {
  CHRISTMAS_TREE_PHOTOS,
  WIKI_QR_MATRIX,
  getOccasionCopy,
  occasionRegistry,
} from '../src/lib/occasions/registry.mjs';
import {
  isDateInSchedule,
  matchesOccasionKeyword,
  parseOccasionDate,
  resolveActiveOccasion,
} from '../src/lib/occasions/resolver.mjs';
import { resolveSnowProfile } from '../src/lib/occasions/snowProfile.mjs';

const readSource = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('christmas occasion activates strictly between Dec 15 and Dec 26', () => {
  const before = resolveActiveOccasion({ now: new Date(2026, 11, 14, 23, 59) });
  const start = resolveActiveOccasion({ now: new Date(2026, 11, 15, 0, 0) });
  const peak = resolveActiveOccasion({ now: new Date(2026, 11, 25, 12, 0) });
  const end = resolveActiveOccasion({ now: new Date(2026, 11, 26, 23, 59) });
  const after = resolveActiveOccasion({ now: new Date(2026, 11, 27, 0, 0) });

  assert.equal(before.occasion, null);
  assert.equal(start.occasion?.id, 'christmas');
  assert.equal(start.source, 'schedule');
  assert.equal(start.isPreview, false);
  assert.equal(peak.occasion?.id, 'christmas');
  assert.equal(end.occasion?.id, 'christmas');
  assert.equal(after.occasion, null);
});

test('schedule matcher supports year-wrapping intervals for future seasonal events', () => {
  const newYearWindow = { startMonth: 12, startDay: 30, endMonth: 1, endDay: 3 };
  assert.equal(isDateInSchedule(12, 29, newYearWindow), false);
  assert.equal(isDateInSchedule(12, 30, newYearWindow), true);
  assert.equal(isDateInSchedule(12, 31, newYearWindow), true);
  assert.equal(isDateInSchedule(1, 1, newYearWindow), true);
  assert.equal(isDateInSchedule(1, 3, newYearWindow), true);
  assert.equal(isDateInSchedule(1, 4, newYearWindow), false);
});

test('occasion preference and URL preview parameters behave predictably', () => {
  const disabledInWindow = resolveActiveOccasion({
    now: new Date(2026, 11, 24),
    preference: 'off',
  });
  assert.equal(disabledInWindow.occasion, null);
  assert.equal(disabledInWindow.preference, 'off');

  const forcedPreview = resolveActiveOccasion({
    now: new Date(2026, 11, 9),
    preference: 'on',
    search: '?occasion=christmas',
  });
  assert.equal(forcedPreview.occasion?.id, 'christmas');
  assert.equal(forcedPreview.isPreview, true);
  assert.equal(forcedPreview.previewAction, 'set-id');

  const datePreview = resolveActiveOccasion({
    now: new Date(2026, 11, 9),
    preference: 'on',
    search: '?occasion_date=2026-12-25',
  });
  assert.equal(datePreview.occasion?.id, 'christmas');
  assert.equal(datePreview.isPreview, true);
  assert.equal(datePreview.previewAction, 'set-date');

  const cleared = resolveActiveOccasion({
    now: new Date(2026, 11, 9),
    storedPreviewId: 'christmas',
    search: '?occasion=off',
  });
  assert.equal(cleared.occasion, null);
  assert.equal(cleared.previewAction, 'clear');

  assert.deepEqual(parseOccasionDate('2026-12-25'), { year: 2026, month: 12, day: 25 });
  assert.equal(parseOccasionDate('not-a-date'), null);
});

test('all 36 Polaroid gallery thumbnails and HD derivatives exist and resolve to canonical album routes', async () => {
  const christmas = occasionRegistry.find((entry) => entry.id === 'christmas');
  assert.ok(christmas);
  assert.equal(CHRISTMAS_TREE_PHOTOS.length, 36);
  assert.equal(WIKI_QR_MATRIX.length, 25);

  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    const copy = getOccasionCopy(christmas, locale);
    assert.ok(copy?.headline, `missing headline for ${locale}`);
    assert.ok(copy?.cardBrandName, `missing cardBrandName for ${locale}`);
    assert.ok(copy?.cardTagline, `missing cardTagline for ${locale}`);
    assert.ok(copy?.cardFeatures, `missing cardFeatures for ${locale}`);
    assert.ok(copy?.copyImage, `missing copyImage for ${locale}`);
    assert.ok(copy?.layoutPortrait, `missing layoutPortrait for ${locale}`);
    assert.ok(copy?.layoutLandscape, `missing layoutLandscape for ${locale}`);
  }

  const registry = await getEntityRegistry();
  const catalog = buildEntityMusicCatalog(registry, 'zh');
  const validAlbumHrefs = new Set(catalog.albums.map((album) => album.href));

  const hasGeneratedThumbnails = existsSync(resolve('public/thumbnails'));

  for (const photo of CHRISTMAS_TREE_PHOTOS) {
    assert.ok(existsSync(resolve('public', photo.image.replace(/^\//, ''))), `missing source artwork: ${photo.image}`);
    assert.match(photo.thumb, /^\/thumbnails\/[a-f0-9]+-192\.webp$/);
    assert.match(photo.hd, /^\/thumbnails\/[a-f0-9]+-960\.webp$/);
    if (hasGeneratedThumbnails) {
      assert.ok(existsSync(resolve('public', photo.thumb.replace(/^\//, ''))), `missing thumb: ${photo.thumb}`);
      assert.ok(existsSync(resolve('public', photo.hd.replace(/^\//, ''))), `missing hd: ${photo.hd}`);
    }
    const expectedHref = `/zh/database/music/albums/${photo.albumSlug}/`;
    assert.ok(validAlbumHrefs.has(expectedHref), `missing canonical album route: ${expectedHref}`);
  }

  assert.equal(matchesOccasionKeyword(christmas, '  Merry Christmas '), true);
  assert.equal(matchesOccasionKeyword(christmas, '1225'), true);
  assert.equal(matchesOccasionKeyword(christmas, '圣诞树'), true);
  assert.equal(matchesOccasionKeyword(christmas, '花谱'), false);
});

test('showcase window is non-fullscreen, isolated from AI edits, licensed, and default-muted', async () => {
  const [layout, appearance, launcher, christmas, threeStage, css] = await Promise.all([
    readSource('../src/layouts/BaseLayout.astro'),
    readSource('../src/components/AppearanceControls.astro'),
    readSource('../src/scripts/occasions/christmas.js'),
    readSource('../src/scripts/occasions/christmasShowcase.js'),
    readSource('../src/scripts/occasions/grandLuxuryTree.js'),
    readSource('../src/styles/occasions/christmasShowcase.css'),
  ]);

  assert.match(layout, /occasionBootstrap\.js/);
  assert.doesNotMatch(launcher, /ObserverSidebar/);
  assert.doesNotMatch(christmas, /ObserverSidebar/);
  assert.doesNotMatch(threeStage, /ObserverSidebar/);
  assert.match(appearance, /data-occasion-toggle/);
  assert.match(christmas, /let soundEnabled = false;/);
  assert.doesNotMatch(christmas, /modalLayout = 'fullscreen'/);
  assert.match(css, /width: min\(980px/);
  assert.match(css, /\.occasion-glx-studio/);
  assert.match(christmas, /ClipboardItem/);
  assert.match(christmas, /navigator\.share/);
  assert.match(threeStage, /kamitsubaki\.wiki/);
  assert.match(threeStage, /renderPostcard/);
  assert.ok(existsSync(resolve('licenses/three.txt')));
  assert.ok(existsSync(resolve('licenses/grand-luxury-tree.txt')));
});

test('snow stays off for visitors who asked for less and is capped everywhere else', () => {
  for (const hint of [{ reducedMotion: true }, { saveData: true }, { cores: 2 }, { memory: 2 }]) {
    assert.equal(resolveSnowProfile(hint), null, JSON.stringify(hint));
  }
  const desktop = resolveSnowProfile({ width: 1440, devicePixelRatio: 3 });
  assert.deepEqual(desktop, { count: 108, fps: 30, dpr: 1.25, pauseOnScroll: false });
  const weakPhone = resolveSnowProfile({ width: 390, devicePixelRatio: 3, cores: 4, memory: 4 });
  assert.ok(weakPhone.count < 56 && weakPhone.fps <= 20 && weakPhone.dpr === 1 && weakPhone.pauseOnScroll);
});

test('the seasonal launcher fetches neither the dialog, the artwork list nor three.js up front', async () => {
  const [bootstrap, launcher, showcase] = await Promise.all([
    readSource('../src/scripts/occasionBootstrap.js'),
    readSource('../src/scripts/occasions/christmas.js'),
    readSource('../src/scripts/occasions/christmasShowcase.js'),
  ]);
  for (const source of [bootstrap, launcher]) {
    assert.doesNotMatch(source, /occasions\/registry\.mjs|grandLuxuryTree|^import .*christmasShowcase\.js/m);
  }
  assert.match(launcher, /import\('\.\/christmasShowcase\.js'\)/);
  assert.doesNotMatch(showcase, /from '\.\/grandLuxuryTree\.js'/);
  assert.match(showcase, /import\('\.\/grandLuxuryTree\.js'\)/);
  assert.match(bootstrap, /addEventListener\('load', whenIdle/);
  assert.doesNotMatch(launcher, /MutationObserver/);
});
