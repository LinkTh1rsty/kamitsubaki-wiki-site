import {applyGalleryPreview} from './galleryPreviewImage.mjs';
import {setLoadingStatus} from './loadingStatus.mjs';
import {centralAccountReturnTo} from './centralAccountOrigins.mjs';
import {resolveLocaleCopy} from './i18n.mjs';
export const galleryManagerStyles=`
.gallery-manager{--gallery-line:rgb(145 155 153 / .22);max-width:1200px;margin:auto;color:inherit}.gallery-manager header{border-bottom:1px solid var(--gallery-line);padding-bottom:24px;margin-bottom:28px}.gallery-manager h1{font:400 30px/1.5 var(--font-serif,serif);letter-spacing:.06em}.gallery-manager p{font-size:13px;line-height:1.9;opacity:.7}.gallery-workbench{display:grid;grid-template-columns:minmax(280px,1fr) minmax(300px,1.2fr);gap:40px}.gallery-manager label{display:grid;gap:9px;font-size:12px;margin:18px 0}.gallery-manager input,.gallery-manager textarea,.gallery-manager select{width:100%;box-sizing:border-box;color:inherit;background:transparent;border:1px solid var(--gallery-line);border-radius:4px;padding:12px;font:inherit}.gallery-manager select option{color:#111;background:#fff}.gallery-manager textarea{min-height:100px}.gallery-manager button,.gallery-manager .gallery-login{display:inline-block;padding:10px 16px;border:1px solid var(--gallery-line);background:transparent;color:inherit;border-radius:4px;cursor:pointer;font:12px/1.6 inherit}.gallery-manager button:hover{background:rgb(145 155 153 / .08)}.gallery-manager button:disabled{opacity:.4;cursor:wait}.gallery-manager details{border-block:1px solid var(--gallery-line);padding:14px 0;margin:20px 0}.gallery-manager summary{cursor:pointer;font-size:13px}.gallery-manager .gallery-upload-preview{width:100%;height:220px;object-fit:contain;background:rgb(145 155 153 / .04)}.gallery-manager [data-gallery-status]{min-height:24px;opacity:1}.gallery-submissions article{padding:20px 0;border-bottom:1px solid var(--gallery-line)}.gallery-submissions img{width:100%;height:180px;object-fit:contain;margin-bottom:14px}.gallery-submissions h3{font:400 18px/1.6 var(--font-serif,serif);margin:0}.gallery-manager .gallery-actions{display:flex;gap:10px;flex-wrap:wrap}.gallery-manager pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.8 inherit}.gallery-manager :focus-visible{outline:2px solid #85bfb4;outline-offset:3px}@media(max-width:760px){.gallery-workbench{grid-template-columns:1fr;gap:24px}}`;
const copyByLocale={
 zh:{
  managerTitle:'上传与完善设定资料',managerIntro:'选择角色并上传图片，其他资料可稍后补充。每次修改经审核后公开。',login:'登录后参与',loadingCharacters:'正在载入角色…',
  newImage:'新建图片',editImage:'完善图片资料',characterRequired:'角色 · 必填',searchPlaceholder:'搜索角色名称或 ID',searchAria:'搜索角色',characterAria:'角色',chooseCharacter:'请选择角色',
  imageLabel:'图片',imageSpec:'PNG、JPEG、WebP、GIF，单张不超过 20 MB。',previewAlt:'待提交图片预览',extraSummary:'补充资料 · 选填',
  titleLabel:'标题',formLabel:'形态',dateLabel:'资料日期',tagsLabel:'标签',tagsPlaceholder:'用逗号分隔',sourceUrlLabel:'来源链接',sourceTitleLabel:'来源名称',publisherLabel:'发布机构',notesLabel:'资料备注',
  submit:'提交审核',mySubmissions:'我的提交',refresh:'刷新记录',documents:'已收录图片',pendingQueue:'待审核提案',prev:'上一页',next:'下一页',
  adminTitle:'图库管理',emptyDocuments:'暂无已收录图片。',public:'已公开',hidden:'已隐藏',editDetails:'完善资料',hideImage:'隐藏图片',restoreImage:'恢复公开',visibilityUpdated:'公开状态已更新，审核记录已保留。',
  emptyAdmin:'暂无待审核提案。',emptyMine:'还没有提交记录。',proposalAlt:'提案图片',statusPending:'待审核',statusApproved:'已公开',statusRejected:'已退回',
  reviewNotePlaceholder:'审核备注（选填）',reviewNoteAria:'审核备注',approveAction:'通过并公开',rejectAction:'退回修改',processed:'已处理',
  resubmit:'修改后重新提交',reselectOriginal:'请重新选择原图，再提交审核。',continueEdit:'继续完善',
  uploading:'正在上传',doNotClose:'请勿关闭页面…',submitted:'已提交审核，通过后会自动出现在图库。',readyHint:'角色必填，其余资料可以稍后完善。',
  invalidResponse:'服务返回异常，请稍后重试。',requestFailed:'请求失败，请稍后重试。',networkUnavailable:'暂时无法连接图库服务，请登录后重试或检查网络连接。'
 },
 ja:{
  managerTitle:'設定資料の投稿・編集',managerIntro:'キャラクターと画像を選び、補足情報は後から追加できます。変更は審査後に公開されます。',login:'ログインして参加',loadingCharacters:'キャラクターを読み込み中…',
  newImage:'新規画像',editImage:'画像資料を編集',characterRequired:'キャラクター · 必須',searchPlaceholder:'名前または ID で検索',searchAria:'キャラクターを検索',characterAria:'キャラクター',chooseCharacter:'キャラクターを選択してください',
  imageLabel:'画像',imageSpec:'PNG・JPEG・WebP・GIF、1枚 20 MB 以下。',previewAlt:'投稿画像のプレビュー',extraSummary:'補足資料 · 任意',
  titleLabel:'タイトル',formLabel:'形態・衣装',dateLabel:'資料日付',tagsLabel:'タグ',tagsPlaceholder:'カンマ区切りで入力',sourceUrlLabel:'出典 URL',sourceTitleLabel:'出典名',publisherLabel:'公開元・発行元',notesLabel:'備考',
  submit:'審査に提出',mySubmissions:'自分の投稿',refresh:'記録を更新',documents:'収録済み画像',pendingQueue:'審査待ち提案',prev:'前へ',next:'次へ',
  adminTitle:'ギャラリー管理',emptyDocuments:'収録済みの画像はまだありません。',public:'公開中',hidden:'非公開',editDetails:'資料を編集',hideImage:'非公開にする',restoreImage:'再公開する',visibilityUpdated:'公開状態を更新しました。審査履歴は保持されます。',
  emptyAdmin:'審査待ちの提案はありません。',emptyMine:'まだ投稿履歴はありません。',proposalAlt:'提案画像',statusPending:'審査待ち',statusApproved:'公開済み',statusRejected:'差し戻し',
  reviewNotePlaceholder:'審査メモ（任意）',reviewNoteAria:'審査メモ',approveAction:'承認して公開',rejectAction:'差し戻す',processed:'処理しました',
  resubmit:'修正して再提出',reselectOriginal:'元画像を再度選択してから提出してください。',continueEdit:'さらに補足する',
  uploading:'アップロード中',doNotClose:'ページを閉じないでください…',submitted:'審査に提出しました。承認後にギャラリーへ掲載されます。',readyHint:'キャラクターは必須です。その他の項目は後から補足できます。',
  invalidResponse:'サーバー応答に問題が発生しました。しばらくしてから再度お試しください。',requestFailed:'リクエストに失敗しました。',networkUnavailable:'ギャラリーサービスに接続できません。ログイン状態または通信環境を確認してください。'
 },
 en:{
  managerTitle:'Contribute reference material',managerIntro:'Choose a character and upload an image. Additional details can be added later; changes are published after review.',login:'Sign in to contribute',loadingCharacters:'Loading characters…',
  newImage:'New image',editImage:'Edit image details',characterRequired:'Character · Required',searchPlaceholder:'Search character name or ID',searchAria:'Search character',characterAria:'Character',chooseCharacter:'Choose a character',
  imageLabel:'Image',imageSpec:'PNG, JPEG, WebP or GIF, up to 20 MB each.',previewAlt:'Upload preview',extraSummary:'Additional details · Optional',
  titleLabel:'Title',formLabel:'Form / outfit',dateLabel:'Reference date',tagsLabel:'Tags',tagsPlaceholder:'Comma-separated',sourceUrlLabel:'Source URL',sourceTitleLabel:'Source title',publisherLabel:'Publisher',notesLabel:'Notes',
  submit:'Submit for review',mySubmissions:'My submissions',refresh:'Refresh',documents:'Published images',pendingQueue:'Pending proposals',prev:'Previous',next:'Next',
  adminTitle:'Gallery administration',emptyDocuments:'No published images yet.',public:'Public',hidden:'Hidden',editDetails:'Edit details',hideImage:'Hide image',restoreImage:'Restore public',visibilityUpdated:'Visibility updated; review history preserved.',
  emptyAdmin:'No pending proposals.',emptyMine:'No submissions yet.',proposalAlt:'Proposal preview',statusPending:'Pending',statusApproved:'Published',statusRejected:'Returned',
  reviewNotePlaceholder:'Review note (optional)',reviewNoteAria:'Review note',approveAction:'Approve & publish',rejectAction:'Return for revision',processed:'Processed',
  resubmit:'Revise & resubmit',reselectOriginal:'Please re-select the original image before submitting.',continueEdit:'Improve details',
  uploading:'Uploading',doNotClose:'Please keep this page open…',submitted:'Submitted for review. It will appear in the gallery once approved.',readyHint:'Character is required; other fields can be completed later.',
  invalidResponse:'Unexpected service response. Please try again later.',requestFailed:'Request failed.',networkUnavailable:'Gallery service is temporarily unreachable. Please sign in or check your connection.'
 }
};
export function galleryManagerCopy(locale='zh'){return resolveLocaleCopy(copyByLocale,locale);}
export function buildGalleryManagerMarkup(locale='zh'){
 const c=galleryManagerCopy(locale);
 return `<section class="gallery-manager"><header><p>LABs / VISUAL ARCHIVE</p><h1 data-manager-title>${c.managerTitle}</h1><p>${c.managerIntro}</p><a class="gallery-login" data-gallery-login hidden>${c.login}</a></header><p data-gallery-status role="status" aria-live="polite"><span class="loading-status" role="status"><span class="loading-status__spinner" aria-hidden="true"></span><span class="sr-only">${c.loadingCharacters}</span></span></p><div class="gallery-workbench"><form data-gallery-form><h2 data-edit-title>${c.newImage}</h2><label data-character-field>${c.characterRequired}<input data-character-search type="search" placeholder="${c.searchPlaceholder}" aria-label="${c.searchAria}"/><select name="character" required aria-label="${c.characterAria}"><option value="">${c.chooseCharacter}</option></select></label><label data-image-field>${c.imageLabel}<input name="image" type="file" accept="image/png,image/jpeg,image/webp,image/gif"/><span>${c.imageSpec}</span></label><img class="gallery-upload-preview" data-upload-preview alt="${c.previewAlt}" hidden/><details><summary>${c.extraSummary}</summary><label>${c.titleLabel}<input name="title" maxlength="200"/></label><label>${c.formLabel}<input name="form" maxlength="100"/></label><label>${c.dateLabel}<input name="date" placeholder="YYYY-MM-DD" maxlength="10"/></label><label>${c.tagsLabel}<input name="tags" placeholder="${c.tagsPlaceholder}"/></label><label>${c.sourceUrlLabel}<input name="sourceUrl" type="url"/></label><label>${c.sourceTitleLabel}<input name="sourceTitle" maxlength="300"/></label><label>${c.publisherLabel}<input name="publisher" maxlength="200"/></label><label>${c.notesLabel}<textarea name="notes" maxlength="5000"></textarea></label></details><div class="gallery-actions"><button type="submit">${c.submit}</button><button type="button" data-gallery-new>${c.newImage}</button></div></form><section><h2 data-queue-title>${c.mySubmissions}</h2><button type="button" data-gallery-refresh>${c.refresh}</button><button type="button" data-gallery-documents hidden>${c.documents}</button><div class="gallery-submissions" data-gallery-revisions></div><div class="gallery-actions"><button type="button" data-queue-prev hidden>${c.prev}</button><button type="button" data-queue-next hidden>${c.next}</button></div></section></div></section>`;
}
export const galleryManagerMarkup=buildGalleryManagerMarkup('zh');
export function initGalleryManager(root,config){
 if(!root)return;
 const locale=config.locale||root.dataset.locale||'zh',c=galleryManagerCopy(locale);
 const form=root.querySelector('[data-gallery-form]'),status=root.querySelector('[data-gallery-status]'),queue=root.querySelector('[data-gallery-revisions]'),preview=root.querySelector('[data-upload-preview]');
 const api=config.api.replace(/\/$/,''),admin=!!config.admin,base=api+`/api/${admin?'admin/':''}gallery`;
 let characters=[],current=null,objectUrl='',busy=false,offset=0,next=null,documents=false;
 const field=name=>form.elements.namedItem(name);
 const say=message=>status.textContent=message;
 const login=()=>{const a=root.querySelector('[data-gallery-login]');if(!a)return;a.hidden=false;const url=new URL('/auth/sign-in',api);url.searchParams.set('locale',locale);url.searchParams.set('returnTo',centralAccountReturnTo(location.href,api,locale));a.href=url.toString();};
 async function request(path,options={}){
  const isPublicGet=(!options.method||options.method==='GET')&&path.endsWith('/api/gallery/characters');
  let response;
  try{response=await fetch(path,{credentials:'include',signal:AbortSignal.timeout(options.method==='POST'?120000:15000),...options});}
  catch(err){
   if(isPublicGet){try{response=await fetch(path,{credentials:'omit',signal:AbortSignal.timeout(15000),...options});}catch{throw Error(c.networkUnavailable);}}
   else{login();throw Error(c.networkUnavailable);}
  }
  let data;try{data=await response.json();}catch{throw Error(c.invalidResponse);}
  if(response.status===401)login();
  if(!response.ok){const error=Error(data.error?.message||c.requestFailed);error.status=response.status;throw error;}
  return data;
 }
 const text=(tag,value,parent)=>{const el=document.createElement(tag);el.textContent=value;parent.append(el);return el;};
 function populate(search=''){const selected=field('character').value;field('character').replaceChildren(new Option(c.chooseCharacter,''));characters.filter(ch=>ch.id===selected||`${ch.id} ${ch.name}`.toLowerCase().includes(search.toLowerCase())).forEach(ch=>field('character').add(new Option(ch.name,ch.id)));field('character').value=selected;}
 function reset(){current=null;form.reset();root.querySelector('[data-edit-title]').textContent=c.newImage;preview.hidden=true;field('image').required=true;if(objectUrl)URL.revokeObjectURL(objectUrl);populate();}
 function fill(item){current=item;for(const name of ['character','title','form','date','notes','sourceUrl','sourceTitle','publisher'])field(name).value=item[name]||'';field('tags').value=(item.tags||[]).join(', ');field('image').value='';field('image').required=false;preview.src=item.src||item.previewUrl||'';preview.hidden=!(item.src||item.previewUrl);root.querySelector('[data-edit-title]').textContent=c.editImage;form.scrollIntoView({behavior:'smooth',block:'start'});}
 async function refresh(){const data=await request(base+(documents?'/documents':'/revisions')+'?offset='+offset);next=data.nextOffset;root.querySelector('[data-queue-prev]').hidden=offset===0;root.querySelector('[data-queue-next]').hidden=next===null;queue.replaceChildren();if(documents){if(!data.items.length)text('p',c.emptyDocuments,queue);for(const item of data.items){const card=document.createElement('article');queue.append(card);const image=document.createElement('img');applyGalleryPreview(image,item,{api,sizes:'(max-width:700px) 40vw, 160px'});image.alt=item.title||item.character;image.loading='lazy';card.append(image);text('h3',image.alt,card);text('p',item.visibility==='public'?c.public:c.hidden,card);const edit=text('button',c.editDetails,card);edit.onclick=()=>{if(!busy)fill(item);};const button=text('button',item.visibility==='public'?c.hideImage:c.restoreImage,card);button.onclick=async()=>{button.disabled=true;try{await request(base+'/items/'+item.id+(item.visibility==='public'?'/hide':'/restore'),{method:'POST'});await refresh();say(c.visibilityUpdated);}catch(error){say(error.message);}finally{button.disabled=false;}};}return;}if(!data.revisions.length)text('p',admin?c.emptyAdmin:c.emptyMine,queue);
 for(const revision of data.revisions){const article=document.createElement('article');queue.append(article);if(revision.previewUrl){const img=document.createElement('img');img.src=revision.previewUrl;img.alt=c.proposalAlt;article.append(img);}text('h3',revision.metadata.title||characters.find(ch=>ch.id===revision.metadata.character)?.name||revision.metadata.character,article);text('p',`${revision.author_name} · ${revision.created_at} · ${{pending:c.statusPending,approved:c.statusApproved,rejected:c.statusRejected}[revision.status]||revision.status}`,article);text('pre',[revision.metadata.form,revision.metadata.date,revision.metadata.tags.join(' / '),revision.metadata.sourceTitle,revision.metadata.sourceUrl,revision.metadata.notes,revision.review_note].filter(Boolean).join('\n'),article);
 const actions=document.createElement('div');actions.className='gallery-actions';article.append(actions);
 if(admin){const note=document.createElement('textarea');note.placeholder=c.reviewNotePlaceholder;note.setAttribute('aria-label',c.reviewNoteAria);article.append(note);for(const [action,label]of [['approve',c.approveAction],['reject',c.rejectAction]]){const button=text('button',label,actions);button.type='button';button.onclick=async()=>{button.disabled=true;try{await request(`${base}/revisions/${revision.id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({note:note.value})});say(c.processed);await refresh();}catch(error){say(error.message);}finally{button.disabled=false;}};}}
 else if(revision.status==='rejected'){const button=text('button',c.resubmit,actions);button.type='button';button.onclick=async()=>{try{let item;try{item=(await request(base+'/items/'+revision.item_id)).item;}catch(error){if(revision.base_version!==0||error.status!==404)throw error;}reset();fill({...revision.metadata,...(item?{id:item.id,version:item.version,src:item.src}:{previewUrl:revision.previewUrl})});if(!item){current=null;field('image').required=true;say(c.reselectOriginal);}}catch(error){say(error.message);}};}
 else if(revision.status==='approved'){const button=text('button',c.continueEdit,actions);button.type='button';button.onclick=async()=>{try{fill((await request(base+'/items/'+revision.item_id)).item);}catch(e){say(e.message);}};}
 }}
 field('image').addEventListener('change',()=>{const file=field('image').files[0];if(objectUrl)URL.revokeObjectURL(objectUrl);preview.hidden=!file;if(file){objectUrl=URL.createObjectURL(file);preview.src=objectUrl;}});
 root.querySelector('[data-character-search]').addEventListener('input',event=>populate(event.target.value));
 root.querySelector('[data-gallery-new]').onclick=()=>{if(!busy)reset();};
 root.querySelector('[data-queue-prev]').onclick=()=>{offset=Math.max(0,offset-20);refresh().catch(e=>say(e.message));};
 root.querySelector('[data-queue-next]').onclick=()=>{if(next!==null){offset=next;refresh().catch(e=>say(e.message));}};
 root.querySelector('[data-gallery-documents]').onclick=()=>{documents=!documents;offset=0;root.querySelector('[data-gallery-documents]').textContent=documents?c.pendingQueue:c.documents;root.querySelector('[data-queue-title]').textContent=documents?c.documents:c.pendingQueue;refresh().catch(e=>say(e.message));};
 root.querySelector('[data-gallery-refresh]').onclick=()=>refresh().catch(e=>say(e.message));
 form.onsubmit=async event=>{event.preventDefault();if(busy||!form.reportValidity())return;busy=true;const submit=form.querySelector('[type=submit]');submit.disabled=true;root.querySelector('[data-gallery-new]').disabled=true;setLoadingStatus(status,c.uploading);status.append(' '+c.doNotClose);try{const metadata=Object.fromEntries(['character','title','form','date','notes','sourceUrl','sourceTitle','publisher'].map(name=>[name,field(name).value]));metadata.tags=field('tags').value.split(/[,，]/).map(t=>t.trim()).filter(Boolean);if(current)metadata.version=current.version;const body=new FormData();body.set('metadata',JSON.stringify(metadata));const file=field('image').files[0];if(file)body.set('image',file);await request(base+'/items'+(current?'/'+current.id:''),{method:'POST',body});reset();say(c.submitted);await refresh();}catch(error){say(error.message);}finally{busy=false;submit.disabled=false;root.querySelector('[data-gallery-new]').disabled=false;}};
 if(admin){root.querySelector('[data-gallery-documents]').hidden=false;root.querySelector('[data-manager-title]').textContent=c.adminTitle;root.querySelector('[data-queue-title]').textContent=c.pendingQueue;}
 setLoadingStatus(status,c.loadingCharacters);
 (async()=>{try{characters=(await request(api+'/api/gallery/characters')).characters;populate();reset();const edit=new URL(location.href).searchParams.get('edit');if(edit)fill((await request(base+'/items/'+encodeURIComponent(edit))).item);say(c.readyHint);await refresh();}catch(error){say(error.message);}})();
}
