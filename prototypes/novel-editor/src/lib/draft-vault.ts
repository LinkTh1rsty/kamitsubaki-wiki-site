import Dexie, { type Table } from 'dexie';
import { editorHost } from './editor-host';
import { listLocalDrafts, saveLocalDraft, type LocalDraft } from './local-drafts';

export type SnapshotReason =
  | 'auto'
  | 'major-edit'
  | 'manual'
  | 'before-restore'
  | 'before-merge'
  | 'before-source';

export interface VaultDraftRecord extends LocalDraft {
  storageKey: string;
  ownerScope: string;
  mode: 'entry' | 'article';
  cloudPath?: string;
  cloudVersion?: number;
  cloudSyncedAt?: number;
  cloudContentHash?: string;
}

export interface VaultSnapshot {
  id?: number;
  ownerScope: string;
  mode: 'entry' | 'article';
  docKey: string;
  title: string;
  source: string;
  reason: SnapshotReason;
  charCount: number;
  createdAt: number;
}

export interface DiffLine {
  type: 'context' | 'added' | 'removed';
  text: string;
}

const MAX_SNAPSHOTS_PER_DOC = 40;
const AUTO_SNAPSHOT_INTERVAL_MS = 60_000;
const MAJOR_EDIT_CHAR_DELTA = 180;

class EditorVaultDB extends Dexie {
  drafts!: Table<VaultDraftRecord, string>;
  snapshots!: Table<VaultSnapshot, number>;

  constructor() {
    super('kamitsubaki_editor_vault_v2');
    this.version(1).stores({
      drafts: 'storageKey, [ownerScope+mode], savedAt',
      snapshots: '++id, [ownerScope+mode+docKey], createdAt',
    });
  }
}

let dbInstance: EditorVaultDB | null = null;
let idbAvailable: boolean | null = null;
const memorySnapshots = new Map<string, VaultSnapshot[]>();
const snapshotLocks = new Map<string, Promise<VaultSnapshot | null>>();

function hasIndexedDB(): boolean {
  if (idbAvailable !== null) return idbAvailable;
  try {
    idbAvailable = typeof indexedDB !== 'undefined' && Boolean(indexedDB);
  } catch {
    idbAvailable = false;
  }
  return idbAvailable;
}

function getDB(): EditorVaultDB | null {
  if (!hasIndexedDB()) return null;
  if (!dbInstance) {
    try {
      dbInstance = new EditorVaultDB();
    } catch {
      idbAvailable = false;
      return null;
    }
  }
  return dbInstance;
}

export function currentVaultScope(): { ownerScope: string; mode: 'entry' | 'article' } {
  const host = editorHost();
  return {
    ownerScope: host?.ownerId || 'local',
    mode: host?.mode === 'article' ? 'article' : 'entry',
  };
}

function makeStorageKey(ownerScope: string, mode: string, docKey: string): string {
  return `${ownerScope}:${mode}:${docKey}`;
}

export function stripFrontmatterBody(source: string): string {
  return String(source || '').replace(/^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
}

let migrationDone = false;

/**
 * One-time lossless migration from legacy localStorage drafts into IndexedDB.
 * Legacy keys stay intact as an extra safety net.
 */
export async function migrateLegacyDraftsToVault(): Promise<void> {
  if (migrationDone) return;
  migrationDone = true;
  const db = getDB();
  if (!db) return;
  try {
    const { ownerScope, mode } = currentVaultScope();
    const legacy = listLocalDrafts();
    for (const draft of legacy) {
      const storageKey = makeStorageKey(ownerScope, mode, draft.key);
      const existing = await db.drafts.get(storageKey);
      if (!existing || draft.savedAt > existing.savedAt) {
        await db.drafts.put({
          ...draft,
          storageKey,
          ownerScope,
          mode,
        });
      }
    }
  } catch {
    // Non-fatal: localStorage remains available as fallback.
  }
}

export async function saveVaultDraft(
  draft: LocalDraft,
  extra?: Partial<Pick<VaultDraftRecord, 'cloudPath' | 'cloudVersion' | 'cloudSyncedAt' | 'cloudContentHash'>>,
): Promise<void> {
  // Always mirror compact latest state to localStorage when possible for instant sync read on reload.
  try {
    saveLocalDraft(draft);
  } catch {
    // IndexedDB takes over seamlessly if localStorage hits quota.
  }
  const db = getDB();
  if (!db) return;
  const { ownerScope, mode } = currentVaultScope();
  const storageKey = makeStorageKey(ownerScope, mode, draft.key);
  try {
    const existing = await db.drafts.get(storageKey);
    await db.drafts.put({
      ...existing,
      ...draft,
      ...extra,
      storageKey,
      ownerScope,
      mode,
    });
  } catch {
    // Swallow quota/private-mode IndexedDB errors gracefully.
  }
}

export async function readVaultDraft(docKey: string): Promise<VaultDraftRecord | null> {
  const db = getDB();
  if (!db) return null;
  const { ownerScope, mode } = currentVaultScope();
  try {
    return (await db.drafts.get(makeStorageKey(ownerScope, mode, docKey))) ?? null;
  } catch {
    return null;
  }
}

export async function listVaultDrafts(): Promise<VaultDraftRecord[]> {
  await migrateLegacyDraftsToVault();
  const { ownerScope, mode } = currentVaultScope();
  const byKey = new Map<string, VaultDraftRecord>();

  for (const draft of listLocalDrafts()) {
    byKey.set(draft.key, {
      ...draft,
      storageKey: makeStorageKey(ownerScope, mode, draft.key),
      ownerScope,
      mode,
    });
  }

  const db = getDB();
  if (db) {
    try {
      const rows = await db.drafts.where('[ownerScope+mode]').equals([ownerScope, mode]).toArray();
      for (const row of rows) {
        const existing = byKey.get(row.key);
        if (!existing || row.savedAt >= existing.savedAt) {
          byKey.set(row.key, row);
        }
      }
    } catch {
      // Fallback to localStorage entries already populated above.
    }
  }

  return [...byKey.values()].sort((a, b) => b.savedAt - a.savedAt);
}

export async function deleteVaultDraft(docKey: string): Promise<void> {
  const { ownerScope, mode } = currentVaultScope();
  const host = editorHost();
  const legacyPrefix = host
    ? `kamitsubaki-wiki-novel:v1:${encodeURIComponent(host.ownerId || 'unverified')}:${host.mode}:`
    : 'kamitsubaki-novel-local-prototype:v1:';
  try {
    localStorage.removeItem(legacyPrefix + encodeURIComponent(docKey));
  } catch {
    // Ignore storage restriction.
  }
  const db = getDB();
  if (db) {
    try {
      await db.drafts.delete(makeStorageKey(ownerScope, mode, docKey));
    } catch {
      // Ignore IndexedDB error.
    }
  }
}

export async function listDocSnapshots(docKey: string): Promise<VaultSnapshot[]> {
  const { ownerScope, mode } = currentVaultScope();
  const memKey = makeStorageKey(ownerScope, mode, docKey);
  const db = getDB();
  if (!db) {
    return [...(memorySnapshots.get(memKey) || [])].sort((a, b) => b.createdAt - a.createdAt);
  }
  try {
    const rows = await db.snapshots
      .where('[ownerScope+mode+docKey]')
      .equals([ownerScope, mode, docKey])
      .toArray();
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [...(memorySnapshots.get(memKey) || [])].sort((a, b) => b.createdAt - a.createdAt);
  }
}

export async function recordSnapshot(params: {
  docKey: string;
  title: string;
  source: string;
  reason: SnapshotReason;
  force?: boolean;
}): Promise<VaultSnapshot | null> {
  const { ownerScope, mode } = currentVaultScope();
  const lockKey = makeStorageKey(ownerScope, mode, params.docKey);
  const previous = snapshotLocks.get(lockKey) || Promise.resolve(null);
  const run = previous.catch(() => null).then(() => recordSnapshotSerialized(params, ownerScope, mode));
  snapshotLocks.set(lockKey, run);
  try {
    return await run;
  } finally {
    if (snapshotLocks.get(lockKey) === run) snapshotLocks.delete(lockKey);
  }
}

async function recordSnapshotSerialized(
  params: {
    docKey: string;
    title: string;
    source: string;
    reason: SnapshotReason;
    force?: boolean;
  },
  ownerScope: string,
  mode: 'entry' | 'article',
): Promise<VaultSnapshot | null> {
  const existing = await listDocSnapshots(params.docKey);
  const latest = existing[0];
  // Always deduplicate rapid double-triggers (e.g. React StrictMode or rapid double-click).
  if (latest && latest.source === params.source) {
    if (!params.force || Date.now() - latest.createdAt < 1500) {
      return null;
    }
  }

  const charCount = stripFrontmatterBody(params.source).trim().length;
  if (!params.force && params.reason === 'auto' && latest) {
    const elapsed = Date.now() - latest.createdAt;
    const delta = Math.abs(charCount - latest.charCount);
    if (elapsed < AUTO_SNAPSHOT_INTERVAL_MS && delta < MAJOR_EDIT_CHAR_DELTA) {
      return null;
    }
  }

  const effectiveReason: SnapshotReason =
    params.reason === 'auto' && latest && Math.abs(charCount - latest.charCount) >= MAJOR_EDIT_CHAR_DELTA
      ? 'major-edit'
      : params.reason;

  const entry: VaultSnapshot = {
    ownerScope,
    mode,
    docKey: params.docKey,
    title: params.title || '未命名词条',
    source: params.source,
    reason: effectiveReason,
    charCount,
    createdAt: Date.now(),
  };

  const memKey = makeStorageKey(ownerScope, mode, params.docKey);
  const db = getDB();
  if (!db) {
    const next = [{ ...entry, id: Date.now() + Math.floor(Math.random() * 1000) }, ...existing].slice(
      0,
      MAX_SNAPSHOTS_PER_DOC,
    );
    memorySnapshots.set(memKey, next);
    return next[0];
  }

  try {
    const id = await db.snapshots.add(entry);
    if (existing.length + 1 > MAX_SNAPSHOTS_PER_DOC) {
      const stale = existing.slice(MAX_SNAPSHOTS_PER_DOC - 1).map((item) => item.id).filter((v): v is number => typeof v === 'number');
      if (stale.length) await db.snapshots.bulkDelete(stale);
    }
    return { ...entry, id };
  } catch {
    const next = [{ ...entry, id: Date.now() }, ...existing].slice(0, MAX_SNAPSHOTS_PER_DOC);
    memorySnapshots.set(memKey, next);
    return next[0];
  }
}

export function snapshotReasonLabel(reason: SnapshotReason): string {
  const labels: Record<SnapshotReason, string> = {
    auto: '定时自动快照',
    'major-edit': '大幅改写快照',
    manual: '手动保存节点',
    'before-restore': '恢复前自动备份',
    'before-merge': '冲突合并前备份',
    'before-source': '源码切换前备份',
  };
  return labels[reason] || '自动快照';
}

/**
 * Compact line-level diff for Time Machine snapshot preview.
 */
export function computeCompactDiff(beforeSource: string, afterSource: string, maxLines = 160): DiffLine[] {
  const a = String(beforeSource || '').replace(/\r\n/g, '\n').split('\n');
  const b = String(afterSource || '').replace(/\r\n/g, '\n').split('\n');
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);
  if (!aMid.length && !bMid.length) return [];

  const result: DiffLine[] = [];
  if (prefix > 0) {
    result.push({ type: 'context', text: a[prefix - 1] });
  }
  const bSet = new Set(bMid);
  const aSet = new Set(aMid);
  let i = 0;
  let j = 0;
  while (i < aMid.length || j < bMid.length) {
    if (result.length >= maxLines) break;
    if (i < aMid.length && j < bMid.length && aMid[i] === bMid[j]) {
      result.push({ type: 'context', text: aMid[i] });
      i++;
      j++;
    } else if (i < aMid.length && !bSet.has(aMid[i])) {
      result.push({ type: 'removed', text: aMid[i] });
      i++;
    } else if (j < bMid.length && !aSet.has(bMid[j])) {
      result.push({ type: 'added', text: bMid[j] });
      j++;
    } else {
      if (i < aMid.length) {
        result.push({ type: 'removed', text: aMid[i] });
        i++;
      }
      if (j < bMid.length && result.length < maxLines) {
        result.push({ type: 'added', text: bMid[j] });
        j++;
      }
    }
  }
  if (suffix > 0 && result.length < maxLines) {
    result.push({ type: 'context', text: a[a.length - suffix] });
  }
  return result;
}
