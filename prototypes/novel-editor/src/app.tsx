import { HostNavigation } from './components/host-navigation';
import { workbenchText as t } from '@/lib/workbench-copy';
import {
  editorFetch as fetch,
  editorHost,
  registerStagedImages,
  restoreBrowserImages,
} from '@/lib/editor-host';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TextareaAutosize from 'react-textarea-autosize';
import type { Editor } from '@tiptap/core';
import {
  AlertCircle, ArrowLeft, BookmarkPlus, Check, ChevronDown, Clock, Code2, Columns2, Command, Download, Eye, Images,
  Loader2, Maximize2, Menu, Minimize2, Moon, MoreHorizontal, PanelLeftOpen, PanelRight,
  Pencil, Save, Search, Send, SlidersHorizontal, Sun, Upload,
} from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CatalogContext } from '@/components/entity-picker';
import { SourceEditor } from '@/components/source-editor';
import { NovelSurface } from '@/editor/novel-surface';
import { EditorToolbar, openDomain } from '@/editor/toolbar';
import { SpeechImportDialog } from '@/components/speech-tools';
import { InlineNodePopover } from '@/editor/inline-popover';
import type { NodeEditTarget } from '@/editor/node-dialog';
import { entityTypeLabels, type OutlineItem } from '@/components/properties-panel';
import {
  NavigationSidebar,
  type LeftSidebarTab,
  type SidebarResourceItem,
} from '@/components/navigation-sidebar';
import { UnifiedInspector, type InspectorTab } from '@/components/unified-inspector';
import { CommandPalette } from '@/components/command-palette';
import { SyncStatusPill } from '@/components/sync-status-pill';
import { NewEntryStrip } from '@/components/new-entry-strip';
import { PagePropertiesBar } from '@/components/page-properties-bar';
import { FindReplaceBar } from '@/components/find-replace-bar';
import {
  EntityTypeIcon,
  INTERFACE_ACCENTS,
  KamitsubakiLongWatermark,
  type InterfaceAccent,
} from '@/components/brand-assets';
import { PreviewPane } from '@/components/reader-preview';
import { accentStorageKey, normalizeAccent } from '../../../src/lib/appearance.mjs';
import {
  exportWikiDocument,
  loadWikiDocument,
  newDocumentSource,
  validateDocumentSource,
  type LoadedWikiDocument,
  type WikiDocumentContext,
  type WikiMetadata,
} from '@/lib/wiki-document';
import type { DocumentTemplateType } from '@/lib/document-templates';
import { readLastLocalDraft, readLocalDraft, saveLocalDraft } from '@/lib/local-drafts';
import {
  deleteVaultDraft,
  listDocSnapshots,
  listVaultDrafts,
  migrateLegacyDraftsToVault,
  readVaultDraft,
  recordSnapshot,
  saveVaultDraft,
  type SnapshotReason,
  type VaultDraftRecord,
  type VaultSnapshot,
} from '@/lib/draft-vault';
import {
  CloudConflictError,
  deleteEntryCloudDraft,
  fetchEntryCloudDraft,
  isSignedInForCloudSync,
  listEntryCloudDrafts,
  resolveEntryCloudDraftPath,
  syncEntryCloudDraft,
  type CloudDraftDetail,
  type CloudDraftSummary,
  type CloudSyncStatus,
} from '@/lib/cloud-sync';
import type { CatalogEntry } from '../server/local-api';
import demoSource from '../fixtures/wiki-demo.md?raw';
import { cn } from '@/lib/utils';
import {
  buildEntryMediaRef,
  reviewSnapshot,
  type ReviewAttachment,
  type ReviewResolution,
  type ReviewSnapshot,
  type ReviewSubmission,
} from '@/lib/review-service';
import {
  canAdoptSubmission,
  isPrivateArticleAssetUrl,
  isPrivateEntryAssetUrl,
  isUploadingAssetUrl,
} from '@/lib/review-attachments';
import { ImageUploadContext, type ImageUploadScope } from '@/lib/image-upload-context';
import {
  articleSnapshot,
  articleSourceWithContent,
  type ArticleBinding,
  type ArticleImage,
  type ArticleSnapshot,
} from '@/lib/article-document';
import type { ArticleReceipt, ArticleRevision } from '@/lib/article-service';
import { clearMediaTasksForScope, hasPendingMediaUploads, useMediaTasks } from '@/lib/media-workbench-client';
import { extractDocumentImages } from '@/lib/editor-image-ops';
import { isMediaRefComplete } from '../../../src/lib/mediaRightsPresets.mjs';

const ArticleReviewPane = lazy(() => import('@/components/article-review-pane'));
const ReviewPane = lazy(() => import('@/components/review-pane'));

type DocumentRecord = {
  key: string;
  path: string;
  source: string;
  baseSource?: string;
  create?: boolean;
  attachments?: ReviewAttachment[];
  resolution?: ReviewResolution;
  article?: ArticleBinding;
  pendingSource?: string;
  articleBase?: { articleId: string; version: number };
  cloudPath?: string;
  cloudVersion?: number;
};

type View = 'edit' | 'split' | 'source' | 'preview' | 'review';

const FORMAT_BAR_PREF_KEY = 'kamitsubaki-workbench:show-format-bar-v2';
const LEFT_SIDEBAR_OPEN_KEY = 'kamitsubaki-workbench:left-open';
const INSPECTOR_OPEN_KEY = 'kamitsubaki-workbench:inspector-open';
const INSPECTOR_WIDTH_KEY = 'kamitsubaki-workbench:inspector-width';

async function jsonRequest(url: string, options?: RequestInit) {
  const response = await fetch(url, options);
  const raw = await response.text();
  let body: any = null;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = typeof body?.error === 'string' ? body.error : body?.error?.message;
    throw new Error(
      message ||
        (response.status === 401
          ? '请先登录'
          : response.status === 404
            ? '词条文件不存在或已迁移'
            : `请求失败（HTTP ${response.status}）`),
    );
  }
  if (!body || typeof body !== 'object') throw new Error('服务返回的数据格式异常，请稍后重试。');
  return body;
}

function normalizeTargetPath(raw: string): string {
  return String(raw || '').trim().replace(/^\/+/, '').replace(/\/(zh-tw|zh-hk)\.md$/, '/zh.md');
}

function initialDocument(): DocumentRecord {
  if (editorHost()?.initialDocument) return editorHost()!.initialDocument;
  const draft = readLastLocalDraft();
  if (draft) {
    return {
      key: draft.key,
      path: draft.path,
      source: draft.source,
      baseSource: draft.baseSource,
      create: draft.create,
      attachments: draft.attachments,
      resolution: draft.resolution,
      article: draft.article,
      articleBase: draft.articleBase,
      pendingSource: draft.pendingSource,
    };
  }
  if (editorHost()) {
    const isArticle = editorHost()!.mode === 'article';
    return {
      key: crypto.randomUUID(),
      path: '',
      create: !isArticle,
      source: newDocumentSource(editorHost()!.contentLocale, isArticle ? 'editorial-article' : 'project'),
    };
  }
  return { key: 'demo', path: '', source: demoSource };
}

function downloadMarkdown(source: string, title: string, locale: string) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${(title || 'wiki-draft').replace(/[\\/:*?"<>|]/g, '-')}.${locale || 'zh'}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  useEffect(() => {
    const host = document.querySelector<HTMLElement>('[data-novel-workbench]');
    if (host) host.dataset.ready = 'true';
    return () => {
      if (host) delete host.dataset.ready;
    };
  }, []);

  const [record, setRecord] = useState<DocumentRecord>(initialDocument);
  const recordRef = useRef(record);
  recordRef.current = record;

  useEffect(() => {
    registerStagedImages(record.attachments);
    void restoreBrowserImages(record.source);
  }, [record.key, record.attachments]);

  const [revision, setRevision] = useState(0);
  const writingScroll = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const contextRef = useRef<WikiDocumentContext | null>(null);
  const titleInput = useRef<HTMLTextAreaElement>(null);
  const focusNewTitle = useRef(false);

  useEffect(() => {
    if (editor && focusNewTitle.current) {
      focusNewTitle.current = false;
      titleInput.current?.focus({ preventScroll: true });
    }
  }, [editor]);

  useEffect(() => {
    writingScroll.current?.scrollTo({ top: 0 });
  }, [record.key, revision, editor]);

  const [metadata, setMetadata] = useState<WikiMetadata>({});
  const metadataRef = useRef(metadata);
  metadataRef.current = metadata;

  const [sourceValue, setSourceValue] = useState(record.pendingSource || record.source);
  const pendingRef = useRef<string | undefined>(record.pendingSource);
  const [pending, setPending] = useState(Boolean(record.pendingSource));
  const [view, setView] = useState<View>(record.pendingSource ? 'source' : 'edit');

  const [articleReview, setArticleReview] = useState<{ recordKey: string; snapshot: ArticleSnapshot } | null>(null);
  const [review, setReview] = useState<{
    recordKey: string;
    snapshot: ReviewSnapshot;
    initialTab?: 'check' | 'records';
    initialSubmissionId?: string;
  } | null>(null);
  const pendingSubmissionView = useRef<string | null>(
    (() => {
      try {
        const params = new URLSearchParams(window.location.search);
        return params.get('view') === 'submissions' ? params.get('submission') || '' : null;
      } catch {
        return null;
      }
    })(),
  );

  // Catalog & Global Command Palette (⌘K)
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogLocale, setCatalogLocale] = useState(editorHost()?.contentLocale || 'zh');
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [compactLayout, setCompactLayout] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1120px)').matches : false,
  );

  // Left Unified Navigation Sidebar (open by default on desktop > 1120px; single drawer on compact)
  const [leftTab, setLeftTab] = useState<LeftSidebarTab>('outline');
  const [leftOpen, setLeftOpen] = useState(() => {
    if (typeof window === 'undefined') return true;
    if (window.matchMedia('(max-width: 1120px)').matches) return false;
    try {
      return localStorage.getItem(LEFT_SIDEBAR_OPEN_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  // Right Unified Studio Inspector (open by default on wide desktop >= 1280px; remembers preference)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [inspectorOpen, setInspectorOpen] = useState(() => {
    if (typeof window === 'undefined') return true;
    if (window.matchMedia('(max-width: 1279px)').matches) return false;
    try {
      return localStorage.getItem(INSPECTOR_OPEN_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [mediaFocusUrl, setMediaFocusUrl] = useState('');
  const inspectorWidth = useRef(
    (() => {
      const fallback = editorHost()?.embedded ? 328 : 348;
      try {
        const value = Number(localStorage.getItem(INSPECTOR_WIDTH_KEY));
        return value >= 316 && value <= 520 ? value : fallback;
      } catch {
        return fallback;
      }
    })(),
  );

  const setLeftOpenSmart = useCallback(
    (next: boolean) => {
      setLeftOpen(next);
      if (next && compactLayout) setInspectorOpen(false);
      if (!compactLayout) {
        try {
          localStorage.setItem(LEFT_SIDEBAR_OPEN_KEY, String(next));
        } catch {
          // Ignore storage restrictions.
        }
      }
    },
    [compactLayout],
  );

  const setInspectorOpenSmart = useCallback(
    (next: boolean) => {
      setInspectorOpen(next);
      if (next && compactLayout) setLeftOpen(false);
      if (!compactLayout) {
        try {
          localStorage.setItem(INSPECTOR_OPEN_KEY, String(next));
        } catch {
          // Ignore storage restrictions.
        }
      }
    },
    [compactLayout],
  );

  // Permanent refined format bar (ON by default on desktop/tablet; off by default on small phones)
  const [showFormatBar, setShowFormatBar] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches) {
      return false;
    }
    try {
      return localStorage.getItem(FORMAT_BAR_PREF_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const toggleFormatBar = () => {
    setShowFormatBar((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(FORMAT_BAR_PREF_KEY, String(next));
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  };

  // Theme & Interface Accent management (100% synchronized with main site Observatory palette)
  const themeTouched = useRef(false);
  const [dark, setDark] = useState(() => {
    if (editorHost()) return document.documentElement.dataset.theme !== 'light';
    try {
      const saved =
        localStorage.getItem('kamitsubaki-theme') ||
        localStorage.getItem('kamitsubaki-novel-local-prototype:theme');
      return saved !== 'light';
    } catch {
      return true;
    }
  });
  const [accent, setAccent] = useState<InterfaceAccent>(() => {
    if (typeof document !== 'undefined' && document.documentElement.dataset.interfaceAccent) {
      return normalizeAccent(document.documentElement.dataset.interfaceAccent) as InterfaceAccent;
    }
    try {
      const saved = localStorage.getItem(accentStorageKey);
      return (saved ? normalizeAccent(saved) : 'blue') as InterfaceAccent;
    } catch {
      return 'blue';
    }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (!themeTouched.current) return;
    document.documentElement.dataset.themePreference = dark ? 'dark' : 'light';
    try {
      localStorage.setItem('kamitsubaki-theme', dark ? 'dark' : 'light');
      localStorage.setItem('kamitsubaki-novel-local-prototype:theme', dark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors.
    }
  }, [dark]);
  useEffect(() => {
    if (accent === 'mono') {
      delete document.documentElement.dataset.interfaceAccent;
    } else {
      document.documentElement.dataset.interfaceAccent = accent;
    }
    try {
      localStorage.setItem(accentStorageKey, accent);
    } catch {
      // Ignore storage errors.
    }
  }, [accent]);
  useEffect(() => {
    if (!editorHost()?.embedded) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'wiki-editor:theme' && typeof event.data.dark === 'boolean') {
        themeTouched.current = false;
        document.documentElement.dataset.theme = event.data.dark ? 'dark' : 'light';
        setDark(event.data.dark);
      }
      if (event.data?.type === 'wiki-editor:accent' && typeof event.data.accent === 'string') {
        setAccent(normalizeAccent(event.data.accent) as InterfaceAccent);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Floating Find & Replace bar (⌘F / ⌘H), Speech Import dialog & Property Field Jump state
  const [findOpen, setFindOpen] = useState(false);
  const [findReplaceMode, setFindReplaceMode] = useState(false);
  const [speechImportOpen, setSpeechImportOpen] = useState(false);
  const [focusPropField, setFocusPropField] = useState<{ field: string; seq: number } | null>(null);
  const openPropertyField = useCallback(
    (field?: string) => {
      setInspectorTab('properties');
      setInspectorOpenSmart(true);
      if (field) {
        setFocusPropField((prev) => ({ field, seq: (prev?.seq || 0) + 1 }));
      }
    },
    [setInspectorOpenSmart],
  );

  // Non-blocking Floating UI inline popover (never hijacks inspector, never locks app)
  const [popoverTarget, setPopoverTarget] = useState<NodeEditTarget | null>(null);
  const openPopover = useCallback((next: NodeEditTarget) => {
    setPopoverTarget(next);
  }, []);
  const closePopover = useCallback(() => {
    setPopoverTarget(null);
  }, []);

  // Document outline, in-document resources, char count, errors & loading
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [activeOutline, setActiveOutline] = useState<number | null>(null);
  const [resources, setResources] = useState<SidebarResourceItem[]>([]);
  const [charCount, setCharCount] = useState(0);
  const [contentVersion, setContentVersion] = useState(0);
  const [, updateToolbar] = useState(0);
  const [opening, setOpening] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [loadError, setLoadError] = useState('');
  const scrollFrame = useRef<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const loadSequence = useRef(0);

  // Safety Vault & Cloud Sync Engine State (Phase 2)
  const signedIn = isSignedInForCloudSync();
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'offline'
      : signedIn
        ? 'idle'
        : 'local-only',
  );
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const justSavedTimer = useRef<number | null>(null);
  useEffect(() => () => { if (justSavedTimer.current) window.clearTimeout(justSavedTimer.current); }, []);
  const [cloudVersion, setCloudVersion] = useState<number>(record.cloudVersion || 0);
  const cloudVersionRef = useRef(cloudVersion);
  cloudVersionRef.current = cloudVersion;
  const cloudPathRef = useRef<string | undefined>(record.cloudPath);
  cloudPathRef.current = record.cloudPath;
  const [conflictDraft, setConflictDraft] = useState<CloudDraftDetail | null>(null);
  const [snapshots, setSnapshots] = useState<VaultSnapshot[]>([]);
  const [localDrafts, setLocalDrafts] = useState<VaultDraftRecord[]>([]);
  const [cloudDrafts, setCloudDrafts] = useState<CloudDraftSummary[]>([]);
  const lastCloudContentRef = useRef<string>('');
  const localSaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cloudSyncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const liveSource = useCallback(() => {
    if (!editorRef.current || !contextRef.current) return recordRef.current.source;
    try {
      return exportWikiDocument(editorRef.current, contextRef.current, metadataRef.current);
    } catch {
      return recordRef.current.source;
    }
  }, []);

  const refreshVaultLists = useCallback(async (docKey?: string) => {
    const key = docKey || recordRef.current.key;
    const [snaps, locals] = await Promise.all([listDocSnapshots(key), listVaultDrafts()]);
    setSnapshots(snaps);
    setLocalDrafts(locals);
  }, []);

  const refreshCloudDraftList = useCallback(async () => {
    if (!isSignedInForCloudSync()) return;
    const list = await listEntryCloudDrafts().catch(() => []);
    setCloudDrafts(list);
  }, []);

  useEffect(() => {
    void migrateLegacyDraftsToVault().then(() => refreshVaultLists(record.key));
    void refreshCloudDraftList();
  }, [record.key, refreshVaultLists, refreshCloudDraftList]);

  // Rehydrate cloud version metadata from vault when opening a document
  useEffect(() => {
    let active = true;
    void readVaultDraft(record.key).then((saved) => {
      if (!active || !saved) return;
      if (saved.cloudVersion && !cloudVersionRef.current) {
        setCloudVersion(saved.cloudVersion);
        cloudVersionRef.current = saved.cloudVersion;
      }
      if (saved.cloudPath && !cloudPathRef.current) {
        cloudPathRef.current = saved.cloudPath;
      }
      if (saved.cloudSyncedAt) setLastSyncedAt(saved.cloudSyncedAt);
    });
    return () => {
      active = false;
    };
  }, [record.key]);

  const performCloudSync = useCallback(
    async ({ force = false, keepalive = false }: { force?: boolean; keepalive?: boolean } = {}) => {
      clearTimeout(cloudSyncTimer.current);
      if (!isSignedInForCloudSync()) {
        setSyncStatus('local-only');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
        return;
      }
      if (!contextRef.current || !editorRef.current) return;
      if (metadataRef.current.entityType === 'editorial-article') {
        // Articles use their dedicated revision workflow; local IndexedDB protects every keystroke.
        setSyncStatus('local-only');
        return;
      }
      const source = liveSource();
      const targetPath = resolveEntryCloudDraftPath({
        recordKey: recordRef.current.key,
        recordPath: recordRef.current.path,
        metadata: metadataRef.current,
      });
      if (!targetPath) return;

      // Skip redundant writes when content is unchanged since last sync and unchanged from published base.
      const unchangedFromBase =
        Boolean(recordRef.current.path) &&
        recordRef.current.baseSource !== undefined &&
        source === recordRef.current.baseSource &&
        !(recordRef.current.attachments?.length);
      if (!force && (unchangedFromBase || (source === lastCloudContentRef.current && targetPath === cloudPathRef.current))) {
        return;
      }

      setSyncStatus('saving');
      try {
        const mediaRefs = (recordRef.current.attachments || [])
          .map((asset) => buildEntryMediaRef(asset))
          .filter((ref): ref is ArticleImage => Boolean(ref));

        // If we haven't established a cloud version for this canonical path yet, peek first so we don't collide on first auto-save.
        let expectedVersion = cloudVersionRef.current;
        if (expectedVersion === 0 && !cloudPathRef.current) {
          const existingServer = await fetchEntryCloudDraft(targetPath).catch(() => null);
          if (existingServer) {
            if (existingServer.content !== source && !force) {
              setConflictDraft(existingServer);
              setSyncStatus('conflict');
              return;
            }
            expectedVersion = existingServer.version;
          }
        }

        const receipt = await syncEntryCloudDraft({
          path: targetPath,
          content: source,
          baseContent: recordRef.current.baseSource,
          kind: targetPath.startsWith('src/content/') ? targetPath.split('/')[2] : metadataRef.current.entityType,
          create: recordRef.current.create || targetPath.startsWith('draft:'),
          mediaRefs,
          expectedVersion,
          previousCloudPath: cloudPathRef.current,
          previousCloudVersion: cloudVersionRef.current,
          keepalive,
        });

        cloudPathRef.current = receipt.path;
        cloudVersionRef.current = receipt.version;
        lastCloudContentRef.current = source;
        setCloudVersion(receipt.version);
        setLastSyncedAt(receipt.updated);
        setConflictDraft(null);
        setSyncStatus('synced');

        recordRef.current = {
          ...recordRef.current,
          cloudPath: receipt.path,
          cloudVersion: receipt.version,
        };
        const meta = metadataRef.current;
        void saveVaultDraft(
          {
            key: recordRef.current.key,
            path: recordRef.current.path,
            source,
            baseSource: recordRef.current.baseSource,
            create: recordRef.current.create,
            attachments: recordRef.current.attachments,
            resolution: recordRef.current.resolution,
            article: recordRef.current.article,
            articleBase: recordRef.current.articleBase,
            title: meta.name || meta.title || '未命名词条',
            locale: meta.locale || 'zh',
            savedAt: Date.now(),
            pendingSource: pendingRef.current,
          },
          {
            cloudPath: receipt.path,
            cloudVersion: receipt.version,
            cloudSyncedAt: receipt.updated,
          },
        );
        void refreshCloudDraftList();
      } catch (error: any) {
        if (error instanceof CloudConflictError) {
          setConflictDraft(error.serverDraft);
          setSyncStatus('conflict');
          toast.warning('检测到云端草稿在另一设备已更新，可在右侧「历史」中安全对比合并。', {
            id: 'cloud-conflict:' + recordRef.current.key,
          });
        } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setSyncStatus('offline');
        } else {
          setSyncStatus('error');
        }
      }
    },
    [liveSource, refreshCloudDraftList],
  );

  const persist = useCallback(
    (snapshotReason: SnapshotReason = 'auto', forceSnapshot = false) => {
      clearTimeout(localSaveTimer.current);
      if (!contextRef.current || !editorRef.current) return false;
      try {
        const meta = metadataRef.current;
        const source = liveSource();
        const now = Date.now();
        const titleStr = meta.name || meta.title || '未命名词条';
        const draftPayload = {
          key: recordRef.current.key,
          path: recordRef.current.path,
          source,
          baseSource: recordRef.current.baseSource,
          create: recordRef.current.create,
          attachments: recordRef.current.attachments,
          resolution: recordRef.current.resolution,
          article: recordRef.current.article,
          articleBase: recordRef.current.articleBase,
          title: titleStr,
          locale: meta.locale || 'zh',
          savedAt: now,
          pendingSource: pendingRef.current,
        };
        try {
          saveLocalDraft(draftPayload);
        } catch {
          // IndexedDB vault still persists full document even if localStorage is full.
        }
        void saveVaultDraft(draftPayload, {
          cloudPath: cloudPathRef.current,
          cloudVersion: cloudVersionRef.current,
        });
        void recordSnapshot({
          docKey: recordRef.current.key,
          title: titleStr,
          source,
          reason: snapshotReason,
          force: forceSnapshot,
        }).then((created) => {
          if (created) void refreshVaultLists(recordRef.current.key);
        });

        recordRef.current = { ...recordRef.current, source };
        if (!pendingRef.current) setSourceValue(source);
        setStorageError('');
        setLastSavedAt(now);
        if (!isSignedInForCloudSync()) {
          setSyncStatus('local-only');
        }
        return true;
      } catch {
        setStorageError(t('本地草稿无法保存。请导出 Markdown 备份当前内容。'));
        return false;
      }
    },
    [liveSource, refreshVaultLists],
  );

  const currentSource = useCallback(() => recordRef.current.source, []);

  const changed = useCallback(() => {
    clearTimeout(localSaveTimer.current);
    localSaveTimer.current = setTimeout(() => {
      persist('auto', false);
    }, 250);

    if (isSignedInForCloudSync() && metadataRef.current.entityType !== 'editorial-article') {
      clearTimeout(cloudSyncTimer.current);
      cloudSyncTimer.current = setTimeout(() => {
        void performCloudSync();
      }, 3500);
    }
  }, [persist, performCloudSync]);

  const refreshOutline = useCallback((instance: Editor, docChanged = true) => {
    updateToolbar((value) => value + 1);
    if (!docChanged) return;
    const documentMetadata = instance.state.doc.attrs.wikiMetadata;
    if (documentMetadata && documentMetadata !== metadataRef.current) {
      metadataRef.current = documentMetadata;
      setMetadata(documentMetadata);
    }
    const next: OutlineItem[] = [];
    const nextResources: SidebarResourceItem[] = [];
    instance.state.doc.descendants((node, position) => {
      if (node.type.name === 'heading') {
        next.push({ text: node.textContent, level: node.attrs.level, position });
      } else if (node.type.name === 'image' && node.attrs.src) {
        nextResources.push({
          kind: 'image',
          label: node.attrs.caption || node.attrs.alt || String(node.attrs.src).split('/').pop() || '插图',
          position,
          url: node.attrs.src,
        });
      } else if (node.type.name === 'imageGrid') {
        const items = Array.isArray(node.attrs.items) ? node.attrs.items : [];
        nextResources.push({
          kind: 'image',
          label: node.attrs.caption || `多图画廊（${items.length} 张）`,
          position,
        });
      } else if (node.type.name === 'wikiBlock' && ['media', 'media-switcher'].includes(node.attrs.data?.type)) {
        nextResources.push({
          kind: 'media',
          label: node.attrs.data?.title || node.attrs.data?.caption || (node.attrs.data?.type === 'media-switcher' ? '多源媒体切换' : '媒体块'),
          position,
        });
      } else if (node.type.name === 'wikiInline' && node.attrs.kind === 'wiki-link') {
        nextResources.push({
          kind: 'link',
          label: node.attrs.args?.[1] || node.attrs.args?.[0] || '站内词条链接',
          position,
        });
      } else if (node.isText) {
        const linkMark = node.marks.find((mark) => mark.type.name === 'link');
        if (linkMark?.attrs?.href) {
          nextResources.push({
            kind: 'link',
            label: node.text || linkMark.attrs.href,
            position,
            url: linkMark.attrs.href,
          });
        }
      }
    });
    const plainText = instance.state.doc.textContent.replace(/\s+/g, '');
    setCharCount(plainText.length);
    setOutline((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
    setResources((previous) => (JSON.stringify(previous) === JSON.stringify(nextResources) ? previous : nextResources));
  }, []);

  const documentUpdated = useCallback(() => {
    changed();
    setContentVersion((value) => value + 1);
  }, [changed]);

  const hasUnsavedChanges = useCallback(() => {
    if (pendingRef.current) return true;
    const current = recordRef.current;
    if (Array.isArray(current.attachments) && current.attachments.length > 0) return true;
    const source = liveSource();
    if (current.path && current.baseSource !== undefined) return source !== current.baseSource;
    if (contextRef.current && source !== contextRef.current.source) return true;
    return false;
  }, [liveSource]);

  const ready = useCallback(
    (instance: Editor, loaded: LoadedWikiDocument) => {
      editorRef.current = instance;
      contextRef.current = loaded.context;
      metadataRef.current = loaded.metadata;
      setEditor(instance);
      setMetadata(loaded.metadata);
      refreshOutline(instance);
      setLoadError('');
      if (!pendingRef.current) setSourceValue(loaded.context.source);
      const current = recordRef.current;
      const unmodifiedPublished = Boolean(
        current.path &&
          current.baseSource !== undefined &&
          current.source === current.baseSource &&
          !pendingRef.current &&
          !(current.attachments?.length),
      );
      if (unmodifiedPublished && !readLocalDraft(current.key)) {
        setStorageError('');
        lastCloudContentRef.current = loaded.context.source;
      } else {
        persist('auto', false);
      }
    },
    [persist, refreshOutline],
  );

  const currentImageScope = useRef(record.key + ':' + revision);
  currentImageScope.current = record.key + ':' + revision;
  const activeMediaTasks = useMediaTasks(currentImageScope.current);

  const replaceDocument = useCallback(
    (next: DocumentRecord) => {
      if (contextRef.current && hasUnsavedChanges()) {
        if (!persist('auto', true)) {
          toast.error('当前草稿尚未保存，请先导出备份再切换。');
          return false;
        }
        void performCloudSync({ keepalive: true });
      }
      if (window.location.hash) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      }
      clearTimeout(localSaveTimer.current);
      clearTimeout(cloudSyncTimer.current);
      clearMediaTasksForScope(currentImageScope.current);
      contextRef.current = null;
      editorRef.current = null;
      pendingRef.current = next.pendingSource;
      setPending(Boolean(next.pendingSource));
      setSourceValue(next.pendingSource || next.source);
      cloudPathRef.current = next.cloudPath;
      cloudVersionRef.current = next.cloudVersion || 0;
      setCloudVersion(next.cloudVersion || 0);
      setConflictDraft(null);
      lastCloudContentRef.current = next.cloudVersion ? next.source : '';
      setEditor(null);
      setPopoverTarget(null);
      setOutline([]);
      setActiveOutline(null);
      setResources([]);
      setCharCount(0);
      setMetadata({});
      setReview(null);
      setArticleReview(null);
      setMediaFocusUrl('');
      setRecord(next);
      recordRef.current = next;
      setRevision((value) => value + 1);
      setView(next.pendingSource ? 'source' : 'edit');
      setOpening(false);
      setLoadError('');
      setSyncStatus(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'offline'
          : isSignedInForCloudSync()
            ? next.cloudVersion
              ? 'synced'
              : 'idle'
            : 'local-only',
      );
      return true;
    },
    [hasUnsavedChanges, persist, performCloudSync],
  );

  const openEntry = useCallback(
    async (entry: Pick<CatalogEntry, 'path'>) => {
      const targetPath = normalizeTargetPath(entry.path);
      if (!targetPath) return;
      const sequence = ++loadSequence.current;
      setOpening(true);
      try {
        const draft = (await readVaultDraft(targetPath)) || readLocalDraft(targetPath);
        let original: string | undefined;
        try {
          original = (await jsonRequest('/__novel/source?path=' + encodeURIComponent(targetPath))).source;
        } catch (fetchError: any) {
          if (draft?.source) {
            original = draft.baseSource;
            toast.info('暂未拉取到线上最新原文，已为你打开本机草稿；提交前会自动重新核对原文。');
          } else {
            throw fetchError;
          }
        }
        // Check cloud draft if logged in and no newer local edits
        let cloudDraft: CloudDraftDetail | null = null;
        if (isSignedInForCloudSync()) {
          cloudDraft = await fetchEntryCloudDraft(targetPath).catch(() => null);
        }
        let source = draft?.source || original || '';
        let cloudVersionFound = (draft as VaultDraftRecord | null)?.cloudVersion || 0;
        let cloudPathFound = (draft as VaultDraftRecord | null)?.cloudPath;
        if (cloudDraft && (!draft || (cloudDraft.updated && cloudDraft.updated > draft.savedAt))) {
          source = cloudDraft.content;
          cloudVersionFound = cloudDraft.version;
          cloudPathFound = cloudDraft.path;
          toast.info(`已从云端恢复最新草稿（v${cloudDraft.version}）`);
        } else if (cloudDraft) {
          cloudVersionFound = cloudDraft.version;
          cloudPathFound = cloudDraft.path;
        }
        await restoreBrowserImages(source);
        if (sequence !== loadSequence.current) return;
        const switched = replaceDocument({
          key: targetPath,
          path: targetPath,
          source,
          baseSource: draft?.baseSource ?? original,
          create: draft?.create,
          attachments: draft?.attachments,
          resolution: draft?.resolution,
          article: draft?.article,
          pendingSource: draft?.pendingSource,
          cloudPath: cloudPathFound,
          cloudVersion: cloudVersionFound,
        });
        if (switched && editorHost() && !editorHost()?.embedded) {
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('target', targetPath);
            url.searchParams.delete('submission');
            url.searchParams.delete('draftPath');
            if (url.searchParams.get('view') === 'submissions') url.searchParams.delete('view');
            window.history.replaceState(window.history.state, '', url.pathname + url.search);
          } catch {
            // Ignore restricted history API.
          }
        }
      } catch (error: any) {
        toast.error(error?.message || '打开词条失败，请稍后重试。');
      } finally {
        if (sequence === loadSequence.current) setOpening(false);
      }
    },
    [replaceDocument],
  );

  const openCloudDraft = useCallback(
    async (summary: CloudDraftSummary) => {
      setOpening(true);
      try {
        const detail = await fetchEntryCloudDraft(summary.path);
        if (!detail) {
          toast.error('未找到该云端草稿，可能已被清理。');
          return;
        }
        const isTempDraft = detail.path.startsWith('draft:');
        const ownerId = editorHost()?.ownerId || '';
        const restoredAttachments: ReviewAttachment[] = (detail.mediaRefs || []).map((ref: any) =>
          ref.galleryId
            ? {
                url: ref.src,
                alt: ref.alt || '',
                source: ref.sourceUrl || ref.sourceTitle || '',
                gallery: {
                  galleryId: ref.galleryId,
                  src: ref.src,
                  author: ref.author,
                  sourceTitle: ref.sourceTitle,
                  sourceUrl: ref.sourceUrl,
                  rightsBasis: ref.rightsBasis,
                  width: ref.width,
                  height: ref.height,
                },
              }
            : {
                url: ref.src || `/_private/entry-assets/${ref.assetId}`,
                alt: ref.alt || '',
                source: ref.sourceUrl || ref.sourceTitle || '',
                staged: {
                  id: ref.assetId,
                  purpose: 'entry' as const,
                  storage: 'r2' as const,
                  ownerId,
                  size: 0,
                  mime: '',
                  width: ref.width,
                  height: ref.height,
                  image: ref,
                },
              },
        );
        if (restoredAttachments.length) registerStagedImages(restoredAttachments);
        await restoreBrowserImages(detail.content);
        replaceDocument({
          key: isTempDraft ? detail.path.slice(6) : detail.path,
          path: isTempDraft ? '' : detail.path,
          source: detail.content,
          baseSource: detail.baseContent || undefined,
          create: detail.create || isTempDraft,
          ...(restoredAttachments.length ? { attachments: restoredAttachments } : {}),
          cloudPath: detail.path,
          cloudVersion: detail.version,
        });
        toast.success(`已打开云端草稿「${detail.title}」`);
      } catch (error: any) {
        toast.error(error?.message || '读取云端草稿失败');
      } finally {
        setOpening(false);
      }
    },
    [replaceDocument],
  );

  // Initial catalog & target loading
  useEffect(() => {
    const controller = new AbortController();
    const initialTarget = normalizeTargetPath(editorHost()?.initialTarget || '');
    if (initialTarget) {
      void openEntry({ path: initialTarget });
    }
    jsonRequest('/__novel/catalog', { signal: controller.signal })
      .then((body) => setCatalog(body.entries))
      .catch((error) => {
        if (error.name !== 'AbortError') toast.error('词条库读取失败：' + error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCatalogLoading(false);
      });
    return () => controller.abort();
  }, []);

  // Responsive layout watcher
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1120px)');
    const onChange = () => {
      setCompactLayout(query.matches);
      if (query.matches) {
        setLeftOpen(false);
        setInspectorOpen(false);
      }
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Network online/offline listeners + page visibility flush
  useEffect(() => {
    const onOffline = () => setSyncStatus('offline');
    const onOnline = () => {
      if (isSignedInForCloudSync()) void performCloudSync();
      else setSyncStatus('local-only');
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persist('auto', false);
        void performCloudSync({ keepalive: true });
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [persist, performCloudSync]);

  // Real beforeunload guard when uploads are active or unsynced changes remain
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      persist('auto', false);
      const uploading = hasPendingMediaUploads(currentImageScope.current);
      const unsyncedCloud =
        isSignedInForCloudSync() &&
        metadataRef.current.entityType !== 'editorial-article' &&
        hasUnsavedChanges() &&
        liveSource() !== lastCloudContentRef.current;
      if (unsyncedCloud) {
        void performCloudSync({ keepalive: true });
      }
      if (uploading || Boolean(storageError) || unsyncedCloud) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      clearTimeout(localSaveTimer.current);
      clearTimeout(cloudSyncTimer.current);
    };
  }, [persist, performCloudSync, hasUnsavedChanges, liveSource, storageError]);

  const focusMode = !compactLayout && !leftOpen && !inspectorOpen;
  const toggleFocusMode = useCallback(() => {
    if (compactLayout) {
      setLeftOpen(false);
      setInspectorOpen(false);
      return;
    }
    if (leftOpen || inspectorOpen) {
      setLeftOpenSmart(false);
      setInspectorOpenSmart(false);
    } else {
      setLeftOpenSmart(true);
      if (typeof window !== 'undefined' && window.innerWidth >= 1280) {
        setInspectorOpenSmart(true);
      }
    }
  }, [compactLayout, leftOpen, inspectorOpen, setLeftOpenSmart, setInspectorOpenSmart]);

  const handleQuickSave = useCallback(() => {
    if (persist('manual', true)) {
      setJustSaved(true);
      if (justSavedTimer.current) window.clearTimeout(justSavedTimer.current);
      justSavedTimer.current = window.setTimeout(() => setJustSaved(false), 1600);
      toast.success(isSignedInForCloudSync() ? '已保存版本并同步云端' : '已保存到本地并记录版本快照', {
        id: 'manual-checkpoint',
      });
      void performCloudSync({ force: true });
    } else {
      toast.error('草稿未保存，请导出 Markdown 备份。');
    }
  }, [persist, performCloudSync]);

  // Global keyboard shortcuts: ⌘K command palette, ⌘F/⌘H find & replace, ⌘S checkpoint + cloud sync, ⌘\ focus mode
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (mod && key === 'f' && (view === 'edit' || view === 'split')) {
        event.preventDefault();
        setFindReplaceMode(Boolean(event.altKey));
        setFindOpen(true);
        return;
      }
      if (mod && key === 'h' && (view === 'edit' || view === 'split')) {
        event.preventDefault();
        setFindReplaceMode(true);
        setFindOpen(true);
        return;
      }
      if (mod && event.key === '\\') {
        event.preventDefault();
        toggleFocusMode();
        return;
      }
      if (mod && key === 's') {
        event.preventDefault();
        handleQuickSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleQuickSave, toggleFocusMode, view]);

  const changeMetadata = useCallback(
    (next: WikiMetadata) => {
      if (editorRef.current) {
        editorRef.current.commands.command(({ tr }) => {
          tr.setDocAttribute('wikiMetadata', next);
          return true;
        });
      } else {
        metadataRef.current = next;
        setMetadata(next);
        changed();
      }
    },
    [changed],
  );

  // Seamless lock-free source view switching
  const applySource = useCallback(
    (silent = false): boolean => {
      if (!editorRef.current) return false;
      try {
        const nextMetadata = validateDocumentSource(sourceValue);
        if (
          (record.path || record.article) &&
          (nextMetadata.id !== metadataRef.current.id ||
            nextMetadata.entityType !== metadataRef.current.entityType ||
            nextMetadata.locale !== metadataRef.current.locale)
        ) {
          throw new Error('已有词条的永久 ID、类型和语言需要保持不变。');
        }
        const loaded = loadWikiDocument(editorRef.current, sourceValue, record.path, true);
        contextRef.current = loaded.context;
        metadataRef.current = loaded.metadata;
        setMetadata(loaded.metadata);
        pendingRef.current = undefined;
        setPending(false);
        refreshOutline(editorRef.current);
        persist('auto', false);
        setView('edit');
        if (!silent) toast.success('Markdown 已应用到正文');
        return true;
      } catch (error: any) {
        toast.error(error.message);
        return false;
      }
    },
    [sourceValue, record.path, record.article, refreshOutline, persist],
  );

  const changeView = useCallback(
    (next: View) => {
      closePopover();
      if (view === 'source' && next !== 'source' && pendingRef.current) {
        // Attempt seamless auto-apply when leaving source view; only stay in source if invalid.
        if (!applySource(true)) return;
      }
      if (next === 'source') {
        persist('before-source', true);
        if (!pendingRef.current) setSourceValue(liveSource());
      }
      setView(next);
    },
    [view, closePopover, applySource, persist, liveSource],
  );

  const sourceChanged = (source: string) => {
    setSourceValue(source);
    const scratch = source === liveSource() ? undefined : source;
    pendingRef.current = scratch;
    setPending(Boolean(scratch));
    changed();
  };

  const onNavigate = useCallback(
    (position: number) => {
      setActiveOutline(outline.filter((item) => item.position <= position).at(-1)?.position ?? null);
      setView('edit');
      if (compactLayout) {
        setLeftOpen(false);
        setInspectorOpen(false);
      }
      requestAnimationFrame(() => {
        const instance = editorRef.current;
        if (!instance) return;
        const node = instance.state.doc.nodeAt(position);
        const chain = instance.chain().focus();
        if (node?.isAtom && node.isBlock) chain.setNodeSelection(position);
        else chain.setTextSelection(Math.min(position + (node?.isText ? 0 : 1), instance.state.doc.content.size));
        chain.run();
        const element = instance.view.nodeDOM(position);
        const scroll = instance.view.dom.closest('.wiki-writing-scroll');
        if (element instanceof HTMLElement && scroll instanceof HTMLElement) {
          scroll.scrollTo({
            top: scroll.scrollTop + element.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 24,
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          });
        }
      });
    },
    [outline, compactLayout],
  );

  const createDocument = useCallback(
    (type: DocumentTemplateType, locale: string, slug = '') => {
      ++loadSequence.current;
      try {
        const isArticle = type === 'editorial-article';
        if (
          replaceDocument({
            key: crypto.randomUUID(),
            path: '',
            create: !isArticle,
            source: newDocumentSource(locale, type, slug),
          })
        ) {
          focusNewTitle.current = true;
        }
      } catch (error: any) {
        toast.error(error.message);
      }
    },
    [replaceDocument],
  );

  const openDemo = useCallback(() => {
    const draft = readLocalDraft('demo');
    replaceDocument({
      key: 'demo',
      path: '',
      source: draft?.source || demoSource,
      pendingSource: draft?.pendingSource,
    });
    if (compactLayout) setLeftOpen(false);
  }, [replaceDocument, compactLayout]);

  const openInspectorTab = useCallback(
    (tab: InspectorTab | 'outline', focusUrl = '') => {
      if (tab === 'outline') {
        setLeftTab('outline');
        setLeftOpenSmart(true);
        return;
      }
      if (focusUrl) setMediaFocusUrl(focusUrl);
      if (inspectorOpen && inspectorTab === tab && !focusUrl) {
        setInspectorOpenSmart(false);
        return;
      }
      setInspectorTab(tab);
      setInspectorOpenSmart(true);
      if (tab === 'history') {
        void refreshVaultLists(recordRef.current.key);
        void refreshCloudDraftList();
      }
    },
    [inspectorOpen, inspectorTab, setLeftOpenSmart, setInspectorOpenSmart, refreshVaultLists, refreshCloudDraftList],
  );

  const restoreSnapshot = useCallback(
    (snapshot: VaultSnapshot) => {
      if (!editorRef.current) return;
      try {
        // Always take a protective backup of the current content before restoring.
        persist('before-restore', true);
        const loaded = loadWikiDocument(editorRef.current, snapshot.source, recordRef.current.path, true);
        contextRef.current = loaded.context;
        metadataRef.current = loaded.metadata;
        setMetadata(loaded.metadata);
        pendingRef.current = undefined;
        setPending(false);
        setSourceValue(snapshot.source);
        refreshOutline(editorRef.current);
        persist('auto', false);
        setView('edit');
        toast.success('已无损恢复到所选快照（恢复前的内容已自动留存备份）');
      } catch (error: any) {
        toast.error(error?.message || '恢复快照失败');
      }
    },
    [persist, refreshOutline],
  );

  const resolveConflictUseLocal = useCallback(() => {
    if (!conflictDraft) return;
    cloudVersionRef.current = conflictDraft.version;
    setCloudVersion(conflictDraft.version);
    setConflictDraft(null);
    void performCloudSync({ force: true });
    toast.success('正在以当前本机版本覆盖同步到云端');
  }, [conflictDraft, performCloudSync]);

  const resolveConflictUseCloud = useCallback(() => {
    if (!conflictDraft || !editorRef.current) return;
    try {
      persist('before-merge', true);
      const loaded = loadWikiDocument(editorRef.current, conflictDraft.content, recordRef.current.path, true);
      contextRef.current = loaded.context;
      metadataRef.current = loaded.metadata;
      setMetadata(loaded.metadata);
      cloudVersionRef.current = conflictDraft.version;
      cloudPathRef.current = conflictDraft.path;
      lastCloudContentRef.current = conflictDraft.content;
      setCloudVersion(conflictDraft.version);
      setLastSyncedAt(conflictDraft.updated || Date.now());
      setConflictDraft(null);
      setSyncStatus('synced');
      refreshOutline(editorRef.current);
      persist('auto', false);
      toast.success('已载入云端版本（原有本机内容已存入时光机备份）');
    } catch (error: any) {
      toast.error(error?.message || '载入云端版本失败');
    }
  }, [conflictDraft, persist, refreshOutline]);

  const catalogContext = useMemo(
    () => ({ entries: catalog, locale: metadata.locale || 'zh', loading: catalogLoading }),
    [catalog, metadata.locale, catalogLoading],
  );
  const title = metadata.name ?? metadata.title ?? '';
  const isArticleMode = metadata.entityType === 'editorial-article' || editorHost()?.mode === 'article';
  const isNewEntryDraft = !isArticleMode && !record.path && !record.article;

  const articleBodyImages = () => {
    const images: { src: string; alt?: string; caption?: string }[] = [];
    editorRef.current?.state.doc.descendants((node) => {
      if (node.type.name === 'image') images.push(node.attrs as { src: string; alt?: string; caption?: string });
      if (node.type.name === 'imageGrid' && Array.isArray(node.attrs.items)) {
        for (const item of node.attrs.items) {
          if (item?.url) images.push({ src: item.url, alt: item.text || '', caption: item.caption || '' });
        }
      }
    });
    return images;
  };

  const exportDocument = () => {
    try {
      persist('manual', true);
      downloadMarkdown(liveSource(), title, metadata.locale);
      toast.success('Markdown 已导出');
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  const openReview = useCallback(
    async (options?: { initialTab?: 'check' | 'records'; initialSubmissionId?: string }) => {
      closePopover();
      if (view === 'source' && pendingRef.current && !applySource(true)) return;
      if (hasPendingMediaUploads(currentImageScope.current)) {
        openInspectorTab('media');
        toast.info('仍有图片正在上传或等待处理，请先在右侧「配图」中完成后再检查与投稿。');
        return;
      }
      if (!persist('auto', false)) return;
      const selectedKey = recordRef.current.key;
      try {
        if (metadataRef.current.entityType === 'editorial-article') {
          if (recordRef.current.path && !recordRef.current.article) {
            throw new Error('这篇原始站内文章需要先关联文章服务。当前修改仍保存在本地，可继续编辑或导出。');
          }
          const snapshot = articleSnapshot(
            selectedKey,
            liveSource(),
            recordRef.current.attachments,
            recordRef.current.article,
            articleBodyImages(),
            recordRef.current.articleBase,
          );
          setArticleReview({ recordKey: selectedKey, snapshot });
          setReview(null);
          setInspectorOpen(false);
          setView('review');
          return;
        }
        const path =
          recordRef.current.path ||
          catalog.find((entry) => entry.id === metadataRef.current.id && entry.locale === metadataRef.current.locale)
            ?.path ||
          '';
        const baseSource =
          recordRef.current.baseSource ??
          (path ? (await jsonRequest('/__novel/source?path=' + encodeURIComponent(path))).source : '');
        if (selectedKey !== recordRef.current.key) return;
        const snapshot = reviewSnapshot(path, liveSource(), baseSource, recordRef.current.attachments);
        if (recordRef.current.create) snapshot.create = true;
        snapshot.resolution = recordRef.current.resolution;
        setReview({
          recordKey: selectedKey,
          snapshot,
          initialTab: options?.initialTab,
          initialSubmissionId: options?.initialSubmissionId,
        });
        setInspectorOpen(false);
        setView('review');
      } catch (error: any) {
        toast.error(error.message);
      }
    },
    [catalog, closePopover, view, applySource, openInspectorTab, liveSource, persist],
  );

  useEffect(() => {
    if (!editor || pendingSubmissionView.current === null) return;
    const targetSubmission = pendingSubmissionView.current || undefined;
    pendingSubmissionView.current = null;
    void openReview({ initialTab: 'records', initialSubmissionId: targetSubmission });
  }, [editor, openReview]);

  const restoreReviewDraft = (source: string, baseSource: string | undefined) => {
    if (!editorRef.current || !review || recordRef.current.key !== review.recordKey) return;
    try {
      const next = validateDocumentSource(source);
      if (
        next.id !== metadataRef.current.id ||
        next.entityType !== metadataRef.current.entityType ||
        next.locale !== metadataRef.current.locale
      ) {
        throw new Error('草稿属于其他词条，请先打开对应词条再继续编辑。');
      }
      persist('before-restore', true);
      const loaded = loadWikiDocument(editorRef.current, source, recordRef.current.path, true);
      contextRef.current = loaded.context;
      metadataRef.current = loaded.metadata;
      setMetadata(loaded.metadata);
      recordRef.current = { ...recordRef.current, baseSource, resolution: undefined };
      setRecord(recordRef.current);
      refreshOutline(editorRef.current);
      persist('auto', false);
      setView('edit');
      toast.success('已载入服务端草稿，可用撤销或时光机恢复刚才的版本。');
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  const acceptArticle = (receipt: ArticleReceipt) => {
    if (!editorRef.current || !articleReview || articleReview.recordKey !== recordRef.current.key) return;
    const current = liveSource();
    const adopt = canAdoptSubmission(current, receipt.originalSource, receipt.source);
    if (adopt && current !== receipt.source) {
      const loaded = loadWikiDocument(editorRef.current, receipt.source, recordRef.current.path, true);
      contextRef.current = loaded.context;
      metadataRef.current = loaded.metadata;
      setMetadata(loaded.metadata);
      refreshOutline(editorRef.current);
    }
    recordRef.current = { ...recordRef.current, article: receipt.binding, attachments: receipt.attachments };
    setRecord(recordRef.current);
    persist('auto', false);
    if (editorHost()?.mode === 'article') {
      const url = new URL(location.href);
      url.searchParams.delete('id');
      url.searchParams.set('revision', receipt.binding.revisionId);
      window.history.replaceState(window.history.state, '', url);
    }
    const kept = adopt ? receipt.source : current;
    setArticleReview({
      recordKey: recordRef.current.key,
      snapshot: articleSnapshot(recordRef.current.key, kept, receipt.attachments, receipt.binding, articleBodyImages()),
    });
    if (!adopt) toast.info('账号草稿已保存，之后新增的本地修改也已保留。');
  };

  const openArticle = (accountId: string, rev: ArticleRevision) => {
    if (!persist('auto', true)) return;
    const saved = localDrafts.find(
      (draft) =>
        !/:before-(?:account-load|merge):/.test(draft.key) &&
        draft.article?.ownerId === accountId &&
        draft.article.articleId === rev.article_id &&
        draft.locale === rev.locale,
    );
    const template = saved?.source || newDocumentSource(rev.locale);
    const source = articleSourceWithContent(template, rev.content);
    if (saved && saved.source !== source) {
      void recordSnapshot({
        docKey: saved.key,
        title: saved.title + ' · 载入账号版本前备份',
        source: saved.source,
        reason: 'before-restore',
        force: true,
      });
    }
    const article: ArticleBinding = {
      ownerId: accountId,
      articleId: rev.article_id,
      revisionId: rev.id,
      locale: rev.locale,
      baseVersion: rev.base_version,
      fingerprint: rev.fingerprint,
      draftVersion: rev.draft_version,
      status: rev.status,
      updatedAt: rev.updated_at,
      withdrawnAt: rev.withdrawn_at,
    };
    replaceDocument({
      key: saved?.key || 'article:' + accountId + ':' + rev.article_id,
      path: '',
      source,
      article,
      attachments: saved?.attachments,
    });
  };

  const reconcileReview = (source: string, baseSource: string, resolution: ReviewResolution) => {
    if (!editorRef.current || !review || recordRef.current.key !== review.recordKey) return;
    const next = validateDocumentSource(source);
    if (
      next.id !== metadataRef.current.id ||
      next.entityType !== metadataRef.current.entityType ||
      next.locale !== metadataRef.current.locale
    ) {
      throw new Error('合并结果的词条身份需要与当前词条一致。');
    }
    persist('before-merge', true);
    const loaded = loadWikiDocument(editorRef.current, source, recordRef.current.path, true);
    contextRef.current = loaded.context;
    metadataRef.current = loaded.metadata;
    setMetadata(loaded.metadata);
    recordRef.current = { ...recordRef.current, baseSource, resolution, create: resolution.currentSha === null };
    setRecord(recordRef.current);
    refreshOutline(editorRef.current);
    persist('auto', false);
    setView('edit');
    toast.success('已保留合并前时光机备份并载入合并结果，请检查后再提交。');
  };

  const acceptSubmission = (result: ReviewSubmission) => {
    if (!editorRef.current || !review || recordRef.current.key !== review.recordKey) return;
    const next = validateDocumentSource(result.content);
    if (
      next.id !== metadataRef.current.id ||
      next.entityType !== metadataRef.current.entityType ||
      next.locale !== metadataRef.current.locale
    ) {
      throw new Error('提交结果与当前词条不匹配，请保留本地草稿后重新连接。');
    }
    const currentSrc = liveSource();
    const adopt = canAdoptSubmission(currentSrc, result.localInput, result.content);
    if (adopt && result.content !== currentSrc) {
      const loaded = loadWikiDocument(editorRef.current, result.content, result.path, true);
      contextRef.current = loaded.context;
      metadataRef.current = loaded.metadata;
      setMetadata(loaded.metadata);
      refreshOutline(editorRef.current);
    }
    const attachments = result.localAssets || recordRef.current.attachments;
    recordRef.current = {
      ...recordRef.current,
      path: result.path,
      create: result.create,
      baseSource: result.baseContent,
      attachments,
      resolution: undefined,
    };
    setRecord(recordRef.current);
    persist('auto', false);
    const keptSource = adopt ? result.content : currentSrc;
    const currentAttachments = [
      ...new Map(
        [
          ...(review.snapshot.attachments || []),
          ...(attachments || []).map((asset) => ({
            ...asset,
            url: keptSource.includes(asset.url) ? asset.url : asset.originalUrl || asset.url,
          })),
        ]
          .filter((asset) => keptSource.includes(asset.url))
          .map((asset) => [asset.url, asset]),
      ).values(),
    ];
    setReview({
      ...review,
      snapshot: { ...review.snapshot, content: keptSource, attachments: currentAttachments, create: result.create },
    });
    if (!adopt) toast.info('已恢复上次提交结果。之后新增的本地修改也已保留，可检查后更新同一份投稿。');
  };

  // Unified R2 Image Upload Context (points directly to right inspector 'media' tab!)
  const imageScope = useMemo<ImageUploadScope>(
    () => ({
      key: record.key + ':' + revision,
      purpose: metadata.entityType === 'editorial-article' ? 'article' : 'entry',
      locale: metadata.locale || editorHost()?.locale || 'zh',
      documentTitle: title || '',
      authorName: editorHost()?.accountName || '',
      isCurrent: () => currentImageScope.current === record.key + ':' + revision && !editorRef.current?.isDestroyed,
      lookup: (url) => {
        const attachment = recordRef.current.attachments?.find((asset) => asset.url === url || asset.originalUrl === url);
        const fromMeta = metadataRef.current.articleMediaRefs?.find(
          (image: any) => (image.src || '/_private/article-assets/' + image.assetId) === url,
        );
        const fromGallery: ArticleImage | undefined = attachment?.gallery
          ? {
              galleryId: attachment.gallery.galleryId,
              src: attachment.gallery.src,
              alt: attachment.alt || attachment.gallery.title || '',
              caption: '',
              author: attachment.gallery.author || '',
              sourceTitle: attachment.gallery.sourceTitle || '',
              sourceUrl: attachment.gallery.sourceUrl || '',
              rightsBasis: attachment.gallery.rightsBasis || 'official',
              rightsEvidence: '',
              width: attachment.gallery.width,
              height: attachment.gallery.height,
            }
          : undefined;
        return { attachment, image: attachment?.staged?.image || fromGallery || fromMeta };
      },
      listAttachments: () => recordRef.current.attachments || [],
      remember: (attachment) => {
        if (recordRef.current.key !== record.key) return;
        recordRef.current = {
          ...recordRef.current,
          attachments: [...(recordRef.current.attachments || []).filter((asset) => asset.url !== attachment.url), attachment],
        };
        setRecord(recordRef.current);
        changed();
      },
      forget: (url) => {
        if (recordRef.current.key !== record.key) return;
        recordRef.current = {
          ...recordRef.current,
          attachments: (recordRef.current.attachments || []).filter((asset) => asset.url !== url),
        };
        setRecord(recordRef.current);
        changed();
      },
      updateMediaNote: (url, patch) => {
        if (recordRef.current.key !== record.key) return;
        const existing = recordRef.current.attachments?.find((asset) => asset.url === url || asset.originalUrl === url);
        if (existing) {
          const currentImg: ArticleImage = {
            alt: existing.alt || '',
            caption: '',
            author: '',
            sourceTitle: '',
            sourceUrl: '',
            rightsBasis: '',
            rightsEvidence: '',
            syncToGallery: false,
            ...(existing.staged?.image || {}),
            ...patch,
          };
          const updated: ReviewAttachment = {
            ...existing,
            alt: currentImg.alt || existing.alt,
            source: currentImg.sourceUrl || currentImg.sourceTitle || existing.source,
            ...(existing.staged
              ? {
                  staged: {
                    ...existing.staged,
                    alt: currentImg.alt || existing.staged.alt,
                    source: currentImg.sourceUrl || currentImg.sourceTitle || existing.staged.source,
                    image: { ...currentImg, assetId: existing.staged.id },
                  },
                }
              : {}),
          };
          recordRef.current = {
            ...recordRef.current,
            attachments: [...(recordRef.current.attachments || []).filter((asset) => asset.url !== existing.url), updated],
          };
          setRecord(recordRef.current);
          changed();
        } else if (isPrivateEntryAssetUrl(url) || isPrivateArticleAssetUrl(url)) {
          const entryMatch = url.match(/\/([a-f0-9]{64})$/);
          if (entryMatch) {
            const isEntry = isPrivateEntryAssetUrl(url);
            const createdImg: ArticleImage = {
              assetId: entryMatch[1],
              alt: '',
              caption: '',
              author: '',
              sourceTitle: '',
              sourceUrl: '',
              rightsBasis: '',
              rightsEvidence: '',
              syncToGallery: false,
              ...patch,
            };
            const created: ReviewAttachment = {
              url,
              alt: createdImg.alt,
              source: createdImg.sourceUrl || createdImg.sourceTitle || '',
              staged: {
                purpose: isEntry ? 'entry' : 'article',
                storage: 'r2',
                id: entryMatch[1],
                ownerId: editorHost()?.ownerId || '',
                size: 0,
                mime: '',
                image: createdImg,
              },
            };
            recordRef.current = {
              ...recordRef.current,
              attachments: [...(recordRef.current.attachments || []), created],
            };
            setRecord(recordRef.current);
            changed();
          }
        }
      },
      openMediaDrawer: (focusUrl?: string) => {
        setMediaFocusUrl(focusUrl || '');
        setInspectorTab('media');
        setInspectorOpenSmart(true);
      },
      setAsCover: (url: string) => {
        if (metadataRef.current.entityType === 'editorial-article') return;
        const meta = metadataRef.current;
        if (meta.schemaVersion === 2) {
          changeMetadata({ ...meta, presentation: { ...(meta.presentation || {}), image: url } });
        } else {
          changeMetadata({ ...meta, image: url });
        }
      },
      getCoverUrl: () => String(metadataRef.current?.presentation?.image || metadataRef.current?.image || ''),
    }),
    [record.key, revision, metadata.entityType, metadata.locale, title, changed, changeMetadata],
  );

  const mediaSummary = useMemo(() => {
    const usages = extractDocumentImages(editor, metadata);
    const uniqueUrls = [...new Set(usages.map((u) => u.url))];
    const uploading = activeMediaTasks.some((task) => ['preparing', 'checking-dup', 'uploading'].includes(task.status));
    const attention = activeMediaTasks.some((task) => ['duplicate', 'oversized', 'error'].includes(task.status));
    let missingCount = 0;
    for (const url of uniqueUrls) {
      if (isUploadingAssetUrl(url)) continue;
      const isPrivate =
        isPrivateEntryAssetUrl(url) || isPrivateArticleAssetUrl(url) || url.startsWith('/images/novel-prototype/');
      if (!isPrivate) continue;
      const found = imageScope.lookup(url);
      if (found.attachment?.gallery?.galleryId || found.image?.galleryId) continue;
      const usage = usages.find((u) => u.url === url);
      const note = {
        alt: usage?.alt || found.image?.alt || found.attachment?.alt || '',
        caption: usage?.caption || found.image?.caption || '',
        author: found.image?.author || '',
        sourceTitle: found.image?.sourceTitle || '',
        sourceUrl: found.image?.sourceUrl || '',
        rightsBasis: found.image?.rightsBasis || '',
        rightsEvidence: found.image?.rightsEvidence || '',
      };
      if (!isMediaRefComplete(note)) missingCount += 1;
    }
    return { count: uniqueUrls.length, uploading, attention, missingCount };
  }, [editor, metadata, contentVersion, record.attachments, activeMediaTasks, imageScope]);

  const host = editorHost();
  const backHref = host?.backHref || (host ? `/${host.locale}/` : undefined);
  const backLabel = host?.backLabel || t('返回 Wiki');

  const docTypeBadge = entityTypeLabels[metadata.entityType] || (isArticleMode ? '文章' : '词条');

  const navigationSidebarElement = (
    <NavigationSidebar
      activeTab={leftTab}
      onTabChange={(nextTab) => {
        setLeftTab(nextTab);
        if (nextTab === 'drafts') {
          void refreshVaultLists(recordRef.current.key);
          void refreshCloudDraftList();
        }
      }}
      onCollapse={() => setLeftOpenSmart(false)}
      onOpenPalette={() => {
        if (compactLayout) setLeftOpen(false);
        setPaletteOpen(true);
      }}
      editor={editor}
      outline={outline}
      activeOutline={activeOutline}
      resources={resources}
      contentVersion={contentVersion}
      onNavigate={onNavigate}
      onRevealEdit={() => setView('edit')}
      catalog={catalog}
      catalogLoading={catalogLoading}
      catalogLocale={catalogLocale}
      onCatalogLocaleChange={setCatalogLocale}
      selectedPath={record.path}
      selectedKey={record.key}
      articleMode={isArticleMode}
      localDrafts={localDrafts}
      cloudDrafts={cloudDrafts}
      charCount={charCount}
      onSelectEntry={(entry) => {
        if (compactLayout) setLeftOpen(false);
        void openEntry(entry);
      }}
      onOpenDemo={openDemo}
      onCreateDocument={(type, loc) => {
        if (compactLayout) setLeftOpen(false);
        createDocument(type, loc);
      }}
      onImportMarkdown={() => {
        if (compactLayout) setLeftOpen(false);
        fileInput.current?.click();
      }}
      onSelectLocalDraft={(draft) => {
        if (compactLayout) setLeftOpen(false);
        replaceDocument({
          key: draft.key,
          path: draft.path,
          source: draft.source,
          baseSource: draft.baseSource,
          create: draft.create,
          attachments: draft.attachments,
          resolution: draft.resolution,
          article: draft.article,
          articleBase: draft.articleBase,
          pendingSource: draft.pendingSource,
          cloudPath: draft.cloudPath,
          cloudVersion: draft.cloudVersion,
        });
      }}
      onDeleteLocalDraft={(docKey) => {
        void deleteVaultDraft(docKey).then(() => {
          void refreshVaultLists(recordRef.current.key);
          toast.info('已删除该本机草稿');
        });
      }}
      onSelectCloudDraft={(draft) => {
        if (compactLayout) setLeftOpen(false);
        void openCloudDraft(draft);
      }}
    />
  );

  const documentImageChoices = useMemo(() => {
    const usages = extractDocumentImages(editor, metadata);
    const seen = new Set<string>();
    const list: { url: string; label: string }[] = [];
    for (const item of usages) {
      if (!item.url || seen.has(item.url) || isUploadingAssetUrl(item.url)) continue;
      seen.add(item.url);
      list.push({
        url: item.url,
        label: item.caption || item.alt || item.url.split('/').pop() || '正文图片',
      });
    }
    return list;
  }, [editor, metadata, contentVersion]);

  const inspectorElement = (
    <UnifiedInspector
      activeTab={inspectorTab}
      onTabChange={(nextTab) => {
        setInspectorTab(nextTab);
        if (nextTab === 'history') {
          void refreshVaultLists(recordRef.current.key);
          void refreshCloudDraftList();
        }
      }}
      onClose={() => setInspectorOpenSmart(false)}
      editor={editor}
      metadata={metadata}
      onMetadataChange={changeMetadata}
      locked={Boolean(record.path || record.article || record.articleBase)}
      pending={pending}
      onNavigate={onNavigate}
      mediaCount={mediaSummary.count}
      mediaWarn={mediaSummary.attention || mediaSummary.missingCount > 0}
      mediaFocusUrl={mediaFocusUrl}
      currentSource={liveSource()}
      currentDocKey={record.key}
      currentPath={record.path}
      currentCloudPath={record.cloudPath || record.path || ''}
      syncStatus={syncStatus}
      signedIn={signedIn}
      lastSavedAt={lastSavedAt}
      lastSyncedAt={lastSyncedAt}
      cloudVersion={cloudVersion}
      conflictDraft={conflictDraft}
      snapshots={snapshots}
      localDrafts={localDrafts}
      cloudDrafts={cloudDrafts}
      onCreateCheckpoint={handleQuickSave}
      onSyncNow={() => void performCloudSync({ force: true })}
      onRestoreSnapshot={restoreSnapshot}
      onResolveConflictUseLocal={resolveConflictUseLocal}
      onResolveConflictUseCloud={resolveConflictUseCloud}
      onOpenLocalDraft={(draft) => {
        replaceDocument({
          key: draft.key,
          path: draft.path,
          source: draft.source,
          baseSource: draft.baseSource,
          create: draft.create,
          attachments: draft.attachments,
          resolution: draft.resolution,
          article: draft.article,
          articleBase: draft.articleBase,
          pendingSource: draft.pendingSource,
          cloudPath: draft.cloudPath,
          cloudVersion: draft.cloudVersion,
        });
      }}
      onDeleteLocalDraft={(docKey) => {
        void deleteVaultDraft(docKey).then(() => {
          void refreshVaultLists(recordRef.current.key);
          toast.info('已删除该本机草稿');
        });
      }}
      onOpenCloudDraft={(draft) => void openCloudDraft(draft)}
      onDeleteCloudDraft={async (draft) => {
        const ok = await deleteEntryCloudDraft(draft.path, draft.version).catch(() => false);
        if (ok) {
          setCloudDrafts((prev) => prev.filter((item) => item.path !== draft.path));
          toast.info(`已删除云端草稿「${draft.title}」`);
        } else {
          toast.error('删除云端草稿失败，可能已被更新，请刷新列表后重试');
          void refreshCloudDraftList();
        }
      }}
      onRefreshCloudDrafts={() => void refreshCloudDraftList()}
      onOpenLocalePath={(targetPath) => void openEntry({ path: targetPath })}
      loginHref={host?.loginHref}
      recordRevisionKey={`${record.key}:${revision}`}
      focusField={focusPropField}
      documentImages={documentImageChoices}
    />
  );

  const showDesktopInspector = ['edit', 'source'].includes(view) && !compactLayout && inspectorOpen;
  const showSplitPreview = view === 'split' && !compactLayout;
  const inspectorHasAttention =
    mediaSummary.attention || mediaSummary.missingCount > 0 || syncStatus === 'conflict';

  return (
    <CatalogContext.Provider value={catalogContext}>
      <ImageUploadContext.Provider value={imageScope}>
        <TooltipProvider delayDuration={300}>
          <div
            className="wiki-workbench wiki-workbench--calm wiki-workbench--studio"
            data-left={leftOpen}
            data-inspector={inspectorOpen}
            data-view={view}
            data-embedded={host?.embedded ? 'true' : undefined}
          >
            {/* Desktop Persistent Left Navigation Sidebar */}
            {!compactLayout && leftOpen && view !== 'review' ? (
              <div className="wiki-desktop-left">{navigationSidebarElement}</div>
            ) : null}

            {/* Center + Right Main Workspace Column */}
            <div className="wiki-studio-main">
              {/* 48px Studio Top Header — hairline aligned with Left Brand Header */}
              <header className="wiki-calm-header">
                <div className="wiki-calm-header-left">
                  {compactLayout || !leftOpen ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={compactLayout ? '打开写作导航' : '展开左侧导航栏'}
                          onClick={() => setLeftOpenSmart(!leftOpen)}
                        >
                          {compactLayout ? <Menu className="size-4" /> : <PanelLeftOpen className="size-4" />}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {compactLayout ? '打开导航与词条库' : '展开左侧导航栏 (⌘\\)'}
                      </TooltipContent>
                    </Tooltip>
                  ) : null}

                  {backHref && (compactLayout || !leftOpen) ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon-sm" asChild aria-label={backLabel}>
                          <a href={backHref} target={host?.embedded ? '_top' : undefined}>
                            <ArrowLeft className="size-4" />
                          </a>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{backLabel}</TooltipContent>
                    </Tooltip>
                  ) : null}

                  <button
                    type="button"
                    className="wiki-doc-switcher-btn"
                    onClick={() => setPaletteOpen(true)}
                    title="点击或按 ⌘K 切换词条、草稿或新建文档"
                  >
                    <span className="wiki-doc-type-chip hidden sm:inline-flex">
                      <EntityTypeIcon type={metadata.entityType} className="size-3" />
                      <span>{docTypeBadge}</span>
                    </span>
                    <span className="truncate max-w-[30vw] sm:max-w-[220px] font-medium">
                      {title || (isArticleMode ? '未命名文章' : '未命名词条')}
                    </span>
                    {opening ? (
                      <Loader2 className="size-3.5 animate-spin shrink-0" />
                    ) : (
                      <ChevronDown className="size-3.5 text-muted-foreground shrink-0" />
                    )}
                  </button>

                  <SyncStatusPill
                    syncStatus={syncStatus}
                    lastSavedAt={lastSavedAt}
                    lastSyncedAt={lastSyncedAt}
                    storageError={storageError}
                    snapshotCount={snapshots.length}
                    onClick={() => openInspectorTab('history')}
                  />
                </div>

                <div className="wiki-calm-header-right">
                  {/* Direct View Switcher: Write / Split Live Preview / Preview / Source */}
                  {view !== 'review' ? (
                    <div className="wiki-view-switcher" role="tablist" aria-label="视图模式">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'edit'}
                        data-active={view === 'edit' || undefined}
                        className="wiki-view-tab"
                        onClick={() => changeView('edit')}
                      >
                        <Pencil className="size-3" aria-hidden="true" />
                        <span>写作</span>
                      </button>
                      {!compactLayout ? (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={view === 'split'}
                          data-active={view === 'split' || undefined}
                          className="wiki-view-tab"
                          title="左写右看同源阅读器实时预览"
                          onClick={() => changeView(view === 'split' ? 'edit' : 'split')}
                        >
                          <Columns2 className="size-3" aria-hidden="true" />
                          <span>分屏</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'preview'}
                        data-active={view === 'preview' || undefined}
                        className="wiki-view-tab"
                        onClick={() => changeView('preview')}
                      >
                        <Eye className="size-3" aria-hidden="true" />
                        <span>预览</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'source'}
                        data-active={view === 'source' || undefined}
                        className="wiki-view-tab"
                        onClick={() => changeView('source')}
                      >
                        <Code2 className="size-3" aria-hidden="true" />
                        <span>源码</span>
                      </button>
                    </div>
                  ) : (
                    <Button type="button" variant="outline" size="sm" onClick={() => changeView('edit')}>
                      <Pencil className="size-3.5" data-icon="inline-start" />
                      返回写作
                    </Button>
                  )}

                  {view === 'edit' || view === 'split' ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant={showFormatBar ? 'secondary' : 'ghost'}
                          size="sm"
                          className="wiki-aa-toggle-btn"
                          aria-label={showFormatBar ? '收起格式工具条' : '展开格式工具条'}
                          aria-pressed={showFormatBar}
                          onClick={toggleFormatBar}
                        >
                          <span>Aa</span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {showFormatBar ? '收起格式工具栏' : '展开格式工具栏'}
                      </TooltipContent>
                    </Tooltip>
                  ) : null}

                  {/* Stable Right Inspector Switcher:
                      Always stays in place without layout jump; highlights the active tab when open,
                      clicking the active button again collapses the inspector cleanly. */}
                  {view !== 'review' && view !== 'split' ? (
                    <>
                      <div className="wiki-inspector-triggers" role="group" aria-label="右侧检查器面板">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="wiki-inspector-trigger-btn"
                              data-active={(showDesktopInspector && inspectorTab === 'properties') || undefined}
                              aria-pressed={showDesktopInspector && inspectorTab === 'properties'}
                              aria-label={
                                showDesktopInspector && inspectorTab === 'properties' ? '收起文档属性' : '展开文档属性'
                              }
                              onClick={() => {
                                if (showDesktopInspector && inspectorTab === 'properties') {
                                  setInspectorOpenSmart(false);
                                } else {
                                  openInspectorTab('properties');
                                }
                              }}
                            >
                              <SlidersHorizontal className="size-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            {showDesktopInspector && inspectorTab === 'properties'
                              ? '收起文档属性'
                              : isArticleMode
                                ? '文章属性'
                                : '词条属性'}
                          </TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="wiki-inspector-trigger-btn wiki-media-trigger-btn"
                              data-active={(showDesktopInspector && inspectorTab === 'media') || undefined}
                              aria-pressed={showDesktopInspector && inspectorTab === 'media'}
                              aria-label={showDesktopInspector && inspectorTab === 'media' ? '收起本文配图' : '展开本文配图'}
                              onClick={() => {
                                if (showDesktopInspector && inspectorTab === 'media') {
                                  setInspectorOpenSmart(false);
                                } else {
                                  openInspectorTab('media');
                                }
                              }}
                            >
                              {mediaSummary.uploading ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <Images className="size-3.5" />
                              )}
                              {mediaSummary.count > 0 ? (
                                <span className="tabular-nums text-xs">{mediaSummary.count}</span>
                              ) : null}
                              {mediaSummary.attention || mediaSummary.missingCount > 0 ? (
                                <span className="wiki-media-dot" data-tone="warn" aria-label="存在待处理配图" />
                              ) : mediaSummary.count > 0 ? (
                                <span className="wiki-media-dot" data-tone="ok" aria-label="配图已完备" />
                              ) : null}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">本文配图总览 ({mediaSummary.count})</TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="wiki-inspector-trigger-btn relative"
                              data-active={(showDesktopInspector && inspectorTab === 'history') || undefined}
                              aria-pressed={showDesktopInspector && inspectorTab === 'history'}
                              aria-label={showDesktopInspector && inspectorTab === 'history' ? '收起版本历史' : '展开版本历史'}
                              onClick={() => {
                                if (showDesktopInspector && inspectorTab === 'history') {
                                  setInspectorOpenSmart(false);
                                } else {
                                  openInspectorTab('history');
                                }
                              }}
                            >
                              <Clock className="size-4" />
                              {syncStatus === 'conflict' ? (
                                <span className="wiki-media-dot absolute top-1 right-1" data-tone="warn" />
                              ) : null}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">时光机与云端草稿</TooltipContent>
                        </Tooltip>
                      </div>

                      <Button
                        type="button"
                        variant={inspectorOpen ? 'secondary' : 'ghost'}
                        size="icon-sm"
                        className="wiki-mobile-inspector-btn relative"
                        aria-label="打开右侧检查器"
                        onClick={() => setInspectorOpenSmart(!inspectorOpen)}
                      >
                        <PanelRight className="size-4" />
                        {inspectorHasAttention ? (
                          <span className="wiki-media-dot absolute top-1 right-1" data-tone="warn" />
                        ) : null}
                      </Button>
                    </>
                  ) : null}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={t('更多操作')}>
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-60">
                      <DropdownMenuGroup>
                        <DropdownMenuItem onSelect={handleQuickSave}>
                          <BookmarkPlus />
                          <span className="flex-1">保存当前版本</span>
                          <kbd className="wiki-menu-kbd">⌘S</kbd>
                        </DropdownMenuItem>
                        {view === 'edit' || view === 'split' ? (
                          <DropdownMenuItem
                            onSelect={() => {
                              setFindReplaceMode(true);
                              setFindOpen(true);
                            }}
                          >
                            <Search />
                            <span className="flex-1">查找与批量替换</span>
                            <kbd className="wiki-menu-kbd">⌘F</kbd>
                          </DropdownMenuItem>
                        ) : null}
                        {!compactLayout ? (
                          <DropdownMenuItem onSelect={toggleFocusMode}>
                            {focusMode ? <Minimize2 /> : <Maximize2 />}
                            <span className="flex-1">{focusMode ? '退出专注模式' : '专注写作模式'}</span>
                            <kbd className="wiki-menu-kbd">⌘\</kbd>
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem onSelect={() => setPaletteOpen(true)}>
                          <Command />
                          <span className="flex-1">命令面板 / 切换词条</span>
                          <kbd className="wiki-menu-kbd">⌘K</kbd>
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuItem onSelect={() => changeView(view === 'preview' ? 'edit' : 'preview')}>
                          <Eye />
                          {view === 'preview' ? '返回写作' : '主站同源阅读页预览'}
                        </DropdownMenuItem>
                        {!compactLayout ? (
                          <DropdownMenuItem onSelect={() => changeView(view === 'split' ? 'edit' : 'split')}>
                            <Columns2 />
                            {view === 'split' ? '退出左右分屏预览' : '左右分屏实时预览'}
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem onSelect={() => changeView(view === 'source' ? 'edit' : 'source')}>
                          <Code2 />
                          {view === 'source' ? '返回可视化正文' : '查看 Markdown 源码'}
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuItem disabled={!editor} onSelect={exportDocument}>
                          <Download />
                          导出 Markdown 备份
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
                          <Upload />
                          导入 Markdown 文件
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => {
                            themeTouched.current = true;
                            document.documentElement.classList.toggle('dark', !dark);
                            setDark(!dark);
                          }}
                        >
                          {dark ? <Sun /> : <Moon />}
                          切换为{dark ? '浅色' : '深色'}主题
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                      {/* Main-site Observatory 4-accent switcher (light & dark adaptive) */}
                      <DropdownMenuSeparator />
                      <div className="wiki-accent-menu-section" role="group" aria-label="界面强调色（与主站同步）">
                        <span className="wiki-accent-menu-label">界面强调色（自适应深浅模式）</span>
                        <div className="wiki-accent-grid">
                          {INTERFACE_ACCENTS.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className="wiki-accent-choice-btn"
                              data-active={accent === item.id || undefined}
                              aria-pressed={accent === item.id}
                              onClick={() => setAccent(item.id)}
                            >
                              <span
                                className="wiki-accent-swatch-dot"
                                style={{
                                  background: item.dualMono
                                    ? 'linear-gradient(135deg, #18181b 50%, #f4f4f5 50%)'
                                    : dark
                                      ? item.swatchDark
                                      : item.swatchLight,
                                }}
                              />
                              <span className="truncate">{item.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                      {host ? (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuGroup>
                            <HostNavigation menu />
                          </DropdownMenuGroup>
                        </>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {view !== 'review' ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!editor}
                          onClick={handleQuickSave}
                          className="wiki-save-header-btn"
                          data-saved={justSaved || undefined}
                          aria-label={t('保存当前草稿与版本快照')}
                        >
                          {justSaved ? (
                            <Check className="size-3.5 text-emerald-500" data-icon="inline-start" />
                          ) : (
                            <Save className="size-3.5" data-icon="inline-start" />
                          )}
                          <span>{justSaved ? t('已保存') : t('保存')}</span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {signedIn ? '保存当前版本并同步云端（⌘S）' : '保存本地草稿与版本快照（⌘S）'}
                      </TooltipContent>
                    </Tooltip>
                  ) : null}

                  <Button
                    type="button"
                    size="sm"
                    disabled={!editor || view === 'review'}
                    onClick={() => void openReview()}
                    className="wiki-submit-cta"
                  >
                    <Send className="size-3.5" data-icon="inline-start" />
                    <span className="hidden sm:inline">{t('检查与投稿')}</span>
                    <span className="sm:hidden">{t('投稿')}</span>
                  </Button>
                </div>
              </header>

              {/* Center Writing Pane + Optional Split Live Preview OR Resizable Right Inspector */}
              <ResizablePanelGroup orientation="horizontal" className="wiki-content-grid">
                <ResizablePanel id="writing" minSize={compactLayout ? 0 : 400} className="wiki-writing-panel">
                  <main className="wiki-writing-panel h-full">
                    {/* 40px Permanent Refined Format Bar — hairline aligned with Right Inspector Tab Bar */}
                    {(view === 'edit' || view === 'split') && showFormatBar ? (
                      <div className="wiki-optional-format-bar">
                        <EditorToolbar
                          editor={editor}
                          open={openPopover}
                          editingContent={false}
                          findActive={findOpen}
                          onOpenFind={() => {
                            setFindReplaceMode(false);
                            setFindOpen((prev) => !prev);
                          }}
                          onOpenSpeechImport={() => setSpeechImportOpen(true)}
                        />
                      </div>
                    ) : null}

                    {/* Floating ⌘F / ⌘H Find & Replace Bar */}
                    {view === 'edit' || view === 'split' ? (
                      <FindReplaceBar
                        open={findOpen}
                        showReplaceInitial={findReplaceMode}
                        editor={editor}
                        contentVersion={contentVersion}
                        onClose={() => setFindOpen(false)}
                      />
                    ) : null}

                    {storageError || loadError ? (
                      <div className="px-6 pt-3 max-w-[780px] mx-auto w-full">
                        <Alert variant="destructive">
                          <AlertCircle />
                          <AlertDescription>{storageError || loadError}</AlertDescription>
                        </Alert>
                      </div>
                    ) : null}

                    <div
                      ref={writingScroll}
                      className={cn('wiki-writing-scroll', view !== 'edit' && view !== 'split' && 'hidden')}
                      onScroll={(event) => {
                        if (scrollFrame.current !== null) return;
                        const container = event.currentTarget;
                        scrollFrame.current = requestAnimationFrame(() => {
                          scrollFrame.current = null;
                          const instance = editorRef.current;
                          if (!instance) return;
                          const boundary = container.getBoundingClientRect().top + 100;
                          let position = outline[0]?.position ?? null;
                          for (const item of outline) {
                            const element = instance.view.nodeDOM(item.position);
                            if (element instanceof HTMLElement && element.getBoundingClientRect().top <= boundary) {
                              position = item.position;
                            }
                          }
                          setActiveOutline(position);
                        });
                      }}
                    >
                      <div className="wiki-article-canvas wiki-reader">
                        {isNewEntryDraft ? <NewEntryStrip metadata={metadata} onChange={changeMetadata} /> : null}

                        <TextareaAutosize
                          ref={titleInput}
                          minRows={1}
                          className="wiki-article-title resize-none overflow-hidden"
                          aria-label={isArticleMode ? '文章标题' : '词条标题'}
                          placeholder={isArticleMode ? '输入文章标题…' : '输入词条名称…'}
                          value={title}
                          onChange={(event) =>
                            changeMetadata({
                              ...metadata,
                              [metadata.name !== undefined ? 'name' : 'title']: event.target.value.replace(/\r?\n/g, ' '),
                            })
                          }
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              editorRef.current?.commands.focus('start');
                            }
                          }}
                        />

                        {metadata.romanizedName || metadata.romanizedTitle ? (
                          <p className="wiki-article-romanized">{metadata.romanizedName || metadata.romanizedTitle}</p>
                        ) : null}

                        {/* Optional Notion-style inline page properties strip */}
                        <PagePropertiesBar metadata={metadata} isNewDraft={isNewEntryDraft} onEditField={openPropertyField} />

                        <NovelSurface
                          key={record.key + ':' + revision}
                          source={record.source}
                          path={record.path}
                          currentSource={currentSource}
                          onReady={ready}
                          onUpdate={documentUpdated}
                          onTransaction={refreshOutline}
                          open={openPopover}
                          onOpenSpeechImport={() => setSpeechImportOpen(true)}
                        />

                        <button
                          type="button"
                          className="wiki-continue-writing-hint"
                          onClick={() => {
                            if (editor) {
                              editor
                                .chain()
                                .focus()
                                .insertContentAt(editor.state.doc.content.size, { type: 'paragraph' })
                                .run();
                            }
                          }}
                        >
                          输入 <code>/</code> 插入组件 · 输入 <code>[[</code> 或 <code>@</code> 引用站内词条 · 输入 <code>[漢字]{'{かな}'}</code> 秒转注音 · 粘贴或拖拽图片自动上传
                        </button>

                        <div className="wiki-canvas-watermark-foot">
                          <KamitsubakiLongWatermark maxWidth={180} />
                        </div>
                      </div>
                    </div>

                    {view === 'source' ? (
                      <section className="wiki-source-pane" aria-label={t('Markdown 源码编辑')}>
                        <div className="wiki-source-header">
                          <div className="wiki-source-heading-copy">
                            <div className="flex items-center gap-2">
                              <Code2 className="size-4 text-primary shrink-0" aria-hidden="true" />
                              <h2>{t('Markdown 源码')}</h2>
                              {pending ? (
                                <span className="wiki-source-status-pill" data-tone="pending">
                                  已修改待应用
                                </span>
                              ) : (
                                <span className="wiki-source-status-pill">与正文实时同步</span>
                              )}
                            </div>
                            <p>
                              {pending
                                ? '源码修改已暂存，切回写作或预览将自动校验并应用到正文（已自动留存切换前版本快照）。'
                                : '完整 Frontmatter 元数据与 Markdown 正文源码，支持无锁双向切换。'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {pending ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  pendingRef.current = undefined;
                                  setPending(false);
                                  setSourceValue(liveSource());
                                  persist('auto', false);
                                  setView('edit');
                                }}
                              >
                                还原可视化版本
                              </Button>
                            ) : null}
                            <Button type="button" size="sm" disabled={!editor} onClick={() => (pending ? applySource(false) : setView('edit'))}>
                              {pending ? '应用并返回正文' : '返回正文'}
                            </Button>
                          </div>
                        </div>
                        <div className="wiki-source-editor-shell">
                          <SourceEditor value={sourceValue} onChange={sourceChanged} height="calc(100dvh - 188px)" />
                        </div>
                      </section>
                    ) : null}

                    {view === 'preview' ? <PreviewPane source={liveSource()} title={title} /> : null}

                    {view === 'review' && articleReview ? (
                      <Suspense fallback={<p className="p-8 text-sm text-muted-foreground" role="status">正在打开文章检查…</p>}>
                        <ArticleReviewPane
                          key={articleReview.recordKey}
                          snapshot={articleReview.snapshot}
                          onBack={() => setView('edit')}
                          onExport={exportDocument}
                          onAccepted={acceptArticle}
                          onOpen={openArticle}
                        />
                      </Suspense>
                    ) : null}

                    {view === 'review' && review ? (
                      <Suspense fallback={<p className="p-8 text-sm text-muted-foreground" role="status">正在打开修改检查…</p>}>
                        <ReviewPane
                          key={review.recordKey}
                          snapshot={review.snapshot}
                          initialTab={review.initialTab}
                          initialSubmissionId={review.initialSubmissionId}
                          onBack={() => setView('edit')}
                          onExport={exportDocument}
                          onRestore={restoreReviewDraft}
                          onSubmitted={acceptSubmission}
                          onReconcile={reconcileReview}
                        />
                      </Suspense>
                    ) : null}
                  </main>
                </ResizablePanel>

                {/* Split Live Reader Preview Pane (Side-by-Side 100% Site Reader) */}
                {showSplitPreview ? (
                  <>
                    <ResizableHandle withHandle className="wiki-properties-resizer" aria-label="调整分屏预览宽度" />
                    <ResizablePanel id="split-preview" defaultSize="46%" minSize={320} className="wiki-split-preview-panel">
                      <PreviewPane source={liveSource()} title={title} split debounceMs={420} />
                    </ResizablePanel>
                  </>
                ) : null}

                {/* Desktop Resizable Right Unified Studio Inspector */}
                {showDesktopInspector ? (
                  <>
                    <ResizableHandle withHandle className="wiki-properties-resizer" aria-label="调整检查器宽度" />
                    <ResizablePanel
                      id="inspector"
                      defaultSize={inspectorWidth.current}
                      minSize={316}
                      maxSize={520}
                      groupResizeBehavior="preserve-pixel-size"
                      onResize={(size, _id, previous) => {
                        if (previous && size.inPixels >= 312) {
                          inspectorWidth.current = size.inPixels;
                          try {
                            localStorage.setItem(INSPECTOR_WIDTH_KEY, String(Math.round(size.inPixels)));
                          } catch {
                            // Ignore storage error.
                          }
                        }
                      }}
                      className="wiki-desktop-inspector"
                    >
                      {inspectorElement}
                    </ResizablePanel>
                  </>
                ) : null}
              </ResizablePanelGroup>
            </div>

            {/* Compact/Mobile Mutually-Exclusive Left Navigation Sheet */}
            {compactLayout ? (
              <Sheet open={leftOpen} onOpenChange={(next) => setLeftOpenSmart(next)}>
                <SheetContent side="left" showCloseButton={false} className="wiki-left-sheet p-0">
                  <SheetHeader className="sr-only">
                    <SheetTitle>写作导航与词条库</SheetTitle>
                  </SheetHeader>
                  {navigationSidebarElement}
                </SheetContent>
              </Sheet>
            ) : null}

            {/* Compact/Mobile Mutually-Exclusive Right Inspector Sheet */}
            {compactLayout ? (
              <Sheet open={inspectorOpen} onOpenChange={(next) => setInspectorOpenSmart(next)}>
                <SheetContent side="right" showCloseButton={false} className="wiki-inspector-sheet p-0">
                  <SheetHeader className="sr-only">
                    <SheetTitle>右侧写作检查器</SheetTitle>
                  </SheetHeader>
                  {inspectorElement}
                </SheetContent>
              </Sheet>
            ) : null}

            {/* Floating UI non-blocking popover for inline nodes, links, and image insertion */}
            <InlineNodePopover target={popoverTarget} locale={metadata.locale || 'zh'} onClose={closePopover} />

            {/* Shared Dialogue / Interview Batch Import Dialog */}
            {editor ? (
              <SpeechImportDialog editor={editor} open={speechImportOpen} onClose={() => setSpeechImportOpen(false)} />
            ) : null}

            {/* ⌘K Global Command & Document Switcher Palette */}
            <CommandPalette
              open={paletteOpen}
              onOpenChange={setPaletteOpen}
              catalog={catalog}
              catalogLoading={catalogLoading}
              locale={catalogLocale}
              onLocaleChange={setCatalogLocale}
              localDrafts={localDrafts}
              cloudDrafts={cloudDrafts}
              selectedPath={record.path}
              selectedKey={record.key}
              articleMode={isArticleMode}
              dark={dark}
              view={view}
              onSelectEntry={(entry) => void openEntry(entry)}
              onSelectLocalDraft={(draft) => {
                replaceDocument({
                  key: draft.key,
                  path: draft.path,
                  source: draft.source,
                  baseSource: draft.baseSource,
                  create: draft.create,
                  attachments: draft.attachments,
                  resolution: draft.resolution,
                  article: draft.article,
                  articleBase: draft.articleBase,
                  pendingSource: draft.pendingSource,
                  cloudPath: draft.cloudPath,
                  cloudVersion: draft.cloudVersion,
                });
              }}
              onDeleteLocalDraft={(docKey) => {
                void deleteVaultDraft(docKey).then(() => {
                  void refreshVaultLists(recordRef.current.key);
                  toast.info('已删除本机草稿');
                });
              }}
              onSelectCloudDraft={(draft) => void openCloudDraft(draft)}
              onCreateDocument={(type, loc) => createDocument(type, loc)}
              onToggleView={(target) => changeView(target)}
              onOpenInspector={(tab) => openInspectorTab(tab)}
              onOpenFind={() => {
                if (view !== 'edit' && view !== 'split') setView('edit');
                setFindReplaceMode(false);
                setFindOpen(true);
              }}
              onInsertSpeech={() => {
                if (view !== 'edit' && view !== 'split') setView('edit');
                if (editorRef.current) openDomain(editorRef.current, 'speech', openPopover);
              }}
              onOpenSpeechImport={() => {
                if (view !== 'edit' && view !== 'split') setView('edit');
                setSpeechImportOpen(true);
              }}
              onExport={exportDocument}
              onImport={() => fileInput.current?.click()}
              onReview={() => void openReview()}
              onToggleTheme={() => {
                themeTouched.current = true;
                document.documentElement.classList.toggle('dark', !dark);
                setDark(!dark);
              }}
              onToggleFocusMode={toggleFocusMode}
              focusMode={focusMode}
            />

            <input
              ref={fileInput}
              type="file"
              accept=".md,.markdown,text/markdown"
              className="hidden"
              aria-label="导入 Markdown 文件"
              onChange={async (event) => {
                const input = event.currentTarget;
                const file = input.files?.[0];
                if (!file) return;
                try {
                  if (file.size > 1_000_000) throw new Error('Markdown 文件不能超过 1 MB');
                  const sequence = ++loadSequence.current;
                  const source = await file.text();
                  if (sequence !== loadSequence.current) return;
                  validateDocumentSource(source);
                  replaceDocument({ key: 'import:' + crypto.randomUUID(), path: '', source });
                  toast.success('已导入本地 Markdown 文档');
                } catch (error: any) {
                  toast.error(error.message);
                }
                input.value = '';
              }}
            />
            <Toaster richColors position="bottom-right" theme={dark ? 'dark' : 'light'} />
          </div>
        </TooltipProvider>
      </ImageUploadContext.Provider>
    </CatalogContext.Provider>
  );
}
