import {HelpTip} from './help-tip';
import {workbenchText as t} from '@/lib/workbench-copy';
import {localEditorHost,editorHost,previewAssetUrl} from '@/lib/editor-host';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,Check,Cloud,Loader2,RefreshCw,Send,CopyCheck,AlertTriangle,CheckCircle2} from 'lucide-react';
import {LocalArticleService,type ArticleState,type ArticleRevision,type ArticleReceipt} from '@/lib/article-service';
import {articleImageUrl,articleSourceWithContent,validateArticleImage,type ArticleSnapshot,type ArticleImage} from '@/lib/article-document';
import {Button} from './ui/button';
import {Badge} from './ui/badge';
import {Alert,AlertDescription} from './ui/alert';
import {Tabs,TabsList,TabsTrigger,TabsContent} from './ui/tabs';
import {MediaRightsFields} from './media-rights-fields';
import {PreviewPane} from './reader-preview';
import {newDocumentSource} from '@/lib/wiki-document';
import {formatMissingMediaFields,loadLastMediaRights,missingMediaRefFields,rememberLastMediaRights} from '../../../../src/lib/mediaRightsPresets.mjs';

const locales:Record<string,string>={zh:'简体中文',ja:'日文',en:'英文'};
const labels:Record<string,string>={draft:'账号草稿',pending:'待审核',approved:'已通过',rejected:'已退回'};
const noteBase=(image:ArticleImage)=>JSON.stringify({...image,alt:'',caption:''});
const emptyImage=(alt:string,caption:string):ArticleImage=>({alt,caption,author:'',sourceTitle:'',sourceUrl:'',rightsBasis:'',rightsEvidence:'',syncToGallery:false});

export default function ArticleReviewPane({snapshot,onBack,onAccepted,onOpen}:{snapshot:ArticleSnapshot;onBack:()=>void;onAccepted:(receipt:ArticleReceipt)=>void;onOpen:(accountId:string,revision:ArticleRevision)=>void}) {
 const [service]=useState(()=>new LocalArticleService()),[state,setState]=useState<ArticleState|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[tab,setTab]=useState('check'),[item,setItem]=useState<ArticleRevision|null>(null);
 const [preview,setPreview]=useState(false);
 const [published,setPublished]=useState<{id:string;source:string;title:string;version:number;author:string}|null>(null);
 const [images,setImages]=useState<Record<string,ArticleImage>>({}),[withdraw,setWithdraw]=useState(false),[restore,setRestore]=useState(false),[conflict,setConflict]=useState<any>(null);
 const active=useRef(true),locked=useRef(false),snapshotRef=useRef(snapshot);
 snapshotRef.current=snapshot;
 useEffect(()=>{active.current=true;const controller=new AbortController();setLoading(true);service.load(snapshotRef.current,controller.signal).then(next=>{if(controller.signal.aborted)return;setState(next);setConflict(next.conflict||null);setError('');setItem(null);if(next.recovered)onAccepted(next.recovered);}).catch(error=>{if(error.name!=='AbortError')setError(error.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>{active.current=false;controller.abort();};},[snapshot.key,service]);
 const imageRows=useMemo(()=>[...snapshot.attachments.filter(asset=>asset.url.startsWith('/images/novel-prototype/')&&!(snapshot.content.mediaRefs||[]).some(ref=>ref.assetId===asset.url.match(/\/([a-f0-9]{64})\./)?.[1])).map(asset=>({asset,image:emptyImage(asset.alt,asset.source)})),...(snapshot.content.mediaRefs||[]).map(image=>{const url=articleImageUrl(image);return {asset:snapshot.attachments.find(asset=>asset.url===url)||{url,alt:image.alt,source:image.caption},image};})],[snapshot.attachments,snapshot.content.mediaRefs]);
 useEffect(()=>{if(!state)return;const key='kamitsubaki-novel-local-prototype:article-image-notes-v2:'+state.account.id+':'+snapshot.key;let notes:Record<string,{base:string;value:ArticleImage}>={};try{notes=JSON.parse(localStorage.getItem(key)||'{}');}catch{}
  setImages(Object.fromEntries(imageRows.map(({asset,image})=>[asset.url,notes[asset.url]?.base===noteBase(image)?{...notes[asset.url].value,alt:image.alt,caption:image.caption}:image])));
 },[state?.account.id,snapshot.key,imageRows]);
 const updateImage=(url:string,next:ArticleImage)=>{const current={...images,[url]:next};setImages(current);if(!state)return;try{localStorage.setItem('kamitsubaki-novel-local-prototype:article-image-notes-v2:'+state.account.id+':'+snapshot.key,JSON.stringify(Object.fromEntries(imageRows.map(({asset,image})=>[asset.url,{base:noteBase(image),value:current[asset.url]||image}]))));}catch{setError('图片说明暂时无法保存在浏览器中，请保留填写内容后重试。');}};
 const scopeKey=`article-review:${snapshot.key}`;
 const missingReport=useMemo(()=>{
  const list:{index:number;url:string;labels:string[]}[]=[];
  imageRows.forEach(({asset,image},index)=>{
   const current=images[asset.url]||image;
   const missing=missingMediaRefFields(current,{locale:editorHost()?.locale||'zh'});
   if(missing.length)list.push({index:index+1,url:asset.url,labels:formatMissingMediaFields(missing,editorHost()?.locale||'zh')});
  });
  return list;
 },[imageRows,images]);
 const applyRightsToIncomplete=()=>{
  let template=loadLastMediaRights(scopeKey);
  if(!template){
   for(const {asset,image} of imageRows){
    const current=images[asset.url]||image;
    if(!current.galleryId&&current.author&&current.sourceTitle&&current.rightsBasis){template=current;break;}
   }
  }
  if(!template){setError('请先为任意一张新图片填写作者、来源和使用依据，即可一键批量应用到其余未填图片。');return;}
  const next={...images};let count=0;
  for(const {asset,image} of imageRows){
   const current=next[asset.url]||image;
   if(current.galleryId)continue;
   if(missingMediaRefFields(current).length>0){
    next[asset.url]={...current,author:current.author||template.author||'',sourceTitle:current.sourceTitle||template.sourceTitle||'',sourceUrl:current.sourceUrl||template.sourceUrl||'',rightsBasis:current.rightsBasis||template.rightsBasis||'',rightsEvidence:current.rightsEvidence||template.rightsEvidence||''};
    count+=1;
   }
  }
  if(count>0){
   rememberLastMediaRights(scopeKey,template);
   setImages(next);
   if(state){try{localStorage.setItem('kamitsubaki-novel-local-prototype:article-image-notes-v2:'+state.account.id+':'+snapshot.key,JSON.stringify(Object.fromEntries(imageRows.map(({asset,image})=>[asset.url,{base:noteBase(image),value:next[asset.url]||image}]))));}catch{}}
   setError('');
   setMessage(`已将来源信息一键批量填充到 ${count} 张待补配图。`);
  }
 };
 const action=async(fn:()=>Promise<void>)=>{if(locked.current)return;locked.current=true;setBusy(true);setError('');setMessage('');try{await fn();}catch(error:any){if(active.current){setError(error.message);if(error.code==='draft_conflict')setConflict(error.server);const refreshed=state?await service.load(snapshot).catch(()=>null):null;if(refreshed)setState(refreshed);}}finally{locked.current=false;if(active.current)setBusy(false);}};
 const accept=(receipt:ArticleReceipt)=>{if(!active.current)return;setState(current=>current?{...current,binding:receipt.binding,pending:undefined}:current);onAccepted(receipt);};
 const upsertRevision=(revision:ArticleRevision)=>{setState(previous=>previous?{...previous,revision:previous.revision?.id===revision.id||!previous.revision?revision:previous.revision,binding:previous.binding?.revisionId===revision.id?{...previous.binding,status:revision.status,withdrawnAt:revision.withdrawn_at,draftVersion:revision.draft_version,fingerprint:revision.fingerprint,updatedAt:revision.updated_at}:previous.binding,page:{...previous.page,revisions:[revision,...previous.page.revisions.filter(row=>row.id!==revision.id)]}}:previous);};
 const showRevision=(revision:ArticleRevision)=>{setItem(revision);upsertRevision(revision);};
 const current=item||state?.revision;
 const isLocked=Boolean(conflict||state?.foreign||state?.pending||state?.binding&&state.binding.status!=='draft');
 const save=async()=>{if(!state)return;const receipt=await service.saveDraft(snapshot,state.account,images);accept(receipt);const saved=await service.detail(state.account,receipt.binding.revisionId).catch(()=>null);if(saved&&active.current)upsertRevision(saved);if(active.current)setMessage(t('文章已保存到账号草稿，尚未提交审核。'));};
 const forkCurrent=()=>action(async()=>{if(!state?.revision)return;const receipt=await service.fork(state.account,snapshot,state.revision,images);accept(receipt);setItem(null);setTab('check');setMessage(t('已创建修改稿，原审核记录仍保留。'));});
 const notes=imageRows.map(row=>row.asset);
 return <section className="wiki-review-pane" aria-label={t("文章检查与投稿")}><header className="wiki-review-heading"><div><Button variant="ghost" disabled={busy} onClick={onBack}><ArrowLeft/>{t("返回正文")}</Button><h2>{t("文章检查与投稿")}<HelpTip label="文章检查与投稿" text="本地保存只在当前浏览器。保存账号草稿后可继续修改；提交审核后才会进入审核队列。"/></h2><p>{t("先检查阅读效果与配图来源，再保存草稿或提交审核。")}</p></div><Badge variant="secondary">{localEditorHost()?t("本地测试"):t("账号投稿")}</Badge></header>{localEditorHost()?<p className="wiki-review-local-note">{t("使用本机账号和独立文章数据库。这里的审核结果只用于本地测试。")}</p>:null}
 {loading&&!state?<p role="status" className="wiki-review-loading"><Loader2 className="animate-spin"/>{t("正在读取文章草稿…")}</p>:null}
 {error&&!state?<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>:null}

 {!loading&&!state?<Button variant="outline" onClick={()=>action(async()=>setState(await service.load(snapshot)))}>{t("重新连接")}</Button>:null}
 {state?<><div className="wiki-review-account"><span>{state.account.name}</span><span role="status" className="wiki-review-inline-status" aria-live="polite" data-error={Boolean(error)}>{error?<span role="alert">{error}</span>:busy||loading?<><Loader2 className="animate-spin"/>{t('正在处理…')}</>:message?<><Check/>{message}</>:null}</span><Button variant="ghost" disabled={busy} onClick={()=>action(async()=>{const next=await service.load(snapshot);setState(next);setConflict(next.conflict||null);setItem(null);if(next.recovered)accept(next.recovered);setMessage('已读取最新文章记录。');})}><RefreshCw/>{t("刷新状态")}</Button></div>
 {state.foreign?<Alert><AlertDescription>{t("这份文章绑定到另一位作者。请切回原作者继续投稿；当前本地正文仍然保留。")}</AlertDescription></Alert>:null}
 {state.pending?<Alert><AlertDescription><p>{t("上次保存的结果还未确认。恢复会继续同一次保存，避免重复创建文章。")}</p><Button disabled={busy} variant="outline" onClick={()=>action(async()=>{accept(await service.retryDraft(state));setMessage('已恢复上次文章保存结果。');})}>{t("恢复上次保存")}</Button></AlertDescription></Alert>:null}
 <Tabs value={tab} onValueChange={setTab}><TabsList className="wiki-review-tabs"><TabsTrigger value="check">{t("检查文章")}</TabsTrigger><TabsTrigger value="records">{t("草稿与审核记录")}</TabsTrigger></TabsList>
 <TabsContent value="check"><p className="wiki-review-help">{t("网站会保存标题、简介、正文、文章分类和相关词条。作者使用登录账号的署名，发布日期由审核流程记录。其他导入属性仍保留在本地 Markdown 中。")}</p>
 <details className="wiki-review-effect" onToggle={event=>setPreview(event.currentTarget.open)}><summary>{t("查看文章的阅读效果")}</summary>{preview?<PreviewPane source={snapshot.source} title={snapshot.content.title} compact/>:null}</details>
 {notes.length?<section className="wiki-review-attachments space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <div>
    <h3>{t("文章中的图片 ·")}{notes.length} {t("张")}</h3>
    <p className="wiki-review-help">{t("图片原图已私有暂存在站内 R2；提交审核前请补全来源信息，未通过审核的图片不会公开。")}</p>
   </div>
   {missingReport.length>0&&notes.length>1?<Button type="button" size="sm" variant="outline" disabled={busy} onClick={applyRightsToIncomplete}><CopyCheck className="size-3.5" data-icon="inline-start"/>一键批量套用来源</Button>:null}
  </div>
  {missingReport.length>0?<Alert variant="destructive"><AlertTriangle className="size-4"/><AlertDescription>提交审核前请补全：{missingReport.map(m=>`图片 ${m.index}（缺 ${m.labels.join('、')}）`).join('；')}</AlertDescription></Alert>:<div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="size-4"/>所有文章配图的来源与使用依据均已完备。</div>}
  {notes.map((asset,index)=>{
   const image=images[asset.url]||imageRows.find(row=>row.asset.url===asset.url)!.image;
   return <section className="rounded-lg border p-3 space-y-3" key={asset.url}>
    <div className="wiki-review-attachment">
     <img src={previewAssetUrl(asset.originalUrl||asset.url)} alt={image.alt||`图片 ${index+1}`}/>
     <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
       <strong>{t("图片")} {index+1}</strong>
       {image.galleryId?<Badge variant="secondary">公共图库复用</Badge>:<Badge variant="outline">R2 私有暂存</Badge>}
       {image.width&&image.height?<span className="text-xs text-muted-foreground">{image.width}×{image.height}</span>:null}
      </div>
      <p className="text-xs text-muted-foreground">{image.alt?`说明：${image.alt}`:'缺少图片说明（alt）'}{image.caption?` · 图注：${image.caption}`:''}</p>
     </div>
    </div>
    <MediaRightsFields
     value={image}
     onChange={next=>updateImage(asset.url,next)}
     scopeKey={scopeKey}
     locale={editorHost()?.locale||'zh'}
     authorName={state.account.name}
     documentTitle={snapshot.content.title}
     disabled={busy}
     readonlyGallery={Boolean(image.galleryId)}
     showAltField={!image.alt}
     showSyncToGallery
     compact
    />
   </section>;
  })}
 </section>:null}
 {state.binding&&state.binding.status!=='draft'?<p className="wiki-review-help">{t("已提交版本保持只读。创建修改稿会保留当前本地修改和原审核记录。")}<HelpTip label="修改与重投" text="审核中的稿件需先撤回；被退回或撤回后，可用当前正文创建修改稿。提交新稿后，原审核意见和旧版本仍会保留。"/></p>:null}
 {state.revision&&(state.revision.status==='rejected'||state.revision.withdrawn_at)?<Button variant="outline" disabled={busy||state.foreign||Boolean(conflict||state.pending)} onClick={forkCurrent}>{t("用当前正文创建修改稿")}</Button>:null}
 {state.binding&&state.binding.status!=='draft'&&editorHost()?<p><a href={`/${editorHost()!.locale}/contribute/review/?kind=articles&resource=${encodeURIComponent(state.binding.revisionId)}`}>{t("查看审查记录")}</a></p>:null}
 {conflict?<section className="wiki-review-conflict"><h3>{t("账号草稿在其他页面更新了")}</h3><p>{t("两份正文都已保留。可继续使用自己的版本创建修改稿，也可载入账号中的最新版本。")}</p><Button variant="outline" disabled={busy} onClick={()=>action(async()=>{const revision=await service.detail(state.account,state.binding!.revisionId);const receipt=await service.fork(state.account,snapshot,revision,images);setConflict(null);accept(receipt);setMessage('已另存修改稿，原账号草稿保留。');})}>{t("将我的版本另存修改稿")}</Button><Button variant="ghost" disabled={busy} onClick={()=>setRestore(true)}>{t("查看并载入账号版本")}</Button>{restore?<><h4>{conflict.content.title||'未命名草稿'}</h4>{conflict.content.summary?<p className="wiki-review-help">{conflict.content.summary}</p>:null}<PreviewPane source={articleSourceWithContent(snapshot.source,conflict.content)} title={t("账号中的最新正文")} compact/><Button variant="outline" onClick={()=>{onOpen(state.account.id,{...state.revision!,content:conflict.content,fingerprint:conflict.fingerprint,draft_version:conflict.draftVersion,updated_at:conflict.updatedAt});setRestore(false);setConflict(null);}}>{t("载入此版本并保留本地备份")}</Button></>:null}</section>:null}
 <div className="wiki-review-actions"><Button disabled={busy||isLocked} variant="outline" onClick={()=>action(save)}><Cloud/>{t("保存账号草稿")}</Button><Button disabled={busy||isLocked||missingReport.length>0} onClick={()=>action(async()=>{for(const image of Object.values(images))validateArticleImage(image,true);const receipt=await service.saveDraft(snapshot,state.account,images);accept(receipt);const revision=await service.detail(state.account,receipt.binding.revisionId);const submitted=await service.submit(state.account,{...revision,content:receipt.content,fingerprint:receipt.binding.fingerprint,draft_version:receipt.binding.draftVersion});accept(service.rememberRevision({...snapshot,source:receipt.source,attachments:receipt.attachments},state.account,submitted));if(active.current){setItem(submitted);setTab('records');setMessage(editorHost()?.admin?t("文章已公开，修订记录已保留。"):t("已提交文章审核。公开正文会在审核通过后更新。"));setState(previous=>previous?{...previous,revision:submitted,binding:{...receipt.binding,status:submitted.status,withdrawnAt:submitted.withdrawn_at},page:{...previous.page,revisions:[submitted,...previous.page.revisions.filter(row=>row.id!==submitted.id)]}}:previous);}})}>{busy?<Loader2 className="animate-spin"/>:<Send/>}{editorHost()?.admin?t("发布文章"):t("提交文章审核")}</Button></div></TabsContent>
 <TabsContent value="records"><h3>{t("这个账号的文章记录")}<HelpTip label="草稿版本" text="草稿版本记录保存次数，与审核轮次、当前公开版本分别计数。"/><HelpTip label="撤回与删除" text="撤回会停止审核并保留正文和意见；删除会移除记录。已通过或公开的内容不能作为普通投稿删除。"/></h3><div className="wiki-review-records">{state.page.revisions.map(row=><Button key={row.id} className="wiki-review-record" variant={current?.id===row.id?'secondary':'ghost'} disabled={busy} onClick={()=>action(async()=>{showRevision(await service.detail(state.account,row.id));setWithdraw(false);})}><strong>{row.content.title||'未命名草稿'}</strong><span>{row.withdrawn_at?t("已撤回"):labels[row.status]||'处理中'} · {locales[row.locale]||row.locale} {t("· 草稿版本")}{row.draft_version}</span></Button>)}</div>{!state.page.revisions.length?<p>{t("这个账号还没有文章草稿或投稿。")}</p>:null}{state.page.nextOffset!==null?<Button variant="outline" disabled={busy} onClick={()=>action(async()=>{const next=await service.page(state.account,state.page.nextOffset!);setState(previous=>previous?{...previous,page:{...next,revisions:[...previous.page.revisions,...next.revisions.filter(row=>!previous.page.revisions.some(existing=>existing.id===row.id))]}}:previous);})}>{t("载入更早记录")}</Button>:null}
 {current?<section className="wiki-review-detail"><h3>{current.content.title||'未命名草稿'}</h3><p>{current.withdrawn_at?t("已撤回"):labels[current.status]} · {current.author_name}</p>{current.review_note?<Alert><AlertDescription>{t("维护者反馈：")}{current.review_note}</AlertDescription></Alert>:null}<div className="wiki-review-actions">{current.status!=='draft'&&editorHost()?<Button variant="outline" asChild><a href={`/${editorHost()!.locale}/contribute/review/?kind=articles&resource=${encodeURIComponent(current.id)}`}>{t("查看审核时间轴")}</a></Button>:null}<Button variant="outline" disabled={busy} onClick={()=>action(async()=>{showRevision(await service.detail(state.account,current.id));setMessage('已读取最新审核结果。');})}>{t("查看最新结果")}</Button>{current.status==='approved'?<Button variant="outline" disabled={busy} onClick={()=>action(async()=>{const article=await service.published(state.account,current);setPublished({id:current.id,title:article.title,version:article.version,author:article.author,source:articleSourceWithContent(current.article_id===state.binding?.articleId?snapshot.source:newDocumentSource(current.locale),article)});})}>{t("查看当前公开正文")}</Button>:null}{<Button variant="outline" disabled={busy} onClick={()=>onOpen(state.account.id,current)}>{t("继续编辑这篇文章")}</Button>}{(current.status==='approved'||current.status==='rejected'||current.withdrawn_at)&&current.article_id===state.binding?.articleId?<Button variant="outline" disabled={busy||state.foreign} onClick={()=>action(async()=>{const receipt=await service.fork(state.account,snapshot,current,images);accept(receipt);setItem(null);setTab('check');setMessage('已创建修改稿，原审核记录仍保留。');})}>{t("用当前正文创建修改稿")}</Button>:null}{['pending','rejected'].includes(current.status)&&!current.withdrawn_at?<Button variant="ghost" disabled={busy} onClick={()=>setWithdraw(true)}>{t("撤回这份稿件")}</Button>:null}</div>{published?.id===current.id?<section className="wiki-review-effect"><h4>{published.title}</h4><p className="wiki-review-help">{t("当前公开第")}{published.version} {t("版 ·")}{published.author}</p><PreviewPane source={published.source} title={published.title} compact/></section>:null}{withdraw?<div className="wiki-review-confirm"><p>{t("撤回后正文、审核反馈与记录仍保留。")}</p><Button variant="destructive" disabled={busy} onClick={()=>action(async()=>{const revision=await service.withdraw(state.account,current);showRevision(revision);if(revision.id===state.binding?.revisionId)accept(service.rememberRevision(snapshot,state.account,revision));setWithdraw(false);setMessage('稿件已撤回，正文和审核记录仍保留。');})}>{t("确认撤回稿件")}</Button><Button variant="ghost" onClick={()=>setWithdraw(false)}>{t("保留稿件")}</Button></div> : null}</section>:null}
 </TabsContent></Tabs>{localEditorHost()?<details className="wiki-review-testing"><summary>{t("本地审核测试")}</summary><p>{t("可切换本机测试作者，检查草稿与稿件隔离。")}</p><Button disabled={busy} variant="outline" onClick={()=>action(async()=>{await service.switchAccount(state.account);const next=await service.load(snapshot);setState(next);setConflict(next.conflict||null);setItem(null);})}>{t("切换为")}{state.account.id==='alice'?t("作者 Bob"):t("作者 Alice")}</Button>{current?.status==='pending'&&!current.withdrawn_at?<><p>{t("以下结果仅写入本机测试数据库。")}</p><Button disabled={busy} variant="outline" onClick={()=>action(async()=>{const row=await service.simulate(state.account,current,'reject','请补充原始资料来源');setItem(row);if(row.id===state.binding?.revisionId)accept(service.rememberRevision(snapshot,state.account,row));})}>{t("模拟退回补充资料")}</Button><Button disabled={busy} variant="outline" onClick={()=>action(async()=>{const row=await service.simulate(state.account,current,'approve','本地回归验证通过');setItem(row);if(row.id===state.binding?.revisionId)accept(service.rememberRevision(snapshot,state.account,row));})}>{t("模拟审核通过")}</Button></>:null}</details>:null}</>:null}</section>;
}
