import {filterCatalogCards,unpackCatalogCards} from '../lib/packedCatalogCards.mjs';

const PAGE_SIZE=24;

function element(tag,className,text) {
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!=null)node.textContent=text;
  return node;
}

/** Mirrors the server-rendered card in EntityCatalog.astro. */
function createCard(card,arrow) {
  const link=element('a','entry-card');
  link.href=card.url;link.dataset.card='';
  const label=element('span','entry-record-label');
  const mark=element('span');mark.setAttribute('aria-hidden','true');
  if(arrow)mark.append(arrow.cloneNode(true));
  label.append(element('span','eyebrow',card.typeLabel),mark);
  link.append(label);
  if(card.image) {
    const {original,...attributes}=card.image;
    const image=element('img','catalog-cover');
    // Lazy loading has to be set before the source, or the request starts at once.
    image.setAttribute('loading','lazy');image.alt='';
    image.dataset.original=original;
    if(attributes.width)image.dataset.originalWidth=attributes.width;
    if(attributes.height)image.dataset.originalHeight=attributes.height;
    const {src,srcset,...rest}=attributes;
    for(const [name,value] of Object.entries({...rest,srcset,src}))if(value!=null)image.setAttribute(name,String(value));
    link.append(image);
  }
  link.append(element('h3','',card.title),element('p','',card.text));
  return link;
}

export function initEntityCatalog(scope=document) {
  scope.querySelectorAll('[data-catalog-total]').forEach(root=>{
    const form=root.querySelector('form');
    if(!form||root.dataset.catalogReady)return;
    root.dataset.catalogReady='true';
    const {catalogSrc,resultLabel,loadingLabel}=root.dataset;
    const total=Number(root.dataset.catalogTotal);
    const inline=root.querySelector('[data-catalog-inline]');
    const grid=root.querySelector('.entry-grid');
    const count=root.querySelector('[data-count]');
    const more=root.querySelector('[data-catalog-more]');
    const empty=root.querySelector('[data-empty]');
    const error=root.querySelector('[data-catalog-error]');
    const drawer=root.querySelector('.catalog-search-drawer');
    const personFilter=root.querySelector('[data-person-filter]');
    const genreFilter=root.querySelector('[data-genre-filter]');
    const controls=[...form.querySelectorAll('input,select')];
    const firstPage=[...grid.querySelectorAll('[data-card]')];
    const arrow=grid.querySelector('.entry-record-label svg');
    const elements=new Map(firstPage.map(card=>[card.getAttribute('href'),card]));
    let cards=null,loading=null,waiting=false,limit=PAGE_SIZE;

    const cardFor=card=>{
      if(!elements.has(card.url))elements.set(card.url,createCard(card,arrow));
      return elements.get(card.url);
    };
    const load=()=>{
      loading??=(inline?Promise.resolve(JSON.parse(inline.textContent)):fetch(catalogSrc,{headers:{Accept:'application/json'}}).then(response=>{
        if(!response.ok)throw new Error(`HTTP ${response.status}`);
        return response.json();
      })).then(payload=>{cards=unpackCatalogCards(payload);}).catch(reason=>{loading=null;throw reason;});
      return loading;
    };
    // Only the first screen is in the page; opening the drawer fetches the rest ahead of the first query.
    const preload=()=>{load().catch(()=>{/* Reported when a query needs the records. */});};
    const show=next=>{
      const current=grid.children;
      let kept=0;
      while(kept<current.length&&current[kept]===next[kept])kept++;
      if(kept===current.length)grid.append(...next.slice(kept));
      else grid.replaceChildren(...next);
    };
    const announce=text=>{if(count.textContent!==text)count.textContent=text;};
    const readForm=()=>Object.fromEntries(new FormData(form));
    const needsRecords=values=>limit>PAGE_SIZE||Boolean(values.q||values.type||(values.perspective==='genre'?values.genre:values.person));
    const render=()=>{
      const values=readForm();
      const genreMode=values.perspective==='genre';
      if(personFilter)personFilter.hidden=genreMode;
      if(genreFilter)genreFilter.hidden=!genreMode;
      if(!cards&&needsRecords(values)){void request();return;}
      const matched=cards?filterCatalogCards(cards,values):null;
      const size=matched?matched.length:total;
      show(matched?matched.slice(0,limit).map(cardFor):firstPage);
      announce(`${Math.min(limit,size)} / ${size} ${resultLabel}`);
      more.hidden=size<=limit;empty.hidden=size>0;error.hidden=true;
    };
    const request=async()=>{
      if(waiting)return;
      waiting=true;
      grid.setAttribute('aria-busy','true');announce(loadingLabel);
      let failed=false;
      try{await load();}catch{failed=true;}
      waiting=false;grid.removeAttribute('aria-busy');
      if(failed&&needsRecords(readForm())){
        announce(`${grid.children.length} / ${total} ${resultLabel}`);
        empty.hidden=true;error.hidden=false;
        return;
      }
      const retried=error.contains(document.activeElement);
      render();
      if(retried)count.focus({preventScroll:true});
    };
    const saveUrl=()=>{
      const url=new URL(location.href);
      controls.forEach(control=>{
        if(control.type==='radio'&&!control.checked)return;
        if(control.value)url.searchParams.set(control.name,control.value);
        else url.searchParams.delete(control.name);
      });
      history.replaceState(null,'',url);
    };
    const query=()=>{limit=PAGE_SIZE;saveUrl();render();};
    const restore=()=>{
      const params=new URLSearchParams(location.search);
      controls.forEach(control=>{
        if(control.type==='radio')control.checked=control.value===(params.get(control.name)||'artist');
        else control.value=params.get(control.name)||'';
      });
      if(controls.some(control=>params.has(control.name)))preload();
      render();
    };
    more.addEventListener('click',()=>{limit+=PAGE_SIZE;render();});
    error.querySelector('button').addEventListener('click',()=>{void request();});
    empty.querySelector('[data-empty-clear]').addEventListener('click',()=>form.reset());
    form.addEventListener('reset',()=>requestAnimationFrame(query));
    form.addEventListener('input',query);
    form.addEventListener('submit',event=>event.preventDefault());
    drawer.addEventListener('toggle',()=>{if(drawer.open)preload();});
    window.addEventListener('popstate',restore);
    restore();
    if(drawer.open)preload();
  });
}

initEntityCatalog();
document.addEventListener('astro:page-load',()=>initEntityCatalog());
