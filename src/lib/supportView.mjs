import {withSupportQr,supportTier} from './supportCatalog.mjs';
import {supportExperienceCopy} from './supportExperienceCopy.mjs';
import {supportImageUrl,supportQrCropStyle} from './supportAssets.mjs';
import {iconMarkup} from './icons.mjs';
import { orderSupporters } from './supporterOrder.mjs';
const escapeHtml = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export function supportLink(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? escapeHtml(url.href) : ''; } catch { return ''; }
}

/** Accept only the public API contract before touching the existing page. */
export function validSupportPayload(payload) {
  const data=payload?.data;
  const label=value=>value&&typeof value==='object'&&typeof value.zh==='string';
  const amount=value=>value===null||(typeof value==='number'&&Number.isFinite(value)&&value>=0);
  if(!data||typeof data.currency!=='string'||!Array.isArray(data.channels)||!Array.isArray(data.costs)||!Array.isArray(data.annualReports)||!Array.isArray(data.sponsors))return false;
  try {
    new Intl.NumberFormat('en',{style:'currency',currency:data.currency});
    if(!data.channels.every(item=>typeof item.id==='string'&&label(item.name)&&label(item.description)))return false;
    if(!data.costs.every(item=>label(item.name)&&label(item.description)&&amount(item.annualEstimate)))return false;
    if(!data.sponsors.every(item=>typeof item.name==='string'&&item.public===true&&(item.pinned===undefined||typeof item.pinned==='boolean')&&(item.message===undefined||typeof item.message==='string')))return false;
    return data.annualReports.every(item=>{
      new Intl.NumberFormat('en',{style:'currency',currency:item.currency});
      return Number.isInteger(item.year)&&amount(item.received)&&amount(item.spent)&&(item.note===null||label(item.note))&&Array.isArray(item.entries)&&item.entries.every(entry=>typeof entry.date==='string'&&['income','expense'].includes(entry.type)&&label(entry.description)&&amount(entry.amount)&&entry.amount!==null);
    });
  }catch{return false;}
}

export function supporterAvatar(raw,apiBase='https://api.kamitsubaki.wiki') {
 if(typeof raw!=='string'||!raw)return '';
 try {const u=new URL(raw,apiBase),api=new URL(apiBase);return !u.username&&!u.password&&((u.protocol==='https:'&&!u.port&&/^pic\d*\.afdiancdn\.com$/.test(u.hostname))||(u.origin===api.origin&&/^\/api\/supporters\/avatars\/[a-f\d-]{36}$/.test(u.pathname)))?u.href:'';}catch{return '';}
}

export function renderSupportData(data,copy,locale,apiBase,embedded=false) {
  const e=escapeHtml;
  const local=value=>e(value?.[locale]||value?.zh||value?.en||'');
  const amount=(value,currency=data.currency)=>value===null?e(copy.pending):e(new Intl.NumberFormat(locale,{style:'currency',currency,currencyDisplay:'code',maximumFractionDigits:2}).format(value));
  const external=(href,label)=>`<a class="support-text-link" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${e(label)} (${e(copy.external)})">${e(label)}<span aria-hidden="true">${iconMarkup('arrow-up-right')}</span></a>`;
  const directTip=locale==='en'
    ?'Leave your nickname in the transfer note (or reach out via email/community) if you would like to appear on the supporter wall.'
    :locale==='ja'
      ?'支援者一覧への掲載をご希望の場合は、送金メモにお名前をご記入いただくか運営までご連絡ください。'
      :'扫码赞赏若希望登上感谢名单，可在转账备注留下昵称（或通过社区群 / 邮箱联系站长登记）。';

  const channels=data.channels.map(withSupportQr).filter(item=>(!embedded||item.id!=='afdian')&&(supportLink(item.url)||supportImageUrl(item.qrImageUrl))).map((item,i)=>{
    const href=supportLink(item.url),qr=escapeHtml(supportImageUrl(item.qrImageUrl)||''),qrLabel=locale==='en'?'Save original QR image':locale==='ja'?'QRコードの原画像を保存':'保存二维码原图';
    const isDirectQr=Boolean(qr&&!href);
    return `<article class="support-channel${isDirectQr?' support-channel--qr':''}" data-available="${Boolean(href||qr)}" aria-labelledby="channel-${e(item.id)}"><div class="support-channel__top"><span class="support-index" aria-hidden="true">${String(i+1).padStart(2,'0')}</span><span class="support-status"><span aria-hidden="true"></span>${e(href||qr?copy.available:copy.unavailable)}</span></div><div class="support-channel__layout"><div class="support-channel__copy"><h3 id="channel-${e(item.id)}">${local(item.name)}</h3><p>${local(item.description)}</p>${item.recipientLabel?`<p class="support-channel__recipient">${local(item.recipientLabel)}</p>`:''}${isDirectQr?`<p class="support-channel__wall-tip">${e(directTip)}</p>`:''}<div class="support-channel__action">${href?`<a class="support-button" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${e(copy.visit)} · ${local(item.name)} (${e(copy.external)})">${e(copy.visit)}<span aria-hidden="true">${iconMarkup('arrow-up-right')}</span></a><span class="support-note">${e(copy.external)}</span>`:qr?`<a class="support-channel__save" href="${qr}" download target="_blank" rel="noopener noreferrer">${iconMarkup('download',{width:13,height:13})}<span>${e(qrLabel)}</span></a>`:`<span class="support-note">${e(copy.unavailableNote)}</span>`}</div></div>${qr?`<div class="support-channel__qr"><a class="support-qr-frame" href="${qr}" target="_blank" rel="noopener noreferrer"><span class="support-qr-window" data-cropped="${Boolean(supportQrCropStyle(item))}" style="${e(supportQrCropStyle(item))}"><img src="${qr}" alt="${local(item.name)}" loading="lazy"></span></a></div>`:''}</div></article>`;
  }).join('');

  const allCostsPending=data.costs.length>0&&data.costs.every(item=>item.annualEstimate===null);
  const costs=allCostsPending
    ? `<div class="support-cost-cards">${data.costs.map((item,idx)=>`<article class="support-cost-card"><span class="support-cost-card__idx">${String(idx+1).padStart(2,'0')}</span><h3>${local(item.name)}</h3><p>${local(item.description)}</p></article>`).join('')}</div><p class="support-note support-cost-note">${e(copy.costsPending)}</p>`
    : `<dl class="support-cost-list">${data.costs.map(item=>`<div><dt>${local(item.name)}</dt><dd class="support-cost-description">${local(item.description)}</dd><dd class="support-cost-amount"><span>${e(copy.estimate)}</span><strong>${amount(item.annualEstimate)}</strong></dd></div>`).join('')}</dl>${data.costs.some(item=>item.annualEstimate===null)?`<p class="support-note support-cost-note">${e(copy.costsPending)}</p>`:''}`;

  const reports=[...data.annualReports].sort((a,b)=>b.year-a.year).map((report,i)=>{
    const pending=report.received===null&&report.spent===null&&!report.entries.length;
    const difference=report.received===null||report.spent===null?null:Math.round((report.received-report.spent)*100)/100;
    const totalsBlock=pending
      ? `<div class="support-report__pending-banner"><p>${e(copy.reportEmpty)}</p>${report.note?`<p class="support-report__note">${local(report.note)}</p>`:''}</div>`
      : `<dl class="support-totals">${[[copy.received,report.received],[copy.spent,report.spent],[copy.balance,difference]].map(([title,value])=>`<div><dt>${e(title)}</dt><dd class="${value===null?'is-pending':''}">${amount(value,report.currency)}</dd></div>`).join('')}</dl>${report.note?`<p class="support-report__note">${local(report.note)}</p>`:''}`;
    return `<details class="support-report" data-year="${report.year}" ${i===0?'open':''}><summary><span class="support-report__year">${report.year}</span><span>${e(copy.reportLabel)}</span><span class="support-report__status">${e(pending?copy.reportPending:copy.reportRecorded)}</span><span class="support-report__toggle" aria-hidden="true"></span></summary><div class="support-report__body">${totalsBlock}<div class="support-report__meta">${report.asOf?`<p class="support-note">${e(copy.asOf)} <time datetime="${e(report.asOf)}">${e(report.asOf)}</time></p>`:''}${supportLink(report.reportUrl)?external(supportLink(report.reportUrl),copy.reportLink):''}</div>${report.entries.length?`<div class="support-ledger" tabindex="0" role="region" aria-label="${e(report.year+' '+copy.reportLabel)}"><table><thead><tr><th scope="col">${e(copy.entryDate)}</th><th scope="col">${e(copy.entryDescription)}</th><th scope="col">${e(copy.entryAmount)}</th></tr></thead><tbody>${[...report.entries].sort((a,b)=>b.date.localeCompare(a.date)).map(entry=>`<tr><td><time datetime="${e(entry.date)}">${e(entry.date)}</time></td><td>${local(entry.description)}</td><td>${e(entry.type==='income'?copy.income:copy.expense)}<br>${amount(entry.amount,report.currency)}</td></tr>`).join('')}</tbody></table></div>`:''}</div></details>`;
  }).join('')||`<p class="support-empty">${e(copy.noReports)}</p>`;

  const exp=supportExperienceCopy(locale);
  const orderedSponsors=orderSupporters(data.sponsors);
  const allLabel=locale==='en'?'All supporters':locale==='ja'?'すべての支援者':'全部支持者';
  const contributorTag=locale==='en'?'Contributor':locale==='ja'?'貢献者':'共建者';
  const distinctTiers=[...new Set(orderedSponsors.map(item=>item.tier||'observer'))];
  const tierFilters=orderedSponsors.length>2&&distinctTiers.length>1
    ? `<div class="support-wall__filters" role="tablist" aria-label="${e(copy.wallTitle)}"><button type="button" role="tab" data-ui-custom data-wall-tier="all" aria-selected="true"><span>${e(allLabel)}</span><small>${orderedSponsors.length}</small></button>${distinctTiers.map(tierId=>{
        const count=orderedSponsors.filter(s=>(s.tier||'observer')===tierId).length;
        const name=supportTier(tierId)?.name||exp.supporter;
        return `<button type="button" role="tab" data-ui-custom data-wall-tier="${e(tierId)}" data-supporter-tier="${e(tierId)}" aria-selected="false"><i aria-hidden="true"></i><span>${e(name)}</span><small>${count}</small></button>`;
      }).join('')}</div>`
    : '';

  const wall=orderedSponsors.length
    ? `${tierFilters}<ul class="support-wall" role="list">${orderedSponsors.map(item=>{
        const tierId=item.tier||'observer';
        const tierLabel=supportTier(item.tier)?.name||exp.supporter;
        const avatarSrc=supporterAvatar(item.avatarUrl,apiBase);
        const msg=typeof item.message==='string'?item.message.trim():'';
        const hasWiki=item.hasWikiAccount===true;
        const nameHtml=supportLink(item.url)?external(supportLink(item.url),item.name):`<span class="support-wall__name">${e(item.name)}</span>`;
        return `<li data-supporter-tier="${e(tierId)}" data-pinned="${item.pinned===true?'true':'false'}"><div class="support-wall__head"><span class="support-wall__avatar" aria-hidden="true">${e(Array.from(item.name)[0]||'·')}${avatarSrc?`<img class="supporter-avatar" src="${e(avatarSrc)}" alt="" width="42" height="42" loading="lazy" referrerpolicy="no-referrer"/>`:''}</span><div class="support-wall__meta">${nameHtml}<div class="support-wall__badges"><small class="support-wall__tier" data-supporter-tier="${e(tierId)}"><i aria-hidden="true"></i>${e(tierLabel)}</small>${hasWiki?`<small class="support-wall__wiki-chip">${e(contributorTag)}</small>`:''}</div></div></div>${msg?`<p class="support-wall__message">“${e(msg)}”</p>`:''}</li>`;
      }).join('')}</ul>`
    : `<div class="support-empty"><span class="support-empty__mark" aria-hidden="true">${iconMarkup('plus')}</span><h3>${e(copy.wallEmpty)}</h3><p>${e(copy.wallEmptyBody)}</p></div>`;
  return {channels,costs,reports,wall};
}
