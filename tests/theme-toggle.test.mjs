import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('theme preference defaults to system and offers localized light, dark, and system options', async () => {
  const [layout, nav, homeNav, languageSwitcher, languageSwitcherScript, homePage, script, styles] = await Promise.all([
    readSource('../src/layouts/BaseLayout.astro'),
    readSource('../src/components/SiteNav.astro'),
    readSource('../src/components/HomeSiteNav.astro'),
    readSource('../src/components/CompactLanguageSwitcher.astro'),
    readSource('../src/scripts/languageSwitcher.js'),
    readSource('../src/pages/[locale]/index.astro'),
    readSource('../src/scripts/themeToggle.js'),
    readSource('../src/styles/global.css'),
  ]);

  assert.match(layout, /kamitsubaki-theme/);
  assert.match(layout, /let preference = 'system'/);
  assert.match(layout, /matchMedia\('\(prefers-color-scheme: dark\)'\)/);
  assert.match(layout, /dataset\.themePreference = preference/);
  assert.match(layout, /document\.documentElement\.dataset\.theme/);
  assert.match(layout, /themeToggle\.js/);
  assert.match(nav, /<HomeSiteNav navItems=\{resolvedNavItems\}/);
  assert.match(homeNav, /data-theme-toggle/);
  assert.match(homeNav, /role="radiogroup"/);
  assert.match(homeNav, /value: 'light', shortLabel: '浅色'/);
  assert.match(homeNav, /value: 'dark', shortLabel: '深色'/);
  assert.match(homeNav, /value: 'system', shortLabel: '跟随系统'/);
  assert.match(homeNav, /value: 'light', shortLabel: 'ライト'/);
  assert.match(homeNav, /value: 'dark', shortLabel: 'ダーク'/);
  assert.match(homeNav, /value: 'system', shortLabel: '自動'/);
  assert.match(homeNav, /value: 'light', shortLabel: 'Light'/);
  assert.match(homeNav, /value: 'dark', shortLabel: 'Dark'/);
  assert.match(homeNav, /value: 'system', shortLabel: 'System'/);
  assert.match(homeNav, /site-nav__controls[\s\S]*CompactLanguageSwitcher[\s\S]*site-nav__theme-switcher/);
  assert.doesNotMatch(homeNav, /site-nav__brand-group|site-nav__brand-link|site-nav__navigation|site-nav__language-switcher/);
  assert.match(languageSwitcher, /chineseLinks = \['zh', 'zh-tw', 'zh-hk'\]/);
  assert.match(languageSwitcher, /href=\{item.href\}/);
  assert.match(languageSwitcher, /aria-current=\{item.current/);
  assert.match(languageSwitcher, /data-language-menu-trigger/);
  assert.match(languageSwitcher, /site-nav__language-chevron/);
  assert.match(homeNav, /home-chrome__preference-row--language[\s\S]*preferencesCopy.language[\s\S]*CompactLanguageSwitcher/);
  assert.match(homeNav, /home-chrome__preference-row[\s\S]*preferencesCopy.theme[\s\S]*site-nav__theme-switcher/);
  assert.match(homeNav, /value: 'system'[\s\S]*value: 'dark'[\s\S]*value: 'light'/);
  assert.match(homePage, /import HomeSiteNav from/);
  assert.match(homePage, /<HomeSiteNav /);
  assert.doesNotMatch(homePage, /import SiteNav from|<SiteNav /);
  assert.match(styles, /\.site-nav__brand-group,[\s\S]*\.site-nav__navigation\s*\{[\s\S]*flex-flow: row nowrap/);
  assert.match(styles, /\.site-nav__language-switcher,[\s\S]*\.site-nav__theme-switcher\s*\{[\s\S]*grid-template-columns: repeat\(3, 1\.25rem\)[\s\S]*justify-items: center/);
  assert.doesNotMatch(styles, /\.site-nav__language-family:hover \.site-nav__language-menu/);
  assert.doesNotMatch(styles, /\.site-nav__language-family:focus-within \.site-nav__language-menu/);
  assert.match(styles, /\.site-nav__language-family\.is-open \.site-nav__language-menu/);
  assert.match(script, /localStorage\.setItem\(themeStorageKey,preference\)/);
  assert.match(script, /aria-checked/);
  assert.match(script, /media\.addEventListener\('change',\(\)=>apply\(\)\)/);
  assert.match(styles, /html\[data-theme='light'\]/);
  assert.match(styles, /--theme-bg: #ffffff/);
  assert.match(styles, /--color-white: var\(--theme-fg\)/);
  assert.match(styles, /\.site-nav__theme-option[\s\S]*background: transparent[\s\S]*border: 0|\.site-nav__theme-option[\s\S]*border: 0[\s\S]*background: transparent/);
  assert.match(styles, /\.wiki-toc \.toc-list a\[data-active="true"\][\s\S]*color: var\(--theme-accent-color\)/);
  assert.match(styles, /html\[data-theme='light'\] \[class~='text-white'\][\s\S]*color: #000000/);
  assert.match(styles, /html\[data-theme='light'\] \[class\*='text-white\/'\][\s\S]*color: #42484c/);
  assert.match(styles, /html\[data-theme='light'\] \.site-nav__link,[\s\S]*\.site-nav__menu-panel a\s*\{[\s\S]*font-weight: 400/);
  assert.match(styles, /\.license-panel__link--primary/);
});

test('the footer uses the supplied long logo with theme-aware contrast', async () => {
  const [footer, styles] = await Promise.all([
    readSource('../src/components/SiteFooter.astro'),
    readSource('../src/styles/global.css'),
  ]);

  assert.match(footer, /src="\/brand\/kamitsubakiwiki-long-dark\.svg"/);
  assert.match(footer, /src="\/brand\/kamitsubakiwiki-long-light\.svg"/);
  assert.match(footer, /footer-brand-logo--dark/);
  assert.match(footer, /footer-brand-logo--light/);
  assert.match(styles, /html\[data-theme='light'\] \.footer-brand-logo--dark/);
  assert.match(styles, /html\[data-theme='light'\] \.footer-brand-logo--light/);
  assert.match(styles, /html\[data-theme='light'\] \.footer-brand-logo--light[\s\S]*filter: none[\s\S]*opacity: 1/);
});
