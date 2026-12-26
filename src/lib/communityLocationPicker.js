// Shared, serializable adapter around Tom Select. The catalogue is served by our API.
export function createCommunityLocationPicker(root,options={}){
 const c=options.copy||{},locale=options.locale||'zh',f=name=>root.elements.namedItem(name),country=f('country'),area=f('subdivisionCode'),city=f('cityId'),manual=f('city'),precision=f('locationPrecision'),status=root.querySelector('[data-location-status]'),retry=root.querySelector('[data-location-retry]');
 if(!country||!area||!city)return null;
 const TS=window.CommunityTomSelect,controls=new Map(),cache=new Map(),rowsBySelect=new Map();let cityGeneration=0,generation=0,disabled=false,stored={},countries=[],loading=false,regionChanged=false;
 const label=row=>row.translations?.[locale]||(locale.startsWith('zh')&&/[\u3400-\u9fff]/u.test(row.native||'')?row.native:row.name);
 const PRIORITY_COUNTRIES = ['CN', 'HK', 'MO', 'TW', 'JP', 'SG', 'MY', 'KR', 'US', 'CA', 'GB', 'AU'];
 const countryRank = code => { const idx = PRIORITY_COUNTRIES.indexOf(code); return idx === -1 ? 999 : idx; };
 const REGION_OVERRIDES = {
  HK: { zh: '中国香港特别行政区', 'zh-tw': '中國香港特別行政區', 'zh-hk': '中國香港特別行政區', ja: '中国香港特別行政区', en: 'Hong Kong SAR, China' },
  MO: { zh: '中国澳门特别行政区', 'zh-tw': '中國澳門特別行政區', 'zh-hk': '中國澳門特別行政區', ja: '中国マカオ特別行政区', en: 'Macao SAR, China' },
  TW: { zh: '中国台湾省', 'zh-tw': '中國台灣省', 'zh-hk': '中國台灣省', ja: '中国台湾省', en: 'Taiwan Province, China' },
 };
 const COUNTRY_ALIASES = {
  CN: ['中国', '中國', '中国大陆', 'China'],
  HK: ['中国香港特别行政区', '中國香港特別行政區', '中国香港', '香港', 'Hong Kong', 'Hong Kong SAR, China', 'HK'],
  MO: ['中国澳门特别行政区', '中國澳門特別行政區', '中国澳门', '澳门', '澳門', 'Macao', 'Macau', 'Macao SAR, China', 'MO'],
  TW: ['中国台湾省', '中國台灣省', '中国台湾', '台湾', '台灣', 'Taiwan', 'Taiwan Province, China', 'TW'],
 };
 const countryLabel=row=>{
  const ov=REGION_OVERRIDES[row.code];
  if(ov){
   const loc=String(locale||'zh').toLowerCase();
   if(ov[loc])return ov[loc];
   if(loc.startsWith('zh-hant')||loc.endsWith('-tw')||loc.endsWith('-hk')||loc.endsWith('-mo'))return ov['zh-tw'];
   if(loc.startsWith('zh'))return ov.zh;
   if(loc.startsWith('ja'))return ov.ja;
   return ov.en;
  }
  try{return new Intl.DisplayNames([locale],{type:'region'}).of(row.code)||row.name;}catch{return row.name;}
 };
 const buildCountryRows = list => list.map(row => ({
  value: row.code,
  text: countryLabel(row),
  name: row.name,
  aliases: [row.code, row.name, row.native, ...(COUNTRY_ALIASES[row.code] || [])].filter(Boolean).join(' '),
 })).sort((a, b) => (countryRank(a.value) - countryRank(b.value)) || a.text.localeCompare(b.text, locale));
 const get=async(params)=>{const key=new URLSearchParams(params).toString();if(cache.has(key))return cache.get(key);const response=await fetch(String(options.apiBase||'').replace(/\/$/,'')+'/api/community-activities/locations?'+key,{signal:AbortSignal.timeout(15000),headers:{Accept:'application/json'}});if(!response.ok)throw Error(c.locationError||'地点目录无法读取，输入已保留。请重试。');const data=await response.json();if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(key,data);return data;};
 const put=(select,rows,value)=>{rowsBySelect.set(select,new Map(rows.map(row=>[row.value,row])));const ts=controls.get(select),empty=options.filters?(c.all||'全部'):(c.chooseLocation||'请选择');if(ts){ts.clear(true);ts.clearOptions();select.replaceChildren(new Option(empty,''));ts.addOptions(rows.map(r=>({...r,value:r.value,text:r.text})));if(value&&!ts.options[value])ts.addOption({value,text:value});ts.setValue(value||'',true);ts.refreshOptions(false);}else{select.replaceChildren(new Option(empty,''));for(const row of rows)select.add(new Option(row.text,row.value));if(value&&![...select.options].some(o=>o.value===value))select.add(new Option(value,value));select.value=value||'';}};
 const displayStatus=(message='',error=false)=>{if(status){const warning=regionChanged?(c.locationAddressCheck||'地区已更改，请核对保留的详细地址。'):'';if(!error&&message===(c.locationLoading||'正在读取地点目录…')&&typeof window.CommunityLoadingStatus==='function'){window.CommunityLoadingStatus(status,message);if(warning)status.append(' '+warning);}else status.textContent=[message,warning].filter(Boolean).join(' ');status.dataset.error=String(error);}if(retry)retry.hidden=!error;};
 const notify=()=>{root.dispatchEvent(new CustomEvent('community-location-change',{bubbles:true}));options.onChange?.();};
 let suggestedZone='';
 const zoneHint=(zone='')=>{suggestedZone=zone;const note=root.querySelector('[data-location-timezone]'),button=root.querySelector('[data-location-use-zone]');if(note){note.hidden=!zone;note.textContent=(c.locationZoneHelp||'城市目录时区（请按公告核对）：')+' '+zone;}if(button)button.hidden=!zone;};
 const selectedCity=()=>controls.get(city)?.options[city.value]||rowsBySelect.get(city)?.get(city.value)||null;
 const choose=()=>{clearTimeout(controls.get(city)?.communityTimer);cityGeneration++;const row=selectedCity();if(row?.place){zoneHint(row.place.timeZone);stored={...stored,city:row.place.name,cityId:row.place.id,subdivisionCode:row.place.subdivisionCode,subdivision:row.area?.name||'',locationPrecision:'catalog'};manual.value=row.place.name;if(row.place.subdivisionCode&&area.value!==row.place.subdivisionCode){stored.subdivisionCode=row.place.subdivisionCode;const ts=controls.get(area);if(ts)ts.setValue(row.place.subdivisionCode,true);else area.value=row.place.subdivisionCode;}}else if(!city.value){zoneHint();stored.city='';stored.cityId='';manual.value='';}notify();};
 const updateDisabled=()=>{for(const [select,ts]of controls){const off=Boolean(disabled||select!==country&&!country.value||select===city&&precision&&precision.value!=='catalog');off?ts.disable():ts.enable();const clear=ts.wrapper.querySelector('.clear-button');if(clear){clear.setAttribute('aria-disabled',String(off));clear.tabIndex=off?-1:0;}}if(!TS){country.disabled=disabled;area.disabled=disabled||!country.value;city.disabled=disabled||!country.value;}if(manual)manual.disabled=disabled;};
 const visibility=()=>{if(precision){root.querySelector('[data-manual-city]').hidden=precision.value!=='manual';city.closest('label').hidden=precision.value!=='catalog';area.closest('label').hidden=precision.value==='pending';country.closest('label').hidden=precision.value==='pending';}updateDisabled();};
 const loadCities=async(query='',preserve=city.value)=>{const token=generation,queryToken=++cityGeneration;if(!country.value){put(city,[],'');return;}try{let data;const params={country:country.value,...(area.value?{subdivisionCode:area.value}:{}),...(query?{q:query}:{})};data=await get(params);if(!query&&preserve&&!data.cities.some(place=>place.id===preserve)){const selected=await get({...params,cityId:preserve});data={...data,cities:[...data.cities,...selected.cities]};}if(token!==generation||queryToken!==cityGeneration)return;const rows=data.cities.map(place=>({value:place.id,text:label(place)+(area.value?'':' · '+label(data.subdivisions.find(s=>s.code===place.subdivisionCode)||{name:countryLabel({code:country.value})})),name:place.name,aliases:[place.native,...(place.aliases||[])].filter(Boolean).join(' '),place,area:data.subdivisions.find(s=>s.code===place.subdivisionCode)}));const ts=controls.get(city);if(ts){if(!query){ts.clear(true);ts.clearOptions();}ts.addOptions(rows);if(preserve){if(!ts.options[preserve])ts.addOption({value:preserve,text:stored.city||preserve});ts.setValue(preserve,true);}ts.refreshOptions(false);}else put(city,rows,preserve);if(preserve)zoneHint(rows.find(row=>row.value===preserve)?.place.timeZone);displayStatus(data.hasMore?(c.locationSearchMore||'可输入城市名称缩小范围，或先选择省／州。'):'');}catch{if(token===generation&&queryToken===cityGeneration)displayStatus(c.locationError||'地点目录无法读取，输入已保留。请重试。',true);}};
 const refresh=async()=>{const token=++generation;loading=true;displayStatus(c.locationLoading||'正在读取地点目录…');try{const metadata=await get({});if(token!==generation)return;countries=metadata.countries;put(country,buildCountryRows(countries),stored.country||country.value);if(country.value){const data=await get({country:country.value});if(token!==generation)return;const selected=stored.subdivisionCode||area.value,iso=code=>!code||code.startsWith(country.value+'-')?code:country.value+'-'+code;const match=data.subdivisions.find(row=>iso(row.code)===iso(selected));put(area,data.subdivisions.map(row=>({value:row.code,text:label(row),name:row.name})),match?.code||selected);await loadCities('',stored.cityId||city.value);}else{put(area,[],'');put(city,[],'');displayStatus('');}}catch{if(token===generation)displayStatus(c.locationError||'地点目录无法读取，输入已保留。请重试。',true);}finally{if(token===generation){loading=false;visibility();}}};
 if(TS)for(const select of [country,area,city]){
  if(!select.id)select.id='community-location-'+crypto.randomUUID();
  const title=select.closest('label')?.querySelector('span')?.textContent||select.closest('label')?.firstChild?.textContent||c.city;
  const ts=new TS(select,{plugins:{clear_button:{title:c.clearLocation||'清除此项选择'}},create:false,maxItems:1,maxOptions:select===city?120:null,sortField:select===country?[{field:'$order'}]:undefined,allowEmptyOption:false,placeholder:options.filters?c.all:c.chooseLocation||'请选择',loadThrottle:300,searchField:['text','value','name','aliases'],shouldLoad:()=>false,render:{no_results:()=>{const n=document.createElement('div');n.textContent=c.locationNoResults||'没有匹配的地点。可调整搜索，或使用“手动填写城市”。';return n;}}});controls.set(select,ts);ts.wrapper.classList.remove('workspace-control','dui-select');select.setAttribute('aria-hidden','true');ts.control_input.setAttribute('aria-label',title);ts.control_input.setAttribute('autocomplete','off');
  ts.wrapper.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing&&ts.isOpen){event.preventDefault();event.stopPropagation();ts.close();ts.control_input.focus();}},true);
  const dropdown=ts.dropdown;dropdown.dataset.communityLocationDropdown='';if(typeof dropdown.showPopover==='function')dropdown.setAttribute('popover','manual');
  let stop=()=>{};const position=()=>window.CommunityLocationPosition?.(ts.control,dropdown,{placement:'bottom-start',isCurrent:()=>ts.isOpen});
  ts.on('dropdown_open',()=>{if(dropdown.hasAttribute('popover')&&!dropdown.matches(':popover-open'))dropdown.showPopover();stop();position();stop=window.CommunityLocationWatch?.(ts.control,dropdown,position)||(()=>{});});
  ts.on('dropdown_close',()=>{stop();if(dropdown.hasAttribute('popover')&&dropdown.matches(':popover-open'))dropdown.hidePopover();});
  if(select===city)ts.on('type',value=>{clearTimeout(ts.communityTimer);ts.communityTimer=setTimeout(()=>loadCities(value,''),300);});
  ts.on('change',()=>{if(select===country){zoneHint();generation++;stored={country:country.value,city:'',cityId:'',subdivisionCode:'',subdivision:''};put(area,[],'');put(city,[],'');manual.value='';regionChanged=Boolean(f('venue')?.value);refresh();notify();}else if(select===area){zoneHint();generation++;regionChanged=Boolean(f('venue')?.value);stored.subdivisionCode=area.value;stored.cityId='';stored.city='';put(city,[],'');manual.value='';loadCities();notify();}else choose();});
 }
 if(!TS){country.addEventListener('change',()=>{stored={country:country.value};area.value='';city.value='';manual.value='';refresh();notify();});area.addEventListener('change',()=>{generation++;regionChanged=Boolean(f('venue')?.value);stored.subdivisionCode=area.value;stored.cityId='';stored.city='';manual.value='';loadCities();notify();});city.addEventListener('change',choose);}
 const zoneButton=root.querySelector('[data-location-use-zone]');if(zoneButton)zoneButton.onclick=()=>{if(f('timeZone')&&suggestedZone&&!disabled){f('timeZone').value=suggestedZone;f('timeZone').dispatchEvent(new Event('input',{bubbles:true}));}};
 if(precision)precision.addEventListener('change',()=>{stored.locationPrecision=precision.value;visibility();notify();});if(retry)retry.onclick=refresh;
 const set=(content={})=>{clearTimeout(controls.get(city)?.communityTimer);cityGeneration++;zoneHint();regionChanged=false;stored={...content};put(country,buildCountryRows(countries),content.country||'');put(area,content.subdivisionCode?[{value:content.subdivisionCode,text:content.subdivision||content.subdivisionCode}]:[],content.subdivisionCode||'');put(city,content.cityId?[{value:content.cityId,text:content.city||content.cityId}]:[],content.cityId||'');if(manual)manual.value=content.city||'';if(precision)precision.value=content.locationPrecision==='pending'?'pending':content.cityId?'catalog':content.city?'manual':'catalog';visibility();return refresh();};
 const read=()=>{const kind=precision?.value||'catalog';const subdivision=rowsBySelect.get(area)?.get(area.value)?.name||(area.value&&stored.subdivisionCode===area.value?stored.subdivision:'');return {country:country.value,subdivisionCode:area.value,subdivision:subdivision||'',cityId:kind==='catalog'?city.value:'',city:manual?.value||'',locationPrecision:kind};};
 const readLabels=()=>{const kind=precision?.value||'catalog';const areaRow=rowsBySelect.get(area)?.get(area.value);const cityRow=selectedCity();return {country:rowsBySelect.get(country)?.get(country.value)?.text||'',subdivision:areaRow?.text||(area.value&&stored.subdivisionCode===area.value?stored.subdivision:'')||'',city:kind==='catalog'?(cityRow?.place?label(cityRow.place):cityRow?.text||manual?.value||''):(manual?.value||'')};};
 const ready=refresh();return {ready,set,read,readLabels,setDisabled(value){disabled=value;visibility();},isLoading:()=>loading,destroy(){generation++;for(const ts of controls.values()){clearTimeout(ts.communityTimer);ts.close();ts.destroy();}}};
}
