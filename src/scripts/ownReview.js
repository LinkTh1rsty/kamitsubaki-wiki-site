import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {reviewEditorPath} from '../lib/reviewEditor.mjs';
import {state,refreshAuth} from './accountStore.js';
const root=document.querySelector('[data-own-review]');
if(root){
 const c=JSON.parse(root.dataset.copy),view=root.querySelector('[data-review-content]'),status=root.querySelector('[data-review-status]'),reload=root.querySelector('[data-review-reload]');
 let owner=null,initialized=false,busy=false,generation=0,dirty=false;
 const drafts=new Map(),operations=new Map();
 const updateDirty=()=>{dirty=[...drafts.values()].some(value=>value.trim());};
 window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
 const el=(tag,text,parent=view)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(tag==='button'){n.className='workspace-button dui-btn dui-btn-ghost';n.dataset.uiKit='';}if(tag==='input'||tag==='textarea'){n.className='workspace-control '+(tag==='textarea'?'dui-textarea':'dui-input');n.dataset.uiKit='';}parent.append(n);return n;};
 const action=(text,fn,parent=view)=>{const b=el('button',text,parent);b.type='button';b.addEventListener('click',fn);return b;};
 async function call(path,body){
  const epoch=generation,actor=owner;
  if(!actor)throw Error(c.login);
  const response=await fetch(root.dataset.api.replace(/\/$/,'')+'/api/reviews'+path,{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(20000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(epoch!==generation||state.viewer?.userId!==actor)throw Error(c.change);
  if(!(response.headers.get('content-type')||'').includes('application/json'))throw Error(c.failure);
  const result=await response.json();
  if(epoch!==generation||state.viewer?.userId!==actor)throw Error(c.change);
  if(!response.ok)throw Error(result.error?.message||c.failure);
  return result.data;
 }
 async function perform(task){
  if(busy)return;
  const epoch=generation;busy=true;reload.disabled=true;setLoadingStatus(status,c.loading);
  try{const message=await task();if(epoch===generation)status.textContent=message||'';}
  catch(e){if(epoch===generation)status.textContent=e.message||c.failure;}
  finally{if(epoch===generation){busy=false;reload.disabled=false;}}
 }
 const statusTone=value=>{const s=String(value||'').toLowerCase();if(['rejected','changes','closed','conflict','withdrawn'].includes(s))return 'warning';if(['approved','published','merged'].includes(s))return 'success';return 'info';};
 const formatTime=value=>{if(!value)return '';try{const d=new Date(value);return Number.isNaN(d.getTime())?String(value).slice(0,16):d.toLocaleString(root.dataset.locale||'zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});}catch{return String(value).slice(0,16);}};
 const buildSteps=(kind,value,rounds)=>{
  const s=String(value||'pending').toLowerCase(),pr=kind==='entries'||kind==='timeline';
  if(pr){
   const merged=s==='merged'||s==='approved'||s==='published',closed=s==='closed'||s==='rejected'||s==='changes';
   return [
    {label:'提交草稿',caption:rounds?`第 ${rounds} 轮`:'已提交',state:'done'},
    {label:'同步 GitHub PR',caption:'分支已就绪',state:'done'},
    {label:closed?'待按意见修订':'PR 评审与校验',caption:merged?'评审通过':closed?'修改后可重提':'审阅与讨论中',state:merged?'done':closed?'warning':'current'},
    {label:'合并并部署上线',caption:merged?'已合入主干':'合并后自动构建',state:merged?'done':'upcoming'},
   ];
  }
  const rejected=s==='rejected'||s==='changes'||s==='withdrawn',approved=s==='approved'||s==='published',pending=!rejected&&!approved;
  return [
   {label:'投稿已提交',caption:rounds?`第 ${rounds} 轮`:'已进入队列',state:'done'},
   {label:'编务审阅',caption:pending?'正在核查内容与来源':rejected?'已给出修改意见':'审阅通过',state:pending?'current':'done'},
   {label:rejected?'退回修改中':'审核决议',caption:rejected?'请按意见修订后重提':approved?'已批准公开':'通过或退回修改',state:rejected?'warning':approved?'done':'upcoming'},
   {label:'公开上线',caption:approved?'已在主站公开':'批准后立即上线',state:approved?'done':'upcoming'},
  ];
 };
 const renderStepper=(kind,value,rounds)=>{
  const box=el('section',undefined);box.className='own-review-stepper';box.setAttribute('aria-label','审核流程进度');
  const list=el('ol',undefined,box);
  const steps=buildSteps(kind,value,rounds);
  steps.forEach((step,idx)=>{
   const li=el('li',undefined,list);li.className='own-review-step';li.dataset.state=step.state;
   const track=el('div',undefined,li);track.className='own-review-step-track';
   const dot=el('span',step.state==='done'?'✓':step.state==='warning'?'!':String(idx+1),track);dot.className='own-review-step-dot';
   if(idx<steps.length-1){const line=el('span','',track);line.className='own-review-step-line';}
   el('strong',step.label,li);el('small',step.caption,li);
  });
 };
 async function load(){
  const epoch=generation;
  await perform(async()=>{
   await refreshAuth();if(epoch!==generation)return;
   owner=state.viewer?.userId||null;initialized=true;
   if(!owner){view.replaceChildren();const a=el('a',c.login);a.href=`/${root.dataset.locale}/account/?returnTo=${encodeURIComponent(location.href)}`;return c.login;}
   const params=new URL(location.href).searchParams,id=params.get('id');
   if(id)await open(id);
   else if(params.has('resource')){
    const resolved=await call('/resolve/'+encodeURIComponent(params.get('kind'))+'/'+encodeURIComponent(params.get('resource')));
    history.replaceState(history.state,'','?id='+encodeURIComponent(resolved.id));await open(resolved.id);
   }else{
    const records=await call(''),seen=new Set();view.replaceChildren();
    const listWrap=el('div',undefined);listWrap.className='own-review-list';
    const append=rows=>{for(const q of rows){if(seen.has(q.id))continue;seen.add(q.id);const card=el('article',undefined,listWrap);card.className='own-review-list-card';const left=el('div',undefined,card);el('h2',q.title,left);const meta=el('div',undefined,left);meta.className='own-review-list-meta';const badge=el('span',c.states[q.status]||q.status,meta);badge.className='own-review-badge';badge.dataset.tone=statusTone(q.status);if(q.updated_at)el('time',formatTime(q.updated_at),meta);const a=el('a',c.open,card);a.className='own-review-cta';a.href=`?id=${encodeURIComponent(q.id)}`;}};
    if(!records.items.length)el('p',c.empty,listWrap);append(records.items);
    if(records.nextOffset!==null){let offset=records.nextOffset;const more=action(c.more||c.retry,()=>void perform(async()=>{const next=await call('?offset='+offset);append(next.items);offset=next.nextOffset;more.disabled=offset===null;}));}
   }
  });
 }
 async function open(id){
  // Keep the existing form intact until readback succeeds.
  const data=await call('/'+encodeURIComponent(id)),q=data.request;
  void call('/'+encodeURIComponent(id)+'/seen',{}).catch(()=>{});
  view.replaceChildren();
  const head=el('div',undefined);head.className='own-review-head';
  el('h2',q.title,head);
  const badge=el('span',c.states[q.status]||q.status,head);badge.className='own-review-badge';badge.dataset.tone=statusTone(q.status);
  renderStepper(q.kind,q.status,data.revisions?.length||1);
  const latestNote=[...(data.events||[])].reverse().find(event=>event?.data?.note)?.data?.note||'';
  const needsChanges=['rejected','withdrawn','changes','closed','conflict'].includes(q.status);
  const editorPath=reviewEditorPath(root.dataset.locale,q.kind,data.editor);
  const canEditLink=Boolean(editorPath&&(q.kind!=='articles'||['rejected','withdrawn'].includes(q.status)));
  const callout=el('div',undefined);callout.className='own-review-callout';callout.dataset.tone=needsChanges?'warning':'info';
  const copyBox=el('div',undefined,callout);copyBox.className='own-review-callout-copy';
  el('strong',needsChanges?'审核组已退回修改，请按以下建议调整后重新提交':'审核进度与沟通说明',copyBox);
  el('p',latestNote||c.note,copyBox);
  if(canEditLink){const a=el('a',needsChanges?c.draft:c.source,callout);a.className='own-review-cta';a.href=editorPath;}
  el('h3',c.discussion);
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
  for(const thread of data.threads||[]){
   const card=el('article',undefined);card.className='own-review-thread';
   const thead=el('div',undefined,card);thead.className='own-review-thread-head';
   const firstActor=String(thread.actor_name||thread.messages?.[0]?.actor_name||thread.actor_id||'审核员');
   const authorWrap=el('div',undefined,thead);authorWrap.className='own-review-author';
   const avatar=el('span',firstActor.slice(0,1).toUpperCase(),authorWrap);avatar.className='own-review-avatar';
   el('strong',firstActor,authorWrap);
   const tState=el('span',thread.resolved_at?'已解决':'讨论中',thead);tState.className='own-review-badge';tState.dataset.tone=thread.resolved_at?'success':'info';
   if(thread.anchor?.quote){
    const qBox=el('blockquote',undefined,card);qBox.className='own-review-quote';
    const qHead=el('div',`引用正文 · L${thread.anchor.line}${thread.anchor.endLine&&thread.anchor.endLine!==thread.anchor.line?`–L${thread.anchor.endLine}`:''}`,qBox);qHead.className='own-review-quote-head';
    el('pre',thread.anchor.quote,qBox);
   }
   for(const message of thread.messages||[]){
    const msgWrap=el('div',undefined,card);msgWrap.className='own-review-msg';
    const meta=el('div',undefined,msgWrap);meta.className='own-review-msg-meta';
    el('strong',message.actor_name||message.actor_id||firstActor,meta);
    if(message.created_at)el('time',formatTime(message.created_at),meta);
    el('p',message.body,msgWrap);
   }
   replyForm(thread.id,card,c.reply);
  }
  const newCard=el('article',undefined);newCard.className='own-review-thread';
  replyForm(null,newCard,c.newDiscussion);
  el('h3',c.versions);
  for(const revision of data.revisions||[]){const details=el('details',undefined);details.className='own-review-version';el('summary',`第 ${revision.round} 轮 · ${revision.snapshot.title} · ${formatTime(revision.snapshot.sourceCreatedAt)||c.unrecorded}`,details);const body=revision.snapshot.content;el('pre',body.body||body.content||JSON.stringify(body,null,2),details);}
 }
 reload.addEventListener('click',()=>{if(!dirty||window.confirm(c.discard)){drafts.clear();operations.clear();dirty=false;void load();}});
 window.addEventListener('kamitsubaki-account-state',()=>{
  const next=state.viewer?.userId||null;
  if(initialized&&next!==owner){generation++;owner=next;dirty=false;busy=false;reload.disabled=false;drafts.clear();operations.clear();view.replaceChildren();status.textContent=c.change;}
 });
 void load();
}
