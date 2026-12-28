import {whenNear} from './lazyAsset.js';
export const selectionActiveSelector='[aria-current]:not([aria-current="false"]):not([aria-current=""]),[aria-selected="true"],[aria-pressed="true"]';
// Every indicator on the page shares one frame: all geometry is read before any style is written.
const controllers=new Map(),owners=new WeakMap(),dirty=new Set(),settling=new Set();
let frame=0,settleFrame=0,resize,listening=false;
function measure(state){
 const {nav,active}=state,item=nav.querySelector(active);
 if(!item||!nav.getClientRects().length||!item.offsetWidth)return null;
 return {width:item.offsetWidth,height:item.offsetHeight,left:item.offsetLeft,top:item.offsetTop};
}
function paint(state,box){
 const {marker,last}=state,animate=state.ready&&state.animate;state.animate=false;
 if(!box){if(!marker.hidden)marker.hidden=true;return;}
 if(marker.hidden)marker.hidden=false;
 if(last&&last.width===box.width&&last.height===box.height&&last.left===box.left&&last.top===box.top)return;
 state.last=box;state.ready=true;
 // Geometry changes (fonts, images, viewport) must settle without sliding.
 marker.style.transition=animate?'':'none';
 marker.style.width=`${box.width}px`;marker.style.height=`${box.height}px`;marker.style.transform=`translate3d(${box.left}px,${box.top}px,0)`;
 settling.add(state);
}
function settle(){
 settleFrame=0;
 for(const {nav,marker} of settling){if(!nav.hasAttribute('data-slider-ready'))nav.setAttribute('data-slider-ready','');marker.style.transition='';}
 settling.clear();
}
function flush(){
 cancelAnimationFrame(frame);frame=0;
 const batch=[...dirty];dirty.clear();
 const boxes=batch.map(measure);
 batch.forEach((state,index)=>paint(state,boxes[index]));
 if(settling.size){cancelAnimationFrame(settleFrame);settleFrame=requestAnimationFrame(settle);}
}
function queue(state){if(state.disposed)return;dirty.add(state);if(!frame)frame=requestAnimationFrame(flush);}
function listen(){
 if(listening)return;listening=true;
 document.addEventListener('astro:before-swap',()=>{for(const state of [...controllers.values()])state.dispose();});
 document.fonts?.ready.then(()=>{for(const state of controllers.values())if(state.started)queue(state);});
}
function start(state){
 if(state.disposed||state.started)return;state.started=true;
 // Resize callbacks run right after layout, so measuring there costs no extra reflow.
 resize||=new ResizeObserver(entries=>{for(const {target} of entries){const owner=owners.get(target);if(owner&&!owner.disposed)dirty.add(owner);}if(dirty.size)flush();});
 state.observed=[state.nav,...state.nav.querySelectorAll(state.items)];
 for(const element of state.observed){owners.set(element,state);resize.observe(element);}
 state.selected=new MutationObserver(()=>{state.animate=true;queue(state);});
 state.selected.observe(state.nav,{subtree:true,attributes:true,attributeFilter:['aria-current','aria-selected','aria-pressed']});
 queue(state);
}
export function initializeSelectionIndicator(nav,{items='a,button',active=selectionActiveSelector,marker=nav.querySelector('[data-workspace-indicator]')}={}){
 if(controllers.has(nav))return controllers.get(nav).schedule;
 if(!marker)return ()=>{};
 const state={nav,items,active,marker,observed:[],ready:false,animate:false,started:false,disposed:false,last:null};
 state.schedule=()=>queue(state);
 controllers.set(nav,state);listen();
 // Hidden and distant groups never intersect, so they cost nothing until they are about to be seen.
 const cancel=whenNear(nav,()=>start(state));
 state.dispose=()=>{state.disposed=true;cancel();dirty.delete(state);settling.delete(state);for(const element of state.observed)resize.unobserve(element);state.selected?.disconnect();controllers.delete(nav);};
 return state.schedule;
}
