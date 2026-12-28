import {attachmentFile} from '../../../../src/lib/editorAttachments.mjs';
import {sourceRequest} from '../../../../src/lib/editorSource.mjs';
export type EditorHost = {locale:string; contentLocale:string; apiBase:string; siteOrigin?:string; catalogOrigin?:string; embedded?:boolean; mode:'entry'|'article'; transport:'local'|'production'; ownerId?:string; accountName?:string; backHref?:string; backLabel?:string; initialTarget?:string; admin?:boolean; initialDocument?:any; loginHref:string};
declare global {interface Window {__WIKI_EDITOR_HOST__?:EditorHost}}
export const editorHost=()=>typeof window==='undefined'?undefined:window.__WIKI_EDITOR_HOST__;
export const localEditorHost=()=>!editorHost()||editorHost()!.transport==='local';
export const editorApiUrl=(path:string)=>editorHost()?editorHost()!.apiBase.replace(/\/$/,'')+path:path;
const localImages=new Map<string,string>();
const localBlobs=new Map<string,File>();
const stagedImages=new Set<string>();
const staticSourceBuckets=new Map<string,Promise<Record<string,string>|null>>();
export const registerStagedImage=(id:string)=>stagedImages.add(id);
export function registerStagedImages(assets:{url:string;staged?:{id:string}}[]=[]){stagedImages.clear();for(const asset of assets)if(asset.staged)stagedImages.add(asset.staged.id);}
export function registerLocalPreview(url:string,file:Blob){
 if(!url||!file)return '';
 const previous=localImages.get(url);
 if(previous&&previous.startsWith('blob:'))try{URL.revokeObjectURL(previous);}catch{}
 const preview=URL.createObjectURL(file);
 localImages.set(url,preview);
 if(file instanceof File)localBlobs.set(url,file);
 else localBlobs.set(url,new File([file],'image',{type:file.type||'image/png'}));
 return preview;
}
export function getLocalPreviewFile(url:string):File|null{return localBlobs.get(url)||null;}
export function revokeLocalPreview(url:string){
 const previous=localImages.get(url);
 if(previous&&previous.startsWith('blob:'))try{URL.revokeObjectURL(previous);}catch{}
 localImages.delete(url);
 localBlobs.delete(url);
}
export function previewAssetUrl(url:string){
 if(!url)return url;
 if(localImages.has(url))return localImages.get(url)!;
 const host=editorHost();
 if(!host)return url;
 const privateEntry=url.match(/^\/_private\/entry-assets\/([a-f0-9]{64})/);
 if(privateEntry)return editorApiUrl(host.admin?`/api/admin/v1/editor/entry-media/${privateEntry[1]}`:`/api/editor/media/${privateEntry[1]}/image`);
 const privateArticle=url.match(/^\/_private\/article-assets\/([a-f0-9]{64})/);
 if(privateArticle)return editorApiUrl((host.admin?'/api/admin/articles/assets/':'/api/articles/assets/')+privateArticle[1]+'/image');
 if(url.startsWith('/gallery/article-assets/')||url.startsWith('/gallery/entry-assets/'))return editorApiUrl(url);
 const entry=url.match(/^\/images\/contributions\/([a-f0-9]{64})\./);
 if(entry&&stagedImages.has(entry[1]))return editorApiUrl('/api/editor/assets/'+entry[1]);
 if(host.siteOrigin&&url.startsWith('/images/')&&!url.startsWith('/images/novel-prototype/'))return host.siteOrigin.replace(/\/$/,'')+url;
 return url;
}
export async function restoreBrowserImages(source:string){
 if(!editorHost())return;
 for(const url of new Set(source.match(/\/images\/novel-prototype\/[a-f0-9]{64}\.(?:png|jpg|webp|gif)/g)||[])){
  if(localImages.has(url))continue;
  const file=await attachmentFile('novel:'+editorHost()!.ownerId+':'+url).catch(()=>null);
  if(file instanceof Blob)registerLocalPreview(url,file);
 }
}
export function previewHTML(html:string){return html.replace(/src="([^"<>]+)"/g,(_match,url)=>'src="'+previewAssetUrl(url)+'"');}
export async function retainBrowserImage(file:File){
 if(file.size>20*1024*1024||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type))throw Error('请选择 20 MiB 以内的 PNG、JPEG、WebP 或 GIF。');
 const bytes=await file.arrayBuffer(),head=new Uint8Array(bytes),ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'}[file.type];
 const valid=file.type==='image/png'?[137,80,78,71,13,10,26,10].every((b,i)=>head[i]===b):file.type==='image/jpeg'?head[0]===255&&head[1]===216&&head[2]===255:file.type==='image/gif'?String.fromCharCode(...head.slice(0,6)).match(/^GIF8[79]a$/):String.fromCharCode(...head.slice(0,4))==='RIFF'&&String.fromCharCode(...head.slice(8,12))==='WEBP';
 if(!valid)throw Error('图片文件内容与格式不符。');
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
 const url='/images/novel-prototype/'+hash+'.'+ext;
 await attachmentFile('novel:'+editorHost()!.ownerId+':'+url,file);registerLocalPreview(url,file);return url;
}
async function readJsonSafe(response:Response){
 const text=await response.text();
 try{return text?JSON.parse(text):{};}catch{return null;}
}
async function readStaticSource(host:EditorHost,path:string,options?:RequestInit):Promise<string|null>{
 const bucketPath=sourceRequest(path);
 if(!bucketPath)return null;
 const catalogBase=(host.catalogOrigin||host.siteOrigin||'').replace(/\/$/,'');
 const bucketUrl=catalogBase+bucketPath;
 let loader=staticSourceBuckets.get(bucketUrl);
 if(!loader){
  loader=(async()=>{
   try{
    const response=await fetch(bucketUrl,options);
    if(!response.ok)return null;
    const payload=await readJsonSafe(response);
    return payload&&typeof payload.files==='object'&&payload.files?payload.files as Record<string,string>:null;
   }catch{
    return null;
   }
  })();
  staticSourceBuckets.set(bucketUrl,loader);
 }
 const files=await loader;
 if(!files){
  staticSourceBuckets.delete(bucketUrl);
  return null;
 }
 return typeof files[path]==='string'?files[path]:null;
}
export async function editorFetch(input:RequestInfo|URL,options?:RequestInit):Promise<Response>{
 const host=editorHost();if(!host)return fetch(input,options);
 const url=String(input);
 if(url.startsWith('/images/novel-prototype/')){await restoreBrowserImages(url);const source=localImages.get(url);return source?fetch(source,options):new Response('图片原图暂未恢复，请重新选择原图。',{status:404});}
 if(url.startsWith('/__local')&&!localEditorHost())throw Error('本地测试操作不能在正式网站执行。');
 if(url==='/__novel/catalog'){
  const catalogBase=(host.catalogOrigin||host.siteOrigin||'').replace(/\/$/,'');
  const settled=await Promise.allSettled(['zh','ja','en'].map(async locale=>{
   const r=await fetch(catalogBase+'/'+locale+'/editor-catalog.json',options);
   if(!r.ok)throw Error('词条目录读取失败。');
   const list=await readJsonSafe(r);
   if(!Array.isArray(list))throw Error('词条目录格式异常。');
   return {locale,entries:list.map((entry:any)=>({...entry,locale:entry.sourceLocale||locale,collection:entry.kind,image:entry.image,romanized:entry.romanized||'',_native:!entry.sourceLocale||entry.sourceLocale===locale}))};
  }));
  const loaded=settled.filter((item):item is PromiseFulfilledResult<{locale:string;entries:any[]}>=>item.status==='fulfilled').map(item=>item.value);
  if(!loaded.length)throw Error('词条目录读取失败，请刷新重试。');
  const unique=new Map<string,any>();
  for(const group of loaded){
   for(const entry of group.entries){
    const existing=unique.get(entry.path);
    if(!existing||(entry._native&&!existing._native))unique.set(entry.path,entry);
   }
  }
  return Response.json({entries:[...unique.values()].map(({_native,...entry})=>entry)});
 }
 if(url.startsWith('/__novel/source')){
  const parsed=new URL(url,'https://wiki.invalid');
  const targetPath=parsed.searchParams.get('path')||'';
  const createCheck=parsed.searchParams.get('create')==='1';
  const isLoggedIn=Boolean(host.ownerId&&!['guest','unverified'].includes(host.ownerId));
  // Unauthenticated readers can still open and edit published entries locally via static source buckets;
  // authenticated sessions prefer live main-branch source and gracefully fall back if GitHub/API is unavailable.
  if(!createCheck&&!isLoggedIn){
   const staticContent=await readStaticSource(host,targetPath,options);
   if(staticContent!==null)return Response.json({source:staticContent,fallback:'static'});
  }
  let apiStatus=0;
  let apiValue:any=null;
  try{
   const r=await fetch(editorApiUrl('/api/editor/source'+parsed.search),{...options,credentials:'include'});
   apiStatus=r.status;
   apiValue=await readJsonSafe(r);
   if(r.ok&&apiValue&&typeof apiValue.content==='string'){
    return Response.json({source:apiValue.content});
   }
  }catch{
   apiStatus=0;
  }
  if(!createCheck&&(apiStatus===0||apiStatus===401||apiStatus===403||apiStatus>=500||apiValue===null)){
   const staticContent=await readStaticSource(host,targetPath,options);
   if(staticContent!==null)return Response.json({source:staticContent,fallback:'static'});
  }
  const message=typeof apiValue?.error==='string'?apiValue.error:apiValue?.error?.message||(apiStatus===404?'词条源文件不存在或已迁移。':apiStatus===401?'请先登录后读取最新词条源文。':'词条源文件暂时无法读取，请稍后重试。');
  return Response.json({error:message},{status:apiStatus||502});
 }
 let target=url==='/__novel/preview'?'/api/editor/preview':previewAssetUrl(url);
 if(host.admin&&target.startsWith('/api/articles'))target=target.replace('/api/articles','/api/admin/articles');
 const relativeApi=target.startsWith('/api/')||target.startsWith('/__local');
 const api=relativeApi||Boolean(host.apiBase&&target.startsWith(host.apiBase+'/')); 
 return fetch(relativeApi?editorApiUrl(target):target,api?{...options,credentials:'include'}:options);
}
