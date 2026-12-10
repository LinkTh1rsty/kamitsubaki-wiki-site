import {communityGroupCard} from '../lib/communityGroupCard.js';
import {confirmDialog} from '../lib/confirmDialog.mjs';
import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {reviewEditorPath} from '../lib/reviewEditor.mjs';
import {communityGroupsCopy} from '../lib/communityGroupsCopy.mjs';
import {communityGroupsApi} from '../lib/communityGroups/client.mjs';
import {state,refreshAuth} from './accountStore.js';
const root=document.querySelector('[data-own-review]');
if(root){
 const c=JSON.parse(root.dataset.copy),view=root.querySelector('[data-review-content]'),status=root.querySelector('[data-review-status]'),reload=root.querySelector('[data-review-reload]');
 const groupsView=new URLSearchParams(location.search).get('kind')==='groups';
 for(const button of root.querySelectorAll('[data-review-view]')){
  const active=button.dataset.reviewView===(groupsView?'groups':'content');
  button.setAttribute('aria-pressed',String(active));
  button.dataset.tone=active?'primary':'secondary';
  button.classList.toggle('dui-btn-primary',active);
  button.classList.toggle('dui-btn-ghost',!active);
  button.addEventListener('keydown',event=>{
   if(event.key===' '){event.preventDefault();if(!event.repeat)button.click();}
  });
 }
 const g=communityGroupsCopy(root.dataset.locale);
 const statusLabel=q=>groupsView?(q.status==='submitted'?g.moderation:['changes','approved','rejected'].includes(q.status)?g[q.status]:c.states[q.status]||q.status):c.states[q.status]||q.status;
 let owner=null,initialized=false,busy=false,generation=0,dirty=false;
 const drafts=new Map(),operations=new Map();
 const updateDirty=()=>{dirty=[...drafts.values()].some(value=>value.trim());};
 window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
 const el=(tag,text,parent=view)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(tag==='button'){n.className='workspace-button dui-btn dui-btn-ghost';n.dataset.uiKit='';}if(tag==='input'||tag==='textarea'){n.className='workspace-control '+(tag==='textarea'?'dui-textarea':'dui-input');n.dataset.uiKit='';}parent.append(n);return n;};
 const action=(text,fn,parent=view)=>{const b=el('button',text,parent);b.type='button';b.addEventListener('click',fn);return b;};
 async function call(path,body){
  const epoch=generation,actor=owner;
  if(!actor)throw Error(c.login);
  const url=groupsView?communityGroupsApi(root.dataset.groupsApiBase)+'/reviews':root.dataset.api.replace(/\/$/,'')+'/api/reviews';
  const headers=groupsView?{'x-community-group-account':actor}:{};
  if(body)headers['Content-Type']='application/json';
  const response=await fetch(url+path,{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(20000),headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  if(epoch!==generation||state.viewer?.userId!==actor)throw Error(c.change);
  if(!(response.headers.get('content-type')||'').includes('application/json'))throw Error(c.failure);
  const result=await response.json();
  if(epoch!==generation||state.viewer?.userId!==actor)throw Error(c.change);
  if(!response.ok)throw Error((groupsView&&({account_changed:c.change,version_conflict:g.conflict,duplicate_group:g.duplicate,note_required:g.requireNote,rate_limited:g.reviewRateLimited})[result.error?.code])||result.error?.message||c.failure);
  return result.data;
 }
 async function perform(task){
  if(busy)return;
  const epoch=generation;busy=true;reload.disabled=true;setLoadingStatus(status,c.loading);
  try{const message=await task();if(epoch===generation)status.textContent=message||'';}
  catch(e){if(epoch===generation)status.textContent=e.message||c.failure;}
  finally{if(epoch===generation){busy=false;reload.disabled=false;}}
 }
 async function load(){
  const epoch=generation;
  await perform(async()=>{
   await refreshAuth();if(epoch!==generation)return;
   owner=state.viewer?.userId||null;initialized=true;
   if(!owner){view.replaceChildren();const card=el('div');card.className='review-guest-card';el('p',c.login,card);const label=root.dataset.locale==='en'?'Sign in / Register':root.dataset.locale==='ja'?'ログイン / 登録':root.dataset.locale?.startsWith('zh-')?'前往登入 / 註冊':'前往登录 / 注册';const a=el('a',label,card);a.className='review-login-action';a.href=`/${root.dataset.locale}/account/?returnTo=${encodeURIComponent(location.href)}`;return '';}
   const params=new URL(location.href).searchParams,id=params.get('id');
   if(id)await open(id);
   else if(params.has('resource')&&!groupsView){
    const resolved=await call('/resolve/'+encodeURIComponent(params.get('kind'))+'/'+encodeURIComponent(params.get('resource')));
    history.replaceState(history.state,'','?id='+encodeURIComponent(resolved.id));await open(resolved.id);
   }else{
    const records=await call(''),seen=new Set();view.replaceChildren();
    const list=el('div');
    const append=rows=>{for(const q of rows){if(seen.has(q.id))continue;seen.add(q.id);const card=el('article',undefined,list);el('h2',q.title,card);el('p',c.status+'：'+statusLabel(q),card);const a=el('a',c.open,card);a.href=`?${groupsView?'kind=groups&':''}id=${encodeURIComponent(q.id)}`;}};
    if(!records.items.length)el('p',c.empty,list);append(records.items);
    if(records.nextOffset!==null){let offset=records.nextOffset;const more=action(c.more||c.retry,()=>void perform(async()=>{const next=await call('?offset='+offset);append(next.items);offset=next.nextOffset;more.disabled=offset===null;}));}
   }
  });
 }
 async function open(id){
  // Keep the existing form intact until readback succeeds.
  const data=await call('/'+encodeURIComponent(id)),q=data.request;
  if(!groupsView)void call('/'+encodeURIComponent(id)+'/seen',{}).catch(()=>{});
  view.replaceChildren();el('h2',q.title);el('p',c.status+'：'+statusLabel(q));el('p',c.note);
  const editorPath=reviewEditorPath(root.dataset.locale,q.kind,data.editor);
  if(editorPath&&(q.kind!=='articles'||['rejected','withdrawn'].includes(q.status))){const needsChanges=['rejected','withdrawn','changes','closed','conflict'].includes(q.status);const a=el('a',needsChanges?c.draft:c.source);a.href=editorPath;}
  if(groupsView){
   const labels={create:g.reviewKindCreate,update:g.reviewKindUpdate,archive:g.reviewKindArchive};
   if(labels[q.submissionKind]){
    const badge=el('strong',labels[q.submissionKind]);
    badge.className='nearby-group-chip';
    badge.dataset.reviewSubmissionKind=q.submissionKind;
   }
   if(data.currentGroup){
    el('h3',g.reviewCurrent);
    view.append(communityGroupCard(data.currentGroup,{locale:root.dataset.locale}));
   }
   const preview=data.revisions[0]?.snapshot?.content;
   if(preview&&q.submissionKind!=='archive'){
    el('h3',g.reviewSubmitted);
    view.append(communityGroupCard(preview,{locale:root.dataset.locale}));
   }
  }
  if(groupsView&&data.moderation){
   const panel=el('article');el('h3',g.sectionProof,panel);
   el('strong',g.reviewContact,panel);el('p',data.moderation.reviewContact,panel);
   el('strong',g.ownershipProof,panel);el('p',data.moderation.ownershipProof,panel);
   if(q.status==='submitted'){
    const label=el('label',g.reviewNote,panel),input=el('textarea',undefined,label);
    const key=id+':decision';input.maxLength=5000;input.value=drafts.get(key)||'';
    input.addEventListener('input',()=>{drafts.set(key,input.value);updateDirty();});
    for(const decision of ['changes','approved','rejected'])action(g[decision],()=>void perform(async()=>{
     if(decision!=='approved'&&!input.value.trim())return g.requireNote;
     const epoch=generation;
     const accepted=await confirmDialog(
      q.submissionKind==='archive'&&decision==='approved'?g.reviewArchiveConfirm:g.reviewDecisionConfirm,
      {title:g[decision],accept:g[decision],cancel:g.reviewCancel},
     );
     if(!accepted||epoch!==generation)return '';
     await call('/'+encodeURIComponent(id)+'/decision',{version:data.moderation.version,status:decision,note:input.value});
     drafts.delete(key);updateDirty();await open(id);return g[decision];
    }),panel);
   }
  }
  el('h3',c.discussion);
  for(const event of data.events){if(event.data.note)el('p',event.data.note);}
  const replyForm=(threadId,card,labelText)=>{
   const key=id+':'+(threadId||'new-discussion'),form=el('form',undefined,card),label=el('label',labelText,form),input=el('textarea',undefined,label);
   input.required=true;input.maxLength=10000;input.rows=3;input.value=drafts.get(key)||'';
   input.addEventListener('input',()=>{drafts.set(key,input.value);updateDirty();});
   const submit=el('button',c.send,form);submit.type='submit';
   form.addEventListener('submit',e=>{
    e.preventDefault();if(busy||!input.value.trim())return;
    const body=input.value,previous=operations.get(key);
    const operation=previous?.body===body?previous:{body,id:crypto.randomUUID()};operations.set(key,operation);
    void perform(async()=>{
     submit.disabled=true;
     try{
      await call('/'+encodeURIComponent(id)+'/messages',{...(threadId?{threadId}:{}),body,operationId:operation.id});
      if(drafts.get(key)===body){drafts.delete(key);input.value='';}
      operations.delete(key);updateDirty();
      try{await open(id);return c.saved;}catch(error){return `${c.saved} · ${error.message||c.failure}`;}
     }finally{if(submit.isConnected)submit.disabled=false;}
    });
   });
  };
  for(const thread of data.threads){
   const card=el('article');for(const message of thread.messages){el('strong',message.actor_name||message.actor_id,card);el('p',message.body,card);}
   replyForm(thread.id,card,c.reply);
  }
  replyForm(null,el('article'),c.newDiscussion);
  el('h3',c.versions);
  for(const revision of data.revisions){const details=el('details');el('summary',`${revision.round} · ${revision.snapshot.title} · ${revision.snapshot.sourceCreatedAt||c.unrecorded}`,details);const body=revision.snapshot.content;el('pre',body.body||body.content||JSON.stringify(body,null,2),details);}
 }
 reload.addEventListener('click',()=>{if(!dirty||window.confirm(c.discard)){drafts.clear();operations.clear();dirty=false;void load();}});
 window.addEventListener('kamitsubaki-account-state',()=>{
  const next=state.viewer?.userId||null;
  if(initialized&&next!==owner){generation++;owner=next;dirty=false;busy=false;reload.disabled=false;drafts.clear();operations.clear();view.replaceChildren();status.textContent=c.change;}
 });
 void load();
}
