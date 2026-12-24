import test from 'node:test';
import assert from 'node:assert/strict';
import {assertReleaseHead, unexpectedDirtyFiles} from '../scripts/release-baseline.mjs';

test('release head enforces main branch and matching build commit without aborting CI/final on newer pushes',()=>{
 const valid={head:'new',remoteMain:'new',branch:'main',buildHead:'new'};
 assert.doesNotThrow(()=>assertReleaseHead(valid));
 assert.throws(()=>assertReleaseHead({...valid,branch:'feature'}),/must use main/);
 assert.throws(()=>assertReleaseHead({...valid,head:'old'}),/stale/);
 assert.throws(()=>assertReleaseHead({...valid,buildHead:'old'}),/Build source differs/);
 assert.throws(()=>assertReleaseHead({...valid,remoteMain:'newer'}),/moved/);
 // Cloudflare Pages queued builds / retries and post-build finalization must not
 // abort just because another commit landed on main mid-build.
 assert.doesNotThrow(()=>assertReleaseHead({...valid,remoteMain:'newer',allowBehindRemote:true}));
 assert.throws(()=>assertReleaseHead({...valid,branch:'feature',allowBehindRemote:true}),/must use main/);
 assert.throws(()=>assertReleaseHead({...valid,buildHead:'old',allowBehindRemote:true}),/Build source differs/);
});

test('release baseline checks dirty files only before local builds, never in CI or post-build',()=>{
 const dirty=[
  ' M docs/v3/reports/validation.json',
  ' M src/pages/index.astro',
  '?? temp.txt',
 ].join('\n');
 assert.deepEqual(unexpectedDirtyFiles(dirty,{final:false,ci:false}),[
  'M docs/v3/reports/validation.json',
  'M src/pages/index.astro',
  '?? temp.txt',
 ]);
 assert.deepEqual(unexpectedDirtyFiles(dirty,{final:true,ci:false}),[]);
 assert.deepEqual(unexpectedDirtyFiles(dirty,{final:false,ci:true}),[]);
 assert.deepEqual(unexpectedDirtyFiles(dirty,{final:true,ci:true}),[]);
});
