import test from 'node:test';
import assert from 'node:assert/strict';
import { collaboratorLink, validCollaborators, renderCollaborators } from '../src/lib/collaboratorsView.mjs';
const text={zh:'简介',ja:'紹介',en:'Intro'};
const person={id:'test',enabled:true,name:'Example',avatar:'/images/contributors/test.png',collaboration:text,introduction:text,quote:text,contacts:[]};
test('collaborators renderer preserves order, locales, empty lists and safe profile links',()=>{
 const data={contributors:[person,{...person,id:'other',name:'Second'}]};
 assert.ok(validCollaborators(data));const html=renderCollaborators(data,'ja',{open:'Open',quote:'Quote',contact:'Contact'});
 assert.ok(html.cards.indexOf('Example')<html.cards.indexOf('Second'));assert.match(html.details,/紹介/);
 assert.equal(renderCollaborators({contributors:[]},'en',{}).cards,'');
 assert.equal(collaboratorLink('mailto:test@example.com'),'mailto:test@example.com');
 for(const value of ['javascript:alert(1)','data:text/html,test','https://user:pass@example.com','mailto:test@example.com?subject=test'])assert.equal(collaboratorLink(value),'');
 assert.equal(collaboratorLink('/images/../private.png',true),'');
});
 test('collaborators reject private or malformed records and escape all public text',()=>{
 assert.equal(validCollaborators({contributors:[{...person,enabled:false}]}),false);
 assert.equal(validCollaborators({contributors:[{...person,contacts:[null]}]}),false);
 assert.equal(validCollaborators({contributors:[person,person]}),false);
 const html=renderCollaborators({contributors:[{...person,name:'<script>alert(1)</script>',contacts:[{label:'<img onerror=alert(1)>',href:'javascript:alert(1)'}]}]},'zh',{open:'Open',quote:'Quote',contact:'Contact'});
 assert.doesNotMatch(html.cards+html.details,/<script>|<img onerror|href="javascript:/);
});

test('collaborators renderer displays highlights, wiki contribution stats, platform channels and deduplicates identical intro/quote',()=>{
 const rich={
  ...person,
  category:'research',
  introduction:{zh:'感谢支持神椿观测站',ja:'紹介',en:'Intro'},
  quote:{zh:'感谢支持神椿观测站',ja:'紹介',en:'Intro'},
  highlights:[{title:{zh:'校订花谱年表',en:'Chronicle review'},href:'https://kamitsubaki.wiki/zh/chronicle/',period:'2026'}],
  wikiContributionSummary:{total:12,breakdown:{entry:5,article:3,gallery:4}},
  contacts:[{label:'Bilibili',href:'https://space.bilibili.com/12345'},{label:'GitHub',href:'https://github.com/example'}],
 };
 const html=renderCollaborators({contributors:[rich]},'zh',{open:'Open',quote:'Quote',contact:'Contact'});
 assert.match(html.cards,/data-category="research"/);
 assert.match(html.cards,/manual-contributors__wiki-badge/);
 assert.match(html.cards,/title="B站"/);
 assert.match(html.cards,/title="GitHub"/);
 assert.match(html.details,/校订花谱年表/);
 assert.doesNotMatch(html.details,/manual-contributors__detail-intro/);
});

test('collaborators renderer applies thumbnail srcset and fixed dimensions when avatarMap is supplied',()=>{
 const avatarMap={
  '/images/contributors/test.png':{
   src:'/thumbnails/abc123-192.webp',
   srcset:'/thumbnails/abc123-192.webp 192w',
   sizes:'64px',
  },
 };
 const html=renderCollaborators({contributors:[person]},'zh',{open:'Open',quote:'Quote',contact:'Contact'},avatarMap);
 assert.match(html.cards,/src="\/thumbnails\/abc123-192\.webp"/);
 assert.match(html.cards,/srcset="\/thumbnails\/abc123-192\.webp 192w"/);
 assert.match(html.cards,/width="52" height="52"/);
 assert.match(html.details,/width="68" height="68"/);
});
