import {siteComponentVersion} from '../generated/siteComponentVersion.mjs';
let runtime;
function ensureSiteComponentsCss(){
 const existing=document.querySelector('link[data-site-components]');
 if(existing){
  if(existing.dataset.loaded==='true'||existing.sheet)return Promise.resolve();
  return new Promise(resolve=>{
   existing.addEventListener('load',()=>{existing.dataset.loaded='true';resolve();},{once:true});
   existing.addEventListener('error',()=>resolve(),{once:true});
   window.setTimeout(resolve,1200);
  });
 }
 return new Promise(resolve=>{
  const css=document.createElement('link');
  css.rel='stylesheet';
  css.href='/_ui/site-components.css?v='+siteComponentVersion;
  css.dataset.siteComponents='';
  css.addEventListener('load',()=>{css.dataset.loaded='true';resolve();},{once:true});
  css.addEventListener('error',()=>resolve(),{once:true});
  document.head.append(css);
  window.setTimeout(resolve,1200);
 });
}
export function loadSiteComponents(){
 const cssReady=ensureSiteComponentsCss();
 const scriptReady=runtime ||= new Promise((resolve,reject)=>{
  if(window.WikiSiteComponents?.version===siteComponentVersion){resolve(window.WikiSiteComponents);return;}
  const script=document.createElement('script');script.type='module';script.src='/_ui/site-components.js?v='+siteComponentVersion;
  script.onload=()=>window.WikiSiteComponents?.version===siteComponentVersion?resolve(window.WikiSiteComponents):reject(Error('Site component runtime unavailable'));
  script.onerror=()=>{script.remove();reject(Error('Site component runtime failed to load'));};document.head.append(script);
 }).catch(error=>{runtime=null;throw error;});
 return Promise.all([cssReady,scriptReady]).then(([,mod])=>mod);
}
