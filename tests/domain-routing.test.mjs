import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import {
  LOCALE_COOKIE_NAME,
  buildLocaleCookieHeader,
  normalizePreferredLocale,
  readLocaleCookie,
  resolveClientRootLocale,
} from '../src/lib/localePreference.mjs';

test('Cloudflare Pages keeps locale subdomain redirects and avoids hardcoding / to /zh/', async () => {
  const redirects = await readFile(new URL('../public/_redirects', import.meta.url), 'utf8');

  assert.doesNotMatch(redirects, /^https:\/\/kamitsubaki\.wiki\/\s+https:\/\/kamitsubaki\.wiki\/zh\/\s+302!$/m);
  assert.match(redirects, /^https:\/\/zh\.kamitsubaki\.wiki\/\*\s+https:\/\/kamitsubaki\.wiki\/zh\/:splat\s+302!$/m);
  assert.match(redirects, /^https:\/\/en\.kamitsubaki\.wiki\/\*\s+https:\/\/kamitsubaki\.wiki\/en\/:splat\s+302!$/m);
  assert.match(redirects, /^https:\/\/ja\.kamitsubaki\.wiki\/\*\s+https:\/\/kamitsubaki\.wiki\/ja\/:splat\s+302!$/m);
});

test('retired encyclopedia URLs have no Pages redirect rules', async () => {
  const redirects = await readFile(new URL('../public/_redirects', import.meta.url), 'utf8');
  assert.doesNotMatch(redirects, /^\/(zh|ja|en|zh-tw|zh-hk)\/(artists|projects|songs|albums)\//m);
});

test('localePreference resolves browser languages, respects valid cookie and builds safe cookies', () => {
  assert.equal(normalizePreferredLocale('ja-JP'), 'ja');
  assert.equal(normalizePreferredLocale('en-US'), 'en');
  assert.equal(normalizePreferredLocale('zh-CN'), 'zh');
  assert.equal(normalizePreferredLocale('zh-Hans-TW'), 'zh');
  assert.equal(normalizePreferredLocale('zh-TW'), 'zh-tw');
  assert.equal(normalizePreferredLocale('zh-Hant'), 'zh-tw');
  assert.equal(normalizePreferredLocale('zh-HK'), 'zh-hk');
  assert.equal(normalizePreferredLocale('zh-MO'), 'zh-hk');
  assert.equal(normalizePreferredLocale('ko-KR'), null);

  assert.equal(readLocaleCookie(`foo=bar; ${LOCALE_COOKIE_NAME}=ja`), 'ja');
  assert.equal(readLocaleCookie(`${LOCALE_COOKIE_NAME}=invalid`), null);

  assert.equal(resolveClientRootLocale({ cookie: `${LOCALE_COOKIE_NAME}=zh-hk`, languages: ['en-US'] }), 'zh-hk');
  assert.equal(resolveClientRootLocale({ languages: ['fr-FR', 'ja-JP', 'zh-CN'] }), 'ja');
  assert.equal(resolveClientRootLocale({ languages: ['ko-KR', 'de-DE'] }), 'en');
  assert.equal(resolveClientRootLocale({ language: 'zh-TW' }), 'zh-tw');

  assert.equal(
    buildLocaleCookieHeader('ja', { secure: true }),
    `${LOCALE_COOKIE_NAME}=ja; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
  );
  assert.equal(
    buildLocaleCookieHeader('zh-tw', { secure: false }),
    `${LOCALE_COOKIE_NAME}=zh-tw; Path=/; Max-Age=31536000; SameSite=Lax`,
  );
  assert.equal(buildLocaleCookieHeader('../evil'), null);
});

test('root index.astro redirects dynamically by cookie/browser locale and preserves query/hash', async () => {
  const source = await readFile(new URL('../src/pages/index.astro', import.meta.url), 'utf8');
  assert.match(source, /<meta name="robots" content="noindex, follow" \/>/);
  assert.match(source, /<noscript>[\s\S]*?<meta http-equiv="refresh" content="0; url=\/en\/" \/>/);

  const scriptMatch = source.match(/<script is:inline>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'index.astro should include an inline locale redirect script');

  const runRootScript = ({ cookie = '', languages = [], language = '', search = '', hash = '' }) => {
    let redirectedTo = null;
    const sandbox = {
      document: { cookie },
      navigator: { languages, language },
      window: {
        location: {
          search,
          hash,
          replace(url) {
            redirectedTo = url;
          },
        },
      },
    };
    vm.runInNewContext(scriptMatch[1], sandbox);
    return redirectedTo;
  };

  assert.equal(runRootScript({ languages: ['ja-JP', 'en-US'], search: '?utm_source=x', hash: '#top' }), '/ja/?utm_source=x#top');
  assert.equal(runRootScript({ languages: ['en-US', 'zh-CN'] }), '/en/');
  assert.equal(runRootScript({ languages: ['zh-CN', 'en-US'] }), '/zh/');
  assert.equal(runRootScript({ languages: ['zh-TW'] }), '/zh-tw/');
  assert.equal(runRootScript({ languages: ['zh-HK'] }), '/zh-hk/');
  assert.equal(runRootScript({ languages: ['ko-KR'] }), '/en/');
  assert.equal(runRootScript({ cookie: 'kwiki_locale=zh', languages: ['en-US'] }), '/zh/');
  assert.equal(runRootScript({ cookie: 'kwiki_locale=evil', languages: ['ja'] }), '/ja/');
});

test('languageSwitcher records kwiki_locale cookie when clicking a language choice link', async () => {
  const dom = new JSDOM(
    '<!doctype html><html><body><a href="/ja/" data-locale-choice="ja">日本語</a></body></html>',
    { url: 'https://kamitsubaki.wiki/en/' },
  );
  const original = {
    window: globalThis.window,
    document: globalThis.document,
    Element: globalThis.Element,
    HTMLAnchorElement: globalThis.HTMLAnchorElement,
    HTMLButtonElement: globalThis.HTMLButtonElement,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLAnchorElement: dom.window.HTMLAnchorElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
  });
  try {
    await import(`../src/scripts/languageSwitcher.js?t=${Date.now()}`);
    const link = dom.window.document.querySelector('a[data-locale-choice="ja"]');
    link.addEventListener('click', (event) => event.preventDefault());
    link.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(readLocaleCookie(dom.window.document.cookie), 'ja');
  } finally {
    Object.assign(globalThis, original);
    dom.window.close();
  }
});

test('Pages Function functions/index.js handles / including query params with edge 302 negotiation', async () => {
  const routes = JSON.parse(await readFile(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert.ok(routes.include.includes('/'));

  const fn = await import('../functions/index.js');
  const makeReq = (url, { method = 'GET', acceptLanguage, cookie, country } = {}) => {
    const headers = new Headers();
    if (acceptLanguage !== undefined) headers.set('Accept-Language', acceptLanguage);
    if (cookie !== undefined) headers.set('Cookie', cookie);
    const req = new Request(url, { method, headers });
    if (country !== undefined) Object.defineProperty(req, 'cf', { value: { country }, configurable: true });
    return req;
  };

  const utmEn = fn.onRequestGet({
    request: makeReq('https://kamitsubaki.wiki/?utm_source=x&utm_medium=social', {
      acceptLanguage: 'en-US,en;q=0.9',
    }),
  });
  assert.equal(utmEn.status, 302);
  assert.equal(utmEn.headers.get('Location'), 'https://kamitsubaki.wiki/en/?utm_source=x&utm_medium=social');
  assert.equal(utmEn.headers.get('Vary'), 'Accept-Language, Cookie');
  assert.equal(utmEn.headers.get('Cache-Control'), 'private, no-store');

  const jaHead = fn.onRequestHead({
    request: makeReq('https://kamitsubaki.wiki/?ref=x', {
      method: 'HEAD',
      acceptLanguage: 'fr-FR,fr;q=0.9,ja;q=0.8,zh-CN;q=0.7',
    }),
  });
  assert.equal(jaHead.status, 302);
  assert.equal(jaHead.headers.get('Location'), 'https://kamitsubaki.wiki/ja/?ref=x');

  const cookieOverride = fn.onRequestGet({
    request: makeReq('https://kamitsubaki.wiki/?utm_source=x', {
      acceptLanguage: 'en-US,en;q=0.9',
      cookie: `${LOCALE_COOKIE_NAME}=zh-tw`,
    }),
  });
  assert.equal(cookieOverride.headers.get('Location'), 'https://kamitsubaki.wiki/zh-tw/?utm_source=x');

  const koFallback = fn.onRequestGet({
    request: makeReq('https://kamitsubaki.wiki/', {
      acceptLanguage: 'ko-KR,ko;q=0.9',
      country: 'JP',
    }),
  });
  assert.equal(koFallback.headers.get('Location'), 'https://kamitsubaki.wiki/en/');

  const botJp = fn.onRequestGet({
    request: makeReq('https://kamitsubaki.wiki/', { country: 'JP' }),
  });
  assert.equal(botJp.headers.get('Location'), 'https://kamitsubaki.wiki/ja/');
});
