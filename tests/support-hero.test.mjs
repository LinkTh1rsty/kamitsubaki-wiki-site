import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

test('support page leads with one primary action and keeps the official card secondary',()=>{
 const page=read('src/pages/[locale]/support.astro'),hero=read('src/components/SupportHero.astro'),widget=read('src/components/AfdianWidget.astro');
 assert.ok(page.indexOf('<SupportHero')<page.indexOf('<WorkspaceNavigation'),'hero precedes the detail tabs');
 assert.equal((hero.match(/tone="primary"/g)||[]).length,1,'only one primary call to action');
 assert.match(hero,/data-support-primary/);
 assert.doesNotMatch(page,/<SupportPlans|<AfdianWidget[^>]*\/>\s*<SupportPlans/);
 assert.match(widget,/^<details class="support-afdian"/m,'the third-party iframe stays collapsed until requested');
});

test('support hero offers three recommended plans plus a custom amount for every locale',()=>{
 const hero=read('src/components/SupportHero.astro');
 for(const locale of ['zh','ja','en'])assert.match(hero,new RegExp(` ${locale}:\\{label:`),`${locale} copy`);
 for(const id of ["'observer'","'koko'","'joint'"])assert.ok(hero.includes(`tier(${id})`),`${id} plan card`);
 assert.match(hero,/support-plan--custom/);
});

test('support profile page follows Observatory design system tokens and privacy guardrails',()=>{
 const page=read('src/pages/support/profile.astro');
 const style=read('src/styles/supporterProfile.css');
 const script=read('src/scripts/supporterProfile.ts');
 assert.match(page,/meta name="robots" content="noindex,nofollow"/,'keeps private link out of search indexes');
 assert.match(page,/meta name="referrer" content="no-referrer"/,'prevents token leakage via Referer');
 assert.match(page,/fonts-zh\.css\?url/,'loads Chinese webfont family');
 assert.match(page,/main-logo-dark\.svg/,'uses official Observatory brand mark');
 assert.match(page,/data-ui-kit/,'mounts shared UI kit scope');
 assert.match(page,/kamitsubaki-theme/,'respects the saved site theme');
 assert.match(page,/kamitsubaki-interface-accent/,'respects the saved site accent');
 assert.match(style,/--obs-border/,'uses Observatory border token');
 assert.match(style,/--obs-card-shadow/,'uses Observatory elevation token');
 assert.match(style,/prefers-reduced-motion:\s*reduce/,'honors reduced motion preference');
 assert.doesNotMatch(style,/#(?!030303\b)[0-9a-f]{3,8}\b/i,'avoids hardcoded private hex palette');
 assert.doesNotMatch(style,/system-ui/);
 assert.doesNotMatch(script,/window\.(?:confirm|alert|prompt)\(/,'avoids native blocking browser dialogs');
});

test('notification & unsubscribe styles use Observatory tokens instead of undefined legacy variables',()=>{
 const notifCss=read('src/styles/siteNotifications.css');
 const qrCss=read('src/styles/supportQr.css');
 assert.match(notifCss,/--obs-shell-bg/,'notification popover uses Observatory shell surface');
 assert.match(notifCss,/--obs-border/,'notification components use Observatory borders');
 assert.doesNotMatch(notifCss,/var\(--(?:surface|bg|ink|line|accent|muted)\b/,'no undefined legacy variables');
 assert.doesNotMatch(notifCss,/#2563eb|#111827|#6b7280/i,'no hardcoded legacy blue/slate fallbacks');
 assert.match(qrCss,/--obs-border-strong/,'QR frame aligns with Observatory border token');
 assert.doesNotMatch(qrCss,/#e2e5ea/i,'no hardcoded legacy gray border on QR frame');
});

test('support page hides the redundant floating support button',()=>{
 assert.match(read('src/styles/support.css'),/:has\(\[data-support-page\]\) \.support-float\{display:none\}/);
});
