import { checkNodeVersion } from './check-node-version.mjs';
import { spawnPnpm } from './pnpm-command.mjs';

checkNodeVersion();

// Explicit release configuration: do not inherit a local fixture's service URLs.
const api='https://api.kamitsubaki.wiki';
const env={...process.env,PUBLIC_SITE_URL:'https://kamitsubaki.wiki',PUBLIC_EDITOR_ENABLED:'true',PUBLIC_EDITOR_LOCAL:'false',
 PUBLIC_EDITOR_API_BASE:api,PUBLIC_ARTICLE_API_URL:api,PUBLIC_GALLERY_API_URL:api,PUBLIC_COMMUNITY_API_URL:api,
 PUBLIC_AI_OBSERVER_API_BASE:api,PUBLIC_SUPPORT_API_BASE:api,PUBLIC_COLLABORATORS_API_BASE:api,
 PUBLIC_EVENTS_API_BASE:'https://kamitsubaki-events-api.apikatsuwiki.workers.dev'};

// Keep Cloudflare Pages logs well within the 1,000-line truncation limit by
// collapsing per-route Astro SSG progress lines while keeping all warnings,
// errors, timings, and post-build gate summaries verbatim.
const ansiPattern=/\u001b\[[0-9;]*[a-zA-Z]/g;
const routeLinePattern=/^\s*\d{2}:\d{2}:\d{2}\s+[├└]─\s+\//;

const status=await new Promise((resolveExit,rejectExit)=>{
 const child=spawnPnpm(['build'],{env,stdio:['inherit','pipe','inherit']});
 let buffer='';
 let routeCount=0;
 const emitLine=(line)=>{
  const plain=line.replace(ansiPattern,'');
  if(routeLinePattern.test(plain)){
   routeCount+=1;
   if(routeCount===1||routeCount%2000===0){
    process.stdout.write(`[build-online] Generated ${routeCount} static routes...\n`);
   }
   return;
  }
  if(routeCount>0&&/Completed in/i.test(plain)){
   process.stdout.write(`[build-online] Static route generation finished (${routeCount} routes).\n`);
   routeCount=0;
  }
  process.stdout.write(`${line}\n`);
 };
 child.stdout.setEncoding('utf8');
 child.stdout.on('data',(chunk)=>{
  buffer+=chunk;
  const lines=buffer.split(/\r?\n/);
  buffer=lines.pop()??'';
  for(const line of lines)emitLine(line);
 });
 child.stdout.on('end',()=>{
  if(buffer)emitLine(buffer);
 });
 child.on('error',rejectExit);
 child.on('close',(code)=>resolveExit(code??1));
});

if(status!==0)process.exit(status);
await import('./audit-online-build.mjs');
