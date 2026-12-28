import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import {
  editorApiUrl,
  editorFetch,
  editorHost,
  getLocalPreviewFile,
  localEditorHost,
  previewAssetUrl,
  registerLocalPreview,
  registerStagedImage,
  revokeLocalPreview,
} from './editor-host';
import { LocalReviewService } from './review-service';
import type { ArticleImage } from './article-document';
import type { GalleryReuseInfo, ReviewAttachment } from './review-attachments';
import {
  MEDIA_MAX_BYTES,
  compressOversizedImage,
  formatMediaBytes,
  preprocessImageFile,
} from '../../../../src/lib/mediaPreprocess.mjs';
import { lookupPublicGalleryByHashes } from '../../../../src/lib/mediaRightsPresets.mjs';
import { createMediaUploadQueue, uploadImageWithProgress } from '../../../../src/lib/mediaUploadXhr.mjs';
import { openMediaImageEditor } from '../../../../src/lib/mediaImageEditor.mjs';

export type MediaUploadStatus =
  | 'preparing'
  | 'checking-dup'
  | 'duplicate'
  | 'oversized'
  | 'uploading'
  | 'done'
  | 'error';

export type GalleryLookupMatch = {
  id: string;
  sha256: string;
  src: string;
  thumbnail?: string;
  title?: string;
  author?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  rightsBasis?: string;
};

export type MediaUploadTask = {
  id: string;
  scopeKey: string;
  purpose: 'entry' | 'article';
  tempUrl: string;
  finalUrl?: string;
  previewUrl: string;
  file: File;
  originalFile: File;
  filename: string;
  size: number;
  mime: string;
  width?: number | null;
  height?: number | null;
  sha256?: string;
  strippedGps?: boolean;
  convertedFrom?: string | null;
  progress: number;
  status: MediaUploadStatus;
  error?: string;
  duplicateMatch?: GalleryLookupMatch;
  alt: string;
  caption?: string;
  initialNotes?: Partial<ArticleImage>;
};

export type MediaUploadCallbacks = {
  isCurrent: () => boolean;
  onReplaceUrl: (oldUrl: string, newUrl: string, meta: { attachment: ReviewAttachment; width?: number | null; height?: number | null }) => void;
  onRemember: (attachment: ReviewAttachment) => void;
};

const queue = createMediaUploadQueue({ concurrency: 2 });
const tasks = new Map<string, MediaUploadTask>();
const taskCallbacks = new Map<string, MediaUploadCallbacks>();
const listeners = new Set<() => void>();
let snapshotVersion = 0;
let cachedSnapshot: MediaUploadTask[] = [];

function notify() {
  snapshotVersion += 1;
  cachedSnapshot = [...tasks.values()];
  for (const listener of listeners) listener();
}

export function subscribeMediaTasks(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMediaTasksSnapshot(): MediaUploadTask[] {
  return cachedSnapshot;
}

export function useMediaTasks(scopeKey?: string): MediaUploadTask[] {
  const all = useSyncExternalStore(subscribeMediaTasks, getMediaTasksSnapshot, getMediaTasksSnapshot);
  if (!scopeKey) return all;
  return all.filter((task) => task.scopeKey === scopeKey);
}

export function getMediaTaskByUrl(url: string): MediaUploadTask | undefined {
  if (!url) return undefined;
  const direct = tasks.get(url);
  if (direct) return direct;
  for (const task of tasks.values()) {
    if (task.finalUrl === url) return task;
  }
  return undefined;
}

export function hasPendingMediaUploads(scopeKey?: string): boolean {
  for (const task of tasks.values()) {
    if (scopeKey && task.scopeKey !== scopeKey) continue;
    if (['preparing', 'checking-dup', 'uploading', 'oversized', 'duplicate', 'error'].includes(task.status)) {
      return true;
    }
  }
  return false;
}

export function clearMediaTasksForScope(scopeKey: string) {
  let changed = false;
  for (const [key, task] of tasks.entries()) {
    if (task.scopeKey === scopeKey) {
      if (task.tempUrl.startsWith('/_uploading/')) revokeLocalPreview(task.tempUrl);
      tasks.delete(key);
      taskCallbacks.delete(key);
      changed = true;
    }
  }
  if (changed) notify();
}

export function dismissMediaTask(tempUrl: string) {
  const task = tasks.get(tempUrl);
  if (!task) return;
  if (task.tempUrl.startsWith('/_uploading/')) revokeLocalPreview(task.tempUrl);
  tasks.delete(tempUrl);
  taskCallbacks.delete(tempUrl);
  notify();
}

function updateTask(tempUrl: string, patch: Partial<MediaUploadTask>) {
  const current = tasks.get(tempUrl);
  if (!current) return null;
  const next = { ...current, ...patch };
  tasks.set(tempUrl, next);
  notify();
  return next;
}

function defaultAltFromFilename(name: string): string {
  const stem = String(name || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!stem || /^(image|screenshot|img|photo|paste|untitled)\s*\d*$/i.test(stem)) return '';
  return stem.slice(0, 120);
}

async function resolveUploadSession(): Promise<{ id: string; name: string } | null> {
  const host = editorHost();
  if (!host) return { id: 'local', name: 'Local' };
  if (host.ownerId && !['guest', 'unverified'].includes(host.ownerId)) {
    return { id: host.ownerId, name: host.accountName || host.ownerId };
  }
  try {
    const sessions = new LocalReviewService();
    return await sessions.localAccount();
  } catch {
    return null;
  }
}

async function performUpload(tempUrl: string, { skipDupCheck = false } = {}) {
  const task = tasks.get(tempUrl);
  const callbacks = taskCallbacks.get(tempUrl);
  if (!task || !callbacks || !callbacks.isCurrent()) return;

  try {
    // Step 1: Preprocess (GPS EXIF lossless strip, HEIC/AVIF conversion, dimensions, SHA-256)
    let workingFile = task.file;
    let sha256 = task.sha256;
    let width = task.width ?? null;
    let height = task.height ?? null;
    let strippedGps = task.strippedGps ?? false;
    let convertedFrom = task.convertedFrom ?? null;

    if (!sha256 || task.status === 'preparing' || task.status === 'error') {
      updateTask(tempUrl, { status: 'preparing', error: undefined, progress: 5 });
      const processed = await preprocessImageFile(workingFile, {
        autoStripGps: true,
        autoConvertFormat: true,
        maxBytes: MEDIA_MAX_BYTES,
      });
      if (!callbacks.isCurrent() || !tasks.has(tempUrl)) return;
      workingFile = processed.file;
      sha256 = processed.sha256;
      width = processed.width;
      height = processed.height;
      strippedGps = processed.strippedGps;
      convertedFrom = processed.convertedFrom;
      const previewUrl = registerLocalPreview(tempUrl, workingFile);
      updateTask(tempUrl, {
        file: workingFile,
        previewUrl,
        size: processed.size,
        mime: processed.mime,
        width,
        height,
        sha256,
        strippedGps,
        convertedFrom,
      });
      if (strippedGps) {
        toast.info('已无损移除图片中的 GPS 位置信息，保持原画质直传。', { id: 'gps-strip-' + sha256.slice(0, 8) });
      }
      if (convertedFrom) {
        toast.info(`已自动将 ${convertedFrom} 转换为兼容格式上传。`, { id: 'fmt-conv-' + sha256.slice(0, 8) });
      }
      if (processed.oversized) {
        updateTask(tempUrl, {
          status: 'oversized',
          progress: 0,
          error: `图片体积 ${formatMediaBytes(processed.size)} 超过 20 MiB 上限，可点击一键瘦身压缩后上传。`,
        });
        return;
      }
    }

    // Step 2: Public gallery SHA-256 dedup lookup
    const host = editorHost();
    if (!skipDupCheck && sha256 && host?.apiBase) {
      updateTask(tempUrl, { status: 'checking-dup', progress: 12 });
      const matches = await lookupPublicGalleryByHashes(host.apiBase, [sha256]);
      if (!callbacks.isCurrent() || !tasks.has(tempUrl)) return;
      const match = matches.get(sha256.toLowerCase()) as GalleryLookupMatch | undefined;
      if (match?.src && match?.id) {
        updateTask(tempUrl, {
          status: 'duplicate',
          progress: 0,
          duplicateMatch: match,
        });
        toast.info(`发现公共图库已有相同原图「${match.title || match.id}」，可一键免上传复用（免填版权）。`, {
          id: 'dup-' + sha256.slice(0, 12),
        });
        return;
      }
    }

    // Step 3: Direct R2 staging upload (or local prototype fallback)
    updateTask(tempUrl, { status: 'uploading', progress: 15, error: undefined });
    const account = await resolveUploadSession();
    if (!callbacks.isCurrent() || !tasks.has(tempUrl)) return;
    if (host && !account) {
      updateTask(tempUrl, {
        status: 'error',
        progress: 0,
        error: '请先登录账号后再上传图片到站内暂存区（当前本地预览已保留，登录后点击重试即可）。',
      });
      return;
    }

    const latest = tasks.get(tempUrl)!;
    let endpoint = '/__novel/assets';
    let rawBinary = false;
    if (host) {
      if (latest.purpose === 'article') {
        endpoint = editorApiUrl(host.admin ? '/api/admin/articles/assets' : '/api/articles/assets');
      } else {
        endpoint = editorApiUrl('/api/editor/media');
      }
      rawBinary = true;
    }

    const headers: Record<string, string> = {};
    if (host && localEditorHost() && account?.id) {
      headers['X-Novel-Local-Account'] = account.id;
    }

    const result = await uploadImageWithProgress({
      url: endpoint,
      file: latest.file,
      rawBinary,
      headers,
      signal: undefined,
      metadata: {
        declaredMime: latest.file.type,
        ...(width && height ? { width, height } : {}),
        name: latest.filename,
      },
      onProgress: (percent: number) => {
        if (tasks.has(tempUrl)) {
          updateTask(tempUrl, { status: 'uploading', progress: Math.max(15, percent) });
        }
      },
    });

    if (!callbacks.isCurrent() || !tasks.has(tempUrl)) return;

    const asset = result?.asset || result;
    const reference: string = asset?.reference || asset?.url || '';
    const assetId: string = asset?.id || latest.sha256 || '';
    if (!reference) throw new Error('图片暂存回执不完整，请重试。');

    registerLocalPreview(reference, latest.file);
    if (/^[a-f0-9]{64}$/.test(assetId)) registerStagedImage(assetId);

    const alt = latest.alt || defaultAltFromFilename(latest.filename);
    const mergedImage: ArticleImage = {
      assetId: /^[a-f0-9]{64}$/.test(assetId) ? assetId : undefined,
      alt,
      caption: latest.caption || '',
      author: latest.initialNotes?.author || '',
      sourceTitle: latest.initialNotes?.sourceTitle || '',
      sourceUrl: latest.initialNotes?.sourceUrl || '',
      rightsBasis: latest.initialNotes?.rightsBasis || '',
      rightsEvidence: latest.initialNotes?.rightsEvidence || '',
      syncToGallery: Boolean(latest.initialNotes?.syncToGallery ?? false),
      ...(width && height ? { width, height } : {}),
    };

    const attachment: ReviewAttachment = {
      url: reference,
      alt,
      source: mergedImage.sourceUrl || mergedImage.sourceTitle || '',
      staged: {
        purpose: latest.purpose,
        storage: 'r2',
        id: assetId,
        ownerId: account?.id || '',
        size: asset?.size || latest.size,
        mime: asset?.mime || latest.mime,
        ...(width && height ? { width, height } : {}),
        ...(strippedGps ? { strippedGps: true } : {}),
        ...(convertedFrom ? { convertedFrom } : {}),
        alt,
        source: mergedImage.sourceUrl || mergedImage.sourceTitle || '',
        image: mergedImage,
      },
    };

    callbacks.onRemember(attachment);
    callbacks.onReplaceUrl(tempUrl, reference, { attachment, width, height });
    updateTask(tempUrl, {
      status: 'done',
      progress: 100,
      finalUrl: reference,
      error: undefined,
      duplicateMatch: undefined,
    });
    // Keep done receipt briefly so badges/stats settle cleanly, then release temp mapping
    setTimeout(() => {
      if (tasks.get(tempUrl)?.status === 'done') {
        if (tempUrl.startsWith('/_uploading/')) revokeLocalPreview(tempUrl);
        tasks.delete(tempUrl);
        taskCallbacks.delete(tempUrl);
        notify();
      }
    }, 1500);
  } catch (error: any) {
    if (error?.name === 'AbortError') return;
    const message = error instanceof Error ? error.message : '图片上传失败，请重试。';
    updateTask(tempUrl, { status: 'error', progress: 0, error: message });
    toast.error(message);
  }
}

export function enqueueMediaUpload(
  file: File,
  options: {
    scopeKey: string;
    purpose: 'entry' | 'article';
    alt?: string;
    caption?: string;
    initialNotes?: Partial<ArticleImage>;
    callbacks: MediaUploadCallbacks;
  },
): MediaUploadTask {
  const id = crypto.randomUUID();
  const tempUrl = `/_uploading/${id}`;
  const previewUrl = registerLocalPreview(tempUrl, file);
  const task: MediaUploadTask = {
    id,
    scopeKey: options.scopeKey,
    purpose: options.purpose,
    tempUrl,
    previewUrl,
    file,
    originalFile: file,
    filename: file.name || 'image',
    size: file.size,
    mime: file.type || 'image/png',
    progress: 2,
    status: 'preparing',
    alt: options.alt ?? defaultAltFromFilename(file.name),
    caption: options.caption || '',
    initialNotes: options.initialNotes,
  };
  tasks.set(tempUrl, task);
  taskCallbacks.set(tempUrl, options.callbacks);
  notify();
  void queue.enqueue(() => performUpload(tempUrl));
  return task;
}

export function retryMediaTask(tempUrl: string) {
  const task = tasks.get(tempUrl);
  if (!task) return;
  updateTask(tempUrl, { status: 'preparing', error: undefined, progress: 5 });
  void queue.enqueue(() => performUpload(tempUrl));
}

export function forceUploadDuplicateTask(tempUrl: string) {
  const task = tasks.get(tempUrl);
  if (!task) return;
  updateTask(tempUrl, { status: 'uploading', duplicateMatch: undefined, progress: 15 });
  void queue.enqueue(() => performUpload(tempUrl, { skipDupCheck: true }));
}

export function adoptDuplicateTask(tempUrl: string): ReviewAttachment | null {
  const task = tasks.get(tempUrl);
  const callbacks = taskCallbacks.get(tempUrl);
  const match = task?.duplicateMatch;
  if (!task || !callbacks || !match) return null;

  const alt = task.alt || match.title || defaultAltFromFilename(task.filename) || '公共图库配图';
  const gallery: GalleryReuseInfo = {
    galleryId: match.id,
    src: match.src,
    title: match.title,
    author: match.author,
    sourceTitle: match.sourceTitle,
    sourceUrl: match.sourceUrl,
    rightsBasis: match.rightsBasis || 'official',
    ...(task.width && task.height ? { width: task.width, height: task.height } : {}),
  };
  const attachment: ReviewAttachment = {
    url: match.src,
    alt,
    source: match.sourceUrl || match.sourceTitle || '',
    gallery,
  };
  callbacks.onRemember(attachment);
  callbacks.onReplaceUrl(tempUrl, match.src, { attachment, width: task.width, height: task.height });
  if (tempUrl.startsWith('/_uploading/')) revokeLocalPreview(tempUrl);
  tasks.delete(tempUrl);
  taskCallbacks.delete(tempUrl);
  notify();
  toast.success('已一键复用公共图库原图，免上传且自动继承已审版权信息。');
  return attachment;
}

export async function compressAndUploadOversizedTask(tempUrl: string) {
  const task = tasks.get(tempUrl);
  if (!task) return;
  try {
    updateTask(tempUrl, { status: 'preparing', error: undefined, progress: 10 });
    const compressed = await compressOversizedImage(task.file, { maxBytes: MEDIA_MAX_BYTES });
    const previewUrl = registerLocalPreview(tempUrl, compressed.file);
    updateTask(tempUrl, {
      file: compressed.file,
      previewUrl,
      size: compressed.file.size,
      mime: compressed.file.type,
      width: compressed.width ?? task.width,
      height: compressed.height ?? task.height,
      sha256: undefined,
      status: 'preparing',
      error: undefined,
    });
    toast.success(`已瘦身至 ${formatMediaBytes(compressed.file.size)}，正在继续上传…`);
    void queue.enqueue(() => performUpload(tempUrl));
  } catch (error: any) {
    const message = error instanceof Error ? error.message : '自动瘦身失败，请先在本地压缩后重试。';
    updateTask(tempUrl, { status: 'oversized', error: message });
    toast.error(message);
  }
}

export async function resolveImageFileForEditing(url: string, fallbackName = 'image.png'): Promise<File> {
  const task = getMediaTaskByUrl(url);
  if (task?.file) return task.file;
  const cached = getLocalPreviewFile(url);
  if (cached) return cached;
  const target = previewAssetUrl(url);
  const response = await editorFetch(target, { credentials: 'include' });
  if (!response.ok) throw new Error('无法读取原图用于编辑（可能是受跨域保护的外部图片）。');
  const blob = await response.blob();
  const mime = blob.type || 'image/png';
  return new File([blob], fallbackName, { type: mime });
}

export async function openImageQuickEdit(
  url: string,
  options: { locale?: string; defaultRatio?: string; fallbackName?: string } = {},
): Promise<{ file: File; width: number; height: number } | null> {
  const file = await resolveImageFileForEditing(url, options.fallbackName);
  const result = await openMediaImageEditor(file, {
    locale: options.locale || editorHost()?.locale || 'zh',
    defaultRatio: options.defaultRatio || 'free',
  });
  if (!result || !result.edited || !result.file) return null;
  return { file: result.file, width: result.width, height: result.height };
}

export type PublicGalleryItem = {
  id: string;
  title?: string;
  src: string;
  thumbnail?: string;
  author?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  rightsBasis?: string;
  character?: string;
  form?: string;
  tags?: string[];
  width?: number;
  height?: number;
};

export async function searchPublicGallery({
  q = '',
  offset = 0,
  signal,
}: {
  q?: string;
  offset?: number;
  signal?: AbortSignal;
} = {}): Promise<{ items: PublicGalleryItem[]; total: number; nextOffset: number | null }> {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (offset > 0) params.set('offset', String(offset));
  const path = '/api/gallery/items' + (params.toString() ? `?${params.toString()}` : '');
  const response = await editorFetch(path, { method: 'GET', signal });
  if (!response.ok) throw new Error('公共图库暂时无法加载，请稍后重试。');
  const data = await response.json();
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    total: Number(data?.total) || 0,
    nextOffset: typeof data?.nextOffset === 'number' ? data.nextOffset : null,
  };
}
