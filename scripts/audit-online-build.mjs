import assert from 'node:assert/strict';
import {readFile,readdir,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';

const root=resolve('dist'),api='https://api.kamitsubaki.wiki';
for(const locale of ['zh','zh-tw','zh-hk','ja','en']){
 const editor=await readFile(resolve(root,locale,'contribute/editor/index.html'),'utf8');
 assert.ok(/data-editor-enabled="true"/.test(editor),`${locale}: PR submission is disabled`);
 assert.ok(/data-editor-local="false"/.test(editor),`${locale}: local editor mode must be off`);
 assert.ok(editor.includes(`data-editor-api="${api}"`),`${locale}: incorrect editor API`);
 assert.ok(!editor.includes('class="ve-pr-unavailable"'),`${locale}: unavailable submission entry`);
 const article=await readFile(resolve(root,locale,'articles/submit/index.html'),'utf8');
 assert.ok(article.includes(`data-article-api="${api}"`),`${locale}: incorrect article API`);
 const workflowPages=['gallery','gallery/manage/photos','gallery/classify','media','account/creator','chronicle/submit','community/activities','community/activities/apply','community/activities/read','community/series/read'];
 for(const path of workflowPages){
  const html=await readFile(resolve(root,locale,path,'index.html'),'utf8');
  assert.ok(html.includes(`data-api="${api}"`),`${locale}/${path}: incorrect workflow API`);
  assert.ok(!/data-[\w-]*(?:api|api-base|api-url)="https?:\/\/(?:localhost|127\.0\.0\.1)/.test(html),`${locale}/${path}: local API present`);
 }
 for(const html of [editor,article])assert.ok(!/data-[\w-]*(?:api|api-base|api-url)="https?:\/\/(?:localhost|127\.0\.0\.1)/.test(html),`${locale}: local API present`);
}
console.log('Online release gate passed: five locales, twelve contribution/account/gallery/community pages per locale, PR enabled, local fixtures disabled, production Worker URLs.');

const home=await readFile(resolve(root,'zh/index.html'),'utf8');assert.ok(!home.includes('src=\"/_editor/'),'Editor code must not load on reading pages.');
const workbench=await readFile(resolve(root,'zh/contribute/editor/index.html'),'utf8');assert.match(workbench,/src="\/_editor\/assets\/workbench-[A-Za-z0-9_-]+\.js"/,'Editing pages must load the hashed separate built editor.');
const assets=(await readdir(root,{recursive:true,withFileTypes:true})).filter(entry=>entry.isFile()).length;
assert.ok(assets<=20000,`Pages file budget exceeded: ${assets}/20000. Preserve functionality while reducing generated file count.`);
console.log(`Pages file budget passed: ${assets}/20000.`);

// Performance budget guardrails: prevent regressions in Core Web Vitals & bundle weight.
const astroDir = resolve(root, '_astro');
const astroFiles = await readdir(astroDir);
for (const file of astroFiles) {
  if (/^traditionalChinese\..*\.js$/i.test(file)) {
    const { size } = await stat(resolve(astroDir, file));
    assert.ok(size < 100 * 1024, `Full opencc-js leaked into client bundle: _astro/${file} is ${(size / 1024).toFixed(1)} KB.`);
  }
}
const homeNoNoscript = home.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '');
const blockingCssHrefs = [...homeNoNoscript.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/gi)]
  .filter((m) => !/\bmedia="print"/i.test(m[0]))
  .map((m) => m[0].match(/\bhref="([^"]+)"/i)?.[1])
  .filter(Boolean);
let blockingCssGz = 0;
for (const href of blockingCssHrefs) {
  const clean = href.split('?')[0].replace(/^\//, '');
  const buf = await readFile(resolve(root, clean));
  blockingCssGz += gzipSync(buf).length;
}
assert.ok(
  blockingCssGz <= 85 * 1024,
  `Home render-blocking CSS gzip budget exceeded: ${(blockingCssGz / 1024).toFixed(1)} KB across ${blockingCssHrefs.length} files (limit: 85 KB).`,
);
const distHeaders = await readFile(resolve(root, '_headers'), 'utf8');
assert.match(distHeaders, /^\/_astro\/\*\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m, '_headers must mark /_astro/* as 1-year immutable.');
console.log(`Performance budget passed: home blocking CSS ${(blockingCssGz / 1024).toFixed(1)} KB gz (${blockingCssHrefs.length} files), zero full opencc-js client leak.`);
