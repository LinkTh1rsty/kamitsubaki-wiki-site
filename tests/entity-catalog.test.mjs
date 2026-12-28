import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import {buildCatalogCards,packCatalogCards,packDatabaseRecords} from '../src/lib/packCatalog.mjs';
import {filterCatalogCards,unpackCatalogCards} from '../src/lib/packedCatalogCards.mjs';
import {unpackDatabaseRecords} from '../src/lib/packedDatabaseRecords.mjs';
import {packImage,unpackImage} from '../src/lib/packedImage.mjs';
import {buildDatabaseCatalogData} from '../src/lib/databaseCatalogData.mjs';
import {navigationCategories,categoryEntities} from '../src/lib/entityNavigation.mjs';
import {getEntityRegistry} from '../src/lib/entityRegistry.mjs';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
const bundled=await build({entryPoints:['src/scripts/entityCatalog.js'],platform:'browser',bundle:true,write:false,format:'iife'});

const entries=Array.from({length:60},(_,index)=>({url:`/en/database/music/songs/track-${index}/`,data:{
  id:`track-${index}`,entityType:index===59?'work-release':'work-track',title:index===50?'Witch':`Song ${index}`,
  romanizedTitle:index===50?'Majo':undefined,releaseDate:'2022',
  performers:index===50?[{entity:'kaf'}]:[],credits:index===51?[{entity:'kaf'},{name:'Unlinked'}]:[],genres:index===52?['rock']:[],
  presentation:index===50?{image:'https://example.com/witch.jpg'}:undefined,
}}));
const cards=buildCatalogCards(entries,'en');
const payload=packCatalogCards(cards,'en');
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));

function browser(search='',{fail=0,open=false}={}) {
  const dom=new JSDOM(`<main data-catalog data-catalog-total="60" data-catalog-src="/en/database/catalog-cards.v1.json" data-loading-label="Loading" data-result-label="records">
    <details class="catalog-search-drawer"${open?' open':''}><summary>Search</summary>
    <form><input name="q" type="search"><select name="type"><option value="">All</option><option value="work-track">Song</option><option value="work-release">Release</option></select>
      <input type="radio" name="perspective" value="artist" checked><input type="radio" name="perspective" value="creator"><input type="radio" name="perspective" value="genre">
      <label data-person-filter><select name="person"><option value="">All</option><option value="kaf">KAF</option></select></label>
      <label data-genre-filter hidden><select name="genre"><option value="">All</option><option value="rock">Rock</option></select></label></form>
    <p data-count tabindex="-1">24 / 60</p>
    <div class="entry-grid">${cards.slice(0,24).map(card=>`<a href="${card.url}" class="entry-card" data-card><span class="entry-record-label"><span class="eyebrow">${card.typeLabel}</span><span aria-hidden="true"><svg class="site-icon"></svg></span></span><h3>${card.title}</h3><p>${card.fallback}</p></a>`).join('')}</div>
    <div data-empty hidden><button type="button" data-empty-clear>Clear</button></div>
    <div data-catalog-error role="alert" hidden><button type="button">Retry</button></div>
    <button type="button" data-catalog-more>More</button></details></main>`,{url:'https://wiki.example/en/database/music/songs/'+search,runScripts:'outside-only'});
  const w=dom.window,document=w.document,requests=[];
  w.requestAnimationFrame=callback=>setTimeout(callback,0);
  w.fetch=async url=>{requests.push(url);return requests.length<=fail?{ok:false,status:503}:{ok:true,json:async()=>structuredClone(payload)};};
  w.eval(bundled.outputFiles[0].text);
  const $=selector=>document.querySelector(selector);
  const input=(name,value)=>{$(`[name="${name}"]`).value=value;$(`[name="${name}"]`).dispatchEvent(new w.Event('input',{bubbles:true}));};
  const perspective=value=>{$(`[value="${value}"][name=perspective]`).checked=true;$('form').dispatchEvent(new w.Event('input',{bubbles:true}));};
  const titles=()=>[...document.querySelectorAll('.entry-grid [data-card] h3')].map(node=>node.textContent);
  return {w,document,$,input,perspective,titles,requests,params:()=>new URLSearchParams(w.location.search)};
}

test('the first screen needs no request, and opening the drawer fetches the records once',async()=>{
  const b=browser();
  try {
    const first=b.$('[data-card]');
    assert.equal(b.titles().length,24);assert.equal(b.$('[data-count]').textContent,'24 / 60 records');assert.deepEqual(b.requests,[]);
    b.$('details').open=true;await settle();await settle();
    assert.deepEqual(b.requests,['/en/database/catalog-cards.v1.json']);
    b.input('q','witch');
    assert.deepEqual(b.titles(),['Witch'],'a loaded catalogue answers synchronously');
    b.input('q','');
    assert.equal(b.titles().length,24);assert.equal(b.$('[data-card]'),first,'server-rendered cards are reused');
    assert.equal(b.requests.length,1);
  } finally {b.w.close();}
});

test('a search before loading reports progress, then renders the same card markup',async()=>{
  const b=browser();
  try {
    b.input('q','MAJO');
    assert.equal(b.$('.entry-grid').getAttribute('aria-busy'),'true');assert.equal(b.$('[data-count]').textContent,'Loading');
    assert.equal(b.params().get('q'),'MAJO','the shareable URL does not wait for the request');
    await settle();
    assert.equal(b.$('.entry-grid').hasAttribute('aria-busy'),false);assert.equal(b.$('[data-count]').textContent,'1 / 1 records');
    const card=b.$('[data-card]');
    assert.equal(card.getAttribute('href'),'/en/database/music/songs/track-50/');assert.equal(card.className,'entry-card');
    assert.ok(card.querySelector('.entry-record-label > .eyebrow + [aria-hidden=true] > svg'));
    const image=card.querySelector('img.catalog-cover');
    assert.equal(image.getAttribute('src'),'https://example.com/witch.jpg');assert.equal(image.dataset.original,'https://example.com/witch.jpg');
    assert.equal(image.alt,'');assert.equal(image.getAttribute('loading'),'lazy');assert.equal(card.querySelector('p').textContent,'2022');
    b.input('q','nothing');assert.equal(b.$('[data-empty]').hidden,false);assert.equal(b.titles().length,0);
    b.$('[data-empty-clear]').click();await settle();
    assert.equal(b.titles().length,24);assert.equal(b.params().has('q'),false);assert.equal(b.$('[data-empty]').hidden,true);
  } finally {b.w.close();}
});

test('load more continues in pages of 24 and hides at the end',async()=>{
  const b=browser();
  try {
    b.$('[data-catalog-more]').click();await settle();
    assert.deepEqual(b.titles(),cards.slice(0,48).map(card=>card.title));assert.equal(b.$('[data-count]').textContent,'48 / 60 records');
    b.$('[data-catalog-more]').click();
    assert.equal(b.titles().length,60);assert.equal(b.$('[data-catalog-more]').hidden,true);
  } finally {b.w.close();}
});

test('shared filters load immediately and popstate restores each perspective',async()=>{
  const b=browser('?perspective=creator&person=kaf');
  try {
    await settle();
    assert.deepEqual(b.titles(),['Song 51']);assert.equal(b.requests.length,1);
    b.perspective('artist');assert.deepEqual(b.titles(),['Witch']);
    b.perspective('genre');assert.equal(b.$('[data-person-filter]').hidden,true);assert.equal(b.$('[data-genre-filter]').hidden,false);
    b.input('genre','rock');assert.deepEqual(b.titles(),['Song 52']);assert.equal(b.params().get('perspective'),'genre');
    b.w.history.replaceState(null,'','?type=work-release');b.w.dispatchEvent(new b.w.PopStateEvent('popstate'));
    assert.deepEqual(b.titles(),['Song 59']);assert.equal(b.$('[data-person-filter]').hidden,false);
  } finally {b.w.close();}
});

test('a failed load keeps the first screen, explains itself and can be retried',async()=>{
  const b=browser('',{fail:1});
  try {
    b.input('q','witch');await settle();
    assert.equal(b.$('[data-catalog-error]').hidden,false);assert.equal(b.titles().length,24);
    assert.equal(b.$('[data-count]').textContent,'24 / 60 records');assert.equal(b.$('.entry-grid').hasAttribute('aria-busy'),false);
    b.$('[data-catalog-error] button').focus();b.$('[data-catalog-error] button').click();await settle();
    assert.deepEqual(b.titles(),['Witch']);assert.equal(b.$('[data-catalog-error]').hidden,true);
    assert.equal(b.document.activeElement,b.$('[data-count]'),'focus does not fall back to the page');
  } finally {b.w.close();}
});

test('packed images restore every attribute and unusual sources stay untouched',()=>{
  const image={src:'/thumbnails/0a1b-192.webp',srcset:'/thumbnails/0a1b-192.webp 192w, /thumbnails/0a1b-640.webp 640w',sizes:'240px',width:640,height:480,decoding:'async'};
  const packed=packImage(image,'240px');
  assert.deepEqual(packed,['0a1b',640,480,192,640]);assert.deepEqual(unpackImage(packed,'240px'),image);
  for(const other of [{src:'/images/a.svg',decoding:'async'},{...image,src:'/thumbnails/ffff-192.webp'},{...image,sizes:'10px'}])assert.equal(packImage(other,'240px'),other);
});

test('packed catalogues are lossless for the published records in every source language',async()=>{
  const registry=await getEntityRegistry();
  for(const locale of ['zh','ja','en']) {
    const {records}=buildDatabaseCatalogData(registry,locale);
    const restored=unpackDatabaseRecords(JSON.parse(JSON.stringify(packDatabaseRecords(records,locale))));
    assert.equal(restored.length,records.length);
    restored.forEach((record,index)=>{
      const original=records[index];
      for(const key of ['id','title','summary','url','type','typeLabel','collection','artistIds','artistNames','projectIds','projectNames','genres','year'])assert.deepEqual(record[key],original[key]);
      assert.deepEqual({...record.imageProps},{...original.imageProps});
      const words=original.searchText.split(' ');
      assert.ok(words.every(word=>record.searchText.includes(word)),`${original.id} stays searchable`);
      assert.ok(record.searchText.split(' ').every(word=>original.searchText.includes(word)),`${original.id} gains no matches`);
    });

    const published=registry.list(locale).filter(entry=>entry.data.entityType!=='editorial-article');
    const unpacked=unpackCatalogCards(JSON.parse(JSON.stringify(packCatalogCards(buildCatalogCards(published,locale),locale))));
    unpacked.forEach((card,index)=>{
      const {url,data}=published[index];
      assert.equal(card.url,url);assert.equal(card.title,data.name||data.title);
      assert.equal(card.text,String(data.summary||data.description||data.profileTagline||data.romanizedName||data.releaseDate||''));
      assert.equal(card.search.trim(),`${card.title} ${data.romanizedName||data.romanizedTitle||''} ${data.summary||''}`.toLowerCase().trim());
    });
    const kaf=filterCatalogCards(unpacked,{perspective:'artist',person:'kaf'}).map(card=>card.url);
    assert.deepEqual(kaf,published.filter(({data})=>data.primaryArtist==='kaf'||data.performers?.some(performer=>performer.entity==='kaf')).map(entry=>entry.url));
  }
});

test('category pages render one screen of cards and keep every record reachable without scripts',async()=>{
  const registry=await getEntityRegistry();
  const listed=new Set(navigationCategories.flatMap(category=>categoryEntities(registry,category,'zh').map(entry=>entry.url)));
  for(const entry of registry.list('zh'))if(entry.data.entityType!=='editorial-article')assert.ok(listed.has(entry.url),`${entry.url} belongs to a category page`);
  const [catalog,database,index]=await Promise.all(['EntityCatalog','DatabaseCatalog','CatalogPlainIndex'].map(name=>readFile(`src/components/${name}.astro`,'utf8')));
  assert.match(catalog,/cards\.slice\(0,24\)\.map/);assert.match(catalog,/<CatalogPlainIndex[^>]*items=\{categoryEntities\(/);
  assert.match(database,/<CatalogPlainIndex[^>]*items=\{navigationCategories/);
  assert.match(index,/<noscript>.*<a href=\{item\.url\}>/s);
});
