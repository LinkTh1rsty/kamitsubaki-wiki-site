import test from 'node:test';
import assert from 'node:assert/strict';
import { renderSupportData, validSupportPayload, supportLink, supporterAvatar } from '../src/lib/supportView.mjs';

const t=zh=>({zh,en:zh});
const copy=new Proxy({}, {get:(_,key)=>key});
function payload() {return {data:{currency:'CNY',channels:[{id:'main',name:t('Afdian'),description:t('Support'),url:'https://example.com/support'}],costs:[],sponsors:[],annualReports:[{year:2026,currency:'CNY',received:0,spent:10.25,asOf:'2026-09-08',note:null,reportUrl:null,entries:[{date:'2026-09-08',type:'expense',amount:10.25,description:t('Hosting')}]}]}};}

test('support view renders zero, negative balance, ledger and empty sponsor wall from the public contract',()=>{
  const input=payload();assert.equal(validSupportPayload(input),true);
  const view=renderSupportData(input.data,copy,'en');
  assert.match(view.channels,/https:\/\/example.com\/support/);assert.match(view.reports,/CNY.*0\.00/);assert.match(view.reports,/-CNY.*10\.25/);
  assert.match(view.reports,/Hosting/);assert.match(view.wall,/wallEmpty/);
  input.data.annualReports[0].received=null;assert.match(renderSupportData(input.data,copy,'en').reports,/is-pending/);
});
test('support view rejects incomplete API data and escapes all stored labels and links',()=>{
  for(const input of [null,{}, {data:[]}, {data:{channels:[]}}])assert.equal(validSupportPayload(input),false);
  const input=payload();input.data.sponsors=[{name:'Hidden',public:false}];assert.equal(validSupportPayload(input),false);
  input.data.sponsors=[{name:'<img src=x onerror=alert(1)>',public:true,url:'javascript:alert(1)'}];
  input.data.channels[0].name=t('</h3><script>alert(1)</script>');
  const view=renderSupportData(input.data,copy,'en');assert.doesNotMatch(view.wall,/<img|javascript:/);assert.doesNotMatch(view.channels,/<script>/);
  assert.match(view.wall,/&lt;img/);assert.equal(supportLink('https://user:pass@example.com'),'');
});


test('unified supporters expose only display fields and constrain avatars to public assets',()=>{
 const data=payload().data;data.sponsors=[{name:'Display',public:true,email:'private@example.com',orderNo:'12345678901234567890',amountMinor:99999,avatarUrl:'/api/supporters/avatars/00000000-0000-4000-8000-000000000001'}];
 const view=renderSupportData(data,copy,'en','http://127.0.0.1:8788');assert.match(view.wall,/127.0.0.1:8788/);assert.doesNotMatch(view.wall,/private@example|12345678901234567890|99999/);
 for(const raw of ['javascript:alert(1)','https://unknown.example/a.png','https://pic1.afdiancdn.com:8443/a.png','https://api.kamitsubaki.wiki/api/private/avatar'])assert.equal(supporterAvatar(raw),'');
 assert.equal(supporterAvatar('https://pic1.afdiancdn.com/avatar/a.png'),'https://pic1.afdiancdn.com/avatar/a.png');
 data.channels[0].id='afdian';assert.equal(renderSupportData(data,copy,'en',undefined,true).channels,'');
});

test('supporter cards retain tier labels alongside reviewed avatars, and embedding never duplicates the Afdian channel',()=>{
 const data=payload().data;
 data.sponsors=[{name:'Observer',public:true,tier:'kaf',avatarUrl:'https://pic1.afdiancdn.com/avatar/a.png'}];
 data.channels[0].id='afdian';data.channels[0].qrImageUrl='https://example.com/code.png';
 const view=renderSupportData(data,copy,'zh',undefined,true);
 assert.equal(view.channels,'');assert.match(view.wall,/supporter-avatar/);assert.match(view.wall,/观测者花组/);
 data.sponsors[0].avatarUrl='https://untrusted.example/avatar.png';
 const fallback=renderSupportData(data,copy,'zh').wall;
 assert.doesNotMatch(fallback,/untrusted\.example/);assert.match(fallback,/support-wall__avatar/);assert.match(fallback,/观测者花组/);
});

test('support view renders observer messages safely, tier filters, contributor badge, and graceful empty cost/report states',()=>{
 const data=payload().data;
 data.costs=[{name:t('Hosting'),description:t('Edge & domain'),annualEstimate:null}];
 data.annualReports=[{year:2026,currency:'CNY',received:null,spent:null,asOf:null,note:null,reportUrl:null,entries:[]}];
 data.sponsors=[
  {name:'Alice',public:true,tier:'kaf',message:'保持热爱 <script>alert(1)</script>',hasWikiAccount:true},
  {name:'Bob',public:true,tier:'rim',message:''},
  {name:'Cara',public:true,tier:'koko',pinned:true},
 ];
 assert.equal(validSupportPayload({data}),true);
 const view=renderSupportData(data,copy,'zh');
 assert.match(view.costs,/support-cost-cards/);
 assert.match(view.reports,/support-report__pending-banner/);
 assert.match(view.wall,/support-wall__filters/);
 assert.match(view.wall,/data-wall-tier="kaf"/);
 assert.match(view.wall,/support-wall__wiki-chip/);
 assert.match(view.wall,/保持热爱 &lt;script&gt;/);
 assert.doesNotMatch(view.wall,/<script>/);
});
