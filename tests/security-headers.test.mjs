import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supportedLocales} from '../src/lib/i18n.mjs';

const headers=readFileSync(new URL('../public/_headers',import.meta.url),'utf8');

test('every page gets HSTS and a restrictive permissions policy',()=>{
 const block=headers.split(/\n(?=\S)/).find(part=>part.startsWith('/*'));
 assert.ok(block,'a catch-all header block exists');
 assert.match(block,/Strict-Transport-Security: max-age=\d{7,}/);
 assert.doesNotMatch(block,/includeSubDomains/,'subdomains stay independently managed');
 assert.match(block,/Permissions-Policy: .*camera=\(\)/);
});

test('framing is not blocked because the admin console previews Wiki pages in an iframe',()=>{
 assert.doesNotMatch(headers,/X-Frame-Options/i);
 assert.doesNotMatch(headers,/frame-ancestors/i);
});

const rules = headers.trim().split(/\r?\n(?=\S)/).map(block => {
  const [path, ...directives] = block.trim().split(/\r?\n/);
  assert.ok(path.split('*').length <= 2, `Pages permits one splat per rule: ${path}`);
  const pattern = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*').replace(/:[A-Za-z]\w*/g, '[^/]+');
  return { matches: new RegExp(`^${pattern}$`), directives: directives.map(line => line.trim()) };
});
function responseHeaders(path) {
  const result = new Headers();
  for (const { matches, directives } of rules) {
    if (!matches.test(path)) continue;
    for (const directive of directives.filter(Boolean)) {
      if (directive.startsWith('! ')) result.delete(directive.slice(2));
      else {
        const separator = directive.indexOf(':');
        result.append(directive.slice(0, separator), directive.slice(separator + 1).trim());
      }
    }
  }
  return result;
}

test('Pages applies the complete map policy only on localized map paths', () => {
  const denied = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';
  const allowed = denied.replace('geolocation=()', 'geolocation=(self)');
  for (const locale of supportedLocales) {
    for (const path of ['nearby', 'nearby/', 'nearby/sample']) {
      assert.equal(responseHeaders(`/${locale}/${path}`).get('Permissions-Policy'), allowed);
    }
    for (const path of ['', 'nearby-info', 'labs/passport/', 'community/groups/']) {
      assert.equal(responseHeaders(`/${locale}/${path}`).get('Permissions-Policy'), denied);
    }
  }
  assert.equal(responseHeaders('/fr/nearby/').get('Permissions-Policy'), denied);
  for (const locale of ['zh', 'ja', 'en']) {
    const sourceHeaders = responseHeaders(`/${locale}/editor-source/people/0.json`);
    assert.equal(sourceHeaders.get('Access-Control-Allow-Origin'), 'https://admin.kamitsubaki.wiki');
    assert.equal(sourceHeaders.get('Vary'), 'Origin');
  }
  const workbenchHeaders = responseHeaders('/_editor/workbench.js');
  assert.equal(workbenchHeaders.get('Access-Control-Allow-Origin'), 'https://admin.kamitsubaki.wiki');
  assert.equal(workbenchHeaders.get('Cache-Control'), 'public, max-age=0, must-revalidate');
  const assetHeaders = responseHeaders('/_editor/assets/app-DA5jD4h2.js');
  assert.equal(assetHeaders.get('Access-Control-Allow-Origin'), 'https://admin.kamitsubaki.wiki');
  assert.equal(assetHeaders.get('Cache-Control'), 'public, max-age=31536000, immutable');
});

test('Pages and data always revalidate while hashed files are immutable', () => {
  assert.ok(rules.length <= 100, 'Pages accepts at most 100 header rules');
  const cache = path => responseHeaders(path).get('Cache-Control');
  for (const locale of supportedLocales) {
    // Cached HTML would outlive the hashed files it names, and the zone caches those 404s for a year.
    for (const path of ['', 'database/', 'articles/submit/', 'contribute/editor/']) assert.equal(cache(`/${locale}/${path}`), null);
    // The format of these files changes together with the scripts that read them.
    for (const file of ['home-catalog.json', 'database-records.json', 'database-records.v2.json', 'search-index.json']) assert.equal(cache(`/${locale}/${file}`), null);
  }
  assert.equal(cache('/zh/editor-source/people/0.json'), 'public, max-age=300');
  assert.equal(cache('/_astro/app.12345678.js'), 'public, max-age=31536000, immutable');
  assert.equal(cache('/pagefind/zh/filter/zh_c46cbf1.pf_filter'), 'public, max-age=31536000, immutable');
  assert.equal(cache('/pagefind/zh/pagefind-entry.json'), null);
});
