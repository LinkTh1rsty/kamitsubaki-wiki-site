import {setIconLabel} from '../lib/icons.mjs';
import {imageViewer} from '../lib/imageViewer.mjs';
import {formatBytes,uploadLimits} from '../lib/uploadPresentation.mjs';
import {resolveLocaleCopy} from '../lib/i18n.mjs';
const root=document.querySelector('[data-creation-prototype]');
if(root){
 const locale=root.dataset.locale||'zh';
 const c=JSON.parse(root.dataset.copy||'{}');
 const layout=JSON.parse(root.dataset.layoutCopy||'{}');
 const p=resolveLocaleCopy({
  zh:{
   setFallback:'设定',totalSummary:'{photos} 张图片 · {sets} 套设定',decodeErr:'无法解码图片，请移除此文件',staged:'演示 · 已暂存（未发送）',saving:'演示 · 正在校验并保存',uploading:'演示',queued:'待上传',
   previewAria:'预览',readingSize:'正在读取尺寸',imgTitle:'图片标题',imgNotes:'独立说明',imgSource:'独立来源（留空使用设定来源）',
   cover:'封面',setCover:'设为封面',moveUp:'上移',moveDown:'下移',remove:'移除',progressAria:'上传演示进度',
   maxFiles:'每批最多 100 张',badType:'格式不支持',tooLarge:'超过 20 MB',localOnly:'图片仅在本机预览，尚未上传。',sampleFile:'界面示例',sampleFail:'示例图片未能读取，请选择本地图片。',
   nthSet:'第 {n} 套设定',removeBadFirst:'请先移除无法读取的图片',simRunning:'演示进度：没有文件发送到服务器。真实上传将以传输字节和服务端响应为准。',simDone:'演示完成。未上传、未创建投稿；实际提交会在后端联调后接入。',
   pending:'待审核',approved:'已通过',rejected:'已退回',needNote:'退回需要填写修改意见。',
   helpGallery:'图片支持逐张处理；公共资料通过后，已通过图片才可公开。',helpEntry:'展示正文差异与审核意见；沿用 GitHub 审核和合并。',helpArticle:'核对正文、来源与关联词条，再通过或退回。',
   resGallery:'演示：{n}/2 张通过。',resMetaPending:'公共资料仍待审核，尚不可公开。',resPartial:'部分通过，其他图片可继续处理。',
   resEntry:'演示：意见已记录，实际词条合并仍在 GitHub 完成。',resArtOk:'演示：文章通过。',resArtRej:'演示：文章退回修改。',
   samples:{
    gallery:[{title:'演示设定 · 舞台服装',note:'示例投稿者 · 新建 · 2 张图片',before:'尚未公开 · 新设定',after:'角色：演示角色\n设定名称：舞台服装\n图片：正面与补充图\n来源：示例来源（非真实投稿）'},{title:'演示设定 · 资料补充',note:'示例投稿者 · 修改资料 · 2 张图片',before:'来源名称未填写',after:'补充来源名称与图片说明'}],
    article:[{title:'演示文章 · 创作记录',note:'示例作者 · 修改 · 待审核',before:'本文介绍相关作品。',after:'本文介绍相关作品，并补充制作过程与资料来源。'}],
    entry:[{title:'演示词条 · 资料整理',note:'示例贡献者 · GitHub 审核流程',before:'原词条资料摘要',after:'新增资料来源与明确的关联字段。\n正文变更在此逐项对照，最终合并仍在 GitHub 完成。'}]
   }
  },
  ja:{
   setFallback:'設定',totalSummary:'{photos} 枚の画像 · {sets} セット',decodeErr:'画像をデコードできません。削除してください',staged:'デモ · 一時保存済み（未送信）',saving:'デモ · 検証・保存中',uploading:'デモ',queued:'待機中',
   previewAria:'プレビュー',readingSize:'サイズ取得中',imgTitle:'画像タイトル',imgNotes:'個別メモ',imgSource:'個別出典（空欄時はセット出典を使用）',
   cover:'カバー',setCover:'カバーに設定',moveUp:'上へ',moveDown:'下へ',remove:'削除',progressAria:'デモ進行状況',
   maxFiles:'1回あたり最大 100 枚',badType:'未対応の形式です',tooLarge:'20 MB を超えています',localOnly:'画像は端末内でのみプレビューされ、まだ送信されていません。',sampleFile:'サンプル画像',sampleFail:'サンプル画像を読み込めませんでした。ローカル画像を選択してください。',
   nthSet:'セット {n}',removeBadFirst:'読み込めない画像を先に削除してください',simRunning:'デモ進行中：サーバーへファイルは送信されません。',simDone:'デモ完了。アップロードおよび投稿作成は行われていません。',
   pending:'審査待ち',approved:'承認済み',rejected:'差し戻し',needNote:'差し戻す場合は修正理由を入力してください。',
   helpGallery:'画像ごとに処理できます。共通資料の承認後に公開可能になります。',helpEntry:'本文の差分と審査意見を表示します。マージは GitHub 上で行われます。',helpArticle:'本文・出典・関連項目を確認してから承認または差し戻します。',
   resGallery:'デモ：{n}/2 枚を承認。',resMetaPending:'共通資料が未承認のためまだ公開されません。',resPartial:'一部承認済み。残りの画像も続けて処理できます。',
   resEntry:'デモ：コメントを記録しました。実際のマージは GitHub で完了します。',resArtOk:'デモ：記事を承認しました。',resArtRej:'デモ：記事を差し戻しました。',
   samples:{
    gallery:[{title:'デモ設定 · ステージ衣装',note:'サンプル投稿者 · 新規 · 画像 2 枚',before:'未公開 · 新規設定',after:'キャラクター：サンプル\n設定名：ステージ衣装\n画像：正面・補足\n出典：サンプル出典'},{title:'デモ設定 · 資料補足',note:'サンプル投稿者 · 資料更新 · 画像 2 枚',before:'出典名未記入',after:'出典名と画像説明を追加'}],
    article:[{title:'デモ記事 · 制作記録',note:'サンプル著者 · 更新 · 審査待ち',before:'この記事では関連作品を紹介します。',after:'この記事では関連作品を紹介し、制作背景と出典を補足します。'}],
    entry:[{title:'デモ項目 · 資料整理',note:'サンプル編集者 · GitHub 審査フロー',before:'既存項目の概要',after:'出典と関連フィールドを追加。\n最終的なマージは GitHub で行われます。'}]
   }
  },
  en:{
   setFallback:'Set',totalSummary:'{photos} images · {sets} sets',decodeErr:'Cannot decode image; please remove it',staged:'Demo · Staged locally (not sent)',saving:'Demo · Verifying & saving',uploading:'Demo',queued:'Queued',
   previewAria:'Preview',readingSize:'Reading dimensions',imgTitle:'Image title',imgNotes:'Individual note',imgSource:'Individual source (blank uses set source)',
   cover:'Cover',setCover:'Set as cover',moveUp:'Move up',moveDown:'Move down',remove:'Remove',progressAria:'Demo upload progress',
   maxFiles:'Up to 100 images per batch',badType:'Unsupported format',tooLarge:'Exceeds 20 MB',localOnly:'Images are previewed locally and have not been uploaded.',sampleFile:'demo-sample',sampleFail:'Could not load sample images; please pick local files.',
   nthSet:'Set {n}',removeBadFirst:'Please remove unreadable images first',simRunning:'Demo progress: no files are sent to any server.',simDone:'Demo complete. Nothing was uploaded or submitted.',
   pending:'Pending',approved:'Approved',rejected:'Returned',needNote:'Please enter a revision note before returning.',
   helpGallery:'Review images individually; approved images publish after shared metadata is verified.',helpEntry:'Inspect prose diffs and notes here; final merge runs on GitHub.',helpArticle:'Verify prose, sources, and related entries before approving or returning.',
   resGallery:'Demo: {n}/2 images approved. ',resMetaPending:'Shared metadata is still pending verification.',resPartial:'Partially approved; remaining images can be processed next.',
   resEntry:'Demo: feedback recorded; entry merges complete on GitHub.',resArtOk:'Demo: article approved.',resArtRej:'Demo: article returned for revision.',
   samples:{
    gallery:[{title:'Demo Set · Stage Costume',note:'Sample contributor · New · 2 images',before:'Unpublished · New set',after:'Character: Demo character\nSet title: Stage costume\nImages: Front & detail\nSource: Sample source'},{title:'Demo Set · Metadata supplement',note:'Sample contributor · Update · 2 images',before:'Source title missing',after:'Added source title and caption notes'}],
    article:[{title:'Demo Article · Production Notes',note:'Sample author · Revision · Pending',before:'This article introduces the release.',after:'This article introduces the release with production notes and sources.'}],
    entry:[{title:'Demo Entry · Archive cleanup',note:'Sample contributor · GitHub review flow',before:'Previous entry summary',after:'Added verified sources and relation fields.\nFinal merge completes on GitHub.'}]
   }
  }
 },locale);
 const unit=c.photosUnit||(locale==='en'?'images':locale==='ja'?'枚':'张');
 const $=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
 const text=(tag,value)=>{const e=document.createElement(tag);setIconLabel(e,value);return e;};
 let active='set-1',serial=1,files=[],selectedFile=null,simulating=false;
 const status=message=>$('[data-upload-status]').textContent=message;
 const sets=()=>all('[data-set]');
 function index(){const nav=$('[data-set-index]');nav.replaceChildren();sets().forEach((set,i)=>{const name=set.querySelector('[name=title]').value||`${p.setFallback} ${String(i+1).padStart(2,'0')}`,count=files.filter(f=>f.set===set.dataset.set).length,link=text('a',`${name} · ${count} ${unit}`);link.href='#'+set.id;if(set.dataset.set===active)link.setAttribute('aria-current','location');link.onclick=()=>{active=set.dataset.set;index();};nav.append(link);set.querySelector('h3').textContent=name;set.querySelector('[data-set-photo-count]').textContent=`${count} ${unit}`;});$('[data-upload-count]').textContent=p.totalSummary.replace('{photos}',String(files.length)).replace('{sets}',String(sets().length));$('[data-simulate-upload]').disabled=!files.length||simulating;}

 function preview(item){selectedFile=item.id;}
 function openPhoto(item,trigger){preview(item);const group=files.filter(f=>f.set===item.set);imageViewer().open(group.map(f=>({src:f.url,title:f.title||f.file.name,notes:`${formatBytes(f.file.size)} · ${f.width||'—'} × ${f.height||'—'} px`})),group.indexOf(item),trigger);}
 function progress(item){const row=root.querySelector(`[data-file-id="${item.id}"]`);if(!row)return;row.querySelector('progress').value=item.progress||0;row.querySelector('[data-file-state]').textContent=item.decodeError?p.decodeErr:item.state==='staged'?p.staged:item.state==='saving'?p.saving:item.state==='uploading'?`${p.uploading} · ${item.progress}% · ${formatBytes(item.file.size*item.progress/100)} / ${formatBytes(item.file.size)}`:p.queued+' · '+formatBytes(item.file.size);}
 function render(){all('[data-image-list]').forEach(list=>list.replaceChildren());for(const set of sets()){const items=files.filter(f=>f.set===set.dataset.set);items.forEach((item,i)=>{
 const row=text('div','');row.className='creation-image-row';row.dataset.fileId=item.id;
 const thumb=text('button','');thumb.type='button';thumb.className='creation-image-thumbnail';thumb.setAttribute('aria-label',`${p.previewAria} ${item.file.name}`);const img=new Image();img.src=item.url;img.alt=item.file.name;thumb.append(img);thumb.onclick=()=>openPhoto(item,thumb);
 const data=text('div','');data.className='creation-image-data';data.append(text('strong',item.file.name),text('small',`${formatBytes(item.file.size)} · ${item.width?`${item.width} × ${item.height} px`:p.readingSize} · ${item.file.type.split('/')[1].toUpperCase()}`));
 const fields=text('div','');fields.className='creation-image-inputs';for(const [key,label]of [['title',p.imgTitle],['notes',p.imgNotes],['sourceUrl',p.imgSource]]){const field=text('label',label),input=document.createElement('input');input.type=key==='sourceUrl'?'url':'text';input.value=item[key]||'';input.oninput=()=>item[key]=input.value;field.append(input);fields.append(field);}const perPhoto=document.createElement('details');perPhoto.className='creation-photo-details';const hint=text('p',layout.singleHint);hint.className='submission-hint';perPhoto.append(text('summary',layout.singleDetails),hint,fields);data.append(perPhoto);
 const tools=text('div','');tools.className='creation-image-tools';for(const [label,fn,kind]of [[i===0?p.cover:p.setCover,()=>{files=files.filter(f=>f!==item);files.unshift(item);render();},'cover'],[p.moveUp,()=>{const before=items[i-1];if(!before)return;const a=files.indexOf(item),b=files.indexOf(before);[files[a],files[b]]=[files[b],files[a]];render();},'up'],[p.moveDown,()=>{const after=items[i+1];if(!after)return;const a=files.indexOf(item),b=files.indexOf(after);[files[a],files[b]]=[files[b],files[a]];render();},'down'],[p.remove,()=>{if(simulating)return;files=files.filter(f=>f!==item);URL.revokeObjectURL(item.url);render();if(selectedFile===item.id){if(files.length)preview(files[0]);else{selectedFile=null;}}},'rm']]){const button=text('button',label);button.type='button';button.onclick=fn;button.disabled=simulating||(kind==='up'&&i===0)||(kind==='down'&&i===items.length-1);if(kind==='cover'&&i===0)button.setAttribute('aria-pressed','true');tools.append(button);}data.append(tools);const line=text('p','');line.dataset.fileState='';line.className='creation-image-state';const bar=document.createElement('progress');bar.max=100;bar.value=item.progress||0;bar.setAttribute('aria-label',`${item.file.name} ${p.progressAria}`);data.append(line,bar);row.append(thumb,data);set.querySelector('[data-image-list]').append(row);progress(item);
 });}index();}
 async function addFiles(list,setId=active){if(simulating)return;const messages=[];for(const file of list){if(files.length>=uploadLimits.batchFiles){messages.push(p.maxFiles);break;}if(!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)){messages.push(`${file.name}：${p.badType}`);continue;}if(file.size>uploadLimits.fileBytes){messages.push(`${file.name}：${p.tooLarge}`);continue;}const item={id:crypto.randomUUID(),set:setId,file,url:URL.createObjectURL(file),state:'queued',progress:0};files.push(item);const image=new Image();image.src=item.url;try{await image.decode();item.width=image.naturalWidth;item.height=image.naturalHeight;}catch{item.decodeError=true;}render();preview(item);}status(messages.length?messages.join('；'):p.localOnly);}
 $('[data-demo-files]').onclick=async()=>{const button=$('[data-demo-files]');button.disabled=true;try{const examples=await Promise.all(['/images/albums/fate-vwp-1400x1400.jpg','/images/albums/koko/prayer.jpg'].map(async(path,i)=>{const response=await fetch(path);if(!response.ok)throw Error();return new File([await response.blob()],`${p.sampleFile}-${i+1}.jpg`,{type:'image/jpeg'});}));await addFiles(examples);}catch{status(p.sampleFail);}finally{button.disabled=false;}};
 root.addEventListener('change',event=>{if(!event.target.matches('[data-file-picker]'))return;const set=event.target.closest('[data-set]');void addFiles([...event.target.files],set.dataset.set);event.target.value='';});
 root.addEventListener('click',event=>{const trigger=event.target.closest('[data-select-set]');if(trigger){active=trigger.dataset.selectSet;index();trigger.closest('[data-set]').querySelector('[data-file-picker]').click();}});
 root.addEventListener('input',event=>{if(event.target.matches('[name=title]'))index();});
 root.addEventListener('dragover',event=>{const zone=event.target.closest('[data-drop-set]');if(zone){event.preventDefault();zone.dataset.dragging='';}});root.addEventListener('dragleave',event=>event.target.closest('[data-drop-set]')?.removeAttribute('data-dragging'));root.addEventListener('drop',event=>{const zone=event.target.closest('[data-drop-set]');if(!zone)return;event.preventDefault();zone.removeAttribute('data-dragging');active=zone.dataset.dropSet;void addFiles([...event.dataTransfer.files],active);});
 root.addEventListener('paste',event=>{const set=event.target.closest('[data-set]');if(!set)return;const images=[...event.clipboardData.files].filter(f=>f.type.startsWith('image/'));if(images.length){event.preventDefault();void addFiles(images,set.dataset.set);}});
 $('[data-add-set]').onclick=()=>{if(simulating)return;serial++;const node=sets()[0].cloneNode(true);node.dataset.set=`set-${serial}`;node.id=`creation-set-${serial}`;node.querySelector('.creation-caption').textContent=`${String(serial).padStart(2,'0')} / SET`;node.querySelector('h3').textContent=p.nthSet.replace('{n}',String(serial));node.querySelector('[data-image-list]').replaceChildren();node.querySelectorAll('[name]').forEach(e=>{e.value='';e.id=`set-${serial}-${e.name}`;e.closest('label')?.setAttribute('for',e.id);});node.querySelectorAll('[data-select-set]').forEach(e=>e.dataset.selectSet=node.dataset.set);node.querySelector('[data-drop-set]').dataset.dropSet=node.dataset.set;$('[data-set-container]').append(node);active=node.dataset.set;index();node.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});};
 $('[data-simulate-upload]').onclick=async()=>{if(simulating)return;if(files.some(f=>f.decodeError)){status(p.removeBadFirst);return;}simulating=true;render();status(p.simRunning);let next=0;const worker=async()=>{while(next<files.length){const item=files[next++];item.state='uploading';for(let n=0;n<=100;n+=20){item.progress=n;item.state=n===100?'saving':'uploading';progress(item);$('[data-total-progress]').value=files.reduce((sum,f)=>sum+f.progress,0)/files.length;await new Promise(r=>setTimeout(r,180));}item.state='staged';progress(item);}};await Promise.all(Array.from({length:Math.min(uploadLimits.concurrency,files.length)},worker));simulating=false;render();status(p.simDone);};
 const assets=['/images/albums/fate-vwp-1400x1400.jpg','/images/albums/koko/prayer.jpg'];
 const samples=p.samples;
 let reviewType='gallery',reviewIndex=0,imageIndex=0,imageStates=[p.pending,p.pending];
 function review(){const list=$('[data-review-queue]');list.replaceChildren();const q=$('[data-review-search]').value;samples[reviewType].forEach((sample,i)=>{if(q&&!sample.title.toLowerCase().includes(q.toLowerCase()))return;const b=text('button','');b.type='button';b.setAttribute('aria-pressed',String(i===reviewIndex));b.append(text('strong',sample.title),text('small',sample.note));b.onclick=()=>{reviewIndex=i;imageStates=[p.pending,p.pending];review();};list.append(b);});const current=samples[reviewType][reviewIndex];$('[data-review-title]').textContent=current.title;$('[data-review-description]').textContent=current.note;$('[data-review-meta]').textContent=reviewType==='gallery'?'VISUAL ARCHIVE / DEMO':reviewType==='article'?'ARTICLE / DEMO':'ENTRY / DEMO';$('[data-review-before]').textContent=current.before;$('[data-review-after]').textContent=current.after;$('[data-review-gallery]').hidden=reviewType!=='gallery';$('[data-shared-review]').hidden=reviewType!=='gallery';$('[data-review-scope]').closest('label').hidden=reviewType!=='gallery';$('[data-review-help]').textContent=reviewType==='gallery'?p.helpGallery:reviewType==='entry'?p.helpEntry:p.helpArticle;$('[data-review-status]').textContent='';all('[data-review-image-status]').forEach(e=>e.textContent=imageStates[Number(e.dataset.reviewImageStatus)]);}
 all('[data-review-image]').forEach(b=>b.onclick=()=>{imageIndex=Number(b.dataset.reviewImage);all('[data-review-image]').forEach(e=>e.setAttribute('aria-pressed',String(e===b)));$('[data-review-large]').src=assets[imageIndex];});
 $('[data-review-type]').onchange=event=>{reviewType=event.target.value;reviewIndex=0;review();};$('[data-review-search]').oninput=review;
 function decide(approved){const note=$('[data-review-note]');if(!approved&&!note.value.trim()){$('[data-review-status]').textContent=p.needNote;note.focus();return;}if(reviewType==='gallery'){const scope=$('[data-review-scope]').value;imageStates=imageStates.map((state,i)=>scope==='all'||i===imageIndex?(approved?p.approved:p.rejected):state);all('[data-review-image-status]').forEach(e=>e.textContent=imageStates[Number(e.dataset.reviewImageStatus)]);const accepted=imageStates.filter(s=>s===p.approved).length;$('[data-review-status]').textContent=p.resGallery.replace('{n}',String(accepted))+(accepted&&!$('[data-approve-metadata]').checked?p.resMetaPending:accepted===1?p.resPartial:'');}else $('[data-review-status]').textContent=reviewType==='entry'?p.resEntry:approved?p.resArtOk:p.resArtRej;}
 $('[data-review-approve]').onclick=()=>decide(true);$('[data-review-reject]').onclick=()=>decide(false);
 all('[data-creation-mode]').forEach(button=>button.onclick=()=>{all('[data-creation-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));$('[data-creation-upload]').hidden=button.dataset.creationMode!=='upload';$('[data-creation-review]').hidden=button.dataset.creationMode!=='review';});
 window.addEventListener('pagehide',()=>{files.forEach(f=>URL.revokeObjectURL(f.url));});index();review();
}
