import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {api,state,renderAccountIdentity} from './accountStore.js';

const root=document.querySelector('[data-account-page]');
if(root){
  const guest=root.querySelector('[data-account-overview-guest]');
  const progress=root.querySelector('[data-account-overview-progress]');
  const identity=root.querySelector('[data-account-identity]');
  const status=root.querySelector('[data-account-overview-summary-status]');
  let owner=null,requestId=0,lastFetchedAt=0;
  async function loadSummary(next){
    const current=++requestId;
    status.textContent='';
    if(!next)return;
    for(const field of progress.querySelectorAll('[data-account-summary]'))if(field.textContent==='—'||!lastFetchedAt)field.textContent='—';
    try{
      const data=await api('/api/account/contributions/summary');
      if(current!==requestId)return;
      lastFetchedAt=Date.now();
      for(const field of progress.querySelectorAll('[data-account-summary]'))field.textContent=String(data.summary?.[field.dataset.accountSummary]??0);
    }catch{
      if(current===requestId)status.textContent=root.dataset.summaryError||'';
    }
  }
  async function update(force=false){
    const viewer=state.viewer,next=viewer?.userId||null;
    guest.hidden=Boolean(next);
    guest.querySelector('[data-guest-eyebrow]').textContent=state.auth==='guest'?guest.dataset.guestEyebrow:'ACCOUNT / STATUS';
    const title=guest.querySelector('[data-guest-title]');
    if(state.auth==='checking')setLoadingStatus(title,guest.dataset.checkingTitle);else title.textContent=state.auth==='unavailable'?guest.dataset.unavailableTitle:guest.dataset.guestTitle;
    guest.querySelector('[data-guest-note]').textContent=state.auth==='checking'?'':state.auth==='unavailable'?guest.dataset.unavailableNote:guest.dataset.guestNote;
    guest.querySelector('[data-account-login]').hidden=state.auth==='checking'||state.auth==='unavailable';
    progress.hidden=!next;
    if(next)renderAccountIdentity(identity);else identity.textContent=identity.dataset.guestTitle||'';
    if(owner===next&&!force)return;
    owner=next;
    if(!next){lastFetchedAt=0;return;}
    await loadSummary(next);
  }
  window.addEventListener('kamitsubaki-account-state',()=>void update(false));
  window.addEventListener('kamitsubaki-account-panel-change',event=>{
    if(event.detail?.panel==='overview'&&owner&&Date.now()-lastFetchedAt>5000)void loadSummary(owner);
  });
  window.addEventListener('pageshow',event=>{
    if(event.persisted&&owner)void loadSummary(owner);
  });
  void update(false);
}
