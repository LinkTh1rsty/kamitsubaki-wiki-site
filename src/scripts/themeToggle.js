import {themeStorageKey,accentStorageKey,occasionStorageKey,normalizeTheme,normalizeAccent,normalizeOccasion,resolveTheme} from '../lib/appearance.mjs';
const media=window.matchMedia('(prefers-color-scheme: dark)');
const root=document.documentElement;
function updateOptions(){
 for(const [selector,key,current] of [['[data-theme-toggle]','themeValue',root.dataset.themePreference],['[data-accent-toggle]','accentValue',root.dataset.interfaceAccent],['[data-occasion-toggle]','occasionValue',normalizeOccasion(root.dataset.occasionPreference)]]){
  document.querySelectorAll(selector).forEach(button=>{const selected=button.dataset[key]===current;button.setAttribute('aria-checked',String(selected));button.classList.toggle('is-active',selected);button.tabIndex=selected?0:-1;});
 }
}
function syncThemeColorMeta(resolvedTheme){
 const color=resolvedTheme==='light'?'#ffffff':'#030303';
 root.dataset.themeColor=color;
 for(const meta of document.head.querySelectorAll('meta[name="theme-color"]'))meta.setAttribute('content',color);
}
function apply({theme=root.dataset.themePreference,accent=root.dataset.interfaceAccent,occasion=root.dataset.occasionPreference}={},persist=false){
 const preference=normalizeTheme(theme),color=normalizeAccent(accent),seasonal=normalizeOccasion(occasion);
 const prevSeasonal=normalizeOccasion(root.dataset.occasionPreference);
 const resolved=resolveTheme(preference,media.matches);
 root.dataset.themePreference=preference;root.dataset.theme=resolved;root.dataset.interfaceAccent=color;root.dataset.occasionPreference=seasonal;root.classList.toggle('dark',resolved==='dark');syncThemeColorMeta(resolved);updateOptions();
 if(persist)try{localStorage.setItem(themeStorageKey,preference);localStorage.setItem(accentStorageKey,color);localStorage.setItem(occasionStorageKey,seasonal);}catch{/* Keep the current visual choice even when storage is unavailable. */}
 if(persist&&seasonal!==prevSeasonal)window.dispatchEvent(new CustomEvent('kamitsubaki-occasion-preference-change',{detail:{preference:seasonal}}));
}
function initialize(){
 apply();
 document.addEventListener('click',event=>{const button=event.target instanceof Element&&event.target.closest('[data-theme-toggle],[data-accent-toggle],[data-occasion-toggle]');if(!(button instanceof HTMLButtonElement))return;apply(button.hasAttribute('data-theme-toggle')?{theme:button.dataset.themeValue}:button.hasAttribute('data-accent-toggle')?{accent:button.dataset.accentValue}:{occasion:button.dataset.occasionValue},true);});
 document.addEventListener('keydown',event=>{const target=event.target;if(!(target instanceof HTMLButtonElement)||!target.matches('[data-theme-toggle],[data-accent-toggle],[data-occasion-toggle]'))return;const group=target.closest('[role=radiogroup]');if(!group)return;const buttons=[...group.querySelectorAll('button[role=radio]')],index=buttons.indexOf(target);const next=['ArrowRight','ArrowDown'].includes(event.key)?(index+1)%buttons.length:['ArrowLeft','ArrowUp'].includes(event.key)?(index+buttons.length-1)%buttons.length:event.key==='Home'?0:event.key==='End'?buttons.length-1:-1;if(next<0)return;event.preventDefault();buttons[next].focus();buttons[next].click();});
 window.addEventListener('kamitsubaki-occasion-preference-change',event=>{let next=event?.detail?.preference;if(!next)try{next=localStorage.getItem(occasionStorageKey);}catch{}apply({occasion:next});});
 window.addEventListener('storage',event=>{if(!event.key||[themeStorageKey,accentStorageKey,occasionStorageKey].includes(event.key))try{apply({theme:localStorage.getItem(themeStorageKey),accent:localStorage.getItem(accentStorageKey),occasion:localStorage.getItem(occasionStorageKey)});}catch{}});
 media.addEventListener('change',()=>apply());
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initialize,{once:true});else initialize();
