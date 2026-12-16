import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {state,copy,loginUrl,securityUrl} from './accountStore.js';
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
    if(['#security','#identities','#devices'].includes(location.hash)){location.assign(securityUrl());return;}
    const requested=location.hash;
    const normalizedHash=['#benefits','#data'].includes(requested)?'#profile':requested;
    const id=links.some(link=>link.hash===normalizedHash)?normalizedHash.slice(1):'overview';
    links.forEach(link=>{if(link.hash==='#'+id)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');});
    panels.forEach(panel=>{panel.hidden=panel.dataset.accountPanel!==id || (panel.hasAttribute('data-account-member') && (!state.viewer || !state.account)) || (panel.hasAttribute('data-account-cloudmail') && !(state.account?.cloudmailAccounts?.length));});
    gate.hidden=['overview','library','appearance'].includes(id) || !!state.account;
    gate.querySelector('button').hidden=!!state.viewer;
    if(state.viewer&&state.accountLoad!=='error')setLoadingStatus(gate.querySelector('p'),copy.loading);else gate.querySelector('p').textContent=state.viewer?copy.loadFailed:copy.loginNote;
    if(!gate.hidden)gate.querySelector('h2').textContent=links.find(link=>link.hash==='#'+id)?.dataset.accountLabel || copy.loginTitle;
    root.querySelectorAll('[data-account-login-provider]').forEach(a=>{a.href=loginUrl(a.dataset.accountLoginProvider,a.dataset.accountLoginIntent==='link');});
    window.dispatchEvent(new CustomEvent('kamitsubaki-account-panel-change',{detail:{panel:id}}));
  }
  root.querySelectorAll('a[href^="#"]').forEach(link=>link.addEventListener('click',event=>{
    if(event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
    event.preventDefault();if(location.hash!==link.hash)history.pushState(history.state,'',link.hash);update();
  }));
  window.addEventListener('popstate',()=>update());window.addEventListener('hashchange',()=>update());
  window.addEventListener('kamitsubaki-account-state',()=>queueMicrotask(()=>update()));
  update();
}

}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initializeAccountNavigation,{once:true});else initializeAccountNavigation();
