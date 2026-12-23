import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (rel) => readFile(new URL(`../${rel}`, import.meta.url), 'utf8');

test('CLS guardrails: Christmas snow skips reading pages and pre-locks fixed geometry before insertion', async () => {
  const xmas = await read('src/scripts/occasions/christmas.js');
  assert.match(xmas, /if \(!defaultEnabled\)\s*\{[\s\S]*?return\s*\{\s*setPaused\(\)\s*\{\}/);
  const styleIdx = xmas.indexOf("canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;");
  const appendIdx = xmas.indexOf('document.body.append(canvas)');
  assert.ok(styleIdx > 0 && appendIdx > styleIdx, 'canvas fixed geometry must be locked before DOM insertion');
});

test('CLS guardrails: ObserverPageBriefCard renders as fixed-height capsule with deferred panel', async () => {
  const [card, script] = await Promise.all([
    read('src/components/ObserverPageBriefCard.astro'),
    read('src/scripts/observerPageBriefCard.js'),
  ]);
  assert.match(card, /obs-brief--capsule/);
  assert.match(card, /data-obs-brief-panel hidden/);
  assert.doesNotMatch(card, /data-obs-brief-card[\s\S]{0,200}\bhidden\b/);
  assert.doesNotMatch(script, /from '\.\/observerSidebar\.js'/);
  assert.match(script, /from '\.\.\/lib\/observerBriefHelpers\.mjs'/);
});

test('Bundle & CSS guardrails: heavy modals/drawers defer CSS and JS via lightweight bootstraps', async () => {
  const [sidebar, dashboard, search, support, astroCfg] = await Promise.all([
    read('src/components/ObserverSidebar.astro'),
    read('src/components/ObserverDashboard.astro'),
    read('src/components/SiteSearch.astro'),
    read('src/components/SupportDialog.astro'),
    read('astro.config.mjs'),
  ]);

  assert.doesNotMatch(sidebar, /import '\.\.\/styles\/observerSidebar\.css'/);
  assert.match(sidebar, /observerSidebarBootstrap\.js/);
  assert.doesNotMatch(dashboard, /import '\.\.\/styles\/observerDashboard\.css'/);
  assert.match(dashboard, /observerDashboardBootstrap\.js/);
  assert.doesNotMatch(search, /import '\.\.\/styles\/siteSearch\.css'/);
  assert.match(search, /siteSearchBootstrap\.js/);
  assert.doesNotMatch(support, /import '\.\.\/styles\/supportDialog\.css'/);
  assert.match(support, /supportDialogBootstrap\.js/);
  assert.match(astroCfg, /browserLightTraditionalChinese/);
});

test('Media, caching, speculation rules, and RUM guardrails remain active', async () => {
  const [layout, reader, infoBox, intro, support, headers, analytics, embed] = await Promise.all([
    read('src/layouts/BaseLayout.astro'),
    read('src/components/Reader.astro'),
    read('src/components/EntityInfoBox.astro'),
    read('src/components/SiteIntro.astro'),
    read('src/components/SupportDialog.astro'),
    read('public/_headers'),
    read('src/scripts/siteAnalytics.js'),
    read('src/lib/mediaEmbed.mjs'),
  ]);

  assert.match(layout, /type="speculationrules"/);
  assert.match(reader, /widths=\{\[192\]\}[\s\S]*fetchpriority="low"/);
  assert.match(infoBox, /loading="eager"\s+fetchpriority="high"/);
  assert.match(intro, /preload="none"/);
  assert.match(support, /data-support-afdian-image[\s\S]*loading="lazy"/);
  assert.match(headers, /^\/_astro\/\*\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m);
  assert.match(analytics, /firstHiddenTime/);
  assert.match(embed, /data-embed-src/);
});
