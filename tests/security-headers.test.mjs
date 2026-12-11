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

test('directory fragments opt out of indexing through headers and robots.txt', () => {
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
  const denied = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';
  for (const locale of supportedLocales) {
    for (const path of ['directory-fragments/songs', 'directory-fragments/songs/0', 'directory-fragments/songs/0/']) {
      assert.equal(responseHeaders(`/${locale}/${path}`).get('X-Robots-Tag'), 'noindex');
      assert.equal(responseHeaders(`/${locale}/${path}`).get('Permissions-Policy'), denied);
    }
    for (const path of ['', 'database/', 'contribute/', 'labs/']) {
      assert.equal(responseHeaders(`/${locale}/${path}`).get('X-Robots-Tag'), null);
    }
  }
  assert.equal(responseHeaders('/foo/en/directory-fragments/songs/0/').get('X-Robots-Tag'), null);
  const robotsRoute = readFileSync(new URL('../src/pages/robots.txt.ts', import.meta.url), 'utf8');
  assert.ok(robotsRoute.includes('Disallow: /*/directory-fragments/'));
});
