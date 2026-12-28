import {setLoadingStatus} from '../src/lib/loadingStatus.mjs';
import test from 'node:test';
import {DateTime} from 'luxon';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite'))('esbuild');
const calendarBundle=await build({entryPoints:['src/lib/calendarMonth.js'],bundle:true,write:false,format:'iife',globalName:'calendarAdapter'});
import {communityEditorMarkup,initCommunityEditor} from '../src/lib/communityEditor.js';
import {communityCopy} from '../src/lib/communityCopy.mjs';
import {addCalendarDays,calendarMonthRange,renderCalendarMonth,shiftCalendarMonth} from '../src/lib/calendarMonth.js';
import {formatCommunityLocation} from '../src/lib/communityLocationFormat.mjs';
import {createCommunityLocationPicker} from '../src/lib/communityLocationPicker.js';
import {initCommunityCalendar} from '../src/scripts/communityCalendar.js';
import {renderCommunityPage} from '../functions/_shared/communityPage.mjs';
import {initCommunityDocument} from '../src/scripts/communityDocument.js';

function editor(locale='en'){const dom=new JSDOM(communityEditorMarkup(communityCopy(locale)),{url:'https://wiki.example/en/community/activities/apply/?draft=local',runScripts:'outside-only'}),w=dom.window;w.setLoadingStatus=setLoadingStatus;w.Intl=Intl;w.CommunityDateTime=DateTime;w.structuredClone=structuredClone;w.AbortSignal=AbortSignal;w.HTMLElement.prototype.scrollIntoView=()=>{};w.fetch=async url=>({ok:true,json:async()=>url.endsWith('/session')?{accountId:'bob',administrator:false}:{items:[]}});w.eval('window.initEditor='+initCommunityEditor.toString());const root=w.document.querySelector('form'),e=w.initEditor(root,{locale,copy:communityCopy(locale),operationId:'local'});return {dom,w,root,e};}
test('editing preserves each original language and deadline labels remain distinct from categories',async()=>{
 for(const locale of ['zh','zh-tw','zh-hk','ja','en']){const b=editor(locale);try{await b.e.ready;assert.equal(b.root.elements.sourceLocale.value,locale);b.e.load({sourceLocale:locale,deadlines:[{id:'support',type:'support',schedule:{kind:'allDay',timeZone:'Asia/Shanghai',startDate:'2026-10-13'}}]});assert.equal(b.e.readContent().sourceLocale,locale);assert.equal(b.root.querySelector('[data-deadline-type] option[value="support"]').textContent,communityCopy(locale).supportDeadline);}finally{b.dom.window.close();}}
});
test('unrelated edits preserve precise saved instants across the daylight-saving overlap',async()=>{
 const b=editor();try{await b.e.ready;const schedule={kind:'timed',timeZone:'America/New_York',startAt:'2026-11-01T05:30:00.000Z',endAt:'2026-11-01T06:45:15.120Z'},deadline={id:'deadline',type:'registration',label:'Registration',schedule:{kind:'timed',timeZone:'Europe/Berlin',startAt:'2026-10-25T01:30:00.000Z'}};
 b.e.load({title:'Saved project',schedule,deadlines:[deadline]},{revisionId:'revision',version:3});b.root.elements.title.value='Only the title changed';
 assert.equal(b.root.elements.startLocal.value,'2026-11-01T01:30');assert.equal(b.root.elements.endLocal.value,'2026-11-01T01:45:15.12');assert.equal(b.root.elements.disambiguation.value,'earlier');assert.equal(b.root.elements.endDisambiguation.value,'later');assert.equal(b.root.querySelector('[data-deadline-disambiguation]').value,'later');assert.equal(b.root.elements.endDisambiguation.closest('label').hidden,false);
 const content=b.e.readContent();assert.deepEqual(JSON.parse(JSON.stringify(content.schedule)),schedule);assert.equal(content.deadlines[0].schedule.startAt,deadline.schedule.startAt);assert.equal(b.root.elements.endLocal.validity.stepMismatch,false);
 }finally{b.dom.window.close();}
});
test('Luxon resolves a half-hour daylight-saving overlap without changing wall dates',async()=>{
 const b=editor();try{await b.e.ready;b.e.load({schedule:{kind:'timed',timeZone:'Australia/Lord_Howe',startAt:'2026-04-04T14:45:00Z',endAt:'2026-04-04T15:15:00Z'}});assert.equal(b.root.elements.startLocal.value,'2026-04-05T01:45');assert.equal(b.root.elements.endLocal.value,'2026-04-05T01:45');assert.equal(b.root.elements.disambiguation.value,'earlier');assert.equal(b.root.elements.endDisambiguation.value,'later');const schedule=b.e.readContent().schedule;assert.equal(Date.parse(schedule.endAt)-Date.parse(schedule.startAt),1800000);
 }finally{b.dom.window.close();}
});
test('start, end and deadline each choose their own repeated time and survive raw-input recovery',async()=>{
 const b=editor();try{await b.e.ready;b.e.load({schedule:{kind:'timed',timeZone:'America/New_York',startAt:'2026-11-01T05:30:00Z',endAt:'2026-11-01T06:30:00Z'},deadlines:[{id:'deadline',type:'registration',schedule:{kind:'timed',timeZone:'America/New_York',startAt:'2026-11-01T06:30:00Z'}}]},{revisionId:'revision',version:3});
 const content=b.e.readContent();assert.equal(Date.parse(content.schedule.endAt)-Date.parse(content.schedule.startAt),3600000);assert.equal(content.deadlines[0].schedule.startAt,content.schedule.endAt);
 b.root.querySelector('[data-deadline-zone]').value='invalid-zone';b.root.dispatchEvent(new b.w.Event('input',{bubbles:true}));const saved=JSON.parse(b.w.localStorage.getItem('community-editor:v1:bob:revision'));assert.equal(saved.content,null);assert.equal(saved.rawDeadlines[0].disambiguation,'later');b.e.load({}, {revisionId:'revision',version:3});b.w.confirm=()=>true;b.e.restore();assert.equal(b.root.elements.endDisambiguation.value,'later');assert.equal(b.root.querySelector('[data-deadline-disambiguation]').value,'later');assert.equal(b.root.querySelector('[data-deadline-zone]').value,'invalid-zone');
 }finally{b.dom.window.close();}
});
test('a nonexistent daylight-saving time keeps the input and explains recovery',async()=>{
 const b=editor();try{await b.e.ready;b.e.load({title:'Keep this draft',schedule:{kind:'timed',timeZone:'America/New_York'}},{revisionId:'revision',version:3});b.root.elements.startLocal.value='2026-03-08T02:30';b.root.querySelector('[data-editor-save]').click();await new Promise(r=>setTimeout(r,10));assert.match(b.root.querySelector('[data-editor-errors]').textContent,/daylight-saving gap/);assert.equal(b.root.elements.startLocal.getAttribute('aria-invalid'),'true');assert.equal(b.w.document.activeElement,b.root.querySelector('[data-editor-errors]'));assert.equal(b.root.elements.startLocal.value,'2026-03-08T02:30');assert.equal(b.root.elements.title.disabled,false);assert.equal(JSON.parse(b.w.localStorage.getItem('community-editor:v1:bob:revision')).rawFields.startLocal,'2026-03-08T02:30');
 }finally{b.dom.window.close();}
});
test('time overlap choices only appear when they are relevant to the entered local date',async()=>{const b=editor();try{await b.e.ready;b.e.load({schedule:{kind:'timed',timeZone:'Asia/Shanghai',startAt:'2026-11-01T01:30:00+08:00',endAt:'2026-11-01T02:30:00+08:00'}});assert.equal(b.root.querySelector('[data-repeated-times]').hidden,true);b.root.elements.timeZone.value='America/New_York';b.root.dispatchEvent(new b.w.Event('input',{bubbles:true}));b.root.elements.timeZone.dispatchEvent(new b.w.Event('input',{bubbles:true}));assert.equal(b.root.elements.disambiguation.closest('label').hidden,false);assert.equal(b.root.elements.endDisambiguation.closest('label').hidden,true);}finally{b.dom.window.close();}});
test('incomplete and invalid local times retain raw input, and recovery keeps its original version',async()=>{const b=editor();try{await b.e.ready;b.root.elements.title.value='Unsaved input';b.root.elements.scheduleKind.value='timed';b.root.elements.timeZone.value='invalid-zone';b.root.elements.startLocal.value='2026-01-01T12:00';b.root.dispatchEvent(new b.w.Event('input',{bubbles:true}));const key=b.w.localStorage.key(0),saved=JSON.parse(b.w.localStorage.getItem(key));assert.equal(saved.content,null);assert.equal(saved.rawFields.title,'Unsaved input');assert.equal(saved.rawFields.timeZone,'invalid-zone');b.e.load({title:'New cloud input'},{revisionId:'revision',version:5});b.w.localStorage.setItem('community-editor:v1:bob:revision',JSON.stringify({...saved,version:2}));b.w.confirm=()=>true;b.e.restore();assert.equal(b.root.elements.title.value,'Unsaved input');assert.equal(b.e.getState().version,2);assert.match(b.root.querySelector('[data-editor-status]').textContent,/different cloud version/);}finally{b.dom.window.close();}});
test('an account switch hides previous private input and cannot silently reassign it',async()=>{const b=editor();try{await b.e.ready;b.root.elements.contact.value='private@example.org';b.w.dispatchEvent(new b.w.CustomEvent('kamitsubaki-account-state',{detail:{auth:'user',viewer:{userId:'alice'}}}));assert.equal(b.root.hidden,true);assert.equal(b.e.getState().owner,'bob');assert.equal(b.root.elements.contact.disabled,true);assert.equal(JSON.parse(b.w.localStorage.getItem(b.w.localStorage.key(0))).rawFields.contact,'private@example.org');}finally{b.dom.window.close();}});
test('published pages render accessible content and share metadata on the server, with registered images only',async()=>{const original=globalThis.fetch,poster='https://images.kamitsubaki.wiki/community-activities/assets/bob/a.png';globalThis.fetch=async()=>Response.json({activity:{id:'activity',title:'测试标题',summary:'公开摘要',body:'## 正文\n\n![registered]('+poster+')\n\n![tracker][x]\n\n[x]: https://evil.example/a.png',media:[{src:poster,role:'poster',alt:'海报',author:'作者',sourceTitle:'来源'}],sourceLocale:'zh',updatedAt:'2026-10-13T00:00:00Z',organizer:'主办方',country:'CN',sourceUrl:'https://example.org'},points:[]});try{const template='<html><head><title>template</title><meta name="description" content=""><meta name="robots" content="noindex"><link rel="canonical" href="template"><meta property="og:title" content=""><meta name="twitter:title" content=""><script type="application/ld+json">{}</script></head><body><main data-community-document="activity"><section data-community-content><h1>Template</h1></section></main></body></html>';const response=await renderCommunityPage({request:new Request('https://kamitsubaki.wiki/en/community/activities/activity/'),env:{ASSETS:{fetch:async()=>new Response(template)}},params:{locale:'en',id:'activity'}});assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'public, max-age=60, s-maxage=300, stale-while-revalidate=86400');const dom=new JSDOM(await response.text());assert.equal(dom.window.document.querySelector('h1').textContent,'测试标题');assert.equal(dom.window.document.querySelector('h2').textContent,'正文');assert.equal(dom.window.document.querySelector('img[src^="https://evil.example"]'),null);assert.match(dom.window.document.body.textContent,/Original-language content/);assert.equal(dom.window.document.querySelector('meta[name=robots]').content,'index, follow, max-image-preview:large');dom.window.close();}finally{globalThis.fetch=original;}});
test('all five locales cover every label without leaking translation keys',()=>{for(const locale of ['zh','zh-tw','zh-hk','ja','en']){const c=communityCopy(locale);assert.ok(Object.values(c).every(value=>typeof value==='string'&&value.length));const dom=new JSDOM(communityEditorMarkup(c));assert.equal(dom.window.document.querySelector('input[name=country]'),null);assert.ok(dom.window.document.querySelector('select[name=country]'));assert.ok(!dom.window.document.body.textContent.includes('disambiguation'));dom.window.close();}});

test('failed stale saves retain editable input and give localized recovery guidance',async()=>{const b=editor();try{await b.e.ready;b.e.load({title:'Retain this text'},{revisionId:'revision',version:2});b.w.fetch=async()=>({ok:false,status:409,json:async()=>({error:{message:'版本已变化'}})});b.root.querySelector('[data-editor-save]').click();await new Promise(resolve=>setTimeout(resolve,20));assert.equal(b.root.elements.title.value,'Retain this text');assert.equal(b.root.elements.title.disabled,false);assert.match(b.root.querySelector('[data-editor-status]').textContent,/account or cloud version changed/);assert.equal(JSON.parse(b.w.localStorage.getItem('community-editor:v1:bob:revision')).version,2);}finally{b.dom.window.close();}});


test('calendar keeps an empty-region filter in the URL, deduplicates daily points and restores browser history',async()=>{
 const dom=new JSDOM(`<main><form data-calendar-filters><input name="month" type="month"><select name="country"><option value="">All</option></select><select name="city"><option value="">All</option></select><select name="category"><option value="">All</option></select><select name="mode"><option value="">All</option></select><input name="q"></form><details data-calendar-filter-details><summary data-calendar-filter-summary></summary></details><button data-calendar-previous></button><button data-calendar-next></button><button data-calendar-today></button><button data-calendar-view="calendar"></button><button data-calendar-view="agenda"></button><input type="checkbox" data-deadline-toggle checked><p data-calendar-status></p><button data-calendar-retry></button><section data-calendar-month-panel><div data-calendar-weekdays></div><div data-calendar-grid></div></section><section data-calendar-agenda></section><section data-calendar-undated-section><div data-calendar-undated></div></section><section data-community-featured-section><div data-community-featured></div></section><a data-community-subscribe></a><button data-community-copy-subscription></button></main>`,{url:'https://wiki.example/en/community/activities/?month=2026-10&view=agenda&date=2026-10-31&country=JP&city=Tokyo',runScripts:'outside-only'});const w=dom.window,root=w.document.querySelector('main');root.dataset.copy=JSON.stringify(communityCopy('en'));root.dataset.locale='en';root.dataset.api='https://api.example';w.setLoadingStatus=setLoadingStatus;w.Intl=Intl;w.CommunityDateTime=DateTime;w.matchMedia=()=>({matches:true});w.mountFilterPopover=()=>{};w.formatCommunityLocation=formatCommunityLocation;w.eval('window.createCommunityLocationPicker='+createCommunityLocationPicker.toString());w.addCalendarDays=addCalendarDays;w.calendarMonthRange=calendarMonthRange;w.eval(calendarBundle.outputFiles[0].text+"\nwindow.calendarAdapter=calendarAdapter;");w.renderCalendarMonth=w.calendarAdapter.renderCalendarMonth;w.renderCalendarAgenda=w.calendarAdapter.renderCalendarAgenda;w.shiftCalendarMonth=shiftCalendarMonth;w.communityApi=v=>v;w.contentText=v=>v;w.communityCard=()=>w.document.createElement('a');const activity={id:'one',title:'Event title',country:'JP',city:'Tokyo',mode:'offline',sourceLocale:'en',status:'upcoming'};const points=[{id:'one-main',activityId:'one',activity,startDate:'2026-10-31',endDate:'2026-11-02',type:'main',schedule:{kind:'allDay'}},{id:'one-signup',activityId:'one',activity,startDate:'2026-10-31',endDate:'2026-10-31',type:'registration',schedule:{kind:'allDay'}}];w.communityRequest=async(_,path)=>path==='/filters'?{places:[]}:path.startsWith('?featured')?{items:[]}:{points,undated:[]};w.eval('window.initCalendar='+initCommunityCalendar.toString());try{w.initCalendar(root);await new Promise(r=>setTimeout(r,20));assert.equal(root.querySelector('select[name=country]').value,'JP');assert.equal(root.querySelector('select[name=city]').value,'Tokyo');assert.match(w.location.search,/country=JP/);assert.equal(root.querySelectorAll('[data-calendar-agenda] article').length,1);assert.match(root.querySelector('[data-calendar-agenda] time').textContent,/Event \/ Registration deadline/);const originalRequest=w.communityRequest;let finish;w.communityRequest=()=>new Promise(resolve=>{finish=resolve;});root.querySelector('[data-calendar-next]').click();await new Promise(r=>setTimeout(r,10));assert.equal(root.querySelectorAll('[data-calendar-agenda] article').length,0);assert.match(root.querySelector('[data-calendar-agenda]').textContent,/Loading/);assert.equal(root.getAttribute('aria-busy'),'true');finish({points,undated:[]});w.communityRequest=originalRequest;await new Promise(r=>setTimeout(r,10));assert.equal(root.querySelector('input[name=month]').value,'2026-11');assert.equal(root.querySelectorAll('[data-calendar-agenda] article').length,2);w.history.back();await new Promise(r=>setTimeout(r,30));assert.equal(root.querySelector('input[name=month]').value,'2026-10');assert.equal(root.querySelectorAll('[data-calendar-agenda] article').length,1);assert.match(root.querySelector('[data-community-subscribe]').href,/country=JP&city=Tokyo/);}finally{w.close();}
});


test('submission validation links every invalid field, keeps drafts editable and translates errors',async()=>{
 for(const locale of ['zh','zh-tw','zh-hk','ja','en']){const b=editor(locale);try{await b.e.ready;let posts=0;b.w.fetch=async()=>{posts++;return {ok:true,json:async()=>({revisionId:'saved',id:'activity',version:1})};};b.root.querySelector('[data-editor-submit]').click();await new Promise(r=>setTimeout(r,10));assert.equal(posts,0);const summary=b.root.querySelector('[data-editor-errors]');assert.equal(summary.hidden,false);assert.equal(b.w.document.activeElement,summary);assert.match(summary.textContent,new RegExp(communityCopy(locale).requiredField));assert.equal(summary.querySelectorAll('a').length,4);const title=b.root.elements.title;assert.equal(title.getAttribute('aria-invalid'),'true');summary.querySelector('a').click();assert.equal(b.w.document.activeElement,title);assert.ok(b.w.document.getElementById(title.getAttribute('aria-describedby')));assert.equal(title.disabled,false);b.root.querySelector('[data-editor-save]').click();await new Promise(r=>setTimeout(r,10));assert.equal(posts,1,'incomplete drafts remain saveable');assert.equal(b.e.isDirty(),false);}finally{b.dom.window.close();}}
});

test('dynamic deadlines, links and media have visible labels and save failure retains dirty input',async()=>{
 const b=editor();try{await b.e.ready;b.e.load({title:'Keep me',links:[{label:'Join',url:'https://example.org'}],deadlines:[{id:'signup',type:'registration',schedule:{kind:'timed',timeZone:'UTC',startAt:'2026-12-01T11:00:00Z'}}],media:[{assetId:'a'.repeat(64),role:'poster',alt:'Poster',author:'Artist',sourceTitle:'Source',rightsBasis:'original'}]});for(const control of b.root.querySelectorAll('.community-editor-row input,.community-editor-row select,.community-editor-media input,.community-editor-media select'))assert.ok(control.closest('label')?.textContent.trim());b.root.elements.title.value='New unsaved title';b.root.elements.title.dispatchEvent(new b.w.Event('input',{bubbles:true}));assert.equal(b.e.isDirty(),true);b.w.fetch=async()=>{throw new b.w.TypeError('offline');};b.root.querySelector('[data-editor-save]').click();await new Promise(r=>setTimeout(r,10));assert.equal(b.e.isDirty(),true);assert.equal(b.root.elements.title.value,'New unsaved title');assert.equal(b.root.elements.title.disabled,false);assert.match(b.root.querySelector('[data-editor-status]').textContent,/input is retained/);}finally{b.dom.window.close();}
});

test('unavailable public details use the shared localized layout, hide actions and never cache errors',async()=>{
 const original=globalThis.fetch;try{for(const locale of ['zh','zh-tw','zh-hk','ja','en'])for(const status of [404,503]){globalThis.fetch=async()=>new Response('Unavailable',{status});const c=communityCopy(locale),template='<html><head><title>Template</title><meta name="robots" content="noindex,nofollow"></head><body><main data-community-document="activity"><a data-community-correct>Suggest</a><button data-community-export>Export</button><section data-community-content><h1>Template</h1><p>Loading</p></section></main></body></html>';const response=await renderCommunityPage({request:new Request('https://wiki.example/'+locale+'/community/activities/hidden/'),env:{ASSETS:{fetch:async()=>new Response(template)}},params:{locale,id:'hidden'}});assert.equal(response.status,status);assert.equal(response.headers.get('Cache-Control'),'no-store');const dom=new JSDOM(await response.text());assert.equal(dom.window.document.querySelector('h1').textContent,status===404?c.notAvailable:c.serviceUnavailable);assert.equal(dom.window.document.querySelector('[data-community-correct]').hidden,true);assert.equal(dom.window.document.querySelector('[data-community-export]').hidden,true);assert.equal(dom.window.document.querySelector('[data-community-unavailable]').dataset.communityUnavailable,'true');dom.window.close();}}finally{globalThis.fetch=original;}
});

test('participation metadata survives edits and invalid validity windows block saving without losing input',async()=>{
 const b=editor();try{await b.e.ready;b.e.load({title:'Keep',links:[{label:'Join',url:'https://example.org',role:'live',primary:true,startsAt:'2026-10-25T10:00:00Z',endsAt:'2026-10-26T10:00:00Z'}]});
 let body;b.w.fetch=async(_,options)=>{body=JSON.parse(options.body);return {ok:true,json:async()=>({revisionId:'saved',id:'activity',version:1})};};
 b.root.querySelector('[data-editor-save]').click();await new Promise(r=>setTimeout(r,20));assert.equal(body.content.links[0].role,'live');assert.equal(body.content.links[0].primary,true);
 const end=b.root.querySelector('[data-link-ends]');end.value='2026-10-24T10:00:00Z';end.dispatchEvent(new b.w.Event('input',{bubbles:true}));body=null;b.root.querySelector('[data-editor-save]').click();await new Promise(r=>setTimeout(r,20));assert.equal(body,null);assert.equal(end.getAttribute('aria-invalid'),'true');assert.equal(end.value,'2026-10-24T10:00:00Z');
 }finally{b.dom.window.close();}
});
test('public activity and series HTML start with bounded images and keep original links and metadata',async()=>{
 const original=globalThis.fetch,src='https://images.kamitsubaki.wiki/community-activities/assets/user/art.webp';
 const template='<html><head><title>Template</title></head><body><main data-community-document="activity"><section data-community-content><p>Loading</p></section></main></body></html>';
 try{for(const kind of ['activity','series']){
  const doc={id:'qa',title:'Public project',summary:'Details',sourceLocale:'en',poster:src,body:`![Approved](${src})\n\n![Unapproved](https://evil.example/x.jpg)`,media:[{src,author:'Author',sourceTitle:'Source'}],schedule:{kind:'undated'},mode:'online'};
  globalThis.fetch=async()=>Response.json({[kind]:doc,points:[],activities:[doc]});
  const r=await renderCommunityPage({request:new Request('https://wiki.example/en/community/activities/qa/'),params:{locale:'en',id:'qa'},env:{COMMUNITY_API_URL:'https://api.example',ASSETS:{fetch:async()=>new Response(template)}}},kind);
  const dom=new JSDOM(await r.text()),images=[...dom.window.document.querySelectorAll('img')];
  assert.ok(images.length>=2);for(const image of images){assert.match(image.src,/^https:\/\/api.example\/api\/gallery\/thumbnails\/192\//);assert.match(image.srcset,/192w.*480w.*960w/);assert.equal(image.dataset.original,src);assert.equal(image.getAttribute('decoding'),'async');}
  if(kind==='activity')assert.equal(dom.window.document.querySelector('.activity-poster-open').href,src);
  assert.ok(!dom.window.document.body.innerHTML.includes('evil.example'));dom.window.close();
 }}finally{globalThis.fetch=original;}

});

test('public community links and image credits only link to HTTP(S) destinations', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const document = {
    title: 'Public series', sourceLocale: 'en', body: 'Details',
    links: [{ label: 'Public website', url: 'https://series.example/' }, { label: 'Email', url: 'mailto:info@example.org' }],
    media: [{ author: 'Artist', sourceUrl: 'ftp://media.example/source' }],
  };
  const template = '<html><head><title>Template</title></head><body><main data-community-document="series"><section data-community-content></section></main></body></html>';
  globalThis.fetch = async () => Response.json({ series: document, activities: [] });
  const response = await renderCommunityPage({
    request: new Request('https://wiki.example/en/community/series/public/'),
    params: { locale: 'en', id: 'public' },
    env: { ASSETS: { fetch: async () => new Response(template) } },
  }, 'series');
  const dom = new JSDOM(await response.text());
  t.after(() => dom.window.close());
  assert.deepEqual([...dom.window.document.querySelectorAll('a[href]')].map(({ href }) => href), ['https://series.example/']);
  assert.match(dom.window.document.querySelector('.community-image-credit').textContent, /Artist/);

  const fallback = new JSDOM(template.replace('data-community-document="series"',
    'data-community-document="series" data-community-id="public" data-locale="en" data-copy="{}"'));
  const previous = globalThis.document;
  globalThis.document = fallback.window.document;
  try {
    await initCommunityDocument(fallback.window.document.querySelector('main'));
    assert.deepEqual([...fallback.window.document.querySelectorAll('.community-actions a[href]')].map(({ href }) => href),
      ['https://series.example/']);
  } finally {
    globalThis.document = previous;
    fallback.window.close();
  }
});

test('a response without the requested public document uses the upstream error page', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ activity: { title: 'Other type', sourceLocale: 'en' } }));
  const response = await renderCommunityPage({
    request: new Request('https://wiki.example/en/community/series/missing/'),
    params: { locale: 'en', id: 'missing' },
    env: { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } },
  }, 'series');
  assert.equal(response.status, 503);
  assert.match(response.headers.get('cache-control'), /no-store/);
});
