import {setLoadingStatus} from './loadingStatus.mjs';
// Shared editor source; the frontend keeps a verified copy of this module.
export function communityEditorMarkup(copy={}){
 const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const labels={basic:'基本资料',title:'企划名称',sourceLocale:'原文语言',summary:'短简介',body:'详细介绍',organizer:'主办方',organizerUrl:'主办方主页',sourceUrl:'公开信息来源',contact:'申请联系方式（仅管理员可见）',category:'活动分类',mode:'参与方式',country:'国家／地区',city:'城市',cityId:'城市',subdivisionCode:'省／州',locationPrecision:'地点信息',catalog:'从地点目录选择',manual:'目录缺少城市，手动填写',pending:'地点待公布',retry:'重新读取',useLocationZone:'使用城市目录时区',venue:'场馆与详细地址',timeZone:'举办地／组织方时区',schedule:'主活动日程',scheduleKind:'日期类型',disambiguation:'开始时间重复时刻',endDisambiguation:'结束时间重复时刻',startDate:'开始日期',endDate:'结束日期',startLocal:'开始时间',endLocal:'结束时间',eventStatus:'活动状态',changeNote:'延期／取消说明',seriesId:'所属系列',edition:'届次',proposedSeries:'建议新系列',links:'参与链接',deadlines:'报名与征集截止',media:'海报与正文图片',save:'保存草稿',submit:'提交审核',preview:'预览',publish:'保存并发布',withdraw:'撤回待审',addDeadline:'增加截止点',addLink:'增加参与链接',upload:'上传图片',sourceHelp:'填写主办方公告或其他可核对的公开链接。',mediaHelp:'活动可以不含海报；精选宣传需要主海报。上传图片时请补齐作者、来源和使用依据。',association:'系列与参与信息',heading:'插入标题',subheading:'小标题',bold:'加粗',quote:'引用说明',list:'列表',linkFormat:'插入链接',scheduleBlock:'日程表模板',highlightsBlock:'企划看点',participationBlock:'参与方式模板',lineupBlock:'阵容名单表',faq:'常见问题',notesBlock:'注意事项模板',exportDraft:'导出当前草稿',...copy};
 const label=(key,fallback)=>escape(labels[key]||fallback||key);
 const input=(key,type='text',max=200)=>`<label><span>${label(key)}</span><input class="workspace-control dui-input" data-ui-kit name="${key}" type="${type}" maxlength="${max}"${type==='datetime-local'?' step="any"':''}></label>`;
 const select=(key,options)=>`<label><span>${label(key)}</span><select class="workspace-control dui-select" data-ui-kit name="${key}">${options.map(([v,t])=>`<option value="${v}">${label(v,t)}</option>`).join('')}</select></label>`;
 const action=(key,attrs='',tone='secondary')=>`<button class="workspace-button dui-btn ${tone==='primary'?'dui-btn-primary':'dui-btn-ghost'}" data-ui-kit data-tone="${tone}" type="button" ${attrs}>${label(key)}</button>`;
 return `<form class="community-editor" data-ui-kit data-community-editor novalidate>
 <div class="community-error-summary" data-editor-errors role="alert" tabindex="-1" hidden></div>
 <div class="community-editor-notice"><p data-editor-status role="status"></p><a class="workspace-button dui-btn dui-btn-primary" data-ui-kit data-tone="primary" data-editor-login hidden></a></div>
 <fieldset class="community-editor-section"><legend>${label('basic')}</legend>
 <div class="community-editor-fields community-editor-fields--identity">${input('title')}${select('sourceLocale',[['zh','简体中文'],['zh-tw','繁體中文（台灣）'],['zh-hk','繁體中文（香港）'],['ja','日本語'],['en','English']])}</div>
 <label><span>${label('summary')}</span><textarea class="workspace-control dui-textarea" data-ui-kit name="summary" rows="3" maxlength="1000"></textarea></label>
 <div class="community-editor-fields">${input('organizer')}${input('organizerUrl','url',2000)}</div>${input('sourceUrl','url',2000)}<p class="community-field-help">${label('sourceHelp')}</p>
 <p class="community-field-help">${label('publicHelp','标题、简介、主办方、来源和介绍将公开展示。仅根据可核对的公告填写，未公布的信息请保留待定。')}</p>
 </fieldset>
 <div data-activity-fields>
 <fieldset class="community-editor-section"><legend>${label('schedule')}</legend>
 <div class="community-editor-fields">${select('category',[['new-year','拜年祭'],['support','应援企划'],['meetup','同好聚会'],['convention','同人展'],['other','其他']])}${select('mode',[['online','线上'],['offline','线下'],['hybrid','线上＋线下']])}${select('scheduleKind',[['undated','日期待定'],['allDay','全天／多日'],['timed','具体时刻']])}${input('timeZone')}</div>
 <div data-schedule-dates class="community-editor-fields">${input('startDate','date')}${input('endDate','date')}</div><div data-schedule-times class="community-editor-fields">${input('startLocal','datetime-local')}${input('endLocal','datetime-local')}</div>
 <div class="community-editor-fields" data-repeated-times>${select('disambiguation',[['earlier','夏令时重复时刻：第一次'],['later','夏令时重复时刻：第二次']])}${select('endDisambiguation',[['earlier','夏令时重复时刻：第一次'],['later','夏令时重复时刻：第二次']])}</div>
 <fieldset class="community-location-fields" hidden><legend>${label('location','举办地点')}</legend><p class="community-field-help">${label('locationHelp','线下或混合活动选择国家／地区和城市；场馆、街道和门牌号手动填写。线上活动无需地点，日程时区仍须确认。')}</p>
 ${select('locationPrecision',[['catalog','从地点目录选择'],['manual','目录缺少城市，手动填写'],['pending','地点待公布']])}
 <div class="community-editor-fields">${select('country',[['','—']])}${select('subdivisionCode',[['','—']])}${select('cityId',[['','—']])}</div>
 <label data-manual-city hidden><span>${label('city')}</span><input class="workspace-control dui-input" data-ui-kit name="city" maxlength="100"></label>
 <p class="community-field-help">${label('locationNamesHelp','支持中文与原名搜索。中文名称来自公开地名目录；缺少中文译名时显示原名。')}</p><p data-location-timezone class="community-field-help" hidden></p>${action('useLocationZone','data-location-use-zone hidden','quiet')}<p data-location-status class="community-field-help" role="status"></p>${action('retry','data-location-retry hidden','quiet')}

 ${input('venue','text',500)}</fieldset>
 <div class="community-editor-fields">${select('eventStatus',[['scheduled','正常安排'],['postponed','延期'],['cancelled','取消']])}${input('changeNote','text',2000)}</div>
 </fieldset>
 <fieldset class="community-editor-section"><legend>${label('deadlines')}</legend><div data-editor-deadlines></div>${action('addDeadline','data-add-deadline','quiet')}</fieldset>
 <fieldset class="community-editor-section"><legend>${label('association')}</legend><div class="community-editor-fields"><label><span>${label('seriesId')}</span><select class="workspace-control dui-select" data-ui-kit name="seriesId"><option value="">—</option></select></label>${input('edition')}</div>${input('proposedSeries')}
 <div class="community-field-heading">${label('links')}</div><div data-editor-links></div>${action('addLink','data-add-link','quiet')}
 <label><span>${label('contact')}</span><textarea class="workspace-control dui-textarea" data-ui-kit name="contact" rows="2" maxlength="2000"></textarea></label>
 <p class="community-field-help">${label('contactHelp','联系方式选填，仅供管理员审核。审核进度会通过站内通知反馈，请勿填写报名者或其他人的私人资料。')}</p>
 </fieldset></div>
 <fieldset class="community-editor-section"><legend>${label('body')}</legend><div class="community-editor-toolbar"><div class="community-editor-format"><button class="workspace-button dui-btn dui-btn-ghost" data-ui-kit data-tone="quiet" type="button" data-insert="heading" aria-label="${label('heading')}">H2</button><button class="workspace-button dui-btn dui-btn-ghost" data-ui-kit data-tone="quiet" type="button" data-insert="subheading" aria-label="${label('subheading')}">H3</button><button class="workspace-button dui-btn dui-btn-ghost" data-ui-kit data-tone="quiet" type="button" data-insert="bold" aria-label="${label('bold')}">B</button>${action('quote','data-insert="quote"','quiet')}${action('list','data-insert="list"','quiet')}${action('linkFormat','data-insert="link"','quiet')}${action('preview','data-editor-preview')}</div><div class="community-editor-blocks">${action('highlightsBlock','data-insert="highlights"','secondary')}${action('scheduleBlock','data-insert="scheduleTable"','secondary')}${action('participationBlock','data-insert="participation"','secondary')}${action('lineupBlock','data-insert="lineup"','secondary')}${action('faq','data-insert="faq"','secondary')}${action('notesBlock','data-insert="notes"','secondary')}</div></div><textarea class="workspace-control dui-textarea" data-ui-kit name="body" aria-label="${label('body')}" rows="14" maxlength="100000"></textarea><div data-editor-preview-body class="wiki-reader wiki-prose" hidden></div></fieldset>
 <fieldset class="community-editor-section"><legend>${label('media')}</legend><p class="community-field-help">${label('mediaHelp')}</p><div data-editor-media></div><input data-editor-file type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.avif" multiple hidden>${action('upload','data-upload-image')}</fieldset>
 <footer class="community-editor-actions">${action('save','data-editor-save')}${action('submit','data-editor-submit','primary')}${action('publish','data-editor-publish hidden','primary')}${action('withdraw','data-editor-withdraw hidden')}${action('exportDraft','data-editor-export','quiet')}</footer>
 </form>`;
}

export function initCommunityEditor(root,options={}){
 const c={chooseLocation:'请选择',locationError:'地点目录无法读取，输入已保留。请重试。',locationLoading:'正在读取地点目录…',locationSearchMore:'可输入城市名称缩小范围，或先选择省／州。',locationNoResults:'没有匹配的地点。可调整搜索，或使用手动填写城市。',all:'全部',city:'城市',login:'登录后保存或提交',loading:'正在读取…',saved:'草稿已保存',submitted:'已提交审核，可在创作者中心查看进度',published:'已发布',withdrawn:'已撤回待审',error:'请求未完成，输入已保留',requestError:'请求未完成，输入已保留。可重试或导出草稿。',invalidContent:'请检查标题、主办方、公开来源、有效日程以及素材署名和使用说明。',versionConflict:'账号或云端版本已变化。输入已保留，请导出草稿并重新读取比较。',accountChanged:'账号已变化，当前输入已保留在原账号草稿中。请重新打开编辑器。',restoreLocal:'发现未提交的本机输入，是否恢复？',remove:'移除',poster:'主海报',bodyImage:'正文图片',alt:'图片说明',author:'作者署名',sourceTitle:'来源名称',sourceUrl:'来源链接',rightsBasis:'使用依据',rightsEvidence:'授权说明（仅供审核）',original:'投稿者原创',authorized:'获得授权',official:'官方公开素材',insertImage:'插入正文',label:'显示名称',url:'参与链接',registration:'报名截止',submission:'征集截止',supportDeadline:'应援征集截止',deadlines:'截止点类型',scheduleKind:'日期类型',startDate:'截止日期',startLocal:'截止时间',timeZone:'举办地／组织方时区',allDay:'日期',timed:'具体时刻',uploaded:'图片已暂存，请保存草稿',localConflict:'本机输入基于其他云端版本，请导出并重新读取比较',recoveredConflict:'已找回创建结果，但草稿后来有更新，请重新读取比较',invalidTime:'请填写有效时间',dstGap:'当地时间处于夏令时跳时，请选择有效时刻',earlier:'重复时刻：第一次',later:'重复时刻：第二次',deadlineDisambiguation:'截止时间重复时刻',requiredField:'请填写此项',invalidLink:'请填写有效的 HTTPS 链接',invalidZone:'请选择有效的举办地／组织方时区',invalidDate:'请填写有效日期',endBeforeStart:'结束不得早于开始',checkFields:'请检查以下内容',dirty:'有未保存的修改',requiredHelp:'带 * 的内容在提交前需要填写；保存草稿可留空。',...options.copy};
 const $=s=>root.querySelector(s),field=name=>root.elements.namedItem(name),say=value=>{const target=$('[data-editor-status]');if(value===c.loading)setLoadingStatus(target,value);else target.textContent=value;};
 const base=String(options.apiBase||(options.admin?location.origin:'https://api.kamitsubaki.wiki')).replace(/\/$/,''),prefix='/api/'+(options.admin?'admin/':'')+'community-activities';
 let owner=null,operationId=options.operationId||crypto.randomUUID(),revisionId=null,version=null,activityId=null,baseVersion=null,seriesId=null,status='draft',media=[],deadlines=[],originalSchedule=null,busy=false,locked=false,dirty=false,sessionGeneration=0;
 const element=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;if(['input','select','textarea'].includes(tag)){n.className='workspace-control dui-'+(tag==='select'?'select':tag==='textarea'?'textarea':'input');n.dataset.uiKit='';}if(tag==='button'){n.className='workspace-button dui-btn dui-btn-ghost';n.dataset.uiKit='';n.dataset.tone='quiet';}return n;};
 const button=(label,handler)=>{const n=element('button',label);n.type='button';n.onclick=handler;return n;};
 const request=async(path,method='GET',body)=>{const r=await fetch(base+prefix+path,{method,credentials:'include',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify({...body,accountId:owner}):undefined});let data;try{data=await r.json();}catch{throw Object.assign(Error(c.error),{status:r.status});}if(!r.ok){if(r.status===401){const a=$('[data-editor-login]');a.hidden=false;a.textContent=c.login;a.href=options.loginUrl||'/auth/sign-in';}const localized=options.locale&&!options.locale.startsWith('zh')?(r.status===401?c.login:r.status===409?c.versionConflict:r.status===400?c.invalidContent:c.requestError):data.error?.message||c.requestError;throw Object.assign(Error(localized),{status:r.status});}return data;};
 const option=(select,value,label)=>{const o=element('option',label);o.value=value;select.append(o);};
 const setSeriesOptions=items=>{const select=field('seriesId'),selected=select.value;select.replaceChildren();option(select,'','—');for(const s of items)option(select,s.id,s.title||s.draft?.title||s.id);select.value=selected;};
 const picker=options.locationPicker?.(root,{apiBase:base,locale:options.locale,copy:c});
 const timezones=element('datalist');timezones.id='community-zones-'+crypto.randomUUID();for(const z of ['UTC',...Intl.supportedValuesOf('timeZone')]){const o=element('option');o.value=z;timezones.append(o);}field('timeZone').setAttribute('list',timezones.id);root.append(timezones);
 const DateTime=window.CommunityDateTime;
 const wallValue=time=>time.toISO({includeOffset:false,suppressSeconds:true,suppressMilliseconds:true}).replace(/\.0+$/,'').replace(/(\.\d*?[1-9])0+$/,'$1');
 const localValue=(at,timeZone)=>{if(!at)return '';const time=DateTime.fromISO(at,{zone:timeZone});if(!time.isValid)throw Error(c.invalidTime);return wallValue(time);};
 const utcValue=(value,timeZone,choice='earlier')=>{
  if(!value)return '';if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(value))throw Error(c.invalidTime);
  const time=DateTime.fromISO(value,{zone:timeZone});if(!time.isValid)throw Error(c.invalidTime);if(wallValue(time)!==value)throw Error(c.dstGap);
  const matches=time.getPossibleOffsets().sort((a,b)=>a.toMillis()-b.toMillis());return (choice==='later'?matches.at(-1):matches[0]).toUTC().toISO();
 };
 // Infer each saved instant independently so an unrelated edit cannot move a repeated local time.
 const savedChoice=(at,timeZone)=>at&&utcValue(localValue(at,timeZone),timeZone)!==new Date(at).toISOString()?'later':'earlier';
 const readSchedule=(kind,dateStart,dateEnd,timeStart,timeEnd,zone,startChoice='earlier',endChoice='earlier')=>{const timeZone=zone||field('timeZone').value||'Asia/Shanghai';if(kind==='undated')return {kind,timeZone};if(kind==='allDay')return {kind,timeZone,startDate:dateStart,endDate:dateEnd||dateStart};return {kind,timeZone,startAt:utcValue(timeStart,timeZone,startChoice),endAt:utcValue(timeEnd,timeZone,endChoice)};};
 const readContent=()=>{
  const content={};for(const name of ['title','summary','body','organizer','organizerUrl','sourceUrl','contact','category','mode','country','city','venue','eventStatus','changeNote','seriesId','edition','proposedSeries','sourceLocale'])content[name]=field(name).value;
  Object.assign(content,picker?.read()||{locationPrecision:'legacy'});
  if(content.mode==='online'){for(const key of ['country','city','cityId','subdivisionCode','subdivision','venue'])content[key]='';content.locationPrecision='legacy';}
  content.media=media.map(ref=>{const {previewUrl,...r}=ref;return r;});
  content.schedule=readSchedule(field('scheduleKind').value,field('startDate').value,field('endDate').value,field('startLocal').value,field('endLocal').value,field('timeZone').value,field('disambiguation').value,field('endDisambiguation').value);
  content.deadlines=[...$('[data-editor-deadlines]').children].map(row=>({id:row.dataset.pointId,type:row.querySelector('[data-deadline-type]').value,label:row.querySelector('[data-deadline-label]').value,schedule:readSchedule(row.querySelector('[data-deadline-kind]').value,row.querySelector('[data-deadline-date]').value,'',row.querySelector('[data-deadline-time]').value,'',row.querySelector('[data-deadline-zone]').value,row.querySelector('[data-deadline-disambiguation]').value)}));
  content.links=[...$('[data-editor-links]').children].map(row=>({...JSON.parse(row.dataset.linkMetadata||'{}'),label:row.querySelector('[data-link-label]').value,url:row.querySelector('[data-link-url]').value}));
  if(originalSchedule)content.originalSchedule=originalSchedule;return content;
 };
 const storageKey=()=>owner?'community-editor:v1:'+owner+':'+(seriesId||revisionId||operationId):null;
 const snapshot=()=>{let content=null;try{content=readContent();}catch{}const rawFields={};for(const n of root.elements)if(n.name)rawFields[n.name]=n.value;return {owner,content,rawFields,media:structuredClone(media),rawDeadlines:[...$('[data-editor-deadlines]').children].map(row=>({id:row.dataset.pointId,type:row.querySelector('[data-deadline-type]').value,label:row.querySelector('[data-deadline-label]').value,kind:row.querySelector('[data-deadline-kind]').value,date:row.querySelector('[data-deadline-date]').value,time:row.querySelector('[data-deadline-time]').value,timeZone:row.querySelector('[data-deadline-zone]').value,disambiguation:row.querySelector('[data-deadline-disambiguation]').value})),links:[...$('[data-editor-links]').children].map(row=>({...JSON.parse(row.dataset.linkMetadata||'{}'),label:row.querySelector('[data-link-label]').value,url:row.querySelector('[data-link-url]').value})),originalSchedule,revisionId,version,activityId,baseVersion,operationId,seriesId,updatedAt:Date.now()};};
 const retain=()=>{if(!owner||locked)return;dirty=true;options.onStateChange?.({...getState(),dirty});try{localStorage.setItem(storageKey(),JSON.stringify(snapshot()));}catch{}};
 const setControls=()=>{for(const n of root.querySelectorAll('input,select,textarea,button'))n.disabled=busy||locked;for(const s of ['[data-editor-save]','[data-editor-submit]','[data-editor-publish]','[data-editor-withdraw]','[data-upload-image]']){const b=$(s);if(b)b.disabled=busy||locked||!owner;}if($('[data-editor-export]'))$('[data-editor-export]').disabled=busy;$('[data-editor-preview]').disabled=busy;$('[data-editor-withdraw]').hidden=status!=='pending'||options.series;$('[data-editor-submit]').hidden=Boolean(options.admin||options.series);$('[data-editor-publish]').hidden=!options.admin;picker?.setDisabled(busy||locked);};
 const ambiguous=(value,timeZone)=>{try{return Boolean(value)&&utcValue(value,timeZone,'earlier')!==utcValue(value,timeZone,'later');}catch{return false;}};
 const renderSchedule=()=>{
  const timed=field('scheduleKind').value==='timed',zone=field('timeZone').value;
  $('[data-schedule-dates]').hidden=field('scheduleKind').value!=='allDay';$('[data-schedule-times]').hidden=!timed;
  const start=timed&&ambiguous(field('startLocal').value,zone),end=timed&&ambiguous(field('endLocal').value,zone);
  field('disambiguation').closest('label').hidden=!start;field('endDisambiguation').closest('label').hidden=!end;$('[data-repeated-times]').hidden=!start&&!end;
 };

 const labeled=(control,text)=>{const label=element('label');label.append(element('span',text),control);return label;};
 const addLink=(data={})=>{
  const row=element('div');row.className='community-editor-row';row.dataset.linkMetadata=JSON.stringify(data);
  const label=element('input');label.dataset.linkLabel='';label.placeholder=c.label;label.value=data.label||'';
  const url=element('input');url.type='url';url.dataset.linkUrl='';url.placeholder='https://';url.value=data.url||'';
  const role=element('select');for(const [value,text]of [['other',c.otherLink||'其他'],['registration',c.registrationLink||'报名'],['submission',c.submissionLink||'投稿'],['live',c.liveLink||'直播'],['replay',c.replayLink||'回放']])option(role,value,text);role.value=data.role||'other';
  const primary=element('input');primary.type='checkbox';primary.checked=!!data.primary;
  const starts=element('input'),ends=element('input');starts.dataset.linkStarts='';ends.dataset.linkEnds='';starts.value=data.startsAt||'';ends.value=data.endsAt||'';starts.placeholder=ends.placeholder='2026-10-25T18:00:00+08:00';
  const sync=()=>{row.dataset.linkMetadata=JSON.stringify({...data,role:role.value,primary:primary.checked,startsAt:starts.value,endsAt:ends.value});};
  for(const control of [role,primary,starts,ends])control.addEventListener('input',sync);
  row.append(labeled(label,c.label),labeled(url,c.url),labeled(role,c.linkRole||'链接用途'),labeled(primary,c.linkPrimary||'作为主参与入口'),labeled(starts,c.linkStarts||'生效时间（含时区，可留空）'),labeled(ends,c.linkEnds||'失效时间（含时区，可留空）'),button(c.remove,()=>{row.remove();retain();}));$('[data-editor-links]').append(row);
 };
 const addDeadline=(d={})=>{
  const row=element('div');row.className='community-editor-row';row.dataset.pointId=d.id||crypto.randomUUID();
  const type=element('select');type.dataset.deadlineType='';type.setAttribute('aria-label',c.deadlines||'Deadline type');for(const t of ['registration','submission','support'])option(type,t,t==='support'?c.supportDeadline:c[t]);type.value=d.type||'registration';
  const label=element('input');label.dataset.deadlineLabel='';label.placeholder=c.label;label.value=d.label||'';
  const kind=element('select');kind.dataset.deadlineKind='';kind.setAttribute('aria-label',c.scheduleKind||'Date type');for(const t of ['allDay','timed'])option(kind,t,c[t]);kind.value=d.schedule?.kind||'allDay';
  const date=element('input');date.type='date';date.dataset.deadlineDate='';date.setAttribute('aria-label',c.startDate||'Deadline date');date.value=d.schedule?.startDate||'';
  const zone=element('input');zone.dataset.deadlineZone='';zone.setAttribute('aria-label',c.timeZone||'Deadline timezone');zone.setAttribute('list',timezones.id);zone.placeholder=c.timeZone||'IANA timezone';zone.value=d.schedule?.timeZone||field('timeZone').value||'Asia/Shanghai';
  const time=element('input');time.type='datetime-local';time.step='any';time.dataset.deadlineTime='';time.setAttribute('aria-label',c.startLocal||'Deadline time');time.value=d.schedule?.startAt?localValue(d.schedule.startAt,zone.value):'';
  const choice=element('select');choice.dataset.deadlineDisambiguation='';choice.setAttribute('aria-label',c.deadlineDisambiguation);for(const v of ['earlier','later'])option(choice,v,c[v]);choice.value=d.disambiguation||savedChoice(d.schedule?.startAt,zone.value);
  const sync=()=>{date.closest('label').hidden=kind.value!=='allDay';time.closest('label').hidden=kind.value!=='timed';choice.closest('label').hidden=kind.value!=='timed'||!ambiguous(time.value,zone.value);};kind.onchange=sync;time.oninput=zone.oninput=sync;
  row.append(labeled(type,c.deadlines),labeled(label,c.label),labeled(kind,c.scheduleKind),labeled(date,c.startDate),labeled(time,c.startLocal),labeled(zone,c.timeZone),labeled(choice,c.deadlineDisambiguation),button(c.remove,()=>{row.remove();retain();}));$('[data-editor-deadlines]').append(row);sync();
 };

 const renderMedia=()=>{const list=$('[data-editor-media]');list.replaceChildren();for(const ref of media){const row=element('section');row.className='community-editor-media';const img=element('img');img.src=ref.src||base+prefix+'/assets/'+ref.assetId;img.alt=ref.alt||'';img.loading='lazy';row.append(img);const fields=element('div');
   const role=element('select');option(role,'poster',c.poster);option(role,'body',c.bodyImage);role.value=ref.role;role.dataset.mediaRole='';role.onchange=()=>{ref.role=role.value;retain();};fields.append(labeled(role,c.media||'图片用途'));
   for(const key of ['alt','author','sourceTitle','sourceUrl','rightsEvidence']){const l=element('label',c[key]);const input=element('input');input.type=key==='sourceUrl'?'url':'text';input.value=ref[key]||'';input.oninput=()=>{ref[key]=input.value;retain();};l.append(input);fields.append(l);}
   const basis=element('select');option(basis,'','—');for(const k of ['original','authorized','official'])option(basis,k,c[k]);basis.value=ref.rightsBasis||'';basis.dataset.mediaBasis='';basis.onchange=()=>{ref.rightsBasis=basis.value;retain();};
   const tools=[labeled(basis,c.rightsBasis),button(c.insertImage,()=>{const area=field('body'),token=ref.src||'/_private/community-assets/'+ref.assetId;area.setRangeText(`\n![${ref.alt}](${token})\n`,area.selectionStart,area.selectionEnd,'end');area.focus();retain();})];
   if(typeof options.openImageEditor==='function'){
    tools.push(button(c.cropImage||'裁剪 / 打码',()=>run(async()=>{const src=ref.src||base+prefix+'/assets/'+ref.assetId;const resp=await fetch(src,{credentials:'include'});if(!resp.ok)throw Error(c.error);const blob=await resp.blob();const origFile=new File([blob],(ref.alt||'poster')+'.'+(blob.type.split('/')[1]||'png'),{type:blob.type||'image/png'});const edited=await options.openImageEditor(origFile,{locale:options.locale,defaultRatio:ref.role==='poster'?'16:9':'free'});if(!edited?.edited||!edited.file)return;const uploaded=await uploadSingleFile(edited.file);const oldToken='/_private/community-assets/'+ref.assetId,newToken='/_private/community-assets/'+uploaded.id;ref.assetId=uploaded.id;delete ref.src;if(field('body').value.includes(oldToken))field('body').value=field('body').value.split(oldToken).join(newToken);renderMedia();retain();say(c.uploaded);})));
   }
   tools.push(button(c.remove,()=>{media=media.filter(r=>r!==ref);renderMedia();retain();}));
   fields.append(...tools);row.append(fields);list.append(row);}}
 ;
 const getState=()=>({owner,revisionId,version,activityId,baseVersion,seriesId,status,operationId});
 const clearErrors=()=>{const summary=$('[data-editor-errors]');summary.hidden=true;summary.replaceChildren();root.querySelectorAll('[data-field-error]').forEach(n=>n.remove());root.querySelectorAll('[aria-invalid]').forEach(n=>{n.removeAttribute('aria-invalid');n.removeAttribute('aria-describedby');});};
 const validate=(strict)=>{
  clearErrors();const errors=[];
  const error=(control,message)=>{if(!control||errors.some(e=>e.control===control))return;errors.push({control,message});};
  const required=control=>{if(!control.value.trim())error(control,c.requiredField);};
  const validUrl=control=>{if(!control.value)return;try{const u=new URL(control.value);if(u.protocol!=='https:'||u.username||u.password)throw Error();}catch{error(control,c.invalidLink);}};
  if(strict){required(field('title'));if(!options.series){for(const key of ['summary','organizer','sourceUrl'])required(field(key));if(picker&&field('mode').value!=='online'&&field('locationPrecision').value!=='pending'){required(field('country'));required(field(field('locationPrecision').value==='manual'?'city':'cityId'));}if(field('eventStatus').value!=='scheduled')required(field('changeNote'));}}
  for(const key of ['organizerUrl','sourceUrl'])validUrl(field(key));
  root.querySelectorAll('[data-link-url],.community-editor-media input[type=url]').forEach(validUrl);
  for(const row of $('[data-editor-links]').children){
   const start=row.querySelector('[data-link-starts]'),end=row.querySelector('[data-link-ends]');
   for(const control of [start,end])if(control.value&&(!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(control.value)||!Number.isFinite(Date.parse(control.value))))error(control,c.invalidTime);
   if(start.value&&end.value&&Date.parse(end.value)<=Date.parse(start.value))error(end,c.endBeforeStart);
  }
  if(!options.series){
   const schedule=(kind,start,end,zone,choice='earlier',endChoice='earlier')=>{
    try{new Intl.DateTimeFormat('en',{timeZone:zone.value}).format();}catch{error(zone,c.invalidZone);return;}
    if(kind==='undated')return;
    if(strict)required(start);
    if(kind==='allDay'){
     for(const n of [start,end].filter(Boolean)){if(n.value&&(!/^\d{4}-\d{2}-\d{2}$/.test(n.value)||!Number.isFinite(Date.parse(n.value))||new Date(n.value).toISOString().slice(0,10)!==n.value))error(n,c.invalidDate);}
     if(start.value&&end?.value&&end.value<start.value)error(end,c.endBeforeStart);
    }else{
     let from,to;try{from=utcValue(start.value,zone.value,choice);}catch(e){error(start,e.message);}
     if(end)try{to=utcValue(end.value,zone.value,endChoice);}catch(e){error(end,e.message);}
     if(from&&to&&Date.parse(to)<=Date.parse(from))error(end,c.endBeforeStart);
    }
   };
   const kind=field('scheduleKind').value;schedule(kind,field(kind==='allDay'?'startDate':'startLocal'),field(kind==='allDay'?'endDate':'endLocal'),field('timeZone'),field('disambiguation').value,field('endDisambiguation').value);
   for(const row of $('[data-editor-deadlines]').children){const kind=row.querySelector('[data-deadline-kind]').value;schedule(kind,row.querySelector(kind==='allDay'?'[data-deadline-date]':'[data-deadline-time]'),null,row.querySelector('[data-deadline-zone]'),row.querySelector('[data-deadline-disambiguation]').value);}
  }
  if(strict)for(const row of root.querySelectorAll('.community-editor-media')){for(const n of row.querySelectorAll('input:not([type=url])'))if(n.parentElement.firstChild?.textContent!==c.rightsEvidence)required(n);const basis=row.querySelector('[data-media-basis]');if(basis)required(basis);}
  if(!errors.length)return;
  const summary=$('[data-editor-errors]'),heading=element('strong',c.checkFields),list=element('ul');summary.append(heading,list);summary.hidden=false;
  for(const entry of errors){const control=entry.control.tomselect?.control_input||entry.control,message=entry.message;if(!control.id)control.id='community-field-'+crypto.randomUUID();const note=element('span',message);note.className='community-field-error';note.dataset.fieldError='';note.id=control.id+'-error';control.setAttribute('aria-invalid','true');control.setAttribute('aria-describedby',note.id);(entry.control.tomselect?.wrapper||control).after(note);const item=element('li'),link=element('a',(control.closest('label')?.querySelector('span')?.textContent||control.getAttribute('aria-label')||c.media||c.checkFields)+' · '+message);link.href='#'+control.id;link.onclick=event=>{event.preventDefault();control.focus();control.scrollIntoView({block:'center'});};item.append(link);list.append(item);}
  summary.focus();throw Error(c.checkFields);
 };
 const syncLocation=()=>{const online=field('mode').value==='online';$('.community-location-fields').hidden=online;if(online)for(const key of ['country','subdivisionCode','cityId'])field(key).tomselect?.close();field('venue').closest('label').hidden=field('locationPrecision').value==='pending';field('changeNote').closest('label').hidden=field('eventStatus').value==='scheduled';const needs=!online&&field('locationPrecision').value!=='pending';for(const name of ['country','cityId','city']){const required=needs&&(name==='country'||name===(field('locationPrecision').value==='manual'?'city':'cityId'));field(name).setAttribute('aria-required',String(required));field(name).tomselect?.control_input.setAttribute('aria-required',String(required));}};field('locationPrecision').addEventListener('change',syncLocation);field('eventStatus').addEventListener('change',syncLocation);field('mode').addEventListener('change',syncLocation);
 const load=(content={},meta={})=>{clearErrors();dirty=false;for(const name of ['title','summary','body','organizer','organizerUrl','sourceUrl','contact','city','country','venue','changeNote','edition','proposedSeries','seriesId'])field(name).value=content[name]||'';field('sourceLocale').value=content.sourceLocale||(['zh','zh-tw','zh-hk','ja','en'].includes(options.locale)?options.locale:'zh');field('category').value=content.category||'other';field('mode').value=content.mode||'online';field('eventStatus').value=content.eventStatus||'scheduled';
  picker?.set(content);
  const schedule=content.schedule||{kind:'undated',timeZone:'Asia/Shanghai'};field('scheduleKind').value=schedule.kind;field('timeZone').value=schedule.timeZone||'Asia/Shanghai';field('startDate').value=schedule.startDate||'';field('endDate').value=schedule.endDate||'';field('startLocal').value=localValue(schedule.startAt,schedule.timeZone);field('endLocal').value=localValue(schedule.endAt,schedule.timeZone);field('disambiguation').value=savedChoice(schedule.startAt,schedule.timeZone);field('endDisambiguation').value=savedChoice(schedule.endAt,schedule.timeZone);originalSchedule=content.originalSchedule||null;renderSchedule();
  $('[data-editor-links]').replaceChildren();for(const link of content.links||[])addLink(link);$('[data-editor-deadlines]').replaceChildren();for(const d of content.deadlines||[])addDeadline(d);media=structuredClone(content.media||[]);renderMedia();revisionId=meta.revisionId||null;version=meta.version??null;activityId=meta.activityId||null;baseVersion=meta.baseVersion??null;seriesId=meta.seriesId||null;status=meta.status||'draft';operationId=meta.operationId||options.operationId||crypto.randomUUID();locked=meta.readOnly||status==='pending'||status==='approved';setControls();syncLocation();say('');options.onStateChange?.({...getState(),dirty});return content;};
 const save=async()=>{validate(false);if(!owner||locked)throw Error(c.login);retain();const content=readContent();let result=options.series?await request('/series'+(seriesId?'/'+seriesId:''),'POST',{content,version}):await request('/drafts','POST',{content,kind:options.kind||'information',revisionId,version,activityId,baseVersion,operationId});if(!options.series&&result.recovered){if(result.version!==1)throw Error(c.recoveredConflict);result=await request('/drafts','POST',{revisionId:result.revisionId,version:result.version,content});}if(options.series)seriesId=result.id;else{revisionId=result.revisionId;activityId=result.id;}version=result.version;status='draft';retain();dirty=false;say(c.saved);options.onStateChange?.({...getState(),dirty});await options.onSaved?.(result);return result;};
 const run=async(action)=>{if(busy)return;busy=true;setControls();try{await action();}catch(e){say(e instanceof TypeError||e.name==='TimeoutError'||e.name==='AbortError'?c.requestError:e.message||c.requestError);retain();}finally{busy=false;setControls();}};
 $('[data-editor-save]').onclick=()=>run(save);
 $('[data-editor-submit]').onclick=()=>run(async()=>{validate(true);await save();const r=await request('/revisions/'+revisionId+'/submit','POST',{version});version=r.version;status='pending';locked=true;dirty=false;say(c.submitted);options.onSubmitted?.(r);});
 $('[data-editor-publish]').onclick=()=>run(async()=>{validate(true);if(options.confirmPublish&&!await options.confirmPublish())return;await save();const r=await request(options.series?'/series/'+seriesId+'/publish':'/revisions/'+revisionId+'/publish','POST',{version});version=r.version;status='approved';locked=true;dirty=false;say(c.published);await options.onPublished?.(r);});
 $('[data-editor-withdraw]').onclick=()=>run(async()=>{const r=await request('/revisions/'+revisionId+'/withdraw','POST',{version});version=r.version;status='withdrawn';locked=false;say(c.withdrawn);});
 $('[data-editor-export]').onclick=()=>{const blob=new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}),href=URL.createObjectURL(blob),a=element('a');a.href=href;a.download='observer-project-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);};
 $('[data-add-link]').onclick=()=>{if($('[data-editor-links]').children.length>=10)return;addLink();retain();};$('[data-add-deadline]').onclick=()=>{if($('[data-editor-deadlines]').children.length>=5)return;addDeadline();retain();};
 const uploadSingleFile=async(rawFile)=>{let file=rawFile;if(typeof options.preprocessFile==='function'){const pre=await options.preprocessFile(rawFile);file=pre?.file||rawFile;if(pre?.strippedGps)say(c.gpsStripped||'已自动无损移除照片 GPS 位置隐私。');}const data=new FormData();data.set('image',file,file.name||'image.png');data.set('metadata',JSON.stringify({accountId:owner}));const r=await fetch(base+prefix+'/assets',{method:'POST',credentials:'include',body:data,signal:AbortSignal.timeout(60000)}),result=await r.json();if(!r.ok)throw Error(result.error?.message||c.error);return result.asset;};
 const handleFiles=async(fileList,{insertToBody=false}={})=>{const list=[...(fileList||[])].filter(Boolean);if(!list.length)return;for(const file of list){const asset=await uploadSingleFile(file);const alt=(file.name||'image').replace(/\.[^.]+$/,'');if(!media.some(ref=>ref.assetId===asset.id))media.push({assetId:asset.id,role:insertToBody?'body':media.some(r=>r.role==='poster')?'body':'poster',alt,author:'',sourceTitle:field('title').value,sourceUrl:'',rightsBasis:'',rightsEvidence:''});if(insertToBody){const area=field('body'),token='/_private/community-assets/'+asset.id;area.setRangeText(`\n![${alt}](${token})\n`,area.selectionStart,area.selectionEnd,'end');area.focus();}}renderMedia();retain();say(c.uploaded);};
 $('[data-upload-image]').onclick=()=>$('[data-editor-file]').click();$('[data-editor-file]').onchange=()=>run(async()=>{const chosen=[...($('[data-editor-file]').files||[])];$('[data-editor-file]').value='';await handleFiles(chosen,{insertToBody:false});});
 field('body').addEventListener('paste',event=>{const imgs=[...(event.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/')||/\.(?:png|jpe?g|webp|gif|heic|heif|avif)$/i.test(f.name||''));if(!imgs.length||!owner||locked)return;event.preventDefault();void run(()=>handleFiles(imgs,{insertToBody:true}));});
 field('body').addEventListener('dragover',event=>{if(event.dataTransfer?.types?.includes('Files'))event.preventDefault();});
 field('body').addEventListener('drop',event=>{const imgs=[...(event.dataTransfer?.files||[])].filter(f=>f.type.startsWith('image/')||/\.(?:png|jpe?g|webp|gif|heic|heif|avif)$/i.test(f.name||''));if(!imgs.length||!owner||locked)return;event.preventDefault();void run(()=>handleFiles(imgs,{insertToBody:true}));});
 $('[data-editor-preview]').onclick=()=>{const preview=$('[data-editor-preview-body]');preview.hidden=!preview.hidden;if(!preview.hidden){const resolvedBody=media.reduce((body,ref)=>body.split('/_private/community-assets/'+ref.assetId).join(ref.src||base+prefix+'/assets/'+ref.assetId),field('body').value),resolvedMedia=media.map(ref=>({...ref,src:ref.src||base+prefix+'/assets/'+ref.assetId}));if(options.renderPreview)options.renderPreview(preview,{body:resolvedBody,media:resolvedMedia,readSnapshot:snapshot});else if(options.renderMarkdown)options.renderMarkdown(preview,resolvedBody,resolvedMedia);else preview.textContent=field('body').value;}};
 root.querySelectorAll('[data-insert]').forEach(b=>b.onclick=()=>{
  const area=field('body'),selected=area.value.slice(area.selectionStart,area.selectionEnd),lang=options.locale==='ja'?'ja':options.locale==='en'?'en':'zh';
  const templates={
   zh:{
    highlights:'\n## 企划看点\n\n- **核心单元**：简述本次企划的主题与内容构成\n- **公开形式**：说明直播、展映或线下互动安排\n',
    scheduleTable:'\n## 时间安排\n\n| 时间 | 环节 | 说明 |\n| --- | --- | --- |\n| 19:00 | 开场 | 签到与导览 |\n| 19:30 | 正篇单元 | 主体活动内容 |\n',
    participation:'\n## 参与方式\n\n1. **报名／预约**：通过上方主参与入口提交登记。\n2. **作品征集**：在截止时间前按规范提交稿件。\n',
    lineup:'\n## 创作者／嘉宾名单\n\n| 担当／组别 | 成员 | 备注 |\n| --- | --- | --- |\n| 企划统筹 | 待补充 | 主催 |\n| 视觉／曲绘 | 待补充 | 海报与宣发 |\n',
    faq:'\n### 常见问题\n\n**Q：参与本次企划需要费用吗？**\nA：请在此填写费用或均摊说明。\n',
    notes:'\n## 注意事项\n\n- 本企划为爱好者自发组织的非官方同人活动。\n- 请遵守场地与直播间礼仪，未经许可请勿商用或盗摄。\n'
   },
   ja:{
    highlights:'\n## 企画の見どころ\n\n- **メイン企画**：テーマと内容の概要\n- **公開形式**：配信・展示・現地交流の案内\n',
    scheduleTable:'\n## タイムテーブル\n\n| 時刻 | プログラム | 内容 |\n| --- | --- | --- |\n| 19:00 | 開場 | 受付・案内 |\n| 19:30 | 本編 | メインプログラム |\n',
    participation:'\n## 参加方法\n\n1. **参加申込**：上部の参加リンクよりお申し込みください。\n2. **作品応募**：締切までに規定に沿ってご提出ください。\n',
    lineup:'\n## 参加者・クレジット\n\n| 担当 | 名前 | 備考 |\n| --- | --- | --- |\n| 主催・進行 | 未定 | 企画運営 |\n| イラスト | 未定 | メインビジュアル |\n',
    faq:'\n### よくある質問\n\n**Q：参加費は必要ですか？**\nA：費用や条件について記載してください。\n',
    notes:'\n## 注意事項\n\n- 本企画はファン有志による非公式企画です。\n- 会場および配信のマナーを守ってご参加ください。\n'
   },
   en:{
    highlights:'\n## Highlights\n\n- **Featured program**: Overview of the project theme and lineup\n- **Format**: Details on livestream or in-person sessions\n',
    scheduleTable:'\n## Schedule\n\n| Time | Session | Details |\n| --- | --- | --- |\n| 19:00 | Doors open | Check-in and intro |\n| 19:30 | Main program | Featured showcase |\n',
    participation:'\n## Participation\n\n1. **Registration**: Sign up via the primary participation button above.\n2. **Submissions**: Send your work before the listed deadline.\n',
    lineup:'\n## Lineup & Credits\n\n| Role | Name | Notes |\n| --- | --- | --- |\n| Organizer | TBA | Project lead |\n| Visual Art | TBA | Key visual |\n',
    faq:'\n### FAQ\n\n**Q: Is registration required?**\nA: Add participation requirements here.\n',
    notes:'\n## Notes\n\n- This is an unofficial fan-organized community project.\n- Please follow venue and livestream guidelines.\n'
   }
  }[lang];
  const snippets={heading:'\n## '+(selected||''),subheading:'\n### '+(selected||''),bold:`**${selected||'重点内容'}**`,quote:'\n> '+(selected||'补充提示说明')+'\n',list:'\n- '+(selected||''),link:`[${selected||'链接名称'}](https://)`,...templates};
  const value=snippets[b.dataset.insert]||'';
  area.setRangeText(value,area.selectionStart,area.selectionEnd,'end');area.focus();area.dispatchEvent(new Event('input',{bubbles:true}));retain();
 });
 field('scheduleKind').onchange=renderSchedule;for(const name of ['startLocal','endLocal','timeZone'])field(name).addEventListener('input',renderSchedule);root.addEventListener('input',event=>{if(!event.target.closest('.ts-control'))retain();});root.addEventListener('change',retain);root.addEventListener('community-location-change',retain);root.onsubmit=e=>e.preventDefault();
 window.addEventListener('beforeunload',event=>{if(dirty&&!locked){event.preventDefault();event.returnValue='';}});
 const requiredKeys=options.series?['title']:['title','summary','organizer','sourceUrl'];
 for(const key of requiredKeys){const n=field(key);n.setAttribute('aria-required','true');const label=n.closest('label')?.querySelector('span');if(label){const mark=element('span',' *');mark.setAttribute('aria-hidden','true');label.append(mark);}}
 const requirements=element('p',c.requiredHelp);requirements.className='community-field-help';root.querySelector('fieldset').prepend(requirements);
 if(options.series){$('[data-activity-fields]').hidden=true;field('organizerUrl').closest('label').hidden=false;}
 load();say(c.loading);
 const ready=(async()=>{try{const session=await request('/session');owner=session.accountId;if(options.admin&&!session.administrator)throw Error(c.login);const result=await request('/series');setSeriesOptions(result.items);say('');setControls();return session;}catch(e){say(e instanceof TypeError||e.name==='TimeoutError'||e.name==='AbortError'?c.login:e.message);const a=$('[data-editor-login]');a.hidden=false;a.textContent=c.login;a.href=options.loginUrl||'/auth/sign-in';setControls();return null;}})();
 const restore=()=>{if(!owner||locked)return;try{const saved=JSON.parse(localStorage.getItem(storageKey())||'null');if(saved?.owner===owner&&(saved.content||saved.rawFields)&&JSON.stringify({rawFields:saved.rawFields,media:saved.media,rawDeadlines:saved.rawDeadlines,links:saved.links})!==JSON.stringify((({rawFields,media,rawDeadlines,links})=>({rawFields,media,rawDeadlines,links}))(snapshot()))&&confirm(c.restoreLocal)){const cloudVersion=version;load(saved.content||{},{revisionId,version:saved.version??version,activityId,baseVersion:saved.baseVersion??baseVersion,seriesId,operationId:saved.operationId||operationId});if(saved.rawFields)for(const [name,value]of Object.entries(saved.rawFields))if(field(name))field(name).value=value;picker?.set({...saved.content,...saved.rawFields});if(saved.media){media=saved.media;renderMedia();}if(saved.rawDeadlines){$('[data-editor-deadlines]').replaceChildren();for(const d of saved.rawDeadlines){addDeadline({id:d.id,type:d.type,label:d.label,disambiguation:d.disambiguation,schedule:{kind:d.kind,startDate:d.date,timeZone:d.timeZone,startAt:saved.content?.deadlines?.find(point=>point.id===d.id)?.schedule?.startAt}});const row=$('[data-editor-deadlines]').lastElementChild;row.querySelector('[data-deadline-time]').value=d.time;}}if(saved.links){$('[data-editor-links]').replaceChildren();for(const link of saved.links)addLink(link);}originalSchedule=saved.originalSchedule||originalSchedule;renderSchedule();syncLocation();dirty=true;options.onStateChange?.({...getState(),dirty});if(saved.version!==cloudVersion)say(c.localConflict);}}catch{}};
 window.addEventListener('kamitsubaki-account-state',event=>{const next=event.detail?.viewer?.userId;if(owner&&['user','guest'].includes(event.detail?.auth)&&next!==owner){retain();sessionGeneration++;locked=true;const message=element('p',c.accountChanged);message.setAttribute('role','status');root.before(message);root.hidden=true;setControls();}});
 return {ready,load,restore,readContent,getSnapshot:snapshot,save,request,setSeriesOptions,getState,isDirty:()=>dirty,dismissChanges:()=>{dirty=false;},setLocked:value=>{locked=value;setControls();}};
}
