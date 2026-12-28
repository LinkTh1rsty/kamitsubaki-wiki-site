import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readdirSync, readFileSync} from 'node:fs';
import {bucketSelector, needsUnusedClass, splitList, unusedClasses} from '../scripts/postcss-bucket-selectors.mjs';

test('list subjects are split so every branch has its own key', () => {
  assert.deepEqual(bucketSelector(':where(.a, .b > .c)'), [':where(.a)', ':where(.b > .c)']);
  assert.deepEqual(bucketSelector('.x :is(.a, .b):hover::before'), ['.x :is(.a):hover::before', '.x :is(.b):hover::before']);
  assert.deepEqual(bucketSelector(':where([data-k], [data-k] *):is(.a, .b)'), [':where([data-k], [data-k] *):is(.a)', ':where([data-k], [data-k] *):is(.b)']);
});

test('uneven :is() branches keep the specificity of the heaviest branch', () => {
  assert.deepEqual(bucketSelector(':is(.a.b, summary)'), [':where(.a.b):is(.a.b, summary)', ':where(summary):is(.a.b, summary)']);
  assert.deepEqual(bucketSelector(':is(.a, button:not(.b, #c))'), [':where(.a):is(.a, button:not(.b, #c))', ':where(button:not(.b, #c)):is(.a, button:not(.b, #c))']);
});

test('selectors that already have a key, or cannot get one, are untouched', () => {
  for (const selector of ['.x:is(.a, .b)', 'button:where(.a, .b)', '[data-a]:is(.a, .b)', ':is(.a)', '*', '::before', ':is(.a, *)', '&:is(.a, .b)', '.x :not(.a, .b)', '.w-\\[1\\,2\\]:is(.a, .b)']) {
    assert.deepEqual(bucketSelector(selector), [selector]);
  }
  assert.deepEqual(splitList('.a[title="x, y"], .b\\,c, :is(.d, .e)'), ['.a[title="x, y"]', '.b\\,c', ':is(.d, .e)']);
});

test('split selectors match the same elements', () => {
  const {document} = new JSDOM('<main data-k><button class="a"></button><p class="b"><i class="c a"></i></p><summary></summary></main><a class="b"></a>').window;
  for (const selector of [':where(.a, .b > .c)', 'main :is(.a, .b)', ':where([data-k], [data-k] *):is(.a, .b)', ':is(.b.b, summary, main > button)']) {
    const split = bucketSelector(selector);
    assert.ok(split.length > 1);
    assert.deepEqual([...document.querySelectorAll(split.join(','))], [...document.querySelectorAll(selector)]);
  }
});

test('only daisyUI tab styles that the site never renders are dropped', () => {
  for (const selector of ['.dui-tabs-lift>.dui-tab', ':is(.dui-tabs-border>.dui-tab:is(input:checked))::before', '.dui-tabs-xs :where(.dui-tab)']) assert.equal(needsUnusedClass(selector), true, selector);
  for (const selector of ['.dui-tab', '.dui-tabs-box>.dui-tab', '.dui-tabs:not(.dui-tabs-lift)', ':is(.dui-tabs-lift, .dui-tabs-box)']) assert.equal(needsUnusedClass(selector), false, selector);
  const source = new URL('../src/', import.meta.url);
  for (const folder of ['components', 'layouts', 'lib', 'pages', 'scripts', 'styles']) {
    for (const entry of readdirSync(new URL(`${folder}/`, source), {recursive: true, withFileTypes: true})) {
      if (!entry.isFile() || !/\.(?:astro|css|js|mjs|ts)$/.test(entry.name)) continue;
      const used = readFileSync(`${entry.parentPath}/${entry.name}`, 'utf8').match(/dui-[a-z-]+/g) || [];
      assert.deepEqual(used.filter(name => unusedClasses.test(name)), [], entry.name);
    }
  }
});
