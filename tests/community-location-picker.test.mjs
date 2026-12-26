import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import TomSelect from 'tom-select/base';
import clearButton from 'tom-select/plugins/clear_button/plugin.js';
import { createCommunityLocationPicker } from '../src/lib/communityLocationPicker.js';
import { communityGroupRegionNames } from '../src/lib/communityGroupsCopy.mjs';
import { GROUP_COUNTRIES, isGroupCountry } from '../src/lib/communityGroupsSchema.mjs';

TomSelect.define('clear_button', clearButton);

function setupPickerDom(fetchImpl, options = {}) {
  const dom = new JSDOM(
    `<form>
      <label><span>国家或地区</span><select name="country"></select></label>
      <label><span>省／州／都道府县</span><select name="subdivisionCode"></select></label>
      <select name="locationPrecision"><option value="catalog">catalog</option><option value="manual">manual</option></select>
      <label><span>城市</span><select name="cityId"></select></label>
      <label data-manual-city hidden><span>城市</span><input name="city" /></label>
      <p data-location-status></p>
      <button type="button" data-location-retry hidden>retry</button>
    </form>`,
    { url: 'https://wiki.example/zh/community/groups/apply/', runScripts: 'outside-only', pretendToBeVisual: true },
  );
  const w = dom.window;
  w.CommunityTomSelect = TomSelect;
  w.CommunityLocationWatch = () => () => {};
  w.CommunityLocationPosition = () => {};
  w.Intl = Intl;
  w.AbortSignal = AbortSignal;
  w.fetch = fetchImpl;

  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    Node: globalThis.Node,
    HTMLElement: globalThis.HTMLElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    HTMLSelectElement: globalThis.HTMLSelectElement,
    Option: globalThis.Option,
    Event: globalThis.Event,
    CustomEvent: globalThis.CustomEvent,
    MouseEvent: globalThis.MouseEvent,
    KeyboardEvent: globalThis.KeyboardEvent,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    fetch: globalThis.fetch,
  };
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    Node: w.Node,
    HTMLElement: w.HTMLElement,
    HTMLInputElement: w.HTMLInputElement,
    HTMLSelectElement: w.HTMLSelectElement,
    Option: w.Option,
    Event: w.Event,
    CustomEvent: w.CustomEvent,
    MouseEvent: w.MouseEvent,
    KeyboardEvent: w.KeyboardEvent,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    fetch: fetchImpl,
  });

  const serializedFactory = w.eval('(' + createCommunityLocationPicker.toString() + ')');
  const form = w.document.querySelector('form');
  const picker = serializedFactory(form, {
    locale: 'zh',
    apiBase: 'https://api.example',
    ...options,
  });

  return {
    w,
    form,
    picker,
    close() {
      picker?.destroy();
      Object.assign(globalThis, prevGlobals);
      w.close();
    },
  };
}

test('createCommunityLocationPicker stays serializable and renders all 249 countries without truncating at 80', async () => {
  const enNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const apiCountries = [
    ...GROUP_COUNTRIES.map(code => ({ code, name: enNames.of(code) || code, native: '', translations: {} })),
    { code: 'XK', name: 'Kosovo', native: 'Republika e Kosovës', translations: {} },
  ];
  const mockFetch = async (url) => {
    const u = new URL(url);
    if (!u.searchParams.get('country')) {
      return Response.json({ countries: apiCountries });
    }
    return Response.json({ subdivisions: [], cities: [], hasMore: false });
  };
  const regionName = communityGroupRegionNames('zh');
  const env = setupPickerDom(mockFetch, {
    fallbackCountries: GROUP_COUNTRIES,
    countryFilter: isGroupCountry,
    countryLabel: row => regionName(row.code),
  });
  try {
    await env.picker.ready;
    const countryTs = env.form.elements.namedItem('country').tomselect;
    assert.equal(countryTs.settings.maxOptions, null);
    assert.equal(Object.keys(countryTs.options).length, 249);
    assert.equal(countryTs.options.XK, undefined);

    countryTs.refreshOptions(false);
    const rendered = countryTs.dropdown_content.querySelectorAll('.option');
    assert.equal(rendered.length, 249);

    assert.equal(countryTs.options.CN.text, '中国');
    assert.equal(countryTs.options.JP.text, '日本');
    assert.equal(countryTs.options.US.text, '美国');
    assert.equal(countryTs.options.HK.text, '中国香港特别行政区');
    assert.equal(countryTs.options.MO.text, '中国澳门特别行政区');
    assert.equal(countryTs.options.TW.text, '中国台湾省');

    const twResults = countryTs.search('台湾');
    assert.ok(twResults.items.some(item => item.id === 'TW'), 'Taiwan should remain searchable by alias 台湾');

    const cnResults = countryTs.search('China');
    assert.ok(cnResults.items.some(item => item.id === 'CN'), 'China should remain searchable by English name');
  } finally {
    env.close();
  }
});

test('createCommunityLocationPicker falls back to all 249 countries when the locations API fails', async () => {
  const mockFetch = async () => new Response('Unavailable', { status: 503 });
  const regionName = communityGroupRegionNames('zh');
  const env = setupPickerDom(mockFetch, {
    fallbackCountries: GROUP_COUNTRIES,
    countryFilter: isGroupCountry,
    countryLabel: row => regionName(row.code),
  });
  try {
    await env.picker.ready;
    const countryTs = env.form.elements.namedItem('country').tomselect;
    assert.equal(Object.keys(countryTs.options).length, 249);
    countryTs.refreshOptions(false);
    assert.equal(countryTs.dropdown_content.querySelectorAll('.option').length, 249);
    assert.equal(env.form.querySelector('[data-location-retry]').hidden, false);
  } finally {
    env.close();
  }
});

test('createCommunityLocationPicker renders more than 80 subdivisions while keeping city maxOptions at 80', async () => {
  const subdivisions = Array.from({ length: 120 }, (_, i) => ({
    code: `GB-${String(i + 1).padStart(3, '0')}`,
    name: `Region ${i + 1}`,
    native: '',
    translations: {},
  }));
  const mockFetch = async (url) => {
    const u = new URL(url);
    if (!u.searchParams.get('country')) {
      return Response.json({ countries: [{ code: 'GB', name: 'United Kingdom', native: '', translations: {} }] });
    }
    return Response.json({ subdivisions, cities: [], hasMore: false });
  };
  const env = setupPickerDom(mockFetch);
  try {
    await env.picker.ready;
    const areaTs = env.form.elements.namedItem('subdivisionCode').tomselect;
    const cityTs = env.form.elements.namedItem('cityId').tomselect;
    assert.equal(areaTs.settings.maxOptions, null);
    assert.equal(cityTs.settings.maxOptions, 80);

    await env.picker.set({ country: 'GB' });
    areaTs.refreshOptions(false);
    assert.equal(areaTs.dropdown_content.querySelectorAll('.option').length, 120);
  } finally {
    env.close();
  }
});
