import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {state,copy,loginUrl} from './accountStore.js';
function initializeAccountNavigation(){
const root=document.querySelector('[data-account-page]');
if(root&&!root.dataset.accountNavigationReady){
  root.dataset.accountNavigationReady="true";
  const links=[...root.querySelectorAll('.account-sections a[href^="#"]')];
  const panels=[...root.querySelectorAll('[data-account-panel]')];
  const gate=root.querySelector('[data-account-gate]');
  function update(){
    const workspace=root.querySelector('[data-account-workspace]');
    if(workspace)workspace.hidden=!state.viewer;
    if(!state.viewer){
      panels.forEach(panel=>{panel.hidden=true;});gate.hidden=false;
      if(state.auth==='checking')setLoadingStatus(gate.querySelector('h2'),copy.checking);else gate.querySelector('h2').textContent=copy.loginTitle;
      gate.querySelector('p').textContent=state.auth==='checking'?'':state.auth==='unavailable'?copy.unavailable:copy.loginNote;
      gate.querySelector('[data-account-login]').hidden=state.auth==='checking';return;
    }
    const requested=location.hash;
    const normalizedHash=['#identities','#devices'].includes(requested)?'#security':requested==='#benefits'?'#profile':requested;
    const id=links.some(link=>link.hash===normalizedHash)?normalizedHash.slice(1):'overview';
    let activeLink=null;
    links.forEach(link=>{if(link.hash==='#'+id){link.setAttribute('aria-current','location');activeLink=link;}else link.removeAttribute('aria-current');});
    if(activeLink && typeof activeLink.scrollIntoView==='function' && typeof window.matchMedia==='function' && window.matchMedia('(max-width: 860px)').matches){
      try{activeLink.scrollIntoView({behavior:'auto',block:'nearest',inline:'center'});}catch{}
    }
    panels.forEach(panel=>{panel.hidden=panel.dataset.accountPanel!==id || (panel.hasAttribute('data-account-member') && (!state.viewer || !state.account)) || (panel.hasAttribute('data-account-cloudmail') && !(state.account?.cloudmailAccounts?.length));});
    gate.hidden=['overview','library','appearance'].includes(id) || !!state.account;
    gate.querySelector('button').hidden=!!state.viewer;
    if(state.viewer&&state.accountLoad!=='error')setLoadingStatus(gate.querySelector('p'),copy.loading);else gate.querySelector('p').textContent=state.viewer?copy.loadFailed:copy.loginNote;
    if(!gate.hidden)gate.querySelector('h2').textContent=links.find(link=>link.hash==='#'+id)?.dataset.accountLabel || copy.loginTitle;
    root.querySelectorAll('[data-account-login-provider]').forEach(a=>{a.href=loginUrl(a.dataset.accountLoginProvider,a.dataset.accountLoginIntent==='link');});
    window.dispatchEvent(new CustomEvent('kamitsubaki-account-panel-change',{detail:{panel:id}}));
  }
  const creatorQueryKeys=['q','type','state','offset','record','recordType','batch','revision'];
  root.addEventListener('click',event=>{
    const link=event.target instanceof Element?event.target.closest('a[href]'):null;
    if(!(link instanceof HTMLAnchorElement))return;
    if(event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
    if(!link.hash)return;
    let url;
    try{url=new URL(link.href,location.href);}catch{return;}
    if(url.origin!==location.origin || url.pathname!==location.pathname)return;
    const normalizedHash=['#identities','#devices'].includes(url.hash)?'#security':url.hash==='#benefits'?'#profile':url.hash;
    if(!links.some(item=>item.hash===normalizedHash))return;
    event.preventDefault();
    const nextUrl=new URL(location.href);
    const rawHref=link.getAttribute('href')||'';
    if(rawHref.includes('?')){
      nextUrl.search=url.search;
    }else{
      creatorQueryKeys.forEach(key=>nextUrl.searchParams.delete(key));
    }
    nextUrl.hash=url.hash;
    const nextHref=nextUrl.pathname+nextUrl.search+nextUrl.hash;
    if(nextHref!==location.pathname+location.search+location.hash)history.pushState(history.state,'',nextHref);
    update();
  });
  window.addEventListener('popstate',()=>update());window.addEventListener('hashchange',()=>update());
  window.addEventListener('kamitsubaki-account-state',()=>queueMicrotask(()=>update()));
  update();
}

}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initializeAccountNavigation,{once:true});else initializeAccountNavigation();
