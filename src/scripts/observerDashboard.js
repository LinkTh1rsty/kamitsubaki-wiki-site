import {dashboardDay,reminderKey,dashboardShouldOpen,dashboardPreferences} from '../lib/dashboardPolicy.mjs';
import {activityCard,element,getActivities,cachedActivities,observeActivities} from '../lib/activityClient.js';
import {readBoundedJson} from '../lib/boundedJson.mjs';
import {claimFloatingPanel,onFloatingPanelChange} from '../lib/floatingPanels.js';
import {lockModalScroll} from '../lib/modalScroll.mjs';
import {contactIconSvg,copyToClipboard,localizeSiteHref} from '../lib/contactRuntime.mjs';

function noticeTypeLabel(type, locale) {
  const isJa = locale === 'ja';
  const isEn = locale === 'en';
  const isHant = locale === 'zh-tw' || locale === 'zh-hk';
  const key = String(type || 'notice').toLowerCase();
  if (key.includes('maint')) return isEn ? 'Maintenance' : isJa ? 'メンテナンス' : isHant ? '維護通告' : '维护通告';
  if (key.includes('event')) return isEn ? 'Event' : isJa ? '企画・イベント' : isHant ? '企劃活動' : '企划活动';
  if (key.includes('update') || key.includes('site')) return isEn ? 'Update' : isJa ? 'サイト更新' : isHant ? '站點更新' : '站点更新';
  return isEn ? 'Notice' : isJa ? 'お知らせ' : '公告';
}

function normalizeRemoteNotice(item, remoteOrigin) {
  return {
    id: String(item.id || item.slug),
    slug: String(item.slug || item.id),
    title: String(item.title || item.id || ''),
    summary: String(item.summary || ''),
    date: String(item.date || ''),
    type: String(item.type || 'site_update'),
    draft: false,
    pinned: Boolean(item.pinned),
    important: Boolean(item.important ?? (item.pinned && item.autoOpen !== false)),
    reminderVersion: Number(item.reminderVersion || 1),
    ctaLabel: String(item.ctaLabel || ''),
    ctaUrl: String(item.ctaUrl || ''),
    _remote: true,
    _remoteOrigin: remoteOrigin,
  };
}

export function initObserverDashboard(root){
 if(!root||root.dataset.ready)return;root.dataset.ready='true';
 const $=s=>root.querySelector(s),dialog=$('[data-dashboard-dialog]'),launcher=$('[data-dashboard-open]'),scroll=$('[data-dashboard-scroll]'),locale=root.dataset.locale,base=root.dataset.api,c=JSON.parse(root.dataset.copy);
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 let index,noticeId='',indexFlight,section='overview',interacted=false,releaseScroll,closeMotion,openMotion,buttonMotion,restore=true,trigger=launcher,aiFlight,active=true,hashOpened=false,motionVersion=0;
 let preferences=dashboardPreferences(window,root.dataset.preview==='true'),stops=[],controllers=[],generation=0,activitySource='community';
 const lastActivities={community:0,official:0};
 const renderedActivities={community:'',official:''};
 const bodyCache=new Map(),noticeGeneration={value:0};
 const viewport=window.visualViewport;
 // Mobile keyboards can shrink only the visual viewport, leaving dvh unchanged.
 // Keep the composer above that keyboard without changing ordinary tab dimensions.
 function fitKeyboard(){
  const focused=dialog.open&&document.activeElement?.matches('[data-ai-input]');
  const inset=focused&&viewport?.scale===1?Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop):0;
  if(inset>80){dialog.style.setProperty('--dashboard-keyboard-inset',inset+'px');dialog.style.setProperty('--dashboard-visible-height',viewport.height+'px');}
  else{dialog.style.removeProperty('--dashboard-keyboard-inset');dialog.style.removeProperty('--dashboard-visible-height');}
 }
 const fitAfterFocus=()=>queueMicrotask(fitKeyboard);
 viewport?.addEventListener('resize',fitKeyboard);viewport?.addEventListener('scroll',fitKeyboard);
 dialog.addEventListener('focusin',fitKeyboard);dialog.addEventListener('focusout',fitAfterFocus);
 launcher.hidden=false;
 const noticeKey=()=>reminderKey(index?.items?.find(n=>n.id===index.featuredId));
 const acknowledge=()=>{if(!dialog.open)return;const stored=preferences.read();preferences.write({...stored,day:dashboardDay(),...(index?{reminder:noticeKey()}: {})});updateDot();};
 const updateDot=()=>{$('[data-dashboard-dot]').hidden=!noticeKey()||preferences.read()?.reminder===noticeKey();};
 const animate=(node,frames,options)=>{try{const motion=node.animate?.(frames,options);void motion?.finished.catch(()=>{});return motion;}catch{return null;}};
 const stopActivities=()=>{for(const stop of stops)stop();stops=[];for(const controller of controllers)controller.abort();controllers=[];generation++;};
 function close({instant=false,focus=true}={}){
  if(!dialog.open)return;const currentMotion=++motionVersion;interacted=true;restore=focus;openMotion?.cancel();closeMotion?.cancel();buttonMotion?.cancel();stopActivities();
  const finish=()=>{if(currentMotion===motionVersion&&dialog.open)dialog.close();};
  if(instant||reduced()){finish();return;}
  closeMotion=animate(dialog,[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(8px)'}],{duration:160,easing:'cubic-bezier(.23,1,.32,1)'});
  if(closeMotion)void closeMotion.finished.then(finish).catch(()=>{});else finish();
 }
 dialog.addEventListener('close',()=>{
  releaseScroll?.();releaseScroll=null;launcher.setAttribute('aria-expanded','false');stopActivities();openMotion?.cancel();closeMotion?.cancel();dialog.style.removeProperty('opacity');fitKeyboard();
  if(restore){const target=trigger?.isConnected&&trigger.getClientRects().length?trigger:launcher;target.focus({preventScroll:true});}
 });
 dialog.addEventListener('cancel',event=>{event.preventDefault();close({instant:true});});
 dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close({instant:event.detail===0});});
 const updateTabIndicator=({instant=false}={})=>{
  const list=$('[data-dashboard-tablist]'),indicator=$('[data-dashboard-tab-indicator]'),activeTab=$('[data-dashboard-tab="'+section+'"]');
  if(!list||!indicator||!activeTab||!dialog.open)return;
  const listRect=list.getBoundingClientRect(),tabRect=activeTab.getBoundingClientRect();
  if(!tabRect.width)return;
  if(instant)indicator.style.transition='none';
  indicator.style.transform=`translate3d(${tabRect.left-listRect.left}px,0,0)`;
  indicator.style.width=`${tabRect.width}px`;
  indicator.style.opacity='1';
  if(instant){void indicator.offsetWidth;indicator.style.removeProperty('transition');}
 };
 const updateSourceIndicator=({instant=false}={})=>{
  const list=$('[data-dashboard-source-list]'),indicator=$('[data-dashboard-source-indicator]'),activeTab=$('[data-dashboard-source="'+activitySource+'"]');
  if(!list||!indicator||!activeTab||!dialog.open)return;
  const listRect=list.getBoundingClientRect(),tabRect=activeTab.getBoundingClientRect();
  if(!tabRect.width)return;
  if(instant)indicator.style.transition='none';
  indicator.style.transform=`translate3d(${tabRect.left-listRect.left}px,0,0)`;
  indicator.style.width=`${tabRect.width}px`;
  indicator.style.opacity='1';
  if(instant){void indicator.offsetWidth;indicator.style.removeProperty('transition');}
 };
 const syncIndicators=({instant=false}={})=>{updateTabIndicator({instant});updateSourceIndicator({instant});};
 const onResize=()=>syncIndicators({instant:true});
 window.addEventListener('resize',onResize);
 async function select(next,{focus=false}={}){
  if(!$('[data-dashboard-panel="'+next+'"]'))return;const prev=section;section=next;root.dataset.section=next;scroll.dataset.section=next;
  root.querySelectorAll('[data-dashboard-panel]').forEach(n=>{
   const isCurrent=n.dataset.dashboardPanel===next;
   n.hidden=!isCurrent;
   if(isCurrent&&prev!==next&&!reduced()){
    n.classList.remove('is-panel-entering');void n.offsetWidth;n.classList.add('is-panel-entering');
   }
  });
  root.querySelectorAll('[data-dashboard-tab]').forEach(n=>{const chosen=n.dataset.dashboardTab===next;n.setAttribute('aria-selected',String(chosen));n.tabIndex=chosen?0:-1;});
  updateTabIndicator();
  if(next==='overview')updateSourceIndicator({instant:true});
  dialog.scrollTop=0;scroll.scrollTop=0;if(focus)$('[data-dashboard-tab="'+next+'"]').focus({preventScroll:true});
  observeSelected();
  if(next==='announcements')await loadNotice(noticeId||index?.featuredId);
  if(next==='ai'){
   if(document.querySelector('[data-obs-rail]')){
    close({instant:true,focus:false});
    window.dispatchEvent(new CustomEvent('wiki:open-observer'));
    return;
   }
   const status=$('[data-dashboard-ai-status]'),retry=$('[data-dashboard-ai-retry]'),spinner=$('[data-dashboard-ai-skeleton]'),feedback=$('[data-dashboard-ai-feedback]');status.hidden=true;status.textContent='';if(spinner)spinner.hidden=false;retry.hidden=true;
   if(feedback)feedback.hidden=!!$('[data-ai-chat]')?.dataset.aiControllerReady;
   try{await(aiFlight||=import('./aiChatWidget.js').catch(error=>{aiFlight=null;throw error;}));if(!active)return;status.hidden=true;if(spinner)spinner.hidden=true;if(feedback)feedback.hidden=true;if(dialog.open&&section==='ai')$('[data-ai-chat]')?.dispatchEvent(new CustomEvent('ai-widget:open'));}
   catch{status.textContent=c.aiError;status.hidden=false;if(spinner)spinner.hidden=true;if(feedback)feedback.hidden=false;retry.hidden=false;}
  }
 }
 async function open(next='overview',{automatic=false,event}={}){
  motionVersion++;if(!automatic)interacted=true;trigger=automatic?launcher:event?.currentTarget||(document.activeElement===document.body?launcher:document.activeElement)||launcher;restore=true;
  closeMotion?.cancel();closeMotion=null;
  if(!dialog.open){
   claimFloatingPanel('dashboard');dialog.showModal();releaseScroll=lockModalScroll();launcher.setAttribute('aria-expanded','true');
   if(!reduced()&&event?.detail!==0){
    openMotion?.cancel();openMotion=animate(dialog,[{opacity:0,transform:'translateY(12px) scale(.985)'},{opacity:1,transform:'translateY(0) scale(1)'}],{duration:240,easing:'cubic-bezier(.23,1,.32,1)'});
    if(!automatic){buttonMotion?.cancel();buttonMotion=animate(launcher.querySelector('.dashboard-launcher__cards'),[{transform:'rotate(0) scale(1)'},{transform:'rotate(-12deg) scale(.94)',offset:.45},{transform:'rotate(0) scale(1)'}],{duration:120,easing:'ease-out'});launcher.classList.add('is-opening');setTimeout(()=>launcher.classList.remove('is-opening'),240);}
   }
   $('#observer-dashboard-title').focus({preventScroll:true});
  }
  await select(next);if(!dialog.open)return;if(typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(()=>syncIndicators({instant:true}));else syncIndicators({instant:true});acknowledge();void loadActivities();void loadIndex();
 }
 launcher.onclick=event=>dialog.open&&closeMotion?open('overview',{event}):dialog.open?close({instant:event.detail===0}):open('overview',{event});
 root.querySelectorAll('[data-dashboard-close]').forEach(n=>n.onclick=event=>close({instant:event.detail===0}));
 root.querySelectorAll('[data-dashboard-go]').forEach(n=>n.onclick=()=>select(n.dataset.dashboardGo));
 root.querySelectorAll('[data-dashboard-open-observer]').forEach(n=>n.onclick=()=>{close({instant:true,focus:false});window.dispatchEvent(new CustomEvent('wiki:open-observer'));});
 root.querySelectorAll('[data-dashboard-tab]').forEach(tab=>{
  tab.onclick=()=>select(tab.dataset.dashboardTab);
  tab.onkeydown=event=>{const tabs=[...root.querySelectorAll('[data-dashboard-tab]')],i=tabs.indexOf(tab);let next;if(event.key==='ArrowRight')next=(i+1)%tabs.length;else if(event.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;if(next!==undefined){event.preventDefault();void select(tabs[next].dataset.dashboardTab,{focus:true});}};
 });
 function observeSelected(){
  for(const stop of stops)stop();stops=[];
  if(dialog.open&&section==='overview')stops.push(observeActivities($('[data-dashboard-activities="'+activitySource+'"]'),base,'dashboard'));
 }
 function selectSource(source,{focus=false}={}){
  if(!['community','official'].includes(source))return;const changed=activitySource!==source;activitySource=source;
  root.querySelectorAll('[data-dashboard-source-panel]').forEach(panel=>{
   const isCurrent=panel.dataset.dashboardSourcePanel===source;
   panel.hidden=!isCurrent;
   if(isCurrent&&changed&&!reduced()){panel.classList.remove('is-panel-entering');void panel.offsetWidth;panel.classList.add('is-panel-entering');}
  });
  root.querySelectorAll('[data-dashboard-source]').forEach(tab=>{const chosen=tab.dataset.dashboardSource===source;tab.setAttribute('aria-selected',String(chosen));tab.classList.toggle('dui-tab-active',chosen);tab.tabIndex=chosen?0:-1;if(chosen&&focus)tab.focus({preventScroll:true});});
  updateSourceIndicator();
  const all=$('[data-dashboard-view-all]');if(all)all.href=source==='community'?'/'+locale+'/community/activities/':'/'+locale+'/events/?source=official';
  observeSelected();
 }
 root.querySelectorAll('[data-dashboard-source]').forEach(tab=>{
  tab.onclick=()=>selectSource(tab.dataset.dashboardSource);
  tab.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();selectSource(event.key==='Home'?'community':event.key==='End'?'official':activitySource==='community'?'official':'community',{focus:true});};
 });
 function activityState(source,{busy=false,message=''}={}){
  const cards=$('[data-dashboard-activities="'+source+'"]'),panel=$('[data-dashboard-source-panel="'+source+'"]'),skeleton=$('[data-dashboard-activity-skeleton="'+source+'"]'),status=$('[data-dashboard-activity-status="'+source+'"]');
  panel?.setAttribute('aria-busy',String(busy));if(skeleton)skeleton.hidden=!busy||cards.dataset.loaded==='true';status.textContent=message;status.hidden=!message;
 }
 function renderActivities(source,data,{fade=false}={}){
  const cards=$('[data-dashboard-activities="'+source+'"]');
  const items=data.items.slice(0,2),signature=JSON.stringify(items),changed=renderedActivities[source]!==signature;
  if(changed){cards.replaceChildren(...items.map((item,i)=>activityCard(source==='official'?{...item,poster:''}:item,{locale,copy:c,base,placement:'dashboard',compact:source==='community'&&i>0})));renderedActivities[source]=signature;}cards.dataset.loaded='true';
  activityState(source,{message:data.cache?.stale?c.cached+(data.cache.fetchedAt?' · '+c.fetched+' '+new Date(data.cache.fetchedAt).toLocaleString(locale):''):data.items.length?'':c.emptyRange});
  if(changed&&fade&&!reduced())animate(cards,[{opacity:0},{opacity:1}],{duration:180,easing:'cubic-bezier(.23,1,.32,1)'});
  observeSelected();
 }
 async function loadActivities(force=false){
  if(!dialog.open)return;stopActivities();const current=generation;
  await Promise.allSettled(['community','official'].map(async source=>{
   if(!force&&Date.now()-lastActivities[source]<30000){observeSelected();return;}
   const cards=$('[data-dashboard-activities="'+source+'"]'),retry=$('[data-dashboard-activity-retry="'+source+'"]'),params={source,recommend:'1',placement:'dashboard',locale},controller=new AbortController();controllers.push(controller);retry.hidden=true;
   if(cards.dataset.loaded!=='true'){const cached=cachedActivities(base,params);if(cached)renderActivities(source,cached);}
   const cold=cards.dataset.loaded!=='true';activityState(source,{busy:true});
   try{
    const data=await getActivities(base,params,{signal:controller.signal});if(!active||current!==generation||!dialog.open)return;
    renderActivities(source,data,{fade:cold});lastActivities[source]=Date.now();
   }catch(error){if(error.name==='AbortError'||current!==generation)return;activityState(source,{message:c.unavailable});retry.hidden=false;}
  }));
 }
 root.querySelectorAll('[data-dashboard-activity-retry]').forEach(n=>n.onclick=()=>loadActivities(true));

 function renderDynamicContacts(contactCfg){
  const list=$('[data-dashboard-contact-list]');
  if(!list||!contactCfg||!Array.isArray(contactCfg.items)||!contactCfg.items.length)return;
  const helper=$('[data-dashboard-contact-helper]');
  if(helper&&contactCfg.intro)helper.textContent=contactCfg.intro;
  const featured=contactCfg.items.filter(item=>item&&item.featured!==false).slice(0,6);
  const chosen=featured.length?featured:contactCfg.items.slice(0,6);
  const copyLabel=list.dataset.copyLabel||'Copy',copiedLabel=list.dataset.copiedLabel||'Copied';
  list.replaceChildren();
  for(const item of chosen){
   const href=localizeSiteHref(item.href,locale);
   const isExt=/^https?:\/\//i.test(href);
   const isMail=/^mailto:/i.test(href);
   const wrap=document.createElement('div');
   wrap.className='dashboard-contact-card-wrap';

   const card=href?document.createElement('a'):document.createElement('div');
   card.className='dashboard-contact-card';
   if(href&&card instanceof HTMLAnchorElement){
    card.href=href;
    if(isExt){card.target='_blank';card.rel='noopener noreferrer';}
   }
   const iconSpan=document.createElement('span');
   iconSpan.className='dashboard-contacts__icon';
   iconSpan.innerHTML=contactIconSvg(item.icon);
   const textSpan=document.createElement('span');
   textSpan.className='dashboard-contacts__text';
   const titleRow=document.createElement('span');
   titleRow.className='dashboard-contacts__title-row';
   const strong=document.createElement('strong');
   strong.textContent=item.label||'';
   titleRow.append(strong);
   if(item.badge){
    const badge=document.createElement('em');
    badge.className='dashboard-contacts__badge';
    badge.textContent=item.badge;
    titleRow.append(badge);
   }
   textSpan.append(titleRow);
   if(item.handle||item.description){
    const small=document.createElement('small');
    small.textContent=item.handle||item.description;
    textSpan.append(small);
   }
   card.append(iconSpan,textSpan);
   if(href){
    const arrow=document.createElement('span');
    arrow.className='dashboard-contacts__ext';
    arrow.setAttribute('aria-hidden','true');
    arrow.textContent=isExt||isMail?'↗':'→';
    card.append(arrow);
   }
   wrap.append(card);

   if(item.copyText){
    const copyBtn=document.createElement('button');
    copyBtn.type='button';
    copyBtn.className='dashboard-contacts__copy';
    copyBtn.textContent=copyLabel;
    copyBtn.setAttribute('aria-label',`${copyLabel} ${item.copyText}`);
    copyBtn.onclick=async(ev)=>{
     ev.preventDefault();ev.stopPropagation();
     const ok=await copyToClipboard(item.copyText);
     if(!ok)return;
     copyBtn.textContent=copiedLabel;
     copyBtn.dataset.copied='true';
     window.setTimeout(()=>{copyBtn.textContent=copyLabel;delete copyBtn.dataset.copied;},1600);
    };
    wrap.append(copyBtn);
   }
   list.append(wrap);
  }
 }

 function renderNotices(){
  const summary=$('[data-dashboard-notice-summary]'),list=$('[data-dashboard-notice-list]'),recent=$('[data-dashboard-recent-notices]')||summary,count=$('[data-dashboard-notice-count]'),overviewCount=$('[data-dashboard-overview-count]');
  summary.replaceChildren();if(recent!==summary)recent.replaceChildren();list.replaceChildren();
  const totalCount=Math.max(Number(index?.total||0),index.items.length);
  const formattedCount=String(totalCount).padStart(2,'0');
  if(count)count.textContent=formattedCount;
  if(overviewCount){overviewCount.textContent=formattedCount;overviewCount.hidden=!totalCount;}
  if(!index.items.length){summary.append(element('p',c.noNotices,'dashboard-notice-empty'));return;}
  for(const [i,n]of index.items.entries()){
   if(i===0){
    const a=element('button',null,'dashboard-notice-preview is-featured');a.type='button';
    const metaRow=element('div',null,'dashboard-notice-preview__head');
    const tag=element('span',n.draft?c.preview:n.important?c.important:noticeTypeLabel(n.type,locale),'dashboard-notice-pill'+(n.important?' is-important':''));
    metaRow.append(tag);
    if(n.date)metaRow.append(element('time',n.date,'dashboard-notice-date'));
    a.append(metaRow,element('h4',n.title));
    if(n.summary)a.append(element('p',n.summary));
    a.onclick=()=>{noticeId=n.id;void select('announcements');};
    summary.append(a);
   }else if(i<=4){
    const a=element('button',null,'dashboard-notice-preview');a.type='button';
    a.append(element('time',n.date,'dashboard-notice-meta'),element('strong',n.title));
    a.onclick=()=>{noticeId=n.id;void select('announcements');};
    recent.append(a);
   }
   const b=element('button',null,'dashboard-notice-index');b.type='button';
   const idxHead=element('span',null,'dashboard-notice-index__head');
   idxHead.append(element('time',n.date));
   if(n.pinned||n.important){
    idxHead.append(element('em',n.important?c.important:noticeTypeLabel(n.type,locale),'dashboard-notice-index__pin'));
   }
   b.append(idxHead,element('strong',n.title));
   b.onclick=()=>loadNotice(n.id);b.dataset.noticeId=n.id;
   if(noticeId&&noticeId===n.id)b.setAttribute('aria-current','true');
   list.append(b);
  }
 }

 function tryAuto(){
  if(!active)return;
  if(document.documentElement.dataset.sitePopupActive==='true'||document.documentElement.dataset.announcementsAutoOpen==='false')return;
  const stored=preferences.read();if(dashboardShouldOpen({home:root.dataset.home==='true',hash:location.hash,visible:document.visibilityState==='visible',intro:document.documentElement.classList.contains('site-intro-enabled'),interacted,stored,day:dashboardDay(),important:noticeKey()}))void open('overview',{automatic:true});
 }

 function applyRemoteAnnouncements(remoteItems, remoteOrigin, remoteTotal){
  if(!Array.isArray(remoteItems)||!active)return false;
  const seen=new Set();
  const normalized=[];
  for(const item of remoteItems){
   if(!item||typeof item.id!=='string'||seen.has(item.id))continue;
   seen.add(item.id);
   normalized.push(normalizeRemoteNotice(item,remoteOrigin||base));
  }
  if(!normalized.length)return false;
  index={
   items:normalized,
   total:Math.max(Number(remoteTotal||0),normalized.length),
   featuredId:normalized[0]?.id||'',
   preview:false,
   source:'remote',
  };
  preferences=dashboardPreferences(window,root.dataset.preview==='true');
  renderNotices();updateDot();
  if(dialog.open)acknowledge();
  if(section==='announcements'&&dialog.open&&(!noticeId||!normalized.some(n=>n.id===noticeId)))void loadNotice(index.featuredId);
  return true;
 }

 async function fetchRemoteList(origin){
  const previewState=window.__KAMITSUBAKI_ADMIN_PREVIEW__;
  let isPreview=Boolean(previewState?.enabled);
  try{if(!isPreview&&window.sessionStorage.getItem('kamitsubaki:admin-preview:v1')==='draft')isPreview=true;}catch{}
  const cleanOrigin=String((isPreview&&previewState?.apiOrigin)||origin||'').replace(/\/+$/,'');
  if(!cleanOrigin)return null;
  const r=await fetch(`${cleanOrigin}/api/public/v1/announcements?locale=${encodeURIComponent(locale)}&status=published&page=1&pageSize=20${isPreview?'&preview=draft':''}`,{credentials:isPreview?'include':'omit',cache:'no-cache',signal:AbortSignal.timeout(8000)});
  if(!r.ok)return null;
  const env=await readBoundedJson(r,262144);
  if(env?.ok!==true||!Array.isArray(env?.data?.items))return null;
  return {items:env.data.items,total:Number(env?.meta?.pagination?.total||env.data.items.length),origin:cleanOrigin};
 }

 async function loadIndex(force=false){
  if(index&&!force)return index;if(indexFlight)return indexFlight;
  indexFlight=(async()=>{
   try{
    const boot=window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__;
    const remoteOrigin=boot?.apiOrigin||document.body?.dataset?.publicApi||base||'';
    if(Array.isArray(boot?.announcements?.items)&&boot.announcements.items.length&&!force){
     applyRemoteAnnouncements(boot.announcements.items,remoteOrigin,boot.announcements.total);
    }
    const remote=await fetchRemoteList(remoteOrigin).catch(()=>null);
    if(remote&&remote.items.length){
     applyRemoteAnnouncements(remote.items,remote.origin,remote.total);
     return index;
    }
    if(index?.source==='remote'&&index.items.length)return index;
    // Fallback to static bundle index (offline / test harness compatibility)
    const r=await fetch('/'+locale+'/dashboard/announcements.json',{credentials:'omit',cache:'no-cache',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const data=await readBoundedJson(r);if(!Array.isArray(data.items)||!active)throw Error();index={...data,total:data.items.length,source:'static'};
    preferences=dashboardPreferences(window,root.dataset.preview==='true'||!!index.preview);renderNotices();updateDot();if(dialog.open)acknowledge();if(section==='announcements'&&dialog.open)void loadNotice(noticeId||index.featuredId);return index;
   }catch{
    const boot=window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__;
    if(Array.isArray(boot?.announcements?.items)&&boot.announcements.items.length){applyRemoteAnnouncements(boot.announcements.items,boot.apiOrigin,boot.announcements.total);return index;}
    const area=$('[data-dashboard-notice-summary]');area.replaceChildren(element('p',c.noticeError));const retry=element('button',c.retry,'activity-text-action');retry.type='button';retry.onclick=()=>loadIndex(true);area.append(retry);$('[data-dashboard-notice-status]').textContent=c.noticeError;$('[data-dashboard-notice-status]').hidden=false;$('[data-dashboard-notice-retry]').hidden=false;
   }finally{indexFlight=null;tryAuto();}
  })();return indexFlight;
 }

 async function loadNotice(id){
  if(!id){if(!index)await loadIndex();id=index?.featuredId;if(!id){$('[data-dashboard-notice-status]').textContent=c.noNotices;$('[data-dashboard-notice-status]').hidden=false;return;}}
  const matched=index?.items.find(n=>n.id===id);
  if(!matched)return;noticeId=id;const current=++noticeGeneration.value,status=$('[data-dashboard-notice-status]'),body=$('[data-dashboard-notice-body]'),retry=$('[data-dashboard-notice-retry]');status.textContent='';status.hidden=true;retry.hidden=true;const skeleton=$('[data-dashboard-notice-skeleton]');if(skeleton)skeleton.hidden=bodyCache.has(id);body.hidden=true;body.setAttribute('aria-busy','true');
  root.querySelectorAll('[data-notice-id]').forEach(n=>n.setAttribute('aria-current',String(n.dataset.noticeId===id)));
  try{
   let data=bodyCache.get(id);
   if(!data){
    if(matched._remote){
     const previewState=window.__KAMITSUBAKI_ADMIN_PREVIEW__;
     let isPreview=Boolean(previewState?.enabled);
     try{if(!isPreview&&window.sessionStorage.getItem('kamitsubaki:admin-preview:v1')==='draft')isPreview=true;}catch{}
     const origin=(matched._remoteOrigin||base||'').replace(/\/+$/,'');
     const r=await fetch(origin+'/api/public/v1/announcements/'+encodeURIComponent(id)+'?locale='+encodeURIComponent(locale)+(isPreview?'&preview=draft':''),{credentials:isPreview?'include':'omit',signal:AbortSignal.timeout(10000)});
     if(!r.ok)throw Error();
     const env=await readBoundedJson(r,524288);
     const d=env?.data;
     if(!d||typeof d.title!=='string')throw Error();
     data={id:d.id,slug:d.slug||d.id,type:d.type||'site_update',title:d.title,summary:d.summary||'',date:d.date||'',draft:d.status==='draft'||Boolean(d.isDraftPreview),html:d.bodyHtml||'',ctaLabel:d.ctaLabel||'',ctaUrl:d.ctaUrl||''};
    }else{
     const r=await fetch('/'+locale+'/dashboard/announcements/'+encodeURIComponent(id)+'.json',{credentials:'omit',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();data=await readBoundedJson(r,524288);
    }
    bodyCache.set(id,data);
   }
   if(!active||current!==noticeGeneration.value)return;
   body.replaceChildren();
   const headerMeta=element('div',null,'dashboard-notice-stage__meta');
   headerMeta.append(element('span',data.draft?c.preview:noticeTypeLabel(data.type||matched.type,locale),'dashboard-notice-pill'));
   if(data.date)headerMeta.append(element('time',data.date,'dashboard-notice-date'));
   body.append(headerMeta,element('h2',data.title));
   if(data.summary)body.append(element('p',data.summary,'dashboard-notice-lead'));
   const prose=element('div');prose.innerHTML=data.html;body.append(prose);
   const resolvedCta=localizeSiteHref(data.ctaUrl,locale);
   if(resolvedCta&&(resolvedCta.startsWith('/')||/^https?:\/\//i.test(resolvedCta))){const cta=document.createElement('a');cta.href=resolvedCta;cta.className='dashboard-archive dashboard-archive--cta';cta.textContent=data.ctaLabel||resolvedCta;if(/^https?:\/\//i.test(resolvedCta)){cta.target='_blank';cta.rel='noopener noreferrer';}body.append(cta);}
   const archiveLink=$('.dashboard-archive');
   if(archiveLink instanceof HTMLAnchorElement){
    archiveLink.href=`/${locale}/announcements/?highlight=${encodeURIComponent(data.slug||data.id)}`;
   }
   body.hidden=false;body.setAttribute('aria-busy','false');if(skeleton)skeleton.hidden=true;status.textContent='';
   for(const n of prose.querySelectorAll('[id]'))n.id='dashboard-notice-'+id+'--'+n.id;
   for(const a of prose.querySelectorAll('a[href^="#"]'))a.setAttribute('href','#dashboard-notice-'+id+'--'+a.hash.slice(1));
  }catch{if(current===noticeGeneration.value){status.textContent=c.noticeError;status.hidden=false;if(skeleton)skeleton.hidden=true;body.setAttribute('aria-busy','false');retry.hidden=false;}}
 }
 $('[data-dashboard-notice-retry]').onclick=()=>index?loadNotice(noticeId):loadIndex(true);
 if($('[data-dashboard-ai-retry]'))$('[data-dashboard-ai-retry]').onclick=()=>select('ai');
 $('[data-dashboard-search]').onclick=()=>{close({instant:true,focus:false});document.querySelector('[data-search-open]')?.click();};
 root.querySelectorAll('[data-dashboard-search-shortcut]').forEach(btn=>{btn.onclick=()=>{close({instant:true,focus:false});document.querySelector('[data-search-open]')?.click();};});
 const openContact=()=>{if(location.hash!=='#social-contact')return;interacted=true;hashOpened=true;const run=()=>open('tools').then(()=>{const contact=$('[data-dashboard-contact]');$('[data-dashboard-tab=tools]').focus({preventScroll:true});if(contact)scroll.scrollTop+=contact.getBoundingClientRect().top-scroll.getBoundingClientRect().top;dialog.scrollTop=0;});if(document.documentElement.classList.contains('site-intro-enabled'))window.addEventListener('wiki-site-intro-complete',run,{once:true});else void run();};
 const onIntent=event=>{if(event.target.closest?.('[data-site-intro]'))return;if(!dialog.contains(event.target)&&event.target.closest?.('button,a,summary,input'))interacted=true;};
 document.addEventListener('pointerdown',onIntent,true);
 const onBrowse=event=>{if(!dialog.open&&!document.documentElement.classList.contains('site-intro-enabled')&&!event.target.closest?.('[data-site-intro]'))interacted=true;};
 document.addEventListener('wheel',onBrowse,{passive:true});document.addEventListener('touchstart',onBrowse,{passive:true});document.addEventListener('keydown',onBrowse);
 document.addEventListener('click',event=>{const a=event.target.closest?.('a[href]');if(!a)return;const u=new URL(a.href);if(u.origin===location.origin&&u.pathname===location.pathname&&u.hash==='#social-contact'){event.preventDefault();history.pushState(null,'',u);openContact();}else if(dialog.contains(a)&&!a.hash.startsWith('#dashboard-notice-'))close({instant:true,focus:false});});
 document.addEventListener('keydown',event=>{if(dialog.open&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k')close({instant:true,focus:false});},true);
 const stopPanels=onFloatingPanelChange(id=>{if(id!=='dashboard'){interacted=true;close({instant:true,focus:false});}});
 const onSection=event=>{if(dialog.open)void select(event.detail?.section||'overview',{focus:true});};
 const onClose=()=>close({instant:true});
 const onHistory=()=>{if(location.hash==='#social-contact')openContact();else if(hashOpened){hashOpened=false;close({instant:true});}};
 const onPublicBootstrap=(event)=>{
  const detail=event?.detail;
  if(detail?.siteConfig?.contact)renderDynamicContacts(detail.siteConfig.contact);
  if(Array.isArray(detail?.announcements?.items)&&detail.announcements.items.length){
   applyRemoteAnnouncements(detail.announcements.items,detail.apiOrigin,detail.announcements.total);
   tryAuto();
  }
 };
 if(window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__?.siteConfig?.contact){
  renderDynamicContacts(window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__.siteConfig.contact);
 }
 window.addEventListener('wiki-public-bootstrap-ready',onPublicBootstrap);
 window.addEventListener('wiki-dashboard-section',onSection);window.addEventListener('wiki-dashboard-close',onClose);window.addEventListener('hashchange',onHistory);window.addEventListener('popstate',onHistory);
 window.addEventListener('wiki-site-intro-complete',tryAuto);document.addEventListener('visibilitychange',tryAuto);
 const cleanup=()=>{window.removeEventListener('resize',onResize);viewport?.removeEventListener('resize',fitKeyboard);viewport?.removeEventListener('scroll',fitKeyboard);dialog.removeEventListener('focusin',fitKeyboard);dialog.removeEventListener('focusout',fitAfterFocus);active=false;stopActivities();stopPanels();releaseScroll?.();openMotion?.cancel();closeMotion?.cancel();document.removeEventListener('pointerdown',onIntent,true);document.removeEventListener('wheel',onBrowse);document.removeEventListener('touchstart',onBrowse);document.removeEventListener('keydown',onBrowse);window.removeEventListener('wiki-public-bootstrap-ready',onPublicBootstrap);window.removeEventListener('wiki-dashboard-section',onSection);window.removeEventListener('wiki-dashboard-close',onClose);window.removeEventListener('wiki-site-intro-complete',tryAuto);document.removeEventListener('visibilitychange',tryAuto);window.removeEventListener('hashchange',onHistory);window.removeEventListener('popstate',onHistory);};
 document.addEventListener('astro:before-swap',cleanup,{once:true});window.addEventListener('pagehide',event=>{if(event.persisted){close({instant:true,focus:false});stopActivities();releaseScroll?.();releaseScroll=null;}else cleanup();});
 openContact();tryAuto();void loadIndex();
 return {open,close,select};
}
