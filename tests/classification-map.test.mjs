import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {parse} from 'yaml';
import {classificationTree,classificationEntries,flattenClassification} from '../src/lib/classificationTree.mjs';
import {entityRoute} from '../src/lib/entityModel.mjs';
import {createEntitySchema} from '../src/lib/entitySchema.mjs';import {z} from 'astro/zod';
const records=new Map();
for(const collection of ['people','units','isotopes','songs','releases','projects','lives','organizations','lore','articles']) {
 const base=`src/content/${collection}`;
 if(!fs.existsSync(base))continue;
 for(const nativePath of fs.readdirSync(base,{recursive:true})) {
  const relative=nativePath.replaceAll('\\','/');
  if(!relative.endsWith('/zh.md'))continue;
  const data=parse(fs.readFileSync(`${base}/${relative}`,'utf8').split('---')[1]);records.set(data.id,{data});
 }
}
const registry={list:()=>[...records.values()],resolveEntity:id=>records.get(id)};
const nodes=flattenClassification();
test('explicit map entries resolve and all seven pillars retain their hierarchy',()=>{assert.equal(classificationTree.length,7);for(const n of nodes)for(const id of [...n.ids||[],...n.overviewIds||[]])assert.ok(records.has(id),`${n.id}: ${id}`);assert.equal(nodes.find(n=>n.id==='releases').children.length,5);assert.equal(nodes.find(n=>n.id==='glossary').children.length,4);});
test('solo list preserves the approved 12 in order and never infers members from performer roles',()=>{
 const approved=['kaf','rim','harusaruhi','isekaijoucho','koko','kaika','ciel','asu','aru','azsagawa','teresa','sooda'];
 const actual=classificationEntries(registry,nodes.find(n=>n.id==='solo'),'zh');
 assert.deepEqual(actual.slice(0,approved.length).map(e=>e.data.id),approved);
 for(const extra of actual.slice(approved.length))assert.equal(extra.data.classification?.primary,'solo',`${extra.data.id} must declare explicit solo classification`);
});
test('Girls Revolution members live under their units in navigation and reader URLs',()=>{for(const [group,ids]of [['sinseiki',['orihime','kakyoin','garasumiya']],['tsumitobatsu',['mikoto','yunagi','hinageshi']]]){const node=nodes.find(n=>n.id===`group-${group}`);assert.deepEqual(node.ids,ids);for(const id of ids)assert.equal(entityRoute(records.get(id).data),`/database/artists/groups/${group}/members/${id}/`);}});
test('stub dates remain unknown while published records still require them',()=>{const schema=createEntitySchema(z);const stub={schemaVersion:2,id:'test-live',locale:'zh',entityType:'live-event',name:'Test',eventType:'event',headliners:[],contentStatus:'stub'};assert.ok(schema.safeParse(stub).success);assert.equal(schema.safeParse({...stub,contentStatus:'published'}).success,false);});
