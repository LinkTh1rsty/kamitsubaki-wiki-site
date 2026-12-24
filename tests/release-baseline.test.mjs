import test from 'node:test';
import assert from 'node:assert/strict';
import {assertReleaseHead, unexpectedDirtyFiles} from '../scripts/release-baseline.mjs';
test('only the current remote main can become a production release',()=>{
 const valid={head:'new',remoteMain:'new',branch:'main',buildHead:'new'};
 assert.doesNotThrow(()=>assertReleaseHead(valid));
 assert.throws(()=>assertReleaseHead({...valid,branch:'feature'}),/must use main/);
 assert.throws(()=>assertReleaseHead({...valid,head:'old'}),/stale/);
 assert.throws(()=>assertReleaseHead({...valid,buildHead:'old'}),/Build source differs/);
 // A concurrent push during a build must invalidate the earlier build.
 assert.throws(()=>assertReleaseHead({...valid,remoteMain:'newer'}),/moved/);
});

test('release baseline rejects dirty inputs upfront but tolerates deterministic prebuild reports in final check',()=>{
 const derivedDirty=[
  ' M docs/v3/reports/validation.json',
  ' M src/data/gallery-entities.json',
  ' M public/gallery-import-manifest.json',
  ' M gallery-publication-manifest.json',
 ].join('\n');
 assert.equal(unexpectedDirtyFiles(derivedDirty,{final:false}).length,4);
 assert.deepEqual(unexpectedDirtyFiles(derivedDirty,{final:true}),[]);
 assert.deepEqual(
  unexpectedDirtyFiles(' M docs/v3/reports/validation.json\n M src/pages/index.astro\n?? temp.txt',{final:true}),
  ['M src/pages/index.astro','?? temp.txt'],
 );
 assert.deepEqual(
  unexpectedDirtyFiles('?? docs/v3/reports/validation.json',{final:true}),
  ['?? docs/v3/reports/validation.json'],
 );
});
