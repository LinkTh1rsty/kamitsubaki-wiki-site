import {loadSiteComponents} from '../lib/siteComponentRuntime.mjs';
import {state,copy,locale,api,apiBase,loadAccount,refreshAuth,logout,securityUrl} from './accountStore.js';

let reset=0,snapshot,listeners=new Set();
const dirtyByHost=new WeakMap();
const securityByHost=new WeakMap();
function update(){snapshot={viewer:state.viewer,profile:state.account?.profile||null,badges:state.account?.badges||null,identities:state.account?.identities||[],reset};for(const listener of listeners)listener();}
window.addEventListener('kamitsubaki-account-state',update);update();
const subscribe=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
export function profileDirty(host){return dirtyByHost.get(host)||false;}
export function resetProfile(host){dirtyByHost.set(host,false);reset++;update();}
function port(host){
 const creatorLabel=locale==='en'?'Submissions & reviews':locale==='ja'?'投稿・審査':'投稿与审稿';
 const publicPageLabel=locale==='en'?'My public profile':locale==='ja'?'公開プロフィールを見る':'我的公开主页';
 const showcaseLabel=locale==='en'?'Customize showcase':locale==='ja'?'ショーケース編集':'装修主页与展示架';
 const canonical=state.account?.profile?.canonicalIdentifier||state.viewer?.canonicalIdentifier||state.viewer?.observerUid||'';
 const publicHref=canonical?`/${locale}/u/${encodeURIComponent(canonical)}/`:`/${locale}/u/`;
 const liveStudioHref=canonical?`/${locale}/u/${encodeURIComponent(canonical)}/?edit=1`:`/${locale}/account/#showcase`;
 return {locale,copy,getSnapshot:()=>snapshot,subscribe,setDirty:dirty=>{dirtyByHost.set(host,dirty);const status=document.querySelector('[data-profile-status]');if(dirty&&status)status.textContent=copy.unsaved;},logout,links:[{label:publicPageLabel,href:publicHref},{label:showcaseLabel,href:liveStudioHref},{label:copy.title,href:`/${locale}/account/#overview`},{label:creatorLabel,href:`/${locale}/account/#creator`},{label:copy.library,href:`/${locale}/account/#library`},{label:copy.profile,href:`/${locale}/account/#profile`},{label:document.querySelector('[data-account-config]')?.dataset.securityLabel||copy.linked,href:`/${locale}/account/#security`},{label:copy.data,href:`/${locale}/account/#data`}],save:async value=>{
 const owner=state.viewer?.userId;
 if(!owner||!state.account)throw Error('account_changed');
 if(value.avatar==='upload'){if(!host.dataset.avatarData||host.dataset.avatarOwner!==owner)throw Error(copy.imageError);value={...value,avatarData:host.dataset.avatarData};}
 try{const account=await api('/api/account/profile',{method:'PATCH',body:value,owner});if(state.viewer?.userId!==owner)throw Error('account_changed');state.account={...account,currentProvider:state.account?.currentProvider};resetProfile(host);const status=document.querySelector('[data-profile-status]');if(status)status.textContent=copy.saved;await refreshAuth(true);return {user:snapshot.profile};}
 catch(error){if(error.message==='account_changed'||error.status===401){await refreshAuth(true);throw Error(copy.accountChanged);}if(error.message==='profile_conflict'){await loadAccount();const reload=document.querySelector('[data-account-reload]');if(reload)reload.hidden=false;throw Error(copy.profileConflict);}throw error;}
 }};}
export async function mountProfile(host){const runtime=await loadSiteComponents();if(!host.isConnected)return;host.dataset.siteAccountComponent='';const mounted=await runtime.mountAccountProfile(host,port(host));window.addEventListener('pagehide',mounted.destroy,{once:true});return mounted;}
export async function mountSecurity(host){
 if(!host||!host.isConnected)return;
 const existing=securityByHost.get(host);
 if(existing)return existing;
 const runtime=await loadSiteComponents();
 if(!host.isConnected||securityByHost.has(host))return securityByHost.get(host);
 host.dataset.siteAccountComponent='';
 const mounted=await runtime.mountAccountSecurity(host,{
  apiBase,
  locale,
  securityUrl,
  onSignOut:async()=>{await logout();},
  onSessionInvalidated:async()=>{await refreshAuth(true);},
 });
 securityByHost.set(host,mounted);
 window.addEventListener('pagehide',()=>{mounted.destroy();securityByHost.delete(host);},{once:true});
 return mounted;
}
export function resetSecurity(host){
 const mounted=securityByHost.get(host);
 if(mounted){mounted.destroy();securityByHost.delete(host);}
}
export async function promptSecuritySudo(host){
 const mounted=await mountSecurity(host);
 if(!mounted||typeof mounted.requestSudo!=='function')return false;
 return mounted.requestSudo();
}
const menus=new WeakMap();
export async function openAccountComponentMenu(trigger){
 if(trigger.closest('.home-chrome__links')){
  window.location.assign(`/${locale}/account/`);
  return;
 }
 const existing=menus.get(trigger);if(existing){existing.open();return;}
 const owner=state.viewer?.userId,runtime=await loadSiteComponents();if(!owner||state.viewer?.userId!==owner||!trigger.isConnected)return;
 const avatarOnly=Boolean(trigger.closest('.home-chrome__actions'));
 const host=document.createElement('span');host.dataset.siteAccountComponent='';host.className='account-menu-host';trigger.replaceWith(host);
 const mounted=await runtime.mountAccountMenu(host,port(host),{className:trigger.className,label:copy.title,avatarOnly});menus.set(trigger,mounted);
 const changed=()=>{if(state.viewer?.userId!==owner){mounted.destroy();host.replaceWith(trigger);menus.delete(trigger);window.removeEventListener('kamitsubaki-account-state',changed);}};
 window.addEventListener('kamitsubaki-account-state',changed);window.addEventListener('pagehide',()=>{mounted.destroy();window.removeEventListener('kamitsubaki-account-state',changed);},{once:true});
}
