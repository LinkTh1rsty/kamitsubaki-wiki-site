import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {api,locale,state,renderAccountIdentity} from './accountStore.js';

const root=document.querySelector('[data-account-page]');
if(root){
  const guest=root.querySelector('[data-account-overview-guest]');
  const progress=root.querySelector('[data-account-overview-progress]');
  const identity=root.querySelector('[data-account-identity]');
  const badgesHost=root.querySelector('[data-account-overview-badges]');
  const bioHost=root.querySelector('[data-account-overview-bio]');
  const status=root.querySelector('[data-account-overview-summary-status]');
  let owner=null,requestId=0,lastFetchedAt=0;
  function renderMeta(){
    const viewer=state.viewer,account=state.account,profile=account?.profile,badges=account?.badges||{};
    if(badgesHost){
      badgesHost.replaceChildren();
      if(!viewer){
        badgesHost.hidden=true;
      }else{
        const chips=[];
        const observerUid=profile?.observerUid||viewer.observerUid||'';
        const handle=profile?.handle||viewer.handle||'';
        const canonical=profile?.canonicalIdentifier||viewer.canonicalIdentifier||handle||observerUid;
        const pubBtn=root.querySelector('[data-account-overview-public]');
        const liveEditBtn=root.querySelector('[data-account-overview-live-edit]');
        if(pubBtn){
          if(canonical){
            pubBtn.href=`/${locale}/u/${encodeURIComponent(canonical)}/`;
            pubBtn.hidden=false;
          }else{
            pubBtn.hidden=true;
          }
        }
        if(liveEditBtn){
          liveEditBtn.href=canonical?`/${locale}/u/${encodeURIComponent(canonical)}/?edit=1`:'#showcase';
        }
        if(observerUid){
          const tag=document.createElement('span');
          tag.className='account-ov-chip is-mono';
          const idLabel=locale==='en'?'Observer ID':locale==='ja'?'観測者番号':'观测号';
          tag.textContent=handle?`@${handle} · ${idLabel} ${observerUid}`:`${idLabel} ${observerUid}`;
          chips.push(tag);
        }
        const email=viewer.email||profile?.email||'';
        if(email){
          const tag=document.createElement('span');
          tag.className='account-ov-chip is-mono';
          tag.textContent=email;
          chips.push(tag);
        }
        if(Array.isArray(badges.adminRoles)&&badges.adminRoles.length){
          const tag=document.createElement('span');
          tag.className='account-ov-chip is-admin';
          tag.textContent=badges.adminRoles.includes('superadmin')
            ?(locale==='en'?'Superadmin':locale==='ja'?'最高管理者':'超级管理员')
            :(locale==='en'?'Admin':locale==='ja'?'管理者':'管理员');
          chips.push(tag);
        }
        if(badges.isCollaborator){
          const tag=document.createElement('span');
          tag.className='account-ov-chip is-collab';
          tag.textContent=locale==='en'?'Collaborator':locale==='ja'?'特別協力者':'特别协作者';
          chips.push(tag);
        }
        if(badges.isSupporter){
          const tag=document.createElement('span');
          tag.className='account-ov-chip is-supporter';
          tag.textContent=locale==='en'?'Supporter':locale==='ja'?'サポーター':'发电支持者';
          chips.push(tag);
        }
        if(chips.length){
          badgesHost.append(...chips);
          badgesHost.hidden=false;
        }else{
          badgesHost.hidden=true;
        }
      }
    }
    if(bioHost){
      const bio=typeof profile?.bio==='string'?profile.bio.trim():'';
      bioHost.textContent=viewer&&bio?bio:(bioHost.dataset.defaultNote||'');
    }
  }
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
    renderMeta();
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
