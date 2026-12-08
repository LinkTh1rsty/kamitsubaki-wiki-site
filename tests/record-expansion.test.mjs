import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {expandRecordBatch,setExpandablePanel} from '../src/lib/recordExpansion.mjs';
import {expandDirectoryBatch} from '../src/lib/directoryExpansion.mjs';

test('expanded records remeasure after width or font changes, without reopening a collapsed panel', t => {
  const dom = new JSDOM(`<section><div data-artist-collapsible data-page-size="12" data-total="2" data-expanded="false"><div class="artist-collapsible__inner"><button hidden>A</button><button hidden>B</button></div></div><button class="artist-expand-btn" data-expand-label="More"><span data-artist-expand-count></span></button><button data-artist-collapse>Collapse</button></section>`);
  t.after(() => dom.window.close());
  const previous = Object.fromEntries(['HTMLElement','ResizeObserver','requestAnimationFrame'].map(key => [key, globalThis[key]]));
  t.after(() => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } });
  globalThis.HTMLElement = dom.window.HTMLElement;
  const observers = [];
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(element) { this.element = element; }
  };
  globalThis.requestAnimationFrame = callback => callback();
  const panel = dom.window.document.querySelector('[data-artist-collapsible]');
  const inner = panel.querySelector('.artist-collapsible__inner');
  let height = 378;
  Object.defineProperty(inner, 'scrollHeight', {get:() => height});
  const more = dom.window.document.querySelector('.artist-expand-btn');
  const collapse = dom.window.document.querySelector('[data-artist-collapse]');
  expandRecordBatch(panel, more);
  assert.equal(panel.style.getPropertyValue('--artist-collapsible-height'), '378px');
  height = 422; observers[0].callback();
  assert.equal(panel.style.getPropertyValue('--artist-collapsible-height'), '422px');
  assert.equal(observers[0].element, inner);
  setExpandablePanel(panel, more, true, false);
  assert.equal(observers.length, 1, 'repeated expansion does not install duplicate observers');
  expandRecordBatch(panel, collapse);
  height = 300; observers[0].callback();
  assert.equal(panel.dataset.expanded, 'false');
  assert.equal(panel.getAttribute('aria-hidden'), 'true');
  assert.equal(panel.style.getPropertyValue('--artist-collapsible-height'), '422px');
  // Reopening cancels the pending removal of rows from the closing transition.
  expandRecordBatch(panel, more);
  assert.equal(panel.style.getPropertyValue('--artist-collapsible-height'), '300px');
  assert.ok([...inner.children].every(row => !row.hidden));
});

test('directory batches deduplicate requests, preserve order, and can recover from errors or collapse', async t => {
  const dom = new JSDOM(`<section>
    <div data-total="6" data-page-size="2" data-directory-batch-size="4" data-directory-src="/en/directory-fragments/songs/">
      <div class="artist-collapsible__inner"></div>
    </div>
    <button class="artist-expand-btn" data-expand-label="More"><span data-artist-expand-count></span></button>
    <button data-artist-collapse hidden>Collapse</button>
    <p data-directory-error="Try again" hidden></p>
  </section>`);
  t.after(() => dom.window.close());
  const document = dom.window.document;
  t.mock.method(globalThis, 'setTimeout', () => 0);
  const globals = { document, HTMLElement: dom.window.HTMLElement, requestAnimationFrame: callback => callback() };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const panel = document.querySelector('[data-directory-src]');
  const more = document.querySelector('.artist-expand-btn');
  const collapse = document.querySelector('[data-artist-collapse]');
  const error = document.querySelector('[data-directory-error]');
  const inner = panel.firstElementChild;
  const batch = (...indexes) => new Response(`<template data-directory-batch>${
    indexes.map(index => `<a class="directory-record" href="/entry/${index}/" hidden>${index}</a>`).join('')
  }</template>`);
  const calls = [];
  let finish;
  t.mock.method(globalThis, 'fetch', (url, { signal }) => {
    calls.push(url);
    return new Promise((resolve, reject) => {
      finish = resolve;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });

  const failed = expandDirectoryBatch(panel, more);
  await expandDirectoryBatch(panel, more);
  assert.equal(calls.length, 1);
  finish(new Response('<main>Wrong page</main>'));
  await failed;
  assert.equal(inner.childElementCount, 0);
  assert.equal(error.hidden, false);
  assert.equal(error.textContent, 'Try again');
  assert.equal(more.hasAttribute('aria-disabled'), false);

  const retry = expandDirectoryBatch(panel, more);
  finish(batch(3, 4, 5, 6));
  await retry;
  assert.equal(error.hidden, true);
  assert.equal(inner.textContent, '34');
  await expandDirectoryBatch(panel, more);
  assert.equal(calls.length, 2);
  assert.equal(inner.textContent, '3456');

  const canceled = expandDirectoryBatch(panel, more);
  await expandDirectoryBatch(panel, collapse);
  await canceled;
  assert.equal(error.hidden, true);
  assert.equal(panel.dataset.shown, '0');
  await expandDirectoryBatch(panel, more);
  await expandDirectoryBatch(panel, more);
  const final = expandDirectoryBatch(panel, more);
  finish(batch(7, 8));
  await final;
  assert.deepEqual(calls.map(url => url.split('/').at(-2)), ['0', '0', '1', '1']);
  assert.equal(inner.textContent, '345678');
  assert.equal(more.hidden, true);
});
