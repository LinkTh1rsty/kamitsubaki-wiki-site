import {articleMetaHTML} from '../../src/lib/articleReaderPresentation.mjs';
import {articleHTML} from '../../src/lib/articleMarkdownRenderer.mjs';

const locales=new Set(['zh','zh-tw','zh-hk','ja','en']);
const origin='https://kamitsubaki.wiki';
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const xml=escape;
const apiBase=env=>String(env.ARTICLE_API_URL||env.PUBLIC_ARTICLE_API_URL||env.PUBLIC_GALLERY_API_URL||'https://api.kamitsubaki.wiki').replace(/\/$/,'');
const canonical=(locale,id)=>`${origin}/${locale}/articles/read/${encodeURIComponent(id)}/`;
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const publicHtmlCache={'Cache-Control':'public, max-age=0, s-maxage=30, must-revalidate','X-Content-Type-Options':'nosniff'};
const edgeHtmlCache={'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'};
const edgeCache=()=>typeof caches!=='undefined'&&caches?.default?caches.default:null;
const errorCopy=(locale,status)=>{
 const isJa=locale==='ja',isEn=locale==='en',isTw=locale==='zh-tw'||locale==='zh-hk';
 const notFound=status===404;
 if(isEn)return {title:notFound?'Article not found':'Article temporarily unavailable',body:notFound?'This article may have been removed or is not publicly available.':'The article service is temporarily unavailable. Please try again later.',back:'Back to articles'};
 if(isJa)return {title:notFound?'記事が見つかりません':'記事を読み込めませんでした',body:notFound?'この記事は削除されたか、現在非公開になっている可能性があります。':'記事サービスが一時的に利用できません。しばらくしてからもう一度お試しください。',back:'記事一覧に戻る'};
 if(isTw)return {title:notFound?'找不到這篇文章':'文章暫時無法載入',body:notFound?'該文章可能已下架、刪除或尚未公開。':'文章服務暫時不可用，請稍後再試。',back:'返回文章專欄'};
 return {title:notFound?'找不到这篇文章':'文章暂时无法加载',body:notFound?'该文章可能已下架、删除或尚未公开。':'文章服务暂时不可用，请稍后再试。',back:'返回文章专栏'};
};
const siteTitleFor=loc=>loc==='en'?'Kamitsubaki Observatory Wiki':loc==='ja'?'神椿観測所 Wiki':loc==='zh-tw'||loc==='zh-hk'?'神椿觀測站 Wiki':'神椿观测站 Wiki';
const renderErrorPage=(locale,status)=>{
 const safeLocale=locales.has(locale)?locale:'zh';
 const c=errorCopy(safeLocale,status);
 const html=`<!doctype html><html lang="${safeLocale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(c.title)} · ${escape(siteTitleFor(safeLocale))}</title><style>body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;background:#0a0a0c;color:#eceef2;font:15px/1.7 system-ui,-apple-system,sans-serif}main{max-width:460px;padding:28px;border:1px solid rgb(255 255 255/.14);border-radius:12px;background:#121318}h1{margin:0 0 10px;font-size:20px}p{margin:0 0 20px;color:#a9b0bd}a{display:inline-flex;align-items:center;padding:10px 16px;border-radius:8px;background:#eceef2;color:#0a0a0c;text-decoration:none;font-weight:600;font-size:14px}@media(prefers-color-scheme:light){body{background:#f7f7f8;color:#14161a}main{background:#fff;border-color:rgb(0 0 0/.12)}p{color:#555d6b}a{background:#14161a;color:#fff}}</style></head><body><main><h1>${escape(c.title)}</h1><p>${escape(c.body)}</p><a href="/${safeLocale}/articles/">${escape(c.back)}</a></main></body></html>`;
 return new Response(html,{status,headers:{...noStore,'Content-Type':'text/html; charset=utf-8'}});
};

export async function renderArticlePage({request,env,params,waitUntil}){
 const locale=String(params.locale||''),id=String(params.id||'');
 if(!locales.has(locale)||!(/^[a-z0-9-]{1,120}$/).test(id))return renderErrorPage(locale,404);
 const cache=request.method==='GET'?edgeCache():null;
 const cacheKey=cache?new Request(canonical(locale,id),{method:'GET'}):null;
 if(cache&&cacheKey){
  try{const cached=await cache.match(cacheKey);if(cached)return cached;}catch{}
 }
 let article,fallback=false,asset;
 try{
  const source=locale.startsWith('zh')?'zh':locale;
  const assetUrl=new URL(`/${locale}/articles/read/`,request.url);
  const [response,assetResponse]=await Promise.all([
   fetch(`${apiBase(env)}/api/articles/items/${encodeURIComponent(id)}?locale=${source}`,{signal:AbortSignal.timeout(10000),cache:'no-store',headers:{Accept:'application/json'}}),
   env.ASSETS.fetch(new Request(assetUrl)),
  ]);
  if(response.status===404)return renderErrorPage(locale,404);
  if(!response.ok)throw Error('Article service unavailable');
  ({article,fallback}=await response.json());
  if(!article||!article.title||!article.body)throw Error('Invalid public article');
  asset=assetResponse;
 }catch{return renderErrorPage(locale,503);}
 if(!asset||!asset.ok)return renderErrorPage(locale,503);
 const title=String(article.title),summary=String(article.summary||article.body.replace(/<[^>]*>|[#*`\[\]{}]/g,' ').replace(/\s+/g,' ').trim().slice(0,180));
 const brand=siteTitleFor(locale),displayTitle=`${title} · ${brand}`,url=canonical(fallback?'zh':locale,id);
 const body=articleHTML(article.body,locale);
 const metadata=articleMetaHTML(article,locale,{fallback});
 let html=await asset.text();
 const replace=(pattern,value)=>{html=html.replace(pattern,()=>value);};
 replace(/<title>[^<]*<\/title>/,`<title>${escape(displayTitle)}</title>`);
 const meta=(name,value)=>`<meta ${name} content="${escape(value)}">`;
 replace(/<meta name="description"[^>]*>/,meta('name="description"',summary));
 replace(/<meta name="robots"[^>]*>/,meta('name="robots"','index, follow, max-image-preview:large'));
 replace(/<link rel="canonical"[^>]*>/,`<link rel="canonical" href="${escape(url)}">`);
 for(const [name,value] of Object.entries({'og:type':'article','og:title':displayTitle,'og:description':summary,'og:url':url}))replace(new RegExp(`<meta property="${name}"[^>]*>`),meta(`property="${name}"`,value));
 for(const [name,value] of Object.entries({'twitter:title':displayTitle,'twitter:description':summary}))replace(new RegExp(`<meta name="${name}"[^>]*>`),meta(`name="${name}"`,value));
 const structured={'@context':'https://schema.org','@type':'Article',headline:title,description:summary,url,author:{'@type':'Person',name:String(article.author||brand)},datePublished:article.publishedAt||undefined,dateModified:article.updatedAt||undefined,inLanguage:locale};
 replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/,`<script type="application/ld+json">${JSON.stringify(structured).replace(/</g,'\\u003c')}</script>`);
 replace(/data-article-page="read"/,`data-article-page="read" data-article-id="${escape(id)}"`);
 html=html.replace(/<a\b([^>]*?)\bhref="\/(zh|zh-tw|zh-hk|ja|en)\/articles\/"([^>]*?)>/g,(match,before,targetLocale,after)=>/\bhreflang=/.test(before+after)?`<a${before}href="/${targetLocale}/articles/read/${encodeURIComponent(id)}/"${after}>`:match);
 replace(/<h1 data-article-title>[\s\S]*?<\/h1>/,`<h1 data-article-title>${escape(title)}</h1>`);
 replace(/<(div|p) data-article-meta><\/(?:div|p)>/,`<div data-article-meta>${metadata}</div>`);
 replace(/<p data-article-summary><\/p>/,`<p data-article-summary>${escape(summary)}</p>`);
 html=html.replace(/(<article\b[^>]*\bdata-article-body\b[^>]*>)[\s\S]*?(<\/article>)/,(_match,open,close)=>open.replace(/>$/,' data-article-ssr="true">')+body+close);
 const response=new Response(html,{status:200,headers:{...publicHtmlCache,'Content-Type':'text/html; charset=utf-8'}});
 if(cache&&cacheKey){
  const cacheable=new Response(html,{status:200,headers:{...edgeHtmlCache,'Content-Type':'text/html; charset=utf-8'}});
  const put=cache.put(cacheKey,cacheable).catch(()=>{});
  if(typeof waitUntil==='function')waitUntil(put);
 }
 return response;
}

export async function articleSitemap({env}){
 const entries=[];let offset=0;
 try{
  for(let page=0;page<100;page++){
   const response=await fetch(`${apiBase(env)}/api/articles/sitemap?offset=${offset}`,{signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}});
   if(!response.ok)throw Error('Sitemap service unavailable');
   const data=await response.json();
   for(const row of data.items||[]){if(!/^[a-z0-9-]{1,120}$/.test(row.id)||!['zh','ja','en'].includes(row.locale))continue;for(const locale of row.locale==='zh'?['zh','zh-tw','zh-hk']:[row.locale])entries.push({url:canonical(locale,row.id),updatedAt:row.updatedAt});}
   if(data.nextOffset===null)break;
   if(!Number.isInteger(data.nextOffset)||data.nextOffset<=offset)throw Error('Invalid sitemap cursor');
   offset=data.nextOffset;
  }
 }catch{return new Response('Sitemap service unavailable',{status:503,headers:noStore});}
 const xmlBody=`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map(row=>`<url><loc>${xml(row.url)}</loc>${/^\d{4}-\d\d-\d\d/.test(row.updatedAt||'')?`<lastmod>${xml(String(row.updatedAt).slice(0,10))}</lastmod>`:''}</url>`).join('\n')}\n</urlset>`;
 return new Response(xmlBody,{headers:{'Content-Type':'application/xml; charset=utf-8',...noStore}});
}
