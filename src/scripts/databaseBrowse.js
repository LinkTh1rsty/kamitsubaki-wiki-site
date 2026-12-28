import {setIconLabel} from '../lib/icons.mjs';
import {filterDatabaseRecords,readDatabaseQuery,writeDatabaseQuery} from '../lib/databaseBrowse.mjs';
import {DATABASE_PLACEHOLDER_IMAGE} from '../lib/databaseArtwork.mjs';

const PAGE_SIZE=24;

function textElement(tag,className,text) {
  const element=document.createElement(tag);
  element.className=className;
  setIconLabel(element,text);
  return element;
}

function renderRecord(record,view='grid',placeholderLabel='') {
  const item=textElement('li','database-record','');
  item.dataset.recordId=record.id;
  item.dataset.recordCollection=record.collection;
  item.dataset.recordVisual=record.imageProps?'image':'placeholder';
  const link=document.createElement('a');
  link.href=record.url;
  link.dataset.cardKind='entity';
  const placeholder=textElement('span','database-record-placeholder-label',placeholderLabel);
  placeholder.dataset.databasePlaceholderLabel='';
  placeholder.hidden=Boolean(record.imageProps);placeholder.setAttribute('aria-hidden','true');
  const imageProps=record.imageProps||DATABASE_PLACEHOLDER_IMAGE;
  const image=document.createElement('img');
  for(const [name,value] of Object.entries(imageProps))if(value!=null)image.setAttribute(name,String(value));
  image.dataset.gridSizes=imageProps.sizes||'';
  if(view==='list'&&image.srcset)image.sizes='(max-width:760px) 56px, 64px';
  image.className='database-record-image';
  image.alt='';image.loading='lazy';image.decoding='async';
  const media=textElement('div','database-record-media','');
  media.append(image);link.append(media);
  image.addEventListener('error',()=>{
    if(item.dataset.recordVisual==='placeholder')return;
    item.dataset.recordVisual='placeholder';placeholder.hidden=false;
    image.removeAttribute('srcset');image.removeAttribute('sizes');image.dataset.gridSizes='';
    for(const [name,value] of Object.entries(DATABASE_PLACEHOLDER_IMAGE))image.setAttribute(name,String(value));
  },{once:true});
  link.append(placeholder);
  const caption=textElement('div','database-record-caption','');
  const main=textElement('div','database-record-main','');
  const heading=textElement('div','database-record-heading','');
  heading.append(textElement('h3','',record.title));
  if(record.summary)heading.append(textElement('p','',record.summary));
  main.append(heading);
  const arrow=textElement('span','database-record-arrow','↗');
  arrow.setAttribute('aria-hidden','true');
  caption.append(main,textElement('span','database-record-type',record.typeLabel),textElement('span','database-record-artist',record.artistNames.join(' / ')||'—'),textElement('span','database-record-year',record.year||'—'),arrow);
  link.append(caption);
  item.append(link);
  return item;
}

export function initDatabaseBrowse(scope=document) {
  scope.querySelectorAll('[data-database-catalog]').forEach(root=>{
    if(root.dataset.databaseReady)return;
    const form=root.querySelector('[data-database-form]');
    const data=root.querySelector('[data-database-record-data]');
    if(!form||!data)return;
    const parsed=JSON.parse(data.textContent);
    let records=parsed.records||[];
    const {facets,copy,recordsUrl}=parsed;
    const totalCount=Number(parsed.total||records.length);
    let fullLoaded=!recordsUrl||records.length>=totalCount;
    let loadingFull=null;
    const ensureFullRecords=()=>{
      if(fullLoaded||!recordsUrl)return Promise.resolve(records);
      if(loadingFull)return loadingFull;
      loadingFull=fetch(recordsUrl,{headers:{Accept:'application/json'}})
        .then(res=>{if(!res.ok)throw new Error(`HTTP ${res.status}`);return res.json();})
        .then(payload=>{if(Array.isArray(payload?.records)){records=payload.records;fullLoaded=true;}return records;})
        .catch(()=>records)
        .finally(()=>{loadingFull=null;});
      return loadingFull;
    };
    const list=root.querySelector('[data-database-records]');
    const count=root.querySelector('[data-database-count]');
    const more=root.querySelector('[data-database-more]');
    const empty=root.querySelector('[data-database-empty]');
    const clear=root.querySelector('[data-database-clear]');
    const tree=root.querySelector('[data-database-classification]');
    const collections=[...root.querySelectorAll('[data-database-collection]')];
    const views=[...root.querySelectorAll('[data-database-view]')];
    const controls=[...form.querySelectorAll('input[name],select[name]')];
    const typeControl=form.querySelector('select[name=type]');
    const filterToggle=root.querySelector('[data-database-filter-toggle]');
    let state=readDatabaseQuery(location.search,facets);
    let limit=PAGE_SIZE;
    let matched=[];
    root.dataset.databaseReady='true';

    const normalizeType=()=>{
      if(state.type&&state.collection&&!records.some(record=>record.collection===state.collection&&record.type===state.type))state.type='';
    };

    const syncControls=()=>{
      controls.forEach(control=>{
        control.value=state[control.name]||'';
        const chip=control.closest?.('.database-filter-chip');
        if(chip)chip.dataset.active=String(Boolean(control.value));
      });
      collections.forEach(link=>{
        if(link.dataset.databaseCollection===state.collection)link.setAttribute('aria-current','true');
        else link.removeAttribute('aria-current');
      });
      root.dataset.view=state.view;
      list.querySelectorAll('img[srcset]').forEach(image=>{image.sizes=state.view==='list'?'(max-width:760px) 56px, 64px':image.dataset.gridSizes;});
      const activeFilters=['type','artist','year','genre','project'].filter(key=>state[key]).length;
      const filterLabel=filterToggle?.querySelector('span');
      if(filterLabel)filterLabel.textContent=`${copy.filters}${activeFilters?` (${activeFilters})`:''}`;
      views.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.databaseView===state.view)));
      [...typeControl.options].forEach(option=>{
        option.disabled=Boolean(option.value&&state.collection&&!records.some(record=>record.collection===state.collection&&record.type===option.value));
      });
    };
    const saveUrl=()=>{
      const url=new URL(location.href);
      url.search=writeDatabaseQuery(state,url.search).toString();
      history.replaceState(null,'',url);
    };
    const updateCount=()=>{
      const visibleTotal=fullLoaded?matched.length:Math.max(matched.length,totalCount);
      count.textContent=`${copy.shown} ${Math.min(limit,matched.length).toLocaleString(root.dataset.locale)} / ${visibleTotal.toLocaleString(root.dataset.locale)} ${copy.records}`;
      more.hidden=fullLoaded?matched.length<=limit:limit>=totalCount;
      empty.hidden=matched.length>0;
      clear.hidden=!['q','type','artist','year','genre','project','collection'].some(key=>state[key]);
    };
    const hasActiveFilter=()=>['q','type','artist','year','genre','project','collection'].some(key=>state[key]);
    const apply=(save=false)=>{
      if(!fullLoaded&&hasActiveFilter()){
        void ensureFullRecords().then(()=>apply(save));
      }
      matched=filterDatabaseRecords(records,state);
      list.replaceChildren(...matched.slice(0,limit).map(record=>renderRecord(record,state.view,copy.imagePending)));
      syncControls();updateCount();
      if(save)saveUrl();
    };
    const clearFilters=()=>{
      const view=state.view;
      state=readDatabaseQuery('',facets);state.view=view;limit=PAGE_SIZE;apply(true);
    };
    const restore=()=>{
      state=readDatabaseQuery(location.search,facets);limit=PAGE_SIZE;
      normalizeType();
      const section=new URLSearchParams(location.search).get('section');
      if(section&&[...tree.querySelectorAll('[data-root-choice],[data-choose]')].some(button=>(button.dataset.rootChoice||button.dataset.choose)===section)) {
        tree.open=true;
        if(!location.hash)requestAnimationFrame(()=>tree.scrollIntoView({block:'start'}));
      }
      apply();
    };
    collections.forEach(link=>link.addEventListener('click',event=>{
      if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      state.collection=link.dataset.databaseCollection;
      normalizeType();
      limit=PAGE_SIZE;apply(true);
    }));
    views.forEach(button=>button.addEventListener('click',()=>{
      state.view=button.dataset.databaseView;syncControls();saveUrl();
    }));
    filterToggle?.addEventListener('click',()=>{
      const open=filterToggle.getAttribute('aria-expanded')!=='true';
      filterToggle.setAttribute('aria-expanded',String(open));root.dataset.filtersOpen=String(open);
    });
    form.addEventListener('input',()=>{
      controls.forEach(control=>{state[control.name]=control.value;});
      limit=PAGE_SIZE;apply(true);
    });
    form.addEventListener('submit',event=>event.preventDefault());
    form.addEventListener('reset',event=>{event.preventDefault();clearFilters();});
    root.querySelector('[data-database-empty-clear]').addEventListener('click',clearFilters);
    more.addEventListener('click',async()=>{
      if(!fullLoaded){
        await ensureFullRecords();
        matched=filterDatabaseRecords(records,state);
      }
      const start=limit;limit+=PAGE_SIZE;
      const additions=matched.slice(start,limit).map(record=>renderRecord(record,state.view,copy.imagePending));
      list.append(...additions);updateCount();
      // The button follows the new rows: keep keyboard users at the first added record.
      additions[0]?.querySelector('a')?.focus({preventScroll:true});
    });
    window.addEventListener('popstate',restore);
    restore();
  });
}

initDatabaseBrowse();
document.addEventListener('astro:page-load',()=>initDatabaseBrowse());
