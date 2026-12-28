import {editorHost} from './editor-host';
import type { StoredNodeEdit } from './node-edit-draft';
import type { ArticleBinding } from './article-document';
import type { ReviewResolution } from './review-service';
import type { ReviewAttachment } from './review-attachments';
export type LocalDraft = { key: string; path: string; source: string; baseSource?: string; create?: boolean; attachments?: ReviewAttachment[]; resolution?: ReviewResolution; article?: ArticleBinding; articleBase?:{articleId:string;version:number}; title: string; locale: string; savedAt: number; pendingSource?: string; pendingNode?: StoredNodeEdit };
const prototypePrefix='kamitsubaki-novel-local-prototype:v1:';
const prefix=editorHost()?'kamitsubaki-wiki-novel:v1:'+encodeURIComponent(editorHost()!.ownerId||'unverified')+':'+editorHost()!.mode+':':prototypePrefix;
const activeKey = prefix + 'active-document';
export function readLastLocalDraft(): LocalDraft | null {
  try { const key = JSON.parse(localStorage.getItem(activeKey) || 'null'); return typeof key === 'string' ? readLocalDraft(key) : readLocalDraft('demo'); } catch { return readLocalDraft('demo'); }
}
export function readLocalDraft(key: string): LocalDraft | null {
  try { const value = JSON.parse(localStorage.getItem(prefix + encodeURIComponent(key)) || 'null'); return value && value.key === key && typeof value.source === 'string' ? value : null; } catch { return null; }
}
export function listLocalDrafts(): LocalDraft[] {
  const drafts: LocalDraft[] = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index); if (!key?.startsWith(prefix)) continue;
    try { const value = JSON.parse(localStorage.getItem(key)!); if (typeof value.source === 'string' && typeof value.key === 'string') drafts.push(value); } catch { /* Other versions stay untouched. */ }
  }
  return drafts.sort((a, b) => b.savedAt - a.savedAt);
}
export function isDraftModified(draft: Partial<LocalDraft> | null | undefined): boolean {
  if (!draft || typeof draft.source !== 'string') return false;
  if (draft.pendingSource || draft.pendingNode || draft.create || draft.article || draft.resolution) return true;
  if (Array.isArray(draft.attachments) && draft.attachments.length > 0) return true;
  if (typeof draft.baseSource === 'string') return draft.source !== draft.baseSource;
  return true;
}
function evictUnmodifiedDrafts(excludeKey: string): boolean {
  const candidates = listLocalDrafts()
    .filter(item => item.key !== excludeKey && !isDraftModified(item))
    .sort((a, b) => a.savedAt - b.savedAt);
  if (!candidates.length) return false;
  for (const item of candidates) {
    try { localStorage.removeItem(prefix + encodeURIComponent(item.key)); } catch { return false; }
  }
  return true;
}
export function saveLocalDraft(draft: LocalDraft) {
  // Avoid storing duplicate baseSource copies when the local source still matches original.
  const payload = draft.baseSource !== undefined && draft.source === draft.baseSource
    ? { ...draft, baseSource: undefined }
    : draft;
  const serialized = JSON.stringify(payload);
  const storageKey = prefix + encodeURIComponent(draft.key);
  try {
    localStorage.setItem(storageKey, serialized);
  } catch (error: any) {
    if (evictUnmodifiedDrafts(draft.key)) {
      localStorage.setItem(storageKey, serialized);
    } else {
      throw error;
    }
  }
  localStorage.setItem(activeKey, JSON.stringify(draft.key));
}

/** Login never silently adopts an unclaimed draft. Recovery requires a click. */
export function unclaimedLocalDrafts():LocalDraft[]{
 const host=editorHost();if(!host||['guest','unverified'].includes(host.ownerId||''))return [];
 const drafts:LocalDraft[]=[];
 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i)!;if(!['guest','unverified'].some(owner=>key.startsWith('kamitsubaki-wiki-novel:v1:'+owner+':'+host.mode+':')))continue;
  try{const draft=JSON.parse(localStorage.getItem(key)||'null');if(typeof draft?.source==='string'&&typeof draft.key==='string'&&!draft.article)drafts.push({...draft,unclaimedOwner:key.includes(':guest:')?'guest':'unverified'});}catch{}
 }
 return drafts.sort((a,b)=>b.savedAt-a.savedAt);
}
