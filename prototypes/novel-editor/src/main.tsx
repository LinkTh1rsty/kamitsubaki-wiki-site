import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../../public/ui-tokens.css';
import '../../../src/styles/reader.css';
import '../../../src/styles/readerFormats.css';
import '../../../src/styles/readerInteractive.css';
import '../../../src/styles/entityInfoBox.css';
import '../../../src/styles/entityPresentation.css';
import '../../../src/styles/speech.css';
import '../../../src/styles/mediaSwitcher.css';
import './index.css';
import 'katex/dist/katex.min.css';
import {editorHost,editorFetch} from './lib/editor-host';

class WorkbenchErrorBoundary extends React.Component<
 {children:React.ReactNode},
 {error:Error|null}
>{
 state:{error:Error|null}={error:null};
 static getDerivedStateFromError(error:Error){return {error};}
 componentDidCatch(error:Error){
  const navigation=document.querySelector<HTMLElement>('.novel-host-nav');
  if(navigation)navigation.hidden=false;
  console.error('[wiki-workbench] uncaught error:',error);
 }
 render(){
  if(!this.state.error)return this.props.children;
  return (
   <div style={{minHeight:'100dvh',display:'grid',placeItems:'center',padding:'32px',background:'var(--background)',color:'var(--foreground)'}}>
    <div style={{maxWidth:'460px',width:'100%',padding:'24px',borderRadius:'12px',border:'1px solid var(--border)',background:'var(--card)',display:'grid',gap:'12px'}}>
     <h2 style={{margin:0,fontSize:'18px',fontWeight:600}}>工作台遇到意外异常，本地草稿已保留</h2>
     <p style={{margin:0,fontSize:'13px',lineHeight:1.65,color:'var(--muted-foreground)'}}>{this.state.error.message||'请尝试恢复界面或刷新页面；你刚才编辑的草稿仍安全保存在本地浏览器中。'}</p>
     <div style={{display:'flex',gap:'8px',marginTop:'4px'}}>
      <button type="button" onClick={()=>this.setState({error:null})} style={{height:'34px',padding:'0 14px',borderRadius:'8px',border:'1px solid var(--border)',background:'var(--primary)',color:'var(--primary-foreground)',fontSize:'13px',fontWeight:500,cursor:'pointer'}}>尝试恢复编辑</button>
      <button type="button" onClick={()=>location.reload()} style={{height:'34px',padding:'0 14px',borderRadius:'8px',border:'1px solid var(--border)',background:'transparent',color:'var(--foreground)',fontSize:'13px',cursor:'pointer'}}>刷新页面</button>
     </div>
    </div>
   </div>
  );
 }
}

function setBootLabel(text: string) {
 const el = document.querySelector<HTMLElement>('[data-boot-label]');
 if (el) el.textContent = text;
}

async function mount(){
 const host=editorHost();
 if(host?.mode==='entry'&&new URLSearchParams(location.search).get('view')==='submissions'&&!new URLSearchParams(location.search).get('submission')){location.replace('/'+host.locale+'/account/creator/?type=entry');return;}
 // Preload heavy editor bundles in parallel with session & draft initialization.
 const appPromise=import('./app');
 const bootstrapModulePromise=import('./lib/website-bootstrap');
 if(host){
  try{
   const response=await editorFetch('/api/editor/session',{signal:AbortSignal.timeout(15000)});
   const data=await response.json();
   host.ownerId=response.ok&&data.account?.id?data.account.id:response.status===401?'guest':'unverified';
   host.accountName=response.ok?data.account?.name:undefined;
  }catch{
   host.ownerId='unverified';
  }
 }
 setBootLabel(host?.locale==='en'?'Restoring draft workspace…':host?.locale==='ja'?'下書きと編集環境を準備中…':'正在恢复草稿与工作区…');
 const {initializeWebsiteDocument}=await bootstrapModulePromise;
 let openingError='';
 try{await initializeWebsiteDocument();}catch(error:any){openingError=error.message;}
 const {default:App}=await appPromise;
 ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><WorkbenchErrorBoundary><App /></WorkbenchErrorBoundary></React.StrictMode>);
 if(openingError){const {toast}=await import("sonner");setTimeout(()=>toast.error(openingError),200);}
}
void mount().catch(()=>{const navigation=document.querySelector<HTMLElement>('.novel-host-nav');if(navigation)navigation.hidden=false;document.getElementById('root')!.textContent='编辑器暂时无法启动，请刷新重试。原有草稿不会被清除。';});
