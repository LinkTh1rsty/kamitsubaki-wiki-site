import { editorFetch, editorHost } from './editor-host';
import { entitySourcePath } from '../../../../src/lib/contentLayout.mjs';
import { isValidEntityId, type WikiMetadata } from './wiki-document';
import type { ArticleImage } from './article-document';

export type CloudSyncStatus =
  | 'idle'
  | 'local-only'
  | 'saving'
  | 'synced'
  | 'offline'
  | 'conflict'
  | 'error';

export interface CloudDraftSummary {
  path: string;
  title: string;
  kind: string | null;
  create: boolean;
  locale: string | null;
  version: number;
  updated: number;
  excerpt: string;
}

export interface CloudDraftDetail {
  path: string;
  title: string;
  kind: string | null;
  create: boolean;
  locale?: string | null;
  content: string;
  mediaRefs?: ArticleImage[];
  baseSha?: string | null;
  baseContent?: string | null;
  version: number;
  updated?: number;
}

export interface CloudSyncReceipt {
  path: string;
  version: number;
  updated: number;
  migratedFrom?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSignedInForCloudSync(): boolean {
  const host = editorHost();
  if (!host) return false;
  return Boolean(host.ownerId && !['guest', 'unverified'].includes(host.ownerId));
}

export function resolveEntryCloudDraftPath(params: {
  recordKey: string;
  recordPath: string;
  metadata: WikiMetadata;
}): string | null {
  if (params.metadata?.entityType === 'editorial-article') return null;
  if (params.recordPath && !params.recordPath.startsWith('src/content/articles/')) {
    return params.recordPath;
  }
  const id = String(params.metadata?.id || '').trim();
  if (id && isValidEntityId(id)) {
    try {
      const derived = entitySourcePath(params.metadata);
      if (derived && !derived.startsWith('src/content/articles/')) return derived;
    } catch {
      // Fall back to ID-less draft:<uuid> key until classification/type is complete.
    }
  }
  if (params.recordKey.startsWith('draft:') && UUID_RE.test(params.recordKey.slice(6))) {
    return params.recordKey;
  }
  if (UUID_RE.test(params.recordKey)) {
    return `draft:${params.recordKey}`;
  }
  return null;
}

export async function listEntryCloudDrafts(signal?: AbortSignal): Promise<CloudDraftSummary[]> {
  if (!isSignedInForCloudSync()) return [];
  const res = await editorFetch('/api/editor/drafts', { method: 'GET', signal });
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  return Array.isArray(data?.drafts) ? data.drafts : [];
}

export async function fetchEntryCloudDraft(path: string, signal?: AbortSignal): Promise<CloudDraftDetail | null> {
  if (!isSignedInForCloudSync() || !path) return null;
  const res = await editorFetch(`/api/editor/draft?path=${encodeURIComponent(path)}`, {
    method: 'GET',
    signal,
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data && typeof data.content === 'string' ? (data as CloudDraftDetail) : null;
}

export async function deleteEntryCloudDraft(path: string, version: number): Promise<boolean> {
  const host = editorHost();
  if (!isSignedInForCloudSync() || !host?.ownerId || !path || version < 1) return false;
  const res = await editorFetch('/api/editor/draft', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId: host.ownerId, path, version }),
  });
  return res.ok;
}

export class CloudConflictError extends Error {
  constructor(
    message: string,
    public serverDraft: CloudDraftDetail | null,
  ) {
    super(message);
    this.name = 'CloudConflictError';
  }
}

export async function syncEntryCloudDraft(params: {
  path: string;
  content: string;
  baseContent?: string;
  kind?: string;
  create?: boolean;
  mediaRefs?: ArticleImage[];
  expectedVersion: number;
  previousCloudPath?: string;
  previousCloudVersion?: number;
  keepalive?: boolean;
}): Promise<CloudSyncReceipt> {
  const host = editorHost();
  if (!isSignedInForCloudSync() || !host?.ownerId) {
    throw new Error('未登录账号，草稿仅保存在本地。');
  }

  let versionToUse = params.expectedVersion;
  if (params.previousCloudPath && params.previousCloudPath !== params.path) {
    // Switching from draft:<uuid> to canonical path starts at target version 0 (or existing server version).
    versionToUse = 0;
  }

  const res = await editorFetch('/api/editor/draft', {
    method: 'PUT',
    keepalive: params.keepalive,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accountId: host.ownerId,
      path: params.path,
      version: versionToUse,
      kind: params.kind || undefined,
      create: Boolean(params.create),
      content: params.content,
      baseContent: params.baseContent,
      ...(params.mediaRefs?.length ? { mediaRefs: params.mediaRefs } : {}),
    }),
  });

  if (res.status === 409) {
    const server = await fetchEntryCloudDraft(params.path).catch(() => null);
    throw new CloudConflictError('云端草稿已在另一设备或标签页更新', server);
  }
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const msg =
      typeof payload?.error === 'string'
        ? payload.error
        : payload?.error?.message || `云端草稿同步失败（HTTP ${res.status}）`;
    throw new Error(msg);
  }

  const receipt = (await res.json()) as { version: number; updated?: number };

  // Clean up old temporary draft:<uuid> key after migrating to canonical entity path.
  let migratedFrom: string | undefined;
  if (
    params.previousCloudPath &&
    params.previousCloudPath !== params.path &&
    params.previousCloudPath.startsWith('draft:') &&
    params.previousCloudVersion &&
    params.previousCloudVersion >= 1
  ) {
    migratedFrom = params.previousCloudPath;
    void deleteEntryCloudDraft(params.previousCloudPath, params.previousCloudVersion).catch(() => {});
  }

  return {
    path: params.path,
    version: receipt.version,
    updated: receipt.updated || Date.now(),
    migratedFrom,
  };
}
