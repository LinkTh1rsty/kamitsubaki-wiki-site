import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../../src/styles/readerFormats.css';
import '../../../src/styles/readerInteractive.css';
import '../../../src/styles/entityInfoBox.css';
import './index.css';
import 'katex/dist/katex.min.css';
import {editorHost,editorFetch} from './lib/editor-host';
if(typeof crypto!=='undefined'&&typeof crypto.randomUUID!=='function'){
 (crypto as {randomUUID:()=>`${string}-${string}-${string}-${string}-${string}`}).randomUUID=()=>'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(+c^(crypto.getRandomValues(new Uint8Array(1))[0]&(15>>(+c/4)))).toString(16)) as `${string}-${string}-${string}-${string}-${string}`;
}
async function mount(){
 const host=editorHost();
 if(host){try{const response=await editorFetch('/api/editor/session',{signal:AbortSignal.timeout(15000)});const data=await response.json();host.ownerId=response.ok&&data.account?.id?data.account.id:response.status===401?'guest':'unverified';host.accountName=response.ok?data.account?.name:undefined;}catch{host.ownerId='unverified';}}
 if(host?.mode==='entry'&&new URLSearchParams(location.search).get('view')==='submissions'&&!new URLSearchParams(location.search).get('submission')){location.replace('/'+host.locale+'/account/creator/?recordType=entry');return;}
 const {initializeWebsiteDocument}=await import('./lib/website-bootstrap');
 let openingError='';try{await initializeWebsiteDocument();}catch(error:any){openingError=error.message;}
 const {default:App}=await import('./app');
 ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
 if(openingError){const {toast}=await import("sonner");setTimeout(()=>toast.error(openingError),200);}
}
void mount().catch(()=>{const navigation=document.querySelector<HTMLElement>('.novel-host-nav');if(navigation)navigation.hidden=false;document.getElementById('root')!.textContent='编辑器暂时无法启动，请刷新重试。原有草稿不会被清除。';});
