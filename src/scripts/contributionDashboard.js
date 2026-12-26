import {setLoadingStatus} from '../lib/loadingStatus.mjs';
import {state,refreshAuth} from './accountStore.js';
import {createContextAction} from '../lib/contextAction.js';

const root=document.querySelector('[data-contribution-dashboard]');
if(root){
 const copy=JSON.parse(root.dataset.copy),locale=root.dataset.locale,button=root.querySelector('[data-progress-load]'),results=root.querySelector('[data-progress-results]');
 const request=async(base,path)=>{const response=await fetch(base.replace(/\/$/,'')+path,{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Object.assign(Error(copy.error),{status:response.status});return response.json();};
 const sources=[
  {title:copy.tasks[0],type:'entry',href:`/${locale}/contribute/editor/`},
  {title:copy.tasks[1],type:'article',href:`/${locale}/articles/submit/`},
  {title:copy.tasks[2],type:'gallery',href:`/${locale}/gallery/manage/`},
  {title:copy.tasks[3],type:'timeline',href:`/${locale}/chronicle/submit/`},
  {title:copy.tasks[4],type:'community',href:`/${locale}/community/activities/apply/`},
  {title:copy.tasks[5],type:'community_group',href:`/${locale}/community/groups/apply/`},
 ];
 sources.forEach(source=>{source.load=async()=>{const data=await request(root.dataset.api,'/api/account/contributions?type='+source.type);return data.items.map(item=>({title:item.title,status:item.state,note:item.note,id:item.id,type:item.type}));};});
 const text=(tag,value,parent)=>{const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;};
 button.addEventListener('click',async()=>{
  button.disabled=true;
  results.setAttribute('aria-busy','true');
  const loadingRow=document.createElement('p');
  loadingRow.className='contribution-loading';
  setLoadingStatus(loadingRow,copy.loading||'Loading…');
  results.replaceChildren(loadingRow);
  try{
   await refreshAuth();
   results.replaceChildren();
   if(!state.viewer){
    text('p',state.auth==='unavailable'?copy.serviceUnavailable:copy.loginHint,results);
    if(state.auth!=='unavailable')results.append(createContextAction(copy.login,`/${locale}/account/?returnTo=${encodeURIComponent(location.href)}`,{tone:'primary'}));
    return;
   }
   const outcomes=await Promise.all(sources.map(async source=>{
    try{return {source,items:await source.load(),error:null};}
    catch(error){return {source,items:[],error};}
   }));
   outcomes.sort((a,b)=>Number(b.items.length>0)-Number(a.items.length>0));
   for(const {source,items,error} of outcomes){
    const section=document.createElement('section');
    if(!items.length&&!error)section.dataset.empty='true';
    results.append(section);
    text('h3',`${source.title}${items.length?` (${items.length})`:''}`,section);
    if(error){
     text('p',error.status===401?copy.login:copy.error,section);
     if(error.status===401)section.append(createContextAction(copy.login,`/${locale}/account/?returnTo=${encodeURIComponent(location.href)}`));
     continue;
    }
    if(!items.length){
     text('p',copy.empty,section);
     section.append(createContextAction(copy.open,source.href));
     continue;
    }
    for(const item of items){
     const card=document.createElement('article');
     text('strong',item.title,card);
     text('p',copy.states[item.status]||item.status,card);
     if(item.note)text('p',item.note,card);
     card.append(createContextAction(copy.open,`/${locale}/account/?recordType=${item.type}&record=${encodeURIComponent(item.id)}#creator`));
     section.append(card);
    }
   }
  }finally{button.disabled=false;}
 });
 // Preserve previously shared guide anchors without duplicating the documents.
 const legacy={overview:'contribute/start',editor:'contribute/entry',github:'contribute/entry',files:'contribute/entry',licensing:'contribute/rights',syntax:'develop/content',format:'contribute/entry'};
 const key=location.hash.slice(1).split('--')[0];if(legacy[key])location.replace(`/${locale}/docs/${legacy[key]}/`);
}
