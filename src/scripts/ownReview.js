import {communityGroupCard} from '../lib/communityGroupCard.js';
import {confirmDialog} from '../lib/confirmDialog.mjs';
import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {reviewEditorPath} from '../lib/reviewEditor.mjs';
import {communityGroupsCopy} from '../lib/communityGroupsCopy.mjs';
import {groupPlatformLabel} from '../lib/communityGroupsSchema.mjs';
import {communityGroupsApi} from '../lib/communityGroups/client.mjs';
import {appendRichBlocks} from '../lib/reviewRichText.mjs';
import {state,refreshAuth} from './accountStore.js';
const root=document.querySelector('[data-own-review]');
if(root){
 const c=JSON.parse(root.dataset.copy),view=root.querySelector('[data-review-content]'),status=root.querySelector('[data-review-status]'),reload=root.querySelector('[data-review-reload]');
 const editorApi=(root.dataset.editorApi||root.dataset.api||'').replace(/\/$/,'');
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
 const kindLabel=kind=>c.kinds?.[kind]||kind;
 const fmt=(template,vars={})=>String(template||'').replace(/\{(\w+)\}/g,(_,k)=>String(vars[k]??''));
 const safeHttpsUrl=value=>{if(typeof value!=='string'||!/^https:\/\//.test(value))return '';try{const parsed=new URL(value);if(parsed.protocol!=='https:'||parsed.hostname.toLowerCase()==='dash.cloudflare.com')return '';return parsed.href;}catch{return '';}};
 const isDeploymentBotComment=comment=>{
  if(!comment||typeof comment!=='object')return false;
  const author=String(comment.author||comment.user?.login||'').trim().toLowerCase();
  const body=String(comment.body||comment.text||'');
  if(['cloudflare-workers-and-pages[bot]','cloudflare-pages[bot]','cloudflare-workers[bot]','vercel[bot]','netlify[bot]'].includes(author))return true;
  if(author==='github-actions[bot]'&&body.includes('<!-- wiki-cf-preview -->'))return true;
  return author.endsWith('[bot]')&&(/dash\.cloudflare\.com\//i.test(body)||(/deploying\b/i.test(body)&&/cloudflare\s*pages/i.test(body))||body.includes('<!-- wiki-cf-preview -->'));
 };
 let owner=null,initialized=false,busy=false,generation=0,dirty=false,lastLoadedAt=0;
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
 async function callEditorSync(resourceId,mode='refresh'){
  const epoch=generation,actor=owner;
  if(!actor||!editorApi||!resourceId)throw Error(c.failure);
  const response=await fetch(`${editorApi}/api/editor/submissions/${encodeURIComponent(resourceId)}/${mode}`,{
   method:'POST',credentials:'include',cache:'no-store',signal:AbortSignal.timeout(25000),
   headers:{Accept:'application/json','Content-Type':'application/json'},
   body:JSON.stringify({accountId:actor})
  });
  if(epoch!==generation||state.viewer?.userId!==actor)throw Error(c.change);
  if(!(response.headers.get('content-type')||'').includes('application/json'))throw Error(c.failure);
  const data=await response.json();
  if(!response.ok)throw Error(data.error?.message||data.error||c.failure);
  return data;
 }
 async function perform(task){
  if(busy)return;
  const epoch=generation;busy=true;reload.disabled=true;setLoadingStatus(status,c.loading);
  try{const message=await task();if(epoch===generation)status.textContent=message||'';}
  catch(e){if(epoch===generation)status.textContent=e.message||c.failure;}
  finally{if(epoch===generation){busy=false;reload.disabled=false;}}
 }
 const statusTone=value=>{
  const s=String(value||'').toLowerCase();
  if(['failed','conflict'].includes(s))return 'danger';
  if(['rejected','changes','paused'].includes(s))return 'warning';
  if(['closed','withdrawn'].includes(s))return 'muted';
  if(['approved','published','merged'].includes(s))return 'success';
  return 'info';
 };
 const parseTime=value=>{
  if(!value)return Number.MAX_SAFE_INTEGER;
  const normalized=typeof value==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)?value.replace(' ','T')+'Z':value;
  const ms=Date.parse(normalized);
  return Number.isNaN(ms)?Number.MAX_SAFE_INTEGER:ms;
 };
 const formatTime=value=>{
  if(!value)return '';
  try{
   const normalized=typeof value==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)?value.replace(' ','T')+'Z':value;
   const d=new Date(normalized);
   return Number.isNaN(d.getTime())?String(value).slice(0,16):d.toLocaleString(root.dataset.locale||'zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  }catch{return String(value).slice(0,16);}
 };
 const renderAvatar=(name,avatarUrl,parent)=>{
  const box=el('span',undefined,parent);
  box.className='own-review-avatar';
  const safeUrl=safeHttpsUrl(avatarUrl);
  if(safeUrl){
   const img=document.createElement('img');
   img.src=safeUrl;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
   img.addEventListener('error',()=>{box.textContent=String(name||'?').slice(0,1).toUpperCase();});
   box.append(img);
  }else{
   box.textContent=String(name||'?').slice(0,1).toUpperCase();
  }
  return box;
 };
 const buildSteps=(kind,value,rounds,github)=>{
  const s=String(value||'pending').toLowerCase(),pr=kind==='entries'||kind==='timeline';
  if(pr){
   const sp=c.steps?.pr||[];
   const sync=github?.sync||'synced';
   const checks=github?.checks||'pending';
   const syncProblem=['paused','conflict'].includes(sync)||Boolean(github?.syncError);
   const published=s==='published';
   const merged=published||s==='merged'||s==='approved'||s==='failed';
   const deployFailed=s==='failed';
   const closedOrChanges=s==='closed'||s==='rejected'||s==='changes';
   const runs=Array.isArray(github?.checkRuns)?github.checkRuns:[];
   const failRuns=runs.filter(r=>['failure','timed_out','cancelled','action_required','error'].includes(String(r.conclusion||'').toLowerCase())).length;
   const okRuns=runs.filter(r=>['success','neutral','skipped'].includes(String(r.conclusion||'').toLowerCase())).length;
   const checkHint=runs.length?(failRuns?fmt(c.github?.checksSummaryFail||'{fail}/{total}',{fail:failRuns,total:runs.length}):okRuns===runs.length?fmt(c.github?.checksSummaryPass||'{ok}/{total}',{ok:okRuns,total:runs.length}):fmt(c.github?.checksSummaryPending||'{ok}/{total}',{ok:okRuns,total:runs.length})):null;
   return [
    {label:sp[0]?.label||'提交稿件',caption:fmt(sp[0]?.caption||'第 {rounds} 轮',{rounds:rounds||1}),state:'done'},
    {label:sp[1]?.label||'同步 GitHub PR',caption:syncProblem?(sp[1]?.error||'同步异常'):sync==='pending'?(sp[1]?.pending||'同步中'):(github?.number?`PR #${github.number}`:(sp[1]?.ready||'已就绪')),state:syncProblem?'warning':sync==='pending'?'current':'done'},
    {label:sp[2]?.label||'审阅与 CI 校验',caption:merged?(sp[2]?.done||'已通过'):(closedOrChanges||checks==='failed'||failRuns>0)?(checkHint||sp[2]?.warning||'需调整'):(checkHint||sp[2]?.current||'审阅中'),state:merged?'done':(closedOrChanges||checks==='failed'||failRuns>0)?'warning':'current'},
    {label:sp[3]?.label||'合并与部署上线',caption:published?(sp[3]?.done||'已发布'):deployFailed?(sp[3]?.failed||'公开失败'):merged?(sp[3]?.merging||'等待构建'):(sp[3]?.upcoming||'合并后上线'),state:published?'done':deployFailed?'warning':merged?'current':'upcoming'},
   ];
  }
  const ss=c.steps?.site||[];
  const rejected=s==='rejected'||s==='changes'||s==='withdrawn',approved=s==='approved'||s==='published',pending=!rejected&&!approved;
  return [
   {label:ss[0]?.label||'投稿已提交',caption:fmt(ss[0]?.caption||'第 {rounds} 轮',{rounds:rounds||1}),state:'done'},
   {label:ss[1]?.label||'编务审阅',caption:pending?(ss[1]?.pending||'审阅中'):rejected?(ss[1]?.rejected||'已给意见'):(ss[1]?.done||'已完成'),state:pending?'current':'done'},
   {label:ss[2]?.label||'审核决议',caption:rejected?(ss[2]?.rejected||'需修改重提'):approved?(ss[2]?.approved||'已通过'):(ss[2]?.upcoming||'等待决议'),state:rejected?'warning':approved?'done':'upcoming'},
   {label:ss[3]?.label||'公开上线',caption:approved?(ss[3]?.approved||'已公开'):(ss[3]?.upcoming||'批准后公开'),state:approved?'done':'upcoming'},
  ];
 };
 const renderStepper=(kind,value,rounds,github)=>{
  const box=el('section',undefined);box.className='own-review-stepper';box.setAttribute('aria-label',c.timelineHeading||'审核进度');
  const list=el('ol',undefined,box);
  const steps=buildSteps(kind,value,rounds,github);
  steps.forEach((step,idx)=>{
   const li=el('li',undefined,list);li.className='own-review-step';li.dataset.state=step.state;
   const track=el('div',undefined,li);track.className='own-review-step-track';
   const dot=el('span',step.state==='done'?'✓':step.state==='warning'?'!':String(idx+1),track);dot.className='own-review-step-dot';
   if(idx<steps.length-1){const line=el('span','',track);line.className='own-review-step-line';}
   el('strong',step.label,li);el('small',step.caption,li);
  });
 };
 const renderGitHubPanel=(id,data)=>{
  const gh=data.github;
  if(!gh)return;
  const gc=c.github||{};
  const panel=el('section',undefined);panel.className='gh-pr-panel';
  const head=el('div',undefined,panel);head.className='gh-pr-panel-head';
  const titleWrap=el('div',undefined,head);titleWrap.className='gh-pr-panel-title';
  el('strong',gc.title||'GitHub PR',titleWrap);
  const prUrl=safeHttpsUrl(gh.url);
  if(prUrl){
   const a=el('a',gh.number?`PR #${gh.number} ↗`:(gc.openPr||'GitHub PR ↗'),titleWrap);
   a.className='gh-pr-number-link';a.href=prUrl;a.target='_blank';a.rel='noopener noreferrer';
  }else if(gh.number){
   el('span',`#${gh.number}`,titleWrap).className='gh-chip';
  }
  if(gh.draft){
   el('span',gc.draftBadge||'Draft',titleWrap).className='gh-chip';
  }
  const previewHref=typeof gh.previewUrl==='string'&&/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pages\.dev(?:\/[^\s"<>]*)?$/i.test(gh.previewUrl)?gh.previewUrl:'';
  const acts=el('div',undefined,head);acts.className='gh-pr-panel-actions';
  if(previewHref){
   const pv=el('a',gc.openPreview||'打开变更预览 ↗',acts);
   pv.className='own-review-cta';pv.href=previewHref;pv.target='_blank';pv.rel='noopener noreferrer';
  }
  const resourceId=data.editor?.resourceId;
  if(resourceId){
   if(['pending','paused'].includes(gh.sync)){
    action(gc.retrySync||'重试同步',()=>void perform(async()=>{
     await callEditorSync(resourceId,'retry');
     await open(id);
     return gc.synced||'已重试同步';
    }),acts);
   }
   action(gc.syncNow||'同步最新状态',()=>void perform(async()=>{
    await callEditorSync(resourceId,'refresh');
    await open(id);
    return gc.synced||'已同步';
   }),acts);
  }
  const body=el('div',undefined,panel);body.className='gh-pr-panel-body';
  const strip=el('div',undefined,body);strip.className='gh-meta-strip';
  if(gh.branch){const b=el('span',`${gc.branch||'分支'}: `,strip);el('code',gh.branch,b);}
  if(gh.path){const p=el('span',`${gc.path||'文件'}: `,strip);el('code',gh.path,p);}
  if(gh.lastSyncedAt){el('span',`${gc.lastSynced||'最近同步'}: ${formatTime(gh.lastSyncedAt)}`,strip);}
  if(Array.isArray(gh.changedFields)&&gh.changedFields.length){
   const row=el('div',undefined,body);row.className='gh-meta-strip';
   el('span',`${gc.changedFields||'变更字段'}:`,row);
   const tags=el('div',undefined,row);tags.className='gh-field-tags';
   for(const field of gh.changedFields.slice(0,16))el('span',field,tags).className='gh-field-tag';
  }
  const pendingMediaCount=Number(gh.pendingMediaCount||0);
  if(pendingMediaCount>0){
   const note=el('p',fmt(gc.pendingMediaNote||'本投稿包含 {count} 张待审私有配图，PR 已自动保持为 Draft（草稿）防止误合并；CI 与预览构建会正常校验正文与链接，待维护者批准配图后将自动公开链接并解除草稿锁定。',{count:pendingMediaCount}),body);
   note.className='gh-checks-empty';
  }
  if(gh.syncError||gh.syncErrorDetail){
   const alert=el('div',undefined,body);alert.className='gh-diag-alert';
   el('strong',gc.syncErrorTitle||'GitHub 同步异常',alert);
   const diag=gh.syncErrorDetail&&typeof gh.syncErrorDetail==='object'?gh.syncErrorDetail:null;
   if(diag){
    const meta=[];
    if(diag.status)meta.push(`HTTP ${diag.status}`);
    if(diag.code)meta.push(diag.code);
    if(diag.requestId)meta.push(`${gc.requestId||'Request ID'}: ${diag.requestId}`);
    if(meta.length)el('small',meta.join(' · '),alert);
   }
   el('p',gh.syncError||diag?.detail||'',alert);
   if(diag?.detail&&gh.syncError&&diag.detail!==gh.syncError)el('p',diag.detail,alert);
  }
  const runs=Array.isArray(gh.checkRuns)?gh.checkRuns:[];
  const checksCard=el('div',undefined,body);checksCard.className='gh-checks-card';
  const okCount=runs.filter(r=>['success','neutral','skipped'].includes(String(r.conclusion||'').toLowerCase())).length;
  const failCount=runs.filter(r=>['failure','timed_out','cancelled','action_required','error'].includes(String(r.conclusion||'').toLowerCase())).length;
  const summaryTone=failCount>0?'fail':(runs.length>0&&okCount===runs.length)?'ok':'pending';
  const checksHead=el('div',undefined,checksCard);checksHead.className='gh-checks-head';checksHead.dataset.tone=summaryTone;
  const headDot=el('span',summaryTone==='ok'?'✓':summaryTone==='fail'?'✕':'…',checksHead);headDot.className='gh-check-dot';
  const summaryText=!runs.length
   ?(gh.checks==='passed'?(gc.checkPass||'通过'):gh.checks==='failed'?(gc.checkFail||'失败'):(gc.checkRunning||'等待检查'))
   :failCount>0
    ?fmt(gc.checksSummaryFail||'{fail}/{total}',{fail:failCount,total:runs.length})
    :okCount===runs.length
     ?fmt(gc.checksSummaryPass||'{ok}/{total}',{ok:okCount,total:runs.length})
     :fmt(gc.checksSummaryPending||'{ok}/{total}',{ok:okCount,total:runs.length});
  el('span',summaryText,checksHead);
  if(runs.length){
   const ul=el('ul',undefined,checksCard);ul.className='gh-checks-list';
   for(const run of runs){
    const li=el('li',undefined,ul);
    const conclusion=String(run.conclusion||'').toLowerCase(),runStatus=String(run.status||'').toLowerCase();
    const tone=['success','neutral','skipped'].includes(conclusion)?'ok':['failure','timed_out','cancelled','action_required','error'].includes(conclusion)?'fail':'pending';
    li.dataset.tone=tone;
    const dot=el('span',tone==='ok'?'✓':tone==='fail'?'✕':'…',li);dot.className='gh-check-dot';
    const meta=el('div',undefined,li);meta.className='gh-check-meta';
    el('strong',run.name||'Check',meta);
    const detail=run.summary||run.title||(tone==='ok'?(gc.checkPass||'通过'):tone==='fail'?(gc.checkFail||'失败'):(gc.checkRunning||runStatus||'运行中'));
    if(detail)el('small',detail,meta);
    const logHref=safeHttpsUrl(run.detailsUrl||run.url);
    if(logHref){
     const logLink=el('a',gc.viewLogs||'↗',li);
     logLink.className='gh-check-log';logLink.href=logHref;logLink.target='_blank';logLink.rel='noopener noreferrer';
    }
   }
  }else{
   el('p',gc.checksEmpty||'',checksCard).className='gh-checks-empty';
  }
 };
 const renderDiffHunk=(comment,parent)=>{
  if(!comment.path&&!comment.diffHunk)return;
  const box=el('div',undefined,parent);box.className='gh-diff-box';
  const loc=[comment.path,comment.line?`L${comment.line}`:''].filter(Boolean).join(':');
  if(loc)el('div',loc,box).className='gh-diff-head';
  if(comment.diffHunk){
   const linesWrap=el('div',undefined,box);linesWrap.className='gh-diff-lines';
   for(const line of String(comment.diffHunk).split('\n').slice(-16)){
    const row=el('div',line,linesWrap);row.className='gh-diff-line';
    if(line.startsWith('@@'))row.dataset.diff='hunk';
    else if(line.startsWith('+'))row.dataset.diff='add';
    else if(line.startsWith('-'))row.dataset.diff='del';
   }
  }
 };
 const formatScheduleSummary=schedule=>{
  if(!schedule||typeof schedule!=='object')return '';
  if(schedule.kind==='undated')return schedule.timeZone?`TBD (${schedule.timeZone})`:'TBD';
  const start=schedule.startDate||schedule.startAt||'';
  const end=schedule.endDate||schedule.endAt||'';
  const range=end&&end!==start?`${start} — ${end}`:start;
  return [range,schedule.timeZone].filter(Boolean).join(' · ');
 };
 const splitFrontmatter=text=>{
  const raw=String(text||'');
  const match=raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if(!match)return {frontmatter:null,markdown:raw};
  const props=[];
  for(const line of match[1].split(/\r?\n/)){
   const m=line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
   if(!m)continue;
   const key=m[1],val=m[2].trim().replace(/^['"]|['"]$/g,'');
   if(['title','name','entityType','type','category','locale','genres','tags'].includes(key)&&val&&!val.startsWith('|')&&!val.startsWith('>')){
    props.push([key,val]);
   }
  }
  return {frontmatter:props,markdown:match[2].trim()};
 };
 const renderRevisionSnapshot=(kind,rev,parent)=>{
  const body=rev.snapshot?.content;
  if(!body||typeof body!=='object')return;
  const sc=c.snapshot||{};
  const metaRows=[];
  const addText=(label,value)=>{const text=String(value??'').trim();if(text)metaRows.push({label,value:text,type:'text'});};
  const addCode=(label,value)=>{const text=String(value??'').trim();if(text)metaRows.push({label,value:text,type:'code'});};
  const addUrl=(label,value)=>{const href=safeHttpsUrl(value);if(href)metaRows.push({label,value:href,type:'url'});else if(value)addText(label,value);};
  const addTags=(label,values)=>{const list=(Array.isArray(values)?values:[]).map(v=>typeof v==='string'?v:v?.entity||v?.name||v?.title||'').map(s=>String(s).trim()).filter(Boolean);if(list.length)metaRows.push({label,value:list,type:'tags'});};

  let primaryBody='';
  let secondaryBlocks=[];
  if(kind==='entries'){
   addCode(sc.path||'路径',body.path);
   addText(sc.locale||'语言',body.locale);
   const rawBody=String(body.body||body.content||'');
   const parsed=splitFrontmatter(rawBody);
   if(parsed.frontmatter?.length){
    for(const [k,v] of parsed.frontmatter.slice(0,8))addText(k,v);
   }
   primaryBody=parsed.markdown||rawBody;
  }else if(kind==='timeline'){
   const evData=body.structuredEvent||body;
   if(evData.date?.start){
    const dStr=evData.date.start+(evData.date.end?` — ${evData.date.end}`:'')+(evData.date.precision?` (${evData.date.precision})`:'');
    addText(sc.date||'日期',dStr);
   }
   addCode(sc.path||'路径',body.path);
   addTags(sc.tracks||'叙事轨道',evData.tracks);
   addTags(sc.eventTypes||'事件类型',evData.eventTypes);
   addText(sc.importance||'重要度',evData.importance);
   addTags(sc.related||'关联词条',evData.related);
   if(evData.text&&typeof evData.text==='object'){
    for(const [lang,entry] of Object.entries(evData.text)){
     if(entry?.title||entry?.summary){
      secondaryBlocks.push({label:`${lang.toUpperCase()} · ${entry.title||''}`.trim(),value:entry.summary||''});
     }
    }
   }
   if(Array.isArray(evData.sources)&&evData.sources.length){
    metaRows.push({label:sc.sources||'参考来源',value:evData.sources,type:'links'});
   }
   if(!secondaryBlocks.length)primaryBody=String(body.body||body.content||'');
  }else if(kind==='articles'){
   addText(sc.category||'分类',body.category);
   addText(sc.locale||'语言',body.locale||body.sourceLocale);
   addText(sc.summary||'摘要',body.summary||body.excerpt||body.description);
   addTags(sc.tags||'标签',body.tags);
   addTags(sc.related||'关联词条',body.relatedEntities||body.entities);
   primaryBody=String(body.body||body.content||'');
  }else if(kind==='gallery'||kind==='sets'){
   addText(sc.character||'关联人物',body.character);
   addText(sc.form||'形态',body.form||body.mediaType);
   addText(sc.author||'作者',body.author);
   addText(sc.sourceTitle||'出处',body.sourceTitle);
   addUrl(sc.sourceUrl||'来源链接',body.sourceUrl);
   if(body.rightsBasis)addText(sc.rightsBasis||'使用依据',sc.rights?.[body.rightsBasis]||body.rightsBasis);
   addText(sc.rightsEvidence||'授权说明',body.rightsEvidence);
   addTags(sc.tags||'标签',body.tags);
   addTags(sc.related||'关联词条',body.entityIds||body.relatedEntities);
   addText(sc.summary||'简介',body.notes||body.summary||body.description);
  }else if(kind==='community'){
   addText(sc.organizer||'主办方',body.organizer);
   addUrl(sc.sourceUrl||'来源链接',body.sourceUrl||body.organizerUrl);
   addText(sc.category||'分类',body.category);
   if(body.mode)addText(sc.mode||'参与方式',sc.modes?.[body.mode]||body.mode);
   const loc=[body.country,body.subdivision,body.city,body.venue].filter(Boolean).join(' / ');
   addText(sc.location||'地点',loc);
   addText(sc.schedule||'活动日程',formatScheduleSummary(body.schedule));
   addText(sc.summary||'简介',body.summary);
   if(Array.isArray(body.links)&&body.links.length){
    metaRows.push({label:sc.links||'参与链接',value:body.links,type:'links'});
   }
   primaryBody=String(body.body||body.content||'');
  }else if(kind==='groups'){
   const sizeLabels={s:g.sizeS,m:g.sizeM,l:g.sizeL};
   addText(sc.platform||'平台',groupPlatformLabel(body.platform,g.other));
   addCode(sc.groupCode||'群号 / ID',body.groupCode);
   addUrl(sc.inviteUrl||'邀请链接',body.inviteUrl);
   const loc=body.scope==='online'?(g.online||'线上'):[body.country,body.subdivision,body.city].filter(Boolean).join(' / ');
   addText(sc.location||'地区',loc);
   if(body.joinMode)addText(sc.joinMode||'加群方式',g[body.joinMode]||body.joinMode);
   if(body.joinPrompt)addText(g.joinPromptLabel||'入群说明',body.joinPrompt);
   if(body.sizeTier)addText(sc.sizeTier||'规模',sizeLabels[body.sizeTier]||body.sizeTier);
   addTags(sc.tags||'标签',(Array.isArray(body.tags)?body.tags:[]).map(tag=>g[tag]||tag));
   addUrl(g.avatarUrl||'群头像链接',body.avatarUrl);
   addText(sc.summary||'简介',body.summary);
  }else{
   primaryBody=String(body.body||body.content||'');
  }

  const rawJson=JSON.stringify(body,null,2);
  if(!metaRows.length&&!secondaryBlocks.length&&!primaryBody&&(!rawJson||rawJson==='{}'))return;

  const details=el('details',undefined,parent);details.className='gh-snapshot-box';
  el('summary',fmt(c.viewSnapshot||'展开查看本轮提交正文快照',{n:rev.round}),details);
  const inner=el('div',undefined,details);inner.className='gh-snapshot-body';
  if(metaRows.length){
   const dl=el('dl',undefined,inner);dl.className='gh-snapshot-meta';
   for(const row of metaRows){
    const item=el('div',undefined,dl);item.className='gh-snapshot-meta-row';
    el('dt',row.label,item);
    const dd=el('dd',undefined,item);
    if(row.type==='url'){
     const a=el('a',row.value,dd);a.className='own-review-inline-link';a.href=row.value;a.target='_blank';a.rel='noopener noreferrer';
    }else if(row.type==='code'){
     el('code',row.value,dd).className='own-review-inline-code';
    }else if(row.type==='tags'){
     const wrap=el('div',undefined,dd);wrap.className='gh-field-tags';
     for(const tag of row.value)el('span',tag,wrap).className='gh-field-tag';
    }else if(row.type==='links'){
     const ul=el('ul',undefined,dd);ul.className='gh-snapshot-links';
     for(const itemLink of row.value){
      const li=el('li',undefined,ul);
      const href=safeHttpsUrl(itemLink?.url);
      const label=itemLink?.title||itemLink?.label||itemLink?.url||'';
      if(href){
       const a=el('a',label,li);a.className='own-review-inline-link';a.href=href;a.target='_blank';a.rel='noopener noreferrer';
      }else if(label){
       el('span',label,li);
      }
     }
    }else{
     dd.textContent=row.value;
    }
   }
  }
  for(const block of secondaryBlocks){
   const sec=el('div',undefined,inner);sec.className='gh-snapshot-section';
   if(block.label)el('strong',block.label,sec);
   if(block.value)appendRichBlocks(sec,block.value);
  }
  if(primaryBody){
   const pre=el('pre',primaryBody,inner);pre.className='gh-snapshot-prose';
  }
  if(metaRows.length||secondaryBlocks.length){
   const rawBox=el('details',undefined,inner);rawBox.className='gh-snapshot-raw';
   el('summary',sc.rawFields||'查看原始字段',rawBox);
   el('pre',rawJson,rawBox);
  }else if(!primaryBody&&rawJson&&rawJson!=='{}'){
   el('pre',rawJson,inner);
  }
 };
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
    const listWrap=el('div',undefined);listWrap.className='own-review-list';
    const append=rows=>{for(const q of rows){if(seen.has(q.id))continue;seen.add(q.id);const card=el('article',undefined,listWrap);card.className='own-review-list-card';const left=el('div',undefined,card);left.className='own-review-list-body';const topRow=el('div',undefined,left);topRow.className='own-review-list-meta';el('span',kindLabel(q.kind||(groupsView?'groups':'articles')),topRow).className='own-review-kind-pill';const badge=el('span',statusLabel(q),topRow);badge.className='own-review-badge';badge.dataset.tone=statusTone(q.status);if(q.updated_at)el('time',formatTime(q.updated_at),topRow);el('h2',q.title,left);const a=el('a',c.open,card);a.className='own-review-cta';a.href=`?${groupsView?'kind=groups&':''}id=${encodeURIComponent(q.id)}`;}};
    if(!records.items.length){
     const emptyBox=el('div',undefined,listWrap);emptyBox.className='own-review-empty-card';
     el('p',c.empty,emptyBox).className='own-review-empty-title';
     if(c.emptyHint)el('p',c.emptyHint,emptyBox).className='own-review-empty-hint';
     const emptyActs=el('div',undefined,emptyBox);emptyActs.className='own-review-empty-actions';
     const creatorLink=el('a',c.goCreator||c.back,emptyActs);creatorLink.className='own-review-cta';creatorLink.dataset.primary='true';creatorLink.href=`/${root.dataset.locale}/account/#creator`;
     const contribLink=el('a',c.goContribute||'发起投稿',emptyActs);contribLink.className='own-review-cta';contribLink.href=groupsView?`/${root.dataset.locale}/community/groups/apply/`:`/${root.dataset.locale}/contribute/`;
    }
    append(records.items);
    lastLoadedAt=Date.now();
    if(records.nextOffset!==null){let offset=records.nextOffset;const more=action(c.more||c.retry,()=>void perform(async()=>{const next=await call('?offset='+offset);append(next.items);offset=next.nextOffset;more.disabled=offset===null;}));}
   }
  });
 }
 async function open(id){
  // Keep the existing form intact until readback succeeds.
  const data=await call('/'+encodeURIComponent(id)),q=data.request;
  lastLoadedAt=Date.now();
  if(!groupsView)void call('/'+encodeURIComponent(id)+'/seen',{}).catch(()=>{});
  view.replaceChildren();

  // PR-style Header
  const header=el('header',undefined);header.className='gh-pr-header';
  const backLink=el('a',`← ${c.backToList||c.back}`,header);
  backLink.className='gh-back-link';
  backLink.href=groupsView?`/${root.dataset.locale}/contribute/review/?kind=groups`:`/${root.dataset.locale}/contribute/review/`;
  const titleRow=el('div',undefined,header);titleRow.className='gh-pr-title-row';
  el('h2',q.title,titleRow);
  const titleActs=el('div',undefined,titleRow);titleActs.className='gh-pr-title-actions';
  const needsChanges=['rejected','withdrawn','changes','closed','conflict'].includes(q.status);
  const editorPath=reviewEditorPath(root.dataset.locale,q.kind,data.editor);
  const canEditLink=Boolean(editorPath&&(q.kind!=='articles'||['rejected','withdrawn'].includes(q.status)));
  if(canEditLink){
   const editCta=el('a',needsChanges?c.draft:c.source,titleActs);
   editCta.className='own-review-cta';
   if(needsChanges)editCta.dataset.primary='true';
   editCta.href=editorPath;
  }
  if(groupsView&&q.status==='approved'){
   const target=data.revisions?.[0]?.snapshot?.content||data.currentGroup;
   if(target){
    const qs=new URLSearchParams({mode:'groups'});
    if(target.scope==='online')qs.set('country','online');
    else if(target.country){qs.set('country',target.country);if(target.subdivisionCode)qs.set('subdivision',target.subdivisionCode);}
    const mapCta=el('a',`${g.viewOnMap} ↗`,titleActs);
    mapCta.className='own-review-cta';
    mapCta.dataset.primary='true';
    mapCta.href=`/${root.dataset.locale}/nearby/?${qs.toString()}`;
   }
  }
  const prUrl=safeHttpsUrl(data.github?.url);
  if(prUrl){
   const prCta=el('a',data.github?.number?`PR #${data.github.number} ↗`:(c.github?.openPr||'GitHub PR ↗'),titleActs);
   prCta.className='own-review-cta';prCta.href=prUrl;prCta.target='_blank';prCta.rel='noopener noreferrer';
  }
  const metaRow=el('div',undefined,header);metaRow.className='gh-pr-meta';
  const badge=el('span',statusLabel(q),metaRow);badge.className='own-review-badge';badge.dataset.tone=statusTone(q.status);
  el('span',kindLabel(q.kind||(groupsView?'groups':'articles')),metaRow).className='own-review-kind-pill';
  const roundCount=Math.max(1,(data.revisions||[]).length);
  el('span',fmt(c.roundSubmitted||'第 {n} 轮提交',{n:roundCount}),metaRow);
  if(q.updated_at)el('time',formatTime(q.updated_at),metaRow);
  if(data.editor?.resourceId)el('code',String(data.editor.resourceId).slice(0,24),metaRow);

  // 4-step Progress Stepper
  renderStepper(q.kind,q.status,roundCount,data.github);

  // GitHub PR Sync & Checks Card
  if(data.github)renderGitHubPanel(id,data);

  // Guidance / Latest Feedback Callout
  const latestNote=[...(data.events||[])].reverse().find(event=>event?.data?.note)?.data?.note||'';
  const callout=el('div',undefined);callout.className='own-review-callout';callout.dataset.tone=needsChanges?'warning':'info';
  const copyBox=el('div',undefined,callout);copyBox.className='own-review-callout-copy';
  el('strong',needsChanges?(c.needsChangesTitle||'审核组已退回修改，请按以下建议调整后重新提交'):(c.guidanceTitle||'审核进度与沟通说明'),copyBox);
  appendRichBlocks(copyBox,latestNote||c.note);
  if(canEditLink){const a=el('a',needsChanges?c.draft:c.source,callout);a.className='own-review-cta';a.href=editorPath;}

  // Community Group Cards & Moderation Panel
  if(groupsView){
   const labels={create:g.reviewKindCreate,update:g.reviewKindUpdate,archive:g.reviewKindArchive};
   if(labels[q.submissionKind]){
    const kindBadge=el('strong',labels[q.submissionKind]);
    kindBadge.className='nearby-group-chip';
    kindBadge.dataset.reviewSubmissionKind=q.submissionKind;
   }
   const preview=data.revisions[0]?.snapshot?.content;
   const hasCompare=Boolean(data.currentGroup||preview&&q.submissionKind!=='archive');
   if(hasCompare){
    const grid=el('div',undefined);grid.className='own-review-group-compare';
    if(data.currentGroup){
     const col=el('div',undefined,grid);col.className='own-review-group-col';
     el('h3',g.reviewCurrent,col);
     col.append(communityGroupCard(data.currentGroup,{locale:root.dataset.locale,preview:true}));
    }
    if(preview&&q.submissionKind!=='archive'){
     const col=el('div',undefined,grid);col.className='own-review-group-col';
     el('h3',g.reviewSubmitted,col);
     col.append(communityGroupCard(preview,{locale:root.dataset.locale,preview:true}));
    }
   }
  }
  if(groupsView&&data.moderation){
   const panel=el('article');panel.className='gh-comment-card';
   const pHead=el('div',undefined,panel);pHead.className='gh-comment-head';
   el('strong',g.sectionProof,pHead);
   const pBody=el('div',undefined,panel);pBody.className='gh-comment-body';
   el('strong',g.reviewContact,pBody);el('p',data.moderation.reviewContact||'—',pBody);
   el('strong',g.ownershipProof,pBody);
   const proofHref=safeHttpsUrl(data.moderation.ownershipProof);
   if(proofHref){
    const proofP=el('p',undefined,pBody);
    const a=el('a',proofHref,proofP);
    a.className='own-review-inline-link';a.href=proofHref;a.target='_blank';a.rel='noopener noreferrer';
   }else{
    el('p',data.moderation.ownershipProof||'—',pBody);
   }
   if(q.status==='submitted'){
    const label=el('label',g.reviewNote,pBody),input=el('textarea',undefined,label);
    const key=id+':decision';input.maxLength=5000;input.value=drafts.get(key)||'';
    input.addEventListener('input',()=>{drafts.set(key,input.value);updateDirty();});
    const actions=el('div',undefined,pBody);actions.className='own-review-decision-actions';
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
    }),actions);
   }
  }

  // Reply form builder (preserves exact label/textarea ordering and idempotency)
  const replyForm=(threadId,container,labelText,primary=false)=>{
   const key=id+':'+(threadId||'new-discussion'),form=el('form',undefined,container),label=el('label',labelText,form),input=el('textarea',undefined,label);
   input.required=true;input.maxLength=10000;input.rows=3;input.value=drafts.get(key)||'';
   input.addEventListener('input',()=>{drafts.set(key,input.value);updateDirty();});
   const actionsWrap=el('div',undefined,form);actionsWrap.className='gh-reply-actions';
   const submit=el('button',c.send,actionsWrap);submit.type='submit';
   if(primary){submit.className='workspace-button dui-btn dui-btn-primary';submit.dataset.tone='primary';}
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

  // Build unified GitHub-style chronological timeline while preserving relative thread order
  const timelineItems=[];
  let orderCounter=0;
  for(const revision of data.revisions||[]){
   timelineItems.push({type:'revision',ts:parseTime(revision.snapshot?.sourceCreatedAt||revision.created_at),order:orderCounter++,revision});
  }
  for(const event of data.events||[]){
   timelineItems.push({type:'event',ts:parseTime(event.created_at||event.data?.reviewedAt),order:orderCounter++,event});
  }
  for(const comment of (data.githubComments||[]).filter(item=>!isDeploymentBotComment(item))){
   timelineItems.push({type:'github',ts:parseTime(comment.createdAt||comment.created_at),order:orderCounter++,comment});
  }
  (data.threads||[]).forEach((thread,idx)=>{
   const firstTs=parseTime(thread.created_at||thread.messages?.[0]?.created_at);
   timelineItems.push({type:'thread',ts:firstTs,order:orderCounter++,threadIndex:idx,thread});
  });
  timelineItems.sort((a,b)=>{
   if(a.type==='thread'&&b.type==='thread')return a.threadIndex-b.threadIndex;
   if(a.ts!==b.ts)return a.ts-b.ts;
   return a.order-b.order;
  });

  const tlHead=el('div',undefined);tlHead.className='gh-timeline-heading';
  el('h3',c.timelineHeading||c.discussion,tlHead);
  el('span',`${timelineItems.length}`,tlHead);

  if(!timelineItems.length){
   el('div',c.noTimelineItems||c.empty).className='gh-empty-timeline';
  }else{
   const timeline=el('div',undefined);timeline.className='gh-timeline';
   for(const entry of timelineItems){
    const item=el('div',undefined,timeline);item.className='gh-tl-item';
    if(entry.type==='revision'){
     const rev=entry.revision;
     const node=el('span','↑',item);node.className='gh-tl-node';node.dataset.tone='info';
     const ev=el('div',undefined,item);ev.className='gh-tl-event';
     const line=el('div',undefined,ev);line.className='gh-tl-event-line';
     el('strong',fmt(c.roundSubmitted||'第 {n} 轮提交',{n:rev.round}),line);
     if(rev.snapshot?.title)el('span',`· ${rev.snapshot.title}`,line);
     const timeText=formatTime(rev.snapshot?.sourceCreatedAt||rev.created_at)||c.unrecorded;
     el('time',timeText,line);
     renderRevisionSnapshot(q.kind||(groupsView?'groups':'articles'),rev,ev);
    }else if(entry.type==='event'){
     const event=entry.event;
     const act=String(event.action||event.data?.outcome||'').toLowerCase();
     const tone=['approved','published','merged'].includes(act)?'ok':['rejected','changes'].includes(act)?'warn':['withdrawn','closed'].includes(act)?'muted':'info';
     const mark=tone==='ok'?'✓':tone==='warn'?'!':tone==='muted'?'−':'•';
     const node=el('span',mark,item);node.className='gh-tl-node';node.dataset.tone=tone;
     const ev=el('div',undefined,item);ev.className='gh-tl-event';
     const line=el('div',undefined,ev);line.className='gh-tl-event-line';
     const actorName=event.actor_name||(event.actor_id===q.owner_id?(c.roles?.author||'作者'):(c.roles?.reviewer||'审核员'));
     el('strong',actorName,line);
     el('span',c.events?.[act]||c.states?.[act]||c.events?.fallback||act,line);
     const eventTime=formatTime(event.created_at||event.data?.reviewedAt);
     if(eventTime)el('time',eventTime,line);
     if(event.data?.note){
      const noteBox=el('div',undefined,ev);
      noteBox.className='gh-tl-event-note';
      noteBox.dataset.tone=tone;
      appendRichBlocks(noteBox,event.data.note);
     }
    }else if(entry.type==='github'){
     const comment=entry.comment;
     const reviewState=String(comment.reviewState||'').toUpperCase();
     const nodeTone=reviewState==='APPROVED'?'ok':reviewState==='CHANGES_REQUESTED'?'warn':'info';
     const node=el('span',reviewState==='APPROVED'?'✓':reviewState==='CHANGES_REQUESTED'?'!':'GH',item);
     node.className='gh-tl-node';node.dataset.tone=nodeTone;
     const card=el('article',undefined,item);card.className='gh-comment-card';card.dataset.source='github';
     const head=el('div',undefined,card);head.className='gh-comment-head';
     const authorWrap=el('div',undefined,head);authorWrap.className='own-review-author';
     const authorName=String(comment.author||'GitHub');
     renderAvatar(authorName,comment.avatar,authorWrap);
     el('strong',authorName,authorWrap);
     const ghChip=el('span',c.roles?.github||'GitHub PR',authorWrap);ghChip.className='gh-chip';ghChip.dataset.tone='github';
     if(reviewState&&c.reviewState?.[reviewState]){
      const stChip=el('span',c.reviewState[reviewState],authorWrap);
      stChip.className='gh-chip';
      stChip.dataset.tone=reviewState==='APPROVED'?'success':reviewState==='CHANGES_REQUESTED'?'warning':'github';
     }
     if(comment.createdAt||comment.created_at)el('time',formatTime(comment.createdAt||comment.created_at),authorWrap);
     const headRight=el('div',undefined,head);headRight.className='gh-comment-head-right';
     const commentHref=safeHttpsUrl(comment.url);
     if(commentHref){
      const ext=el('a',c.githubCommentView||'GitHub ↗',headRight);
      ext.className='gh-comment-ext';ext.href=commentHref;ext.target='_blank';ext.rel='noopener noreferrer';
     }
     renderDiffHunk(comment,card);
     const bodyWrap=el('div',undefined,card);bodyWrap.className='gh-comment-body';
     appendRichBlocks(bodyWrap,comment.body||comment.text||'');
     el('div',c.githubCommentReadonly||'GitHub PR',card).className='gh-comment-foot';
    }else if(entry.type==='thread'){
     const thread=entry.thread;
     const node=el('span',thread.resolved_at?'✓':'◎',item);
     node.className='gh-tl-node';node.dataset.tone=thread.resolved_at?'ok':'info';
     const card=el('article',undefined,item);card.className='own-review-thread gh-comment-card';card.dataset.source='thread';
     const thead=el('div',undefined,card);thead.className='own-review-thread-head gh-comment-head';
     const firstMsg=thread.messages?.[0];
     const firstActorId=thread.actor_id||firstMsg?.actor_id;
     const firstActor=String(thread.actor_name||firstMsg?.actor_name||firstActorId||(c.roles?.reviewer||'审核员'));
     const authorWrap=el('div',undefined,thead);authorWrap.className='own-review-author';
     renderAvatar(firstActor,null,authorWrap);
     el('strong',firstActor,authorWrap);
     const roleIsAuthor=Boolean(firstActorId&&firstActorId===q.owner_id);
     const roleChip=el('span',roleIsAuthor?(c.roles?.author||'作者'):(c.roles?.reviewer||'审核员'),authorWrap);
     roleChip.className='gh-chip';roleChip.dataset.tone=roleIsAuthor?'author':'reviewer';
     if(thread.created_at||firstMsg?.created_at)el('time',formatTime(thread.created_at||firstMsg?.created_at),authorWrap);
     const tState=el('span',thread.resolved_at?(c.threadState?.resolved||'已解决'):(c.threadState?.open||'讨论中'),thead);
     tState.className='own-review-badge';tState.dataset.tone=thread.resolved_at?'success':'info';
     if(thread.anchor?.quote){
      const qBox=el('blockquote',undefined,card);qBox.className='own-review-quote';
      const qHead=el('div',`${c.quoteHead||'引用正文'} · L${thread.anchor.line}${thread.anchor.endLine&&thread.anchor.endLine!==thread.anchor.line?`–L${thread.anchor.endLine}`:''}`,qBox);qHead.className='own-review-quote-head';
      el('pre',thread.anchor.quote,qBox);
     }
     const msgsWrap=el('div',undefined,card);msgsWrap.className='gh-thread-messages';
     for(const message of thread.messages||[]){
      const msgWrap=el('div',undefined,msgsWrap);msgWrap.className='own-review-msg';
      const meta=el('div',undefined,msgWrap);meta.className='own-review-msg-meta';
      const msgName=message.actor_name||message.actor_id||firstActor;
      renderAvatar(msgName,null,meta);
      el('strong',msgName,meta);
      const msgIsAuthor=Boolean(message.actor_id&&message.actor_id===q.owner_id);
      if(message.actor_id){
       const mChip=el('span',msgIsAuthor?(c.roles?.author||'作者'):(c.roles?.reviewer||'审核员'),meta);
       mChip.className='gh-chip';mChip.dataset.tone=msgIsAuthor?'author':'reviewer';
      }
      if(message.created_at)el('time',formatTime(message.created_at),meta);
      appendRichBlocks(msgWrap,message.body,{singleParagraph:true});
     }
     const replyWrap=el('div',undefined,card);replyWrap.className='gh-reply-box';
     replyForm(thread.id,replyWrap,c.reply,false);
    }
   }
  }

  // Bottom standalone composer card
  const newCard=el('article',undefined);newCard.className='gh-composer-card';
  replyForm(null,newCard,c.newDiscussion,true);
 }
 reload.addEventListener('click',async()=>{if(!dirty||await confirmDialog(c.discard,{title:c.retry,accept:c.retry,cancel:g.reviewCancel})){drafts.clear();operations.clear();dirty=false;void load();}});
 window.addEventListener('kamitsubaki-account-state',()=>{
  const next=state.viewer?.userId||null;
  if(initialized&&next!==owner){generation++;owner=next;dirty=false;busy=false;reload.disabled=false;drafts.clear();operations.clear();view.replaceChildren();status.textContent=c.change;}
 });
 const maybeRefreshOnReturn=()=>{
  if(document.visibilityState==='visible'&&initialized&&owner&&!busy&&!dirty&&Date.now()-lastLoadedAt>15000){
   void load();
  }
 };
 document.addEventListener('visibilitychange',maybeRefreshOnReturn);
 window.addEventListener('pageshow',event=>{if(event.persisted)maybeRefreshOnReturn();});
 void load();
}
