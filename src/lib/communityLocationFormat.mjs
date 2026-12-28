const REGION_OVERRIDES = {
 HK: {
  zh: '中国香港特别行政区',
  'zh-tw': '中國香港特別行政區',
  'zh-hk': '中國香港特別行政區',
  ja: '中国香港特別行政区',
  en: 'Hong Kong SAR, China',
 },
 MO: {
  zh: '中国澳门特别行政区',
  'zh-tw': '中國澳門特別行政區',
  'zh-hk': '中國澳門特別行政區',
  ja: '中国マカオ特別行政区',
  en: 'Macao SAR, China',
 },
 TW: {
  zh: '中国台湾省',
  'zh-tw': '中國台灣省',
  'zh-hk': '中國台灣省',
  ja: '中国台湾省',
  en: 'Taiwan Province, China',
 },
};

export function safeDisplayName(code, locale, type) {
 if(!code)return '';
 const upper=String(code).trim().toUpperCase();
 const loc=String(locale||'zh').trim().toLowerCase();
 if(type==='region'&&REGION_OVERRIDES[upper]){
  const map=REGION_OVERRIDES[upper];
  if(map[loc])return map[loc];
  if(loc.startsWith('zh-hant')||loc.endsWith('-tw')||loc.endsWith('-hk')||loc.endsWith('-mo'))return map['zh-tw'];
  if(loc.startsWith('zh'))return map.zh;
  if(loc.startsWith('ja'))return map.ja;
  return map.en;
 }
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
