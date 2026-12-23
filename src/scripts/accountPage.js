import {mountProfile,mountSecurity,profileDirty as isProfileDirty,resetProfile,resetSecurity} from './accountComponentBridge.js';
import {upgradeSavedEntryLink} from '../lib/savedEntryLink.mjs';
import {serviceAvailabilityCopy} from '../lib/serviceAvailabilityCopy.mjs';
import {confirmAccount} from './accountConfirm.js';
import {state,copy as c,locale,api,refreshAuth,loadAccount,guestLibrary,mergeGuest,download} from './accountStore.js';
import {readLibrary,libraryStorageKey} from '../lib/personalLibrary.mjs';
import {initializeLibrary} from './personalLibrary.js';
export function initializeAccountPage(){
const root=document.querySelector('[data-account-page]');
const $=selector=>root?.querySelector(selector);
const element=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
let rendered=null,loadedOwner=null,loading=false,profileOwner=null;
const profileHost=$('[data-profile-component]');
const securityHost=$('[data-security-component]');
let profileMounted=false,securityMounted=false,activePanel='overview';
const ensureProfile=()=>profileMounted?Promise.resolve():mountProfile(profileHost).then(()=>{profileMounted=true;});
const ensureSecurity=()=>{
  if(!securityHost||!state.viewer||!state.account)return Promise.resolve();
  if(securityMounted)return Promise.resolve();
  securityMounted=true;
  return mountSecurity(securityHost).catch(error=>{
    securityMounted=false;
    console.error('Security component load failed',error);
    const status=$('[data-security-status]');
    if(status)status.textContent=c.loadFailed;
    $('[data-account-reload]').hidden=false;
  });
};
void ensureProfile().catch(error=>{console.error('Profile component load failed',error);$('[data-profile-status]').textContent=c.loadFailed;$('[data-account-reload]').hidden=false;});
const date=value=>{if(!value)return '';const iso=value.includes('T')?value:value.replace(' ','T')+'Z';const d=new Date(iso);return Number.isNaN(d.getTime())?'':d.toLocaleString(locale);};
const message=(target,error)=>{const code=error?.message;$(target).textContent=code==='account_changed'?c.accountChanged:code==='login_with_other_provider'?c.loginWithOther:code==='identity_changed'?c.identityChanged:error?.status===401?c.sessionExpired:c.error;};
async function action(button,target,fn){button.disabled=true;try{await fn();}catch(e){message(target,e);}finally{button.disabled=false;}}
function render() {
  if(!root)return;
  const recent=$('[data-account-recent]');
  if(recent){recent.replaceChildren();try{const items=readLibrary(localStorage).items.slice(-4).reverse();for(const item of items){const link=element('a',item.title);link.href=item.path;recent.append(link);void upgradeSavedEntryLink(link);}}catch{}if(!recent.children.length)recent.append(element('p',recent.dataset.emptyLabel));}
  if(profileOwner!==(state.viewer?.userId||null)){profileOwner=state.viewer?.userId||null;resetProfile(profileHost);resetSecurity(securityHost);securityMounted=false;rendered=null;}
  root.querySelectorAll('[data-account-member]:not([data-account-panel])').forEach(el=>{el.hidden=!state.viewer || !state.account || (el.hasAttribute('data-account-cloudmail') && !(state.account?.cloudmailAccounts?.length));});
  if(!state.viewer){resetProfile(profileHost);resetSecurity(securityHost);securityMounted=false;loadedOwner=null;rendered=null;return;}
  if(activePanel==='security' && state.account)void ensureSecurity();
  if(loadedOwner!==state.viewer.userId && !loading && state.accountLoad!=='loading' && state.accountLoad!=='error'){
    loading=true;const owner=state.viewer.userId;
    loadAccount().then(()=>{if(state.viewer?.userId===owner){loadedOwner=owner;}}).catch(()=>{$('[data-account-action-status]').textContent=c.loadFailed;$('[data-account-reload]').hidden=false;}).finally(()=>{loading=false;if(state.viewer?.userId && state.viewer.userId!==owner)render();});
  }
  if(state.account && rendered!==state.account){
    $('[data-guest-preview-result]').hidden=true;$('[data-guest-items]').replaceChildren();
    rendered=state.account;$('[data-account-reload]').hidden=true;const profile=state.account.profile;
    const deletion=state.account.requests.find(r=>r.kind==='delete');
    $('[data-deletion-status]').textContent=deletion?c[deletion.status]||c.pending:'';
    $('[data-deletion-cancel]').hidden=deletion?.status!=='pending';
    $('[data-deletion-form]').hidden=['pending','processing'].includes(deletion?.status);
    const creditToggle=$('[data-credit-visible]');
    if(creditToggle&&profile){
      creditToggle.checked=Number(profile.public_credits_visible??1)!==0;
    }
    const cmSection=$('[data-account-cloudmail]');
    const cmList=$('[data-account-cloudmail-list]');
    const cmPortal=$('[data-account-cloudmail-portal]');
    const cmStatus=$('[data-account-cloudmail-status]');
    const cmAccounts=Array.isArray(state.account.cloudmailAccounts)?state.account.cloudmailAccounts:[];
    if(cmSection && cmList){
      cmList.replaceChildren();
      if(cmStatus)cmStatus.textContent='';
      const copyLabel=cmList.dataset.copyLabel||'Copy';
      const copiedLabel=cmList.dataset.copiedLabel||'Copied';
      const noteFallback=cmList.dataset.noteFallback||'';
      for(const mailbox of cmAccounts){
        const li=element('li');
        const meta=element('div');
        meta.className='account-cloudmail-meta';
        const addr=element('code',mailbox.email);
        const desc=element('span',mailbox.note||noteFallback);
        meta.append(addr,desc);
        const btn=element('button',copyLabel);
        btn.type='button';
        btn.className='account-button';
        btn.addEventListener('click',async()=>{
          try{await navigator.clipboard.writeText(mailbox.email);if(cmStatus)cmStatus.textContent=`${copiedLabel}: ${mailbox.email}`;}
          catch{if(cmStatus)cmStatus.textContent=mailbox.email;}
        });
        li.append(meta,btn);
        cmList.append(li);
      }
      if(cmPortal){
        const portalHref=typeof state.account.cloudmailPortalUrl==='string'?state.account.cloudmailPortalUrl:'';
        cmPortal.hidden=!portalHref;
        if(portalHref)cmPortal.href=portalHref;
      }
    }
  }
}
if(root){
  const creditToggle=$('[data-credit-visible]');
  creditToggle?.addEventListener('change',async()=>{
    const owner=state.viewer?.userId,profile=state.account?.profile;
    const statusEl=$('[data-credit-privacy-status]');
    if(!owner||!profile){creditToggle.checked=!creditToggle.checked;return;}
    creditToggle.disabled=true;
    if(statusEl)statusEl.textContent='';
    try{
      const updated=await api('/api/account/profile',{
        method:'PATCH',
        owner,
        body:{
          displayName:profile.display_name||'Observer',
          locale:profile.primary_locale||locale||'zh',
          avatar:'keep',
          version:Number(profile.profile_version||0),
          publicCreditsVisible:creditToggle.checked,
        },
      });
      if(state.viewer?.userId===owner){
        state.account={...updated,currentProvider:state.account?.currentProvider};
        resetProfile(profileHost);
        if(statusEl)statusEl.textContent=c.saved;
      }
    }catch(error){
      creditToggle.checked=Number(state.account?.profile?.public_credits_visible??1)!==0;
      message('[data-credit-privacy-status]',error);
      if(error?.message==='profile_conflict')await loadAccount();
    }finally{
      creditToggle.disabled=false;
    }
  });
  const authResult=new URL(location.href).searchParams.get('aiAuth');
  if(authResult)$('[data-account-action-status]').textContent=authResult==='success'?c.loginSuccess:new URL(location.href).searchParams.get('aiAuthCode')==='database_daily_limit'?serviceAvailabilityCopy(locale).databaseLimit:c.loginError;
  let inviteHandled=false;
  const maybeAcceptTeamInvite=async()=>{
    if(inviteHandled)return;
    const currentUrl=new URL(location.href);
    const inviteToken=(currentUrl.searchParams.get('invite')||'').trim();
    if(inviteToken.length<16)return;
    const statusTarget=$('[data-account-action-status]');
    if(!state.viewer){
      if(statusTarget)statusTarget.textContent=locale==='en'?'Sign in to activate your team invite link.':locale==='ja'?'チーム招待リンクを有効にするにはログインしてください。':'检测到团队权限邀请链接，请先登录您的观测站账号以激活。';
      return;
    }
    inviteHandled=true;
    const promptText=locale==='en'?'Activate this team role invite for your signed-in account?':locale==='ja'?'現在のアカウントにこのチーム権限招待を適用しますか？':'确定使用当前登录账号激活这条一次性管理团队权限邀请吗？';
    const accepted=await confirmAccount(promptText,c);
    if(!accepted){
      currentUrl.searchParams.delete('invite');
      history.replaceState(history.state,'',currentUrl.pathname+currentUrl.search+currentUrl.hash);
      return;
    }
    try{
      const res=await api('/api/account/invites/accept',{method:'POST',body:{token:inviteToken}});
      currentUrl.searchParams.delete('invite');
      history.replaceState(history.state,'',currentUrl.pathname+currentUrl.search+currentUrl.hash);
      await refreshAuth();
      const granted=[...(res.grantedRoles||[]),...(res.grantedCustomRoles||[])].join(', ');
      if(statusTarget)statusTarget.textContent=locale==='en'?`Team invite activated${granted?`: ${granted}`:''}.`:locale==='ja'?`チーム招待を有効化しました${granted?`（${granted}）`:''}。`:`团队权限邀请已激活${granted?`（已授予：${granted}）`:''}，刷新或前往管理台即可生效。`;
    }catch(error){
      if(statusTarget)statusTarget.textContent=error?.message||c.error;
    }
  };
  initializeLibrary($('[data-account-library]'),JSON.parse($('[data-account-library]').dataset.copy));
  window.addEventListener('kamitsubaki-account-panel-change',event=>{
    activePanel=event.detail?.panel||'overview';
    if(activePanel==='security')void ensureSecurity();
  });
  window.addEventListener('kamitsubaki-account-state',()=>{render();void maybeAcceptTeamInvite();});window.addEventListener('kamitsubaki-library-change',render);window.addEventListener('storage',event=>{if(event.key===libraryStorageKey())render();});render();void maybeAcceptTeamInvite();
  window.addEventListener('beforeunload',event=>{if(isProfileDirty(profileHost)){event.preventDefault();event.returnValue='';}});
  $('[data-account-reload]').addEventListener('click',event=>void action(event.currentTarget,'[data-account-action-status]',async()=>{if(isProfileDirty(profileHost) && !await confirmAccount(c.confirmDiscard,c))return;resetProfile(profileHost);await ensureProfile();await loadAccount();loadedOwner=state.viewer?.userId;$('[data-account-action-status]').textContent='';$('[data-profile-status]').textContent='';}));
  $('[data-guest-preview]').addEventListener('click',event=>void action(event.currentTarget,'[data-account-action-status]',async()=>{
    const guest=guestLibrary();$('[data-guest-count]').textContent=guest.items.length?`${guest.items.length} ${c.items} · ${guest.lists.length} ${c.lists}`:c.noGuest;
    const list=$('[data-guest-items]');list.replaceChildren();for(const item of guest.items){const li=element('li'),a=element('a',item.title);a.href=item.path;li.append(a);list.append(li);}
    for(const collection of guest.lists)list.append(element('li',`${collection.name} (${collection.paths.length})`));
    $('[data-guest-preview-result]').hidden=false;$('[data-guest-merge]').disabled=!guest.items.length&&!guest.lists.length;
  }));
  $('[data-guest-cancel]').addEventListener('click',()=>{$('[data-guest-preview-result]').hidden=true;});
  $('[data-guest-merge]').addEventListener('click',event=>void action(event.currentTarget,'[data-account-action-status]',async()=>{mergeGuest();$('[data-guest-preview-result]').hidden=true;$('[data-account-action-status]').textContent=c.merged;}));
  for(const [selector,path,name] of [['[data-account-export]','/api/account/export','kamitsubaki-account.json'],['[data-ai-export]','/api/account/ai-export','kamitsubaki-ai.json']]){
    $(selector).addEventListener('click',event=>void action(event.currentTarget,'[data-data-status]',async()=>{const data=await api(path);download(name,data);$('[data-data-status]').textContent=c.saved;}));
  }
  $('[data-deletion-form]').addEventListener('submit',event=>{event.preventDefault();void action(event.currentTarget.querySelector('button'),'[data-data-status]',async()=>{await api('/api/account/deletion',{method:'POST',body:{confirm:event.currentTarget.elements.confirmation.value}});await loadAccount();});});
  $('[data-deletion-cancel]').addEventListener('click',event=>void action(event.currentTarget,'[data-data-status]',async()=>{await api('/api/account/deletion/cancel',{method:'POST',body:{}});await loadAccount();}));
}

}
