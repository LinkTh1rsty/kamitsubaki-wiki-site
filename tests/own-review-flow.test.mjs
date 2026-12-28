import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {JSDOM} from 'jsdom';
import {reviewCopy} from '../src/lib/reviewCopy.mjs';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
const bundle=await build({entryPoints:[resolve('src/scripts/ownReview.js')],bundle:true,write:false,format:'iife',plugins:[{name:'account-fixture',setup(b){
 b.onResolve({filter:/accountStore\.js$/},()=>({path:'account',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const state=window.account;export async function refreshAuth(){return state.viewer;}'}));
}}]});
const pause=()=>new Promise(resolve=>setTimeout(resolve,10));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await pause();}assert.ok(fn(),'state did not settle');}
function setup(handler=()=>null, search='?id=articles:test'){
 const dom=new JSDOM(`<main data-own-review data-api="https://api.example" data-groups-api-base="https://groups.example/" data-locale="zh">
  <a data-review-view="content" class="dui-btn-primary" data-tone="primary" aria-pressed="true"></a>
  <a data-review-view="groups" class="dui-btn-ghost" data-tone="secondary" aria-pressed="false"></a>
  <button data-review-reload>重新读取</button><p data-review-status></p><div data-review-content></div></main>`,
 {url:'https://wiki.example/zh/contribute/review/'+search,runScripts:'outside-only'});
 const w=dom.window,copy=reviewCopy('zh'),calls=[];
 w.document.querySelector('main').dataset.copy=JSON.stringify(copy);w.account={viewer:{userId:'alice'}};w.AbortSignal=AbortSignal;
 const data={request:{id:'articles:test',kind:'articles',title:'Article',status:'pending'},editor:{resourceId:'test'},events:[],revisions:[],threads:['one','two'].map(id=>({id,messages:[{actor_name:'Reviewer',body:id}]}))};
 w.fetch=async(url,options={})=>{const target=new URL(url,w.location.href),path=target.pathname,body=options.body&&JSON.parse(options.body);calls.push({path,body,origin:target.origin,credentials:options.credentials,headers:options.headers});return await handler({path,body,data})||Response.json({data:path.endsWith('/seen')||path.endsWith('/messages')?{}:data});};
 const start=()=>w.eval(bundle.outputFiles[0].text);
 const type=(index,value)=>{const input=w.document.querySelectorAll('textarea')[index];input.value=value;input.dispatchEvent(new w.Event('input',{bubbles:true}));};
 const send=index=>w.document.querySelectorAll('form')[index].dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 return {w,copy,calls,start,type,send,close:()=>w.close()};
}
test('review toolbar matches the URL and group reviews use the configured API with account credentials',async()=>{
 const q=setup(()=>Response.json({data:{items:[]}}),'?kind=groups');
 try{
  q.start();
  await until(()=>q.calls.length);
  for(const [kind,active] of [['content',false],['groups',true]]){
   const tab=q.w.document.querySelector(`[data-review-view="${kind}"]`);
   assert.equal(tab.getAttribute('aria-pressed'),String(active));
   assert.equal(tab.dataset.tone,active?'primary':'secondary');
   assert.equal(tab.classList.contains('dui-btn-primary'),active);
   assert.equal(tab.classList.contains('dui-btn-ghost'),!active);
  }
  const [call]=q.calls;
  assert.equal(call.path,'/api/community-groups/reviews');
  assert.equal(call.origin,'https://groups.example');
  assert.equal(call.credentials,'include');
  assert.equal(call.headers['x-community-group-account'],'alice');
 }finally{q.close();}
});
test('sending one reply preserves drafts in other threads and typing during the request',async()=>{
 let resolveWrite;
 const q=setup(({path})=>path.endsWith('/messages')?new Promise(r=>{resolveWrite=r;}):null);
 try{q.start();await until(()=>q.w.document.querySelectorAll('textarea').length===3);q.type(0,'Sent reply');q.type(1,'Other unsent reply');q.send(0);await until(()=>resolveWrite);q.type(0,'Next unsent reply');resolveWrite(Response.json({data:{}}));await until(()=>!q.w.document.querySelector('[data-review-reload]').disabled);assert.deepEqual([...q.w.document.querySelectorAll('textarea')].map(n=>n.value),['Next unsent reply','Other unsent reply','']);}finally{q.close();}
});
test('a late reply failure cannot overwrite the next account status or reveal previous drafts',async()=>{
 let resolveWrite;
 const q=setup(({path})=>path.endsWith('/messages')?new Promise(r=>{resolveWrite=r;}):null);
 try{q.start();await until(()=>q.w.document.querySelector('textarea'));q.type(0,'Alice private draft');q.send(0);await until(()=>resolveWrite);q.w.account.viewer={userId:'bob'};q.w.dispatchEvent(new q.w.Event('kamitsubaki-account-state'));resolveWrite(Response.json({error:{message:'old account error'}},{status:503}));await pause();await pause();assert.equal(q.w.document.querySelector('[data-review-status]').textContent,q.copy.change);assert.ok(!q.w.document.querySelector('[data-review-content]').textContent.includes('Alice'));assert.equal(q.w.document.querySelector('textarea'),null);}finally{q.close();}
});
test('an unchanged retry reuses its operation while edited content receives a new operation',async()=>{
 const q=setup(({path})=>path.endsWith('/messages')?Response.json({error:{message:'Temporary error'}},{status:503}):null);
 try{q.start();await until(()=>q.w.document.querySelector('textarea'));q.type(0,'First attempt');q.send(0);await until(()=>!q.w.document.querySelector('[data-review-reload]').disabled);q.send(0);await until(()=>!q.w.document.querySelector('[data-review-reload]').disabled);q.type(0,'Changed reply');q.send(0);await until(()=>!q.w.document.querySelector('[data-review-reload]').disabled);const writes=q.calls.filter(c=>c.path.endsWith('/messages'));assert.equal(writes.length,3);assert.equal(writes[0].body.operationId,writes[1].body.operationId);assert.notEqual(writes[1].body.operationId,writes[2].body.operationId);}finally{q.close();}
});
test('GitHub review states have localized labels in every supported language',()=>{
 for(const locale of ['zh','en','ja','zh-tw','zh-hk'])for(const state of ['open','changes','closed','merged','published','failed','paused','conflict'])assert.ok(reviewCopy(locale).states[state],`${locale}: ${state}`);
});
test('successful send with failed readback keeps other drafts and reports that the reply was saved',async()=>{
 let sent=false;
 const q=setup(({path})=>{if(path.endsWith('/messages')){sent=true;return Response.json({data:{}});}if(sent&&!path.endsWith('/seen'))return new Response('<html>upstream unavailable</html>',{status:503,headers:{'Content-Type':'text/html'}});return null;});
 try{q.start();await until(()=>q.w.document.querySelectorAll('textarea').length===3);q.type(0,'Sent reply');q.type(1,'Retain other draft');q.send(0);await until(()=>!q.w.document.querySelector('[data-review-reload]').disabled);assert.deepEqual([...q.w.document.querySelectorAll('textarea')].map(n=>n.value),['','Retain other draft','']);assert.ok(q.w.document.querySelector('[data-review-status]').textContent.includes(q.copy.saved));assert.ok(q.w.document.querySelector('[data-review-status]').textContent.includes(q.copy.failure));}finally{q.close();}
});

test('an author can start a discussion when feedback contains only a review decision',async()=>{
 const q=setup(({data})=>{data.threads=[];return null;});
 try{q.start();await until(()=>q.w.document.querySelector('textarea'));assert.equal(q.w.document.querySelector('label').textContent,q.copy.newDiscussion);q.type(0,'Clarification for the reviewer');q.send(0);await until(()=>!q.w.document.querySelector('[data-review-reload]').disabled);const write=q.calls.find(c=>c.path.endsWith('/messages'));assert.equal(write.body.body,'Clarification for the reviewer');assert.equal(write.body.threadId,undefined);assert.ok(write.body.operationId);}finally{q.close();}
});

test('GitHub PR review renders checks, sync diagnostics, unified timeline with inline diff hunk, and manual refresh',async()=>{
 let refreshed=false;
 const q=setup(({path})=>{
  if(path==='/api/editor/submissions/sub-42/refresh'){refreshed=true;return Response.json({ok:true});}
  if(decodeURIComponent(path)==='/api/reviews/entries:sub-42'){
   return Response.json({
    data:{
     request:{id:'entries:sub-42',kind:'entries',owner_id:'alice',title:'Tobia 词条新建',status:'changes',updated_at:'2026-12-20T10:00:00Z'},
     editor:{resourceId:'sub-42',locale:'zh'},
     revisions:[{id:'rev-1',round:1,snapshot:{title:'Tobia',sourceCreatedAt:'2026-12-20T08:00:00Z',content:{body:'词条正文内容'}}}],
     events:[{id:'ev-1',action:'changes',actor_name:'站长',created_at:'2026-12-20T09:00:00Z',data:{note:'请补充官方来源'}}],
     threads:[{id:'t1',actor_id:'mod-1',actor_name:'审核员甲',created_at:'2026-12-20T09:30:00Z',messages:[{actor_id:'mod-1',actor_name:'审核员甲',created_at:'2026-12-20T09:30:00Z',body:'来源链接需要官方出处'}]}],
     github:{
      url:'https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/pull/42',
      previewUrl:'https://pr-42.kamitsubaki-wiki-site.pages.dev/zh/database/artists/tobia/',
      number:42,branch:'wiki/entry/tobia',path:'src/content/people/unlisted/tobia/zh.md',
      sync:refreshed?'synced':'paused',checks:refreshed?'passed':'failed',
      syncError:refreshed?null:'GitHub 返回 422',
      syncErrorDetail:refreshed?null:{status:422,code:'validation_failed',requestId:'req-99',detail:'Branch protection check'},
      changedFields:['title','sources'],lastSyncedAt:'2026-12-20T10:00:00Z',
      checkRuns:[
       {name:'Validate Content',status:'completed',conclusion:'success',summary:'0 errors',detailsUrl:'https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/runs/1'},
       {name:'Site Build',status:'completed',conclusion:refreshed?'success':'failure',summary:refreshed?'Build passed':'Schema error',detailsUrl:'javascript:alert(1)'}
      ]
     },
     githubComments:[
      {author:'maintainer',avatar:'https://avatars.githubusercontent.com/u/1',reviewState:'CHANGES_REQUESTED',kind:'inline',path:'src/content/people/unlisted/tobia/zh.md',line:12,diffHunk:'@@ -10,3 +10,4 @@\n-old line\n+new line',body:'请补充出处链接',createdAt:'2026-12-20T09:15:00Z',url:'https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/pull/42#discussion_r1'}
     ]
    }
   });
  }
  return null;
 },'?id=entries:sub-42');
 try{
  q.start();
  await until(()=>q.w.document.querySelector('.gh-pr-panel'));
  const doc=q.w.document;
  assert.ok(doc.querySelector('.gh-pr-number-link')?.href.endsWith('/pull/42'));
  assert.ok([...doc.querySelectorAll('.gh-pr-panel-actions a')].some(a=>a.href==='https://pr-42.kamitsubaki-wiki-site.pages.dev/zh/database/artists/tobia/'));
  assert.equal(doc.querySelectorAll('.gh-checks-list li').length,2);
  // Safe URL filtering drops javascript: detailsUrl while keeping https:// link
  assert.equal(doc.querySelectorAll('.gh-check-log').length,1);
  assert.ok(doc.querySelector('.gh-diag-alert')?.textContent.includes('req-99'));
  assert.ok(doc.querySelector('.gh-comment-card[data-source="github"]'));
  assert.equal(doc.querySelectorAll('.gh-diff-line[data-diff="add"]').length,1);
  assert.equal(doc.querySelectorAll('.gh-diff-line[data-diff="del"]').length,1);
  assert.equal(doc.querySelectorAll('.gh-timeline .gh-tl-item').length,4);
  const syncBtn=[...doc.querySelectorAll('.gh-pr-panel-actions button')].find(b=>b.textContent===q.copy.github.syncNow);
  assert.ok(syncBtn);
  syncBtn.click();
  await until(()=>refreshed&&!doc.querySelector('.gh-diag-alert'));
  assert.ok(q.calls.some(c=>c.path==='/api/editor/submissions/sub-42/refresh'));
 }finally{q.close();}
});

test('non-PR submissions render structured snapshot cards and safe inline code/links without innerHTML',async()=>{
 const q=setup(({path})=>{
  if(decodeURIComponent(path)==='/api/reviews/gallery:g-1'){
   return Response.json({
    data:{
     request:{id:'gallery:g-1',kind:'gallery',owner_id:'alice',title:'花谱视觉图',status:'rejected',updated_at:'2026-12-20T10:00:00Z'},
     editor:{resourceId:'g-1',batchId:'batch-1'},
     revisions:[{
      id:'rev-1',round:1,
      snapshot:{
       title:'花谱视觉图',sourceCreatedAt:'2026-12-20T08:00:00Z',
       content:{
        character:'kaf',form:'LIVE 2026',author:'PALOW.',sourceTitle:'官方公告',
        sourceUrl:'https://kamitsubaki.jp/news/123',rightsBasis:'official',
        tags:['live','key-visual'],notes:'高分辨率主视觉'
       }
      }
     }],
     events:[{
      id:'ev-1',action:'rejected',actor_name:'审核员',created_at:'2026-12-20T09:00:00Z',
      data:{note:'请核对 `sourceUrl` 并参考 https://kamitsubaki.jp/news/123，同时补齐年份。拒绝 javascript:alert(1) 链接'}
     }],
     threads:[{
      id:'t-1',actor_id:'mod-1',actor_name:'审核员',created_at:'2026-12-20T09:10:00Z',
      messages:[{actor_id:'mod-1',actor_name:'审核员',created_at:'2026-12-20T09:10:00Z',body:'请补充 `rightsEvidence` 或贴上 https://example.com/proof'}]
     }]
    }
   });
  }
  return null;
 },'?id=gallery:g-1');
 try{
  q.start();
  await until(()=>q.w.document.querySelector('.gh-snapshot-meta'));
  const doc=q.w.document;
  assert.ok(doc.querySelector('.gh-snapshot-meta')?.textContent.includes('PALOW.'));
  assert.ok(doc.querySelector('.gh-snapshot-meta')?.textContent.includes('官方公开素材'));
  assert.ok([...doc.querySelectorAll('.gh-snapshot-meta a')].some(a=>a.href==='https://kamitsubaki.jp/news/123'));
  assert.ok(doc.querySelector('.gh-snapshot-raw'));
  assert.ok([...doc.querySelectorAll('.own-review-inline-code')].some(el=>el.textContent==='sourceUrl'));
  assert.ok([...doc.querySelectorAll('.own-review-inline-code')].some(el=>el.textContent==='rightsEvidence'));
  const links=[...doc.querySelectorAll('.own-review-inline-link')].map(a=>a.href);
  assert.ok(links.includes('https://kamitsubaki.jp/news/123'));
  assert.ok(links.includes('https://example.com/proof'));
  assert.ok(!links.some(href=>href.startsWith('javascript:')));
 }finally{q.close();}
});

test('empty review list renders helpful guidance with creator center and contribute links',async()=>{
 const q=setup(()=>Response.json({data:{items:[],nextOffset:null}}),'');
 try{
  q.start();
  await until(()=>q.w.document.querySelector('.own-review-empty-card'));
  const doc=q.w.document;
  assert.ok(doc.querySelector('.own-review-empty-title')?.textContent.includes(q.copy.empty));
  assert.ok([...doc.querySelectorAll('.own-review-empty-actions a')].some(a=>a.href.endsWith('/zh/account/#creator')));
 }finally{q.close();}
});

test('timeline hides cloudflare-workers-and-pages bot comments and strips dash.cloudflare.com check URLs',async()=>{
 const q=setup(({data})=>Response.json({data:{
  ...data,
  request:{...data.request,kind:'entries',status:'open',title:'理芽'},
  github:{
   url:'https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/pull/129',
   previewUrl:'https://f7312af2.kamitsubaki-wiki-site.pages.dev/',
   number:129,branch:'wiki-editor/test',sync:'synced',checks:'passed',
   checkRuns:[
    {name:'Cloudflare Pages',status:'completed',conclusion:'success',url:'https://dash.cloudflare.com/?to=/7783e8de/pages/view/site/123',summary:'静态预览已部署'},
    {name:'Verify wiki',status:'completed',conclusion:'success',url:'https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/runs/1',summary:'ok'}
   ]
  },
  githubComments:[
   {id:'bot-1',author:'cloudflare-workers-and-pages[bot]',body:'## Deploying kamitsubaki-wiki-site\n[View logs](https://dash.cloudflare.com/?to=/7783e8de/pages/view/site/123)',createdAt:'2026-12-22T07:58:00Z'},
   {id:'human-1',author:'reviewer',body:'请核对 `releaseDate` 字段',createdAt:'2026-12-22T08:00:00Z'}
  ]
 }}));
 try{
  q.start();
  await until(()=>q.w.document.querySelector('.gh-pr-panel'));
  const doc=q.w.document;
  const text=doc.body.textContent||'';
  assert.ok(!text.includes('cloudflare-workers-and-pages'));
  assert.ok(!text.includes('7783e8de'));
  assert.ok(text.includes('reviewer'));
  const hrefs=[...doc.querySelectorAll('a')].map(a=>a.href);
  assert.ok(!hrefs.some(h=>h.includes('dash.cloudflare.com')));
  assert.ok(hrefs.includes('https://f7312af2.kamitsubaki-wiki-site.pages.dev/'));
 }finally{q.close();}
});
