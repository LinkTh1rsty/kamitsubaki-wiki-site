export function safeDisplayName(code, locale, type) {
 if(!code)return '';
 try{return new Intl.DisplayNames([locale],{type}).of(code)||code;}catch{return code;}
}

export function catalogLocationName(row,locale){
 return row.translations?.[locale]||(locale.startsWith('zh')&&/[\u3400-\u9fff]/u.test(row.native||'')?row.native:row.name);
}

export function formatCommunityLocation(activity,locale='zh',convert=value=>value){
 if(activity.mode==='online')return '';
 const country=safeDisplayName(activity.country,locale,'region');
 const label=key=>locale.startsWith('zh')?convert(activity.locationTranslations?.[key]?.[locale]||activity.locationLabels?.[key]||activity[key]||''):convert(activity[key]||'');
 return [country,label('subdivision'),label('city'),convert(activity.venue||'')].filter((value,index,all)=>value&&all.indexOf(value)===index).join(' · ');
}
