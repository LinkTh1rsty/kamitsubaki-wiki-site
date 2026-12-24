import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

// Deterministic reports/manifests that prebuild refreshes from committed content.
// Content-only PRs merged on GitHub (e.g. online editor submissions) do not edit
// these generated files, so prebuild updates them in place during CI builds.
export const FINAL_BUILD_DERIVED_FILES=new Set([
 'docs/v3/reports/validation.json',
 'src/data/gallery-entities.json',
 'public/gallery-import-manifest.json',
 'gallery-publication-manifest.json',
]);

export function unexpectedDirtyFiles(porcelain,{final=false}={}) {
 const entries=[];
 for(const rawLine of String(porcelain||'').split(/\r?\n/)){
  if(!rawLine.trim())continue;
  const status=rawLine.slice(0,2);
  let filePath=rawLine.slice(3).trim();
  if(filePath.includes(' -> '))filePath=filePath.split(' -> ').at(-1).trim();
  if(filePath.startsWith('"')&&filePath.endsWith('"'))filePath=filePath.slice(1,-1);
  const normalized=filePath.replaceAll('\\','/');
  if(final&&status!=='??'&&FINAL_BUILD_DERIVED_FILES.has(normalized))continue;
  entries.push(`${status.trim()||'M'} ${normalized}`);
 }
 return entries;
}

export function assertReleaseHead({head,remoteMain,branch,buildHead}) {
 if(branch!=='main')throw Error('Production release must use main. Merge feature branches first.');
 if(head!==remoteMain)throw Error('Production main moved or this checkout is stale. Reconcile before publishing.');
 if(buildHead && buildHead!==head)throw Error('Build source differs from the release commit. Rebuild before publishing.');
}
const git=(...args)=>execFileSync('git',['-c','core.fsmonitor=false',...args],{encoding:'utf8'}).trim();
export async function checkReleaseBaseline({final=false}={}) {
 const head=git('rev-parse','HEAD');
 const branch=process.env.CF_PAGES_BRANCH||git('branch','--show-current');
 const remoteMain=git('ls-remote','origin','refs/heads/main').split(/\s+/)[0];
 const buildHead=process.env.CF_PAGES_COMMIT_SHA||head;
 assertReleaseHead({head,remoteMain,branch,buildHead});
 const dirty=unexpectedDirtyFiles(git('status','--porcelain','--untracked-files=normal'),{final});
 if(dirty.length)throw Error(`Release checkout is dirty (${dirty.join(', ')}); commit all release inputs first.`);
 if(final){
  const started=JSON.parse(await readFile('.local/release-start.json','utf8'));
  if(started.commit!==head)throw Error('Source changed during build.');
  await mkdir('dist/.well-known',{recursive:true});
  await writeFile('dist/.well-known/wiki-release.json',JSON.stringify({version:'3.6.2',commit:head,branch:'main',builtAt:new Date().toISOString(),includes:['account-20261011','gallery-icons-20261011','observer-projects-20261013','novel-editor-20261013','support-dialog-20261014','observer-map-20261219','account-sitewide-polish-20261221','contribution-review-unification-20261222','media-r2-workbench-20261224']},null,2)+'\n');
 }else{
  await mkdir('.local',{recursive:true});
  await writeFile('.local/release-start.json',JSON.stringify({commit:head}));
 }
 console.log(`Production baseline verified: ${head}`);
 return head;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)await checkReleaseBaseline({final:process.argv.includes('--final')});
