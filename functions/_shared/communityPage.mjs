import {galleryPreviewMarkup} from '../../src/lib/galleryPreviewImage.mjs';
import {activityDetailMarkup,safeActivityUrl,scheduleText} from '../../src/lib/activityPresentation.mjs';
import {activityCopy} from '../../src/lib/activityCopy.mjs';
import {formatCommunityLocation} from '../../src/lib/communityLocationFormat.mjs';
import {micromark} from 'micromark';
import {gfm,gfmHtml} from 'micromark-extension-gfm';
import {communityCopy} from '../../src/lib/communityCopy.mjs';
import {convertChineseValue,isTraditionalChineseLocale} from '../../src/lib/traditionalChinese.mjs';
const languages=['zh','zh-tw','zh-hk','ja','en'];
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const apiBase=env=>String(env.COMMUNITY_API_URL||env.PUBLIC_COMMUNITY_API_URL||'https://api.kamitsubaki.wiki').replace(/\/$/,'');
const canonical=(locale,kind,id)=>`https://kamitsubaki.wiki/${locale}/community/${kind==='series'?'series':'activities'}/${encodeURIComponent(id)}/`;
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const publicHtmlCache={'Cache-Control':'public, max-age=0, s-maxage=30, must-revalidate','X-Content-Type-Options':'nosniff'};
const edgeHtmlCache={'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'};
const edgeCache=()=>typeof caches!=='undefined'&&caches?.default?caches.default:null;
async function unavailablePage({request,env},locale,kind,status){
 const c=communityCopy(locale),title=status===404?c.notAvailable:c.serviceUnavailable,back=`/${locale}/community/activities/`;
 let html=`<!doctype html><html lang="${escape(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(title)}</title></head><body><main><h1>${escape(title)}</h1><a href="${back}">${escape(c.back)}</a></main></body></html>`;
 try{const asset=await env.ASSETS.fetch(new Request(new URL(`/${locale}/community/${kind==='series'?'series':'activities'}/read/`,request.url)));if(asset.ok){html=await asset.text();html=html.replace(/data-community-document="(activity|series)"/,`data-community-document="${kind}" data-community-unavailable="true" data-community-rendered="true"`).replace(/(<h1\b[^>]*>)[\s\S]*?(<\/h1>)/,(_,a,b)=>a+escape(title)+b).replace(/<title>[^<]*<\/title>/,`<title>${escape(title)}</title>`).replace(/<section\b[^>]*\bdata-community-content\b[^>]*>[\s\S]*?<\/section>/,`<section data-community-content>${kind==='activity'?`<h1>${escape(title)}</h1>`:''}<p role="status">${escape(status===404?c.notAvailable:c.serviceUnavailable)}</p>${status===503?`<a href="${escape(request.url)}">${escape(c.retry)}</a>`:''}</section>`).replace(/<(a|button)\b([^>]*data-community-(?:correct|export)[^>]*)>/g,'<$1$2 hidden>');}}
 catch{}
 return new Response(html,{status,headers:{...noStore,'Content-Type':'text/html; charset=utf-8'}});
}
export async function renderCommunityPage(context,kind='activity'){
 const {request,env,params,waitUntil}=context,locale=String(params.locale||''),id=String(params.id||'');
 if(!languages.includes(locale)||!/^[-a-z0-9]{1,100}$/.test(id))return new Response('Not found',{status:404,headers:noStore});
 const cache=request.method==='GET'?edgeCache():null;
 const cacheKey=cache?new Request(canonical(locale,kind,id),{method:'GET'}):null;
 if(cache&&cacheKey){
  try{const cached=await cache.match(cacheKey);if(cached)return cached;}catch{}
 }
 const templatePath=`/${locale}/community/${kind==='series'?'series':'activities'}/read/`;
 let data,asset;
 try{
  const [response,assetResponse]=await Promise.all([
   fetch(apiBase(env)+'/api/community-activities/'+(kind==='series'?'series/':'items/')+encodeURIComponent(id),{signal:AbortSignal.timeout(10000),cache:'no-store',headers:{Accept:'application/json'}}),
   env.ASSETS.fetch(new Request(new URL(templatePath,request.url))),
  ]);
  if(response.status===404)return unavailablePage(context,locale,kind,404);
  if(!response.ok)throw Error();
  data=await response.json();
  asset=assetResponse;
 }catch{return unavailablePage(context,locale,kind,503);}
 const doc=data?.[kind];
 if(!doc||typeof doc.title!=='string'||!languages.includes(doc.sourceLocale))return unavailablePage(context,locale,kind,503);
 const c=communityCopy(locale),value=v=>doc.sourceLocale==='zh'&&isTraditionalChineseLocale(locale)?convertChineseValue(String(v||''),locale):String(v||'');
 if(!asset||!asset.ok)return new Response('Project template unavailable',{status:503,headers:noStore});
 const facts=[],fact=(label,v)=>{if(v)facts.push(`<div><dt>${escape(label)}</dt><dd>${escape(v)}</dd></div>`);};
 fact(c.organizer,value(doc.organizer),doc.organizerUrl);if(kind==='activity'&&doc.schedule?.kind==='allDay')fact(c.timeZone,doc.schedule.timeZone);if(kind!=='activity'){fact(c.timeZone,doc.schedule?.timeZone);if(doc.status)fact(c.eventStatus,c[doc.status]||doc.status);fact(c.venue,doc.locationPrecision==='pending'?c.pending:formatCommunityLocation(doc,locale,value));}fact(c.edition,value(doc.edition));fact(c.updated,doc.updatedAt?.slice(0,10));if(kind!=='activity')fact(c.changeNote,value(doc.changeNote));if(doc.originalSchedule){const s=doc.originalSchedule;fact(c.originalSchedule,scheduleText({schedule:s},locale,activityCopy(locale)));}
 const times=[];for(const p of data.points||[]){if(kind==='activity')continue;const label=value(p.label)||(p.type==='support'?c.supportDeadline:c[p.type]);fact(label,scheduleText({schedule:p.schedule},locale,activityCopy(locale)));if(p.schedule.kind==='timed')times.push(`<p data-community-local-time="${escape(p.schedule.startAt)}"></p>`);}
 const poster=doc.poster||doc.media?.find(ref=>ref.role==='poster')?.src,body=micromark(value(doc.body),{allowDangerousHtml:false,allowDangerousProtocol:false,extensions:[gfm()],htmlExtensions:[gfmHtml()]}).replace(/<img\b[^>]*>/g,tag=>{const src=tag.match(/\bsrc="([^"]*)"/)?.[1];const ref=(doc.media||[]).find(ref=>escape(ref.src)===src);return ref?tag.replace(/\bsrc="[^"]*"/,galleryPreviewMarkup(ref.src,{api:apiBase(env),sizes:'(max-width:767px) calc(100vw - 32px), 720px'})).replace(/\s*\/?>$/,' loading="lazy">'):'';}).replace(/<a href="(https?:[^\"]+)"/g,'<a target="_blank" rel="noopener noreferrer" href="$1"');
 const links=[...(doc.links||[]),...(doc.sourceUrl?[{label:c.source,url:doc.sourceUrl}]:[]),...(doc.organizerUrl?[{label:c.organizerUrl,url:doc.organizerUrl}]:[])].flatMap(l=>{
  const href=escape(safeActivityUrl(l.url));
  return href?[`<a href="${href}" target="_blank" rel="noopener noreferrer">${escape(value(l.label))}</a>`]:[];
 });
 if(doc.seriesId)links.push(`<a href="/${locale}/community/series/${escape(doc.seriesId)}/">${escape(c.series)}</a>`);
 const credit=(doc.media||[]).map(ref=>{
  const href=escape(safeActivityUrl(ref.sourceUrl));
  return `<p class="community-image-credit">${escape(value(ref.alt))} · ${escape(value(ref.author))} · ${escape(value(ref.sourceTitle))}${href?` · <a href="${href}" target="_blank" rel="noopener noreferrer">${escape(c.source)}</a>`:''}</p>`;
 }).join('');
 const cardMarkup=a=>{const v=value=>a.sourceLocale==='zh'&&isTraditionalChineseLocale(locale)?convertChineseValue(String(value||''),locale):String(value||'');return `<a class="community-card" href="/${locale}/community/activities/${escape(a.id)}/">${a.poster?`<img ${galleryPreviewMarkup(a.poster,{api:apiBase(env),sizes:'(max-width:700px) 90vw, 400px'})} alt="${escape(v(a.title))}" loading="lazy">`:''}<div class="community-card__copy"><span class="community-badge">${escape(a.edition||c[a.status]||'')}</span><h3>${escape(v(a.title))}</h3><p>${escape(v(a.summary))}</p></div></a>`;};
 const current=(data.activities||[]).filter(a=>!['ended','cancelled'].includes(a.status));
 const editions=kind==='series'?`${current.length?`<h2>${escape(c.currentEditions)}</h2><div class="community-card-grid">${current.map(cardMarkup).join('')}</div>`:''}<h2>${escape(c.editions)}</h2><div class="community-card-grid">${(data.activities||[]).map(cardMarkup).join('')}</div>`:'';

 const original=doc.sourceLocale!==locale&&!(doc.sourceLocale==='zh'&&locale.startsWith('zh'))?`<p>${escape(c.originalLanguage)} · ${escape(new Intl.DisplayNames([locale],{type:'language'}).of(doc.sourceLocale))}</p>`:'';
 const markup=kind==='activity'?`<section data-community-content>${activityDetailMarkup(doc,{locale,copy:activityCopy(locale),api:apiBase(env),bodyHtml:body,factsHtml:`<dl class="community-facts entity-info-facts">${facts.join('')}</dl>${times.join('')}`,creditHtml:credit,originalHtml:original,text:value})}</section>`:`<section data-community-content>${poster?`<img class="community-detail-poster" ${galleryPreviewMarkup(poster,{api:apiBase(env),sizes:'(max-width:767px) calc(100vw - 32px), 720px'})} alt="${escape(value(doc.title))}">`:''}<div class="community-detail-overview"><p>${escape(value(doc.summary))}</p>${original}<dl class="community-facts entity-info-facts">${facts.join('')}</dl>${times.join('')}<div class="community-actions">${links.join('')}</div></div><article class="community-detail-body wiki-reader wiki-prose">${body}</article>${credit}${editions}</section>`;
 let html=await asset.text();html=html.replace(/data-community-document="(activity|series)"/,`data-community-document="${kind}" data-community-id="${escape(id)}" data-community-rendered="true" data-community-has-points="${Boolean(data.points?.length&&(doc.schedule?.kind!=='undated'||doc.eventStatus==='postponed'))}"`);
 html=html.replace(/<section\b[^>]*\bdata-community-content\b[^>]*>[\s\S]*?<\/section>/,()=>markup).replace(/(<h1\b[^>]*>)[\s\S]*?(<\/h1>)/,(_,open,close)=>open+escape(value(doc.title))+close);
 const brand=locale==='en'?'Kamitsubaki Observatory Wiki':locale==='ja'?'神椿観測所 Wiki':locale==='zh-tw'||locale==='zh-hk'?'神椿觀測站 Wiki':'神椿观测站 Wiki';
 const title=value(doc.title)+' · '+brand,url=canonical(locale,kind,id);
 if(kind==='activity'&&data.points?.length&&doc.schedule?.kind!=='undated')html=html.replace(/<a data-community-export hidden>/,`<a data-community-export href="${escape(apiBase(env))}/api/community-activities/items/${escape(id)}/calendar.ics?locale=${locale}">`);
 html=html.replace(/<title>[^<]*<\/title>/,()=>`<title>${escape(title)}</title>`).replace(/<meta name="description"[^>]*>/,()=>`<meta name="description" content="${escape(value(doc.summary))}">`).replace(/<meta name="robots"[^>]*>/,'<meta name="robots" content="index, follow, max-image-preview:large">').replace(/<link rel="canonical"[^>]*>/,`<link rel="canonical" href="${url}">`);
 const meta=(attribute,key,v)=>{const markup=`<meta ${attribute}="${key}" content="${escape(v)}">`,pattern=new RegExp(`<meta ${attribute}="${key}"[^>]*>`);html=pattern.test(html)?html.replace(pattern,()=>markup):html.replace('</head>',()=>markup+'</head>');};
 for(const [key,v]of Object.entries({'og:title':title,'og:description':value(doc.summary),'og:url':url,'og:type':kind==='series'?'website':'article',...(poster?{'og:image':poster,'og:image:alt':value(doc.title)}:{})}))meta('property',key,v);
 for(const [key,v]of Object.entries({'twitter:card':poster?'summary_large_image':'summary','twitter:title':title,'twitter:description':value(doc.summary),...(poster?{'twitter:image':poster}:{})}))meta('name',key,v);
 html=html.replace(/<link rel="alternate" hreflang="([^"]+)" href="[^"]+"[^>]*>/g,(_,lang)=>{const mapped=languages.find(l=>l===lang||l==='zh'&&lang==='zh-Hans-CN'||l==='zh-tw'&&lang==='zh-Hant-TW'||l==='zh-hk'&&lang==='zh-Hant-HK');return mapped?`<link rel="alternate" hreflang="${escape(lang)}" href="${canonical(mapped,kind,id)}">`:'';});
 const structured={'@context':'https://schema.org','@type':'WebPage',name:value(doc.title),description:value(doc.summary),url,dateModified:doc.updatedAt,inLanguage:locale,...(poster?{image:poster}:{})};
 html=html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/,()=>`<script type="application/ld+json">${JSON.stringify(structured).replace(/</g,'\\u003c')}</script>`);
 const out=new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8',...publicHtmlCache}});
 if(cache&&cacheKey){
  const cacheable=new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8',...edgeHtmlCache}});
  const put=cache.put(cacheKey,cacheable).catch(()=>{});
  if(typeof waitUntil==='function')waitUntil(put);
 }
 return out;
}
export async function communitySitemap({env}){
 const entries=[];let offset=0;
 try{for(let page=0;page<200;page++){const r=await fetch(apiBase(env)+'/api/community-activities/sitemap?offset='+offset,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const data=await r.json();for(const row of data.items){if(!/^[-a-z0-9]{1,100}$/.test(row.id)||!['activity','series'].includes(row.kind))throw Error();for(const locale of languages)entries.push(`<url><loc>${canonical(locale,row.kind,row.id)}</loc><lastmod>${escape(row.updated_at.slice(0,10))}</lastmod></url>`);}if(data.nextOffset===null)break;if(page===199)throw Error();if(!Number.isInteger(data.nextOffset)||data.nextOffset<=offset)throw Error();offset=data.nextOffset;}}catch{return new Response('Project sitemap unavailable',{status:503,headers:noStore});}
 return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>`,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=30'}});
}
