import { useContext, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  AlertTriangle, CheckCircle2, ImageIcon, Loader2, MapPin, Plus, RefreshCw,
  Scissors, Sparkles, Star, Trash2, Upload, CopyCheck, ChevronDown, ChevronUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { previewAssetUrl } from '@/lib/editor-host';
import { ImageUploadContext } from '@/lib/image-upload-context';
import type { ArticleImage } from '@/lib/article-document';
import {
  isPrivateArticleAssetUrl,
  isPrivateEntryAssetUrl,
  isUploadingAssetUrl,
  type ReviewAttachment,
} from '@/lib/review-attachments';
import {
  adoptDuplicateTask,
  compressAndUploadOversizedTask,
  dismissMediaTask,
  enqueueMediaUpload,
  forceUploadDuplicateTask,
  openImageQuickEdit,
  retryMediaTask,
  useMediaTasks,
} from '@/lib/media-workbench-client';
import {
  extractDocumentImages,
  insertUploadingImages,
  replaceEditorImageUrl,
  type DocumentImageUsage,
} from '@/lib/editor-image-ops';
import { MediaRightsFields } from './media-rights-fields';
import { PublicGalleryPicker } from './public-gallery-picker';
import {
  formatMissingMediaFields,
  isMediaRefComplete,
  loadLastMediaRights,
  missingMediaRefFields,
  rememberLastMediaRights,
} from '../../../../src/lib/mediaRightsPresets.mjs';
import { formatMediaBytes } from '../../../../src/lib/mediaPreprocess.mjs';

export function MediaPanelContent({
  active = true,
  editor,
  metadata,
  focusUrl,
  onNavigate,
  onClose,
}: {
  active?: boolean;
  editor: Editor | null;
  metadata: Record<string, any>;
  focusUrl?: string;
  onNavigate: (position: number) => void;
  onClose?: () => void;
}) {
  const scope = useContext(ImageUploadContext);
  const batchInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'list' | 'gallery'>('list');
  const [expandedUrl, setExpandedUrl] = useState<string>('');
  const [editingUrl, setEditingUrl] = useState<string>('');

  const tasks = useMediaTasks(scope?.key);
  const usages = useMemo(() => extractDocumentImages(editor, metadata), [editor, metadata, active, tasks]);
  const attachments = scope?.listAttachments() || [];

  const usageMap = useMemo(() => {
    const map = new Map<string, DocumentImageUsage>();
    for (const item of usages) {
      if (!map.has(item.url)) map.set(item.url, item);
    }
    return map;
  }, [usages]);

  const orphanAttachments = useMemo(
    () =>
      attachments.filter(
        (asset) =>
          !usageMap.has(asset.url) &&
          (isPrivateEntryAssetUrl(asset.url) || isPrivateArticleAssetUrl(asset.url) || asset.staged?.storage === 'r2'),
      ),
    [attachments, usageMap],
  );

  const mediaNoteFor = (url: string, usage?: DocumentImageUsage): ArticleImage => {
    const found = scope?.lookup(url);
    const base = found?.image;
    const gallery = found?.attachment?.gallery;
    return {
      assetId: found?.attachment?.staged?.id || base?.assetId,
      galleryId: gallery?.galleryId || base?.galleryId,
      src: gallery?.src || base?.src,
      alt: usage?.alt || base?.alt || found?.attachment?.alt || '',
      caption: usage?.caption || base?.caption || '',
      author: gallery?.author || base?.author || '',
      sourceTitle: gallery?.sourceTitle || base?.sourceTitle || '',
      sourceUrl: gallery?.sourceUrl || base?.sourceUrl || '',
      rightsBasis: gallery?.rightsBasis || base?.rightsBasis || '',
      rightsEvidence: gallery ? '' : base?.rightsEvidence || '',
      syncToGallery: Boolean(base?.syncToGallery ?? false),
      width: base?.width || found?.attachment?.staged?.width,
      height: base?.height || found?.attachment?.staged?.height,
    };
  };

  const incompletePrivateUrls = useMemo(() => {
    const list: string[] = [];
    for (const [url, usage] of usageMap.entries()) {
      const isPrivate = isPrivateEntryAssetUrl(url) || isPrivateArticleAssetUrl(url) || url.startsWith('/images/novel-prototype/');
      const found = scope?.lookup(url);
      if (!isPrivate || found?.attachment?.gallery?.galleryId) continue;
      if (!isMediaRefComplete(mediaNoteFor(url, usage))) list.push(url);
    }
    return list;
  }, [usageMap, attachments, scope]);

  const applyTemplateToAllIncomplete = () => {
    if (!scope) return;
    let sourceTemplate = loadLastMediaRights(scope.key);
    if (!sourceTemplate) {
      for (const [url, usage] of usageMap.entries()) {
        const note = mediaNoteFor(url, usage);
        if (!note.galleryId && note.author && note.sourceTitle && note.rightsBasis) {
          sourceTemplate = note;
          break;
        }
      }
    }
    if (!sourceTemplate) {
      toast.info('请先为任意一张新图片填写作者、来源和使用依据，即可一键套用到其余图片。');
      return;
    }
    let updated = 0;
    for (const url of incompletePrivateUrls) {
      const current = mediaNoteFor(url, usageMap.get(url));
      scope.updateMediaNote(url, {
        author: current.author || sourceTemplate.author || '',
        sourceTitle: current.sourceTitle || sourceTemplate.sourceTitle || '',
        sourceUrl: current.sourceUrl || sourceTemplate.sourceUrl || '',
        rightsBasis: current.rightsBasis || sourceTemplate.rightsBasis || '',
        rightsEvidence: current.rightsEvidence || sourceTemplate.rightsEvidence || '',
      });
      updated += 1;
    }
    if (updated > 0) {
      rememberLastMediaRights(scope.key, sourceTemplate);
      toast.success(`已将来源信息一键批量填充到 ${updated} 张待补图片。`);
    } else {
      toast.info('所有新图片的来源信息均已填写。');
    }
  };

  const handleQuickEdit = async (url: string) => {
    if (!scope || !editor) return;
    setEditingUrl(url);
    try {
      const edited = await openImageQuickEdit(url, { locale: scope.locale });
      if (!edited?.file) return;
      const existing = scope.lookup(url);
      const newTask = enqueueMediaUpload(edited.file, {
        scopeKey: scope.key,
        purpose: scope.purpose,
        alt: existing.image?.alt || existing.attachment?.alt || '',
        caption: existing.image?.caption || '',
        initialNotes: existing.image,
        callbacks: {
          isCurrent: () => scope.isCurrent() && !editor.isDestroyed,
          onRemember: (attachment) => scope.remember(attachment),
          onReplaceUrl: (oldUrl, newUrl, { attachment }) => {
            replaceEditorImageUrl(editor, oldUrl, newUrl, attachment.alt);
            if (scope.getCoverUrl?.() === url) scope.setAsCover?.(newUrl);
          },
        },
      });
      replaceEditorImageUrl(editor, url, newTask.tempUrl);
      toast.info('已应用轻量微调，正在上传新版本…');
    } catch (error: any) {
      toast.error(error?.message || '无法打开图片微调工具');
    } finally {
      setEditingUrl('');
    }
  };

  const reinsertImage = (asset: ReviewAttachment) => {
    if (!editor || editor.isDestroyed) return;
    editor
      .chain()
      .focus()
      .insertContentAt(editor.state.doc.content.size, {
        type: 'image',
        attrs: {
          src: asset.url,
          alt: asset.alt || '',
          caption: asset.staged?.image?.caption || '',
          title: null,
          size: 'default',
          credit: '',
          creditUrl: '',
        },
      })
      .run();
    toast.success('已重新插入到正文末尾');
  };

  const activeExpanded = expandedUrl || focusUrl || '';
  const uniqueUsages = [...usageMap.values()];

  return (
    <div className="wiki-media-panel">
      <div className="wiki-media-panel-head">
        <span className="text-xs font-medium text-muted-foreground">本文配图 · {uniqueUsages.length} 张</span>
        {incompletePrivateUrls.length > 0 ? (
          <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400">
            {incompletePrivateUrls.length} 张待补来源
          </Badge>
        ) : uniqueUsages.length > 0 ? (
          <Badge variant="secondary" className="text-emerald-600 dark:text-emerald-400">
            全部完备
          </Badge>
        ) : null}
      </div>

      <input
        ref={batchInputRef}
        type="file"
        multiple
        className="hidden"
        accept="image/png,image/jpeg,image/webp,image/gif,.heic,.heif,.avif"
        onChange={(event) => {
          if (editor && scope && event.currentTarget.files?.length) {
            insertUploadingImages(editor, Array.from(event.currentTarget.files), scope);
            setTab('list');
          }
          event.currentTarget.value = '';
        }}
      />

      <div className="wiki-media-drawer-body">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={!editor || !scope} onClick={() => batchInputRef.current?.click()}>
              <Upload className="size-3.5" data-icon="inline-start" />
              批量上传多图
            </Button>
            {incompletePrivateUrls.length > 0 ? (
              <Button type="button" size="sm" variant="outline" onClick={applyTemplateToAllIncomplete}>
                <CopyCheck className="size-3.5" data-icon="inline-start" />
                批量套用来源 ({incompletePrivateUrls.length})
              </Button>
            ) : null}
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
            <TabsList className="w-full">
              <TabsTrigger value="list" className="flex-1">本文配图 ({uniqueUsages.length})</TabsTrigger>
              <TabsTrigger value="gallery" className="flex-1">公共图库直选</TabsTrigger>
            </TabsList>

            <TabsContent value="list" className="space-y-3 pt-2">
              {tasks.filter((t) => t.status !== 'done' && !usageMap.has(t.tempUrl)).map((task) => (
                <div key={task.tempUrl} className="wiki-media-drawer-card">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <strong className="truncate">{task.filename}</strong>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="移除任务" onClick={() => dismissMediaTask(task.tempUrl)}>
                      <Trash2 />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {task.status === 'uploading' ? `正在上传 ${task.progress}%` : task.error || '处理中…'}
                  </p>
                </div>
              ))}

              {!uniqueUsages.length ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-10 text-center text-xs text-muted-foreground">
                  <ImageIcon className="size-6 opacity-60" />
                  <p>正文中还没有图片。</p>
                  <p>可以直接在正文里 <strong>粘贴 / 拖拽多张图片</strong>，或点击上方「批量上传多图」 / 「公共图库直选」。</p>
                </div>
              ) : (
                uniqueUsages.map((usage) => {
                  const task = tasks.find((t) => t.tempUrl === usage.url || t.finalUrl === usage.url);
                  const found = scope?.lookup(usage.url);
                  const attachment = found?.attachment;
                  const note = mediaNoteFor(usage.url, usage);
                  const isGallery = Boolean(attachment?.gallery?.galleryId || note.galleryId);
                  const isPrivate = isPrivateEntryAssetUrl(usage.url) || isPrivateArticleAssetUrl(usage.url) || usage.url.startsWith('/images/novel-prototype/');
                  const missing = isPrivate && !isGallery ? missingMediaRefFields(note, { locale: scope?.locale || 'zh' }) : [];
                  const expanded = activeExpanded === usage.url;
                  const isCover = scope?.purpose === 'entry' && scope.getCoverUrl?.() === usage.url;

                  return (
                    <article key={usage.url} className="wiki-media-drawer-card" data-focused={expanded || undefined}>
                      <div className="flex gap-3">
                        <div className="wiki-media-drawer-thumb">
                          <img src={task?.previewUrl || previewAssetUrl(usage.url)} alt={usage.alt || '配图'} loading="lazy" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <strong className="truncate text-xs">{usage.alt || usage.caption || (usage.kind === 'cover' ? '词条封面' : '未命名配图')}</strong>
                            {usage.kind === 'cover' || isCover ? <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">封面</Badge> : null}
                            {usage.kind === 'image-grid' ? <Badge variant="outline" className="px-1.5 py-0 text-[10px]">画廊</Badge> : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {attachment?.staged?.size ? <span>{formatMediaBytes(attachment.staged.size)}</span> : null}
                            {note.width && note.height ? <span>{note.width}×{note.height}</span> : null}
                            {attachment?.staged?.strippedGps ? <span className="text-emerald-600 dark:text-emerald-400">已清 GPS</span> : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {isUploadingAssetUrl(usage.url) && task ? (
                              <Badge variant="outline" className="gap-1 text-[10px]">
                                <Loader2 className="size-3 animate-spin" />
                                {task.status === 'uploading' ? `上传 ${task.progress}%` : task.status === 'duplicate' ? '图库查重命中' : task.status === 'oversized' ? '超过 20 MiB' : task.status === 'error' ? '上传失败' : '处理中'}
                              </Badge>
                            ) : isGallery ? (
                              <Badge variant="secondary" className="gap-1 text-[10px] text-sky-600 dark:text-sky-400">
                                <CheckCircle2 className="size-3" />图库复用
                              </Badge>
                            ) : isPrivate ? (
                              missing.length ? (
                                <Badge variant="outline" className="gap-1 border-amber-500/50 text-[10px] text-amber-600 dark:text-amber-400">
                                  <AlertTriangle className="size-3" />缺：{formatMissingMediaFields(missing, scope?.locale || 'zh').join('、')}
                                </Badge>
                              ) : (
                                <Badge variant="secondary" className="gap-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle2 className="size-3" />来源已完备{note.syncToGallery ? ' · 同步入库' : ''}
                                </Badge>
                              )
                            ) : (
                              <Badge variant="outline" className="text-[10px]">站内 / 外部引用</Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      {task?.status === 'duplicate' && task.duplicateMatch ? (
                        <div className="wiki-upload-callout" data-tone="info">
                          <div className="space-y-1.5 text-xs">
                            <p className="flex items-center gap-1">
                              <Sparkles className="size-3.5 text-sky-500" />
                              公共图库已有相同原图「{task.duplicateMatch.title || task.duplicateMatch.id}」
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              <Button type="button" size="xs" onClick={() => adoptDuplicateTask(task.tempUrl)}>一键复用（免填版权）</Button>
                              <Button type="button" size="xs" variant="outline" onClick={() => forceUploadDuplicateTask(task.tempUrl)}>仍作为新图上传</Button>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {task?.status === 'oversized' ? (
                        <div className="wiki-upload-callout" data-tone="warn">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>超过 20 MiB 限制</span>
                            <Button type="button" size="xs" onClick={() => void compressAndUploadOversizedTask(task.tempUrl)}>一键瘦身上传</Button>
                          </div>
                        </div>
                      ) : null}

                      {task?.status === 'error' ? (
                        <div className="wiki-upload-callout" data-tone="error">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-destructive">{task.error}</span>
                            <Button type="button" size="xs" variant="outline" onClick={() => retryMediaTask(task.tempUrl)}>
                              <RefreshCw className="size-3" data-icon="inline-start" />重试
                            </Button>
                          </div>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {typeof usage.position === 'number' ? (
                          <Button type="button" size="xs" variant="ghost" onClick={() => { onNavigate(usage.position!); onClose?.(); }}>
                            <MapPin className="size-3" data-icon="inline-start" />定位正文
                          </Button>
                        ) : null}
                        {!isUploadingAssetUrl(usage.url) ? (
                          <Button type="button" size="xs" variant="ghost" disabled={editingUrl === usage.url} onClick={() => void handleQuickEdit(usage.url)}>
                            {editingUrl === usage.url ? <Loader2 className="size-3 animate-spin" data-icon="inline-start" /> : <Scissors className="size-3" data-icon="inline-start" />}
                            裁剪打码
                          </Button>
                        ) : null}
                        {scope?.purpose === 'entry' && scope.setAsCover && !isUploadingAssetUrl(usage.url) ? (
                          <Button type="button" size="xs" variant={isCover ? 'secondary' : 'ghost'} onClick={() => { scope.setAsCover?.(usage.url); toast.success('已设为词条封面图'); }}>
                            <Star className={`size-3 ${isCover ? 'fill-current' : ''}`} data-icon="inline-start" />
                            {isCover ? '当前封面' : '设为封面'}
                          </Button>
                        ) : null}
                        {isPrivate || isGallery ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="ml-auto"
                            onClick={() => setExpandedUrl(expanded ? '' : usage.url)}
                          >
                            {expanded ? <ChevronUp className="size-3" data-icon="inline-start" /> : <ChevronDown className="size-3" data-icon="inline-start" />}
                            {expanded ? '收起版权' : missing.length ? '补全来源' : '版权设置'}
                          </Button>
                        ) : null}
                      </div>

                      {expanded && scope && (isPrivate || isGallery) ? (
                        <div className="border-t pt-3">
                          <MediaRightsFields
                            value={note}
                            onChange={(next) => {
                              scope.updateMediaNote(usage.url, next);
                              if (editor && next.alt !== usage.alt && typeof usage.position === 'number') {
                                const node = editor.state.doc.nodeAt(usage.position);
                                if (node?.type.name === 'image') {
                                  editor.chain().command(({ tr }) => {
                                    tr.setNodeMarkup(usage.position!, undefined, { ...node.attrs, alt: next.alt });
                                    return true;
                                  }).run();
                                }
                              }
                            }}
                            scopeKey={scope.key}
                            locale={scope.locale}
                            authorName={scope.authorName}
                            documentTitle={scope.documentTitle}
                            readonlyGallery={isGallery}
                            showAltField
                            showSyncToGallery
                          />
                        </div>
                      ) : null}
                    </article>
                  );
                })
              )}

              {orphanAttachments.length > 0 ? (
                <section className="space-y-2 border-t pt-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-medium text-muted-foreground">未在正文引用的暂存图片 ({orphanAttachments.length})</h4>
                  </div>
                  <p className="text-[11px] text-muted-foreground">这些图片曾上传到本稿但当前未出现在正文或封面中，可一键重新插入或从草稿清单中清理。</p>
                  {orphanAttachments.map((asset) => (
                    <div key={asset.url} className="wiki-media-drawer-card flex items-center gap-2.5">
                      <div className="wiki-media-drawer-thumb size-11 shrink-0">
                        <img src={previewAssetUrl(asset.url)} alt={asset.alt || '孤儿暂存图'} loading="lazy" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">{asset.alt || '已暂存图片'}</p>
                        {asset.staged?.size ? <p className="text-[11px] text-muted-foreground">{formatMediaBytes(asset.staged.size)}</p> : null}
                      </div>
                      <Button type="button" size="xs" variant="outline" onClick={() => reinsertImage(asset)}>
                        <Plus className="size-3" data-icon="inline-start" />插回正文
                      </Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label="从草稿清单清理" onClick={() => { scope?.forget(asset.url); toast.info('已从本稿暂存清单中移除'); }}>
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                </section>
              ) : null}
            </TabsContent>

            <TabsContent value="gallery" className="pt-2">
              <PublicGalleryPicker
                onSelect={(picked) => {
                  if (!editor || !scope) return;
                  scope.remember({
                    url: picked.url,
                    alt: picked.alt,
                    source: picked.gallery.sourceUrl || picked.gallery.sourceTitle || '',
                    gallery: picked.gallery,
                  });
                  editor
                    .chain()
                    .focus()
                    .insertContentAt(editor.state.selection.to, {
                      type: 'image',
                      attrs: {
                        src: picked.url,
                        alt: picked.alt,
                        caption: '',
                        title: null,
                        size: 'default',
                        credit: picked.gallery.author || '',
                        creditUrl: picked.gallery.sourceUrl || '',
                      },
                    })
                    .run();
                  toast.success('已从公共图库一键插入正文（已自动继承版权信息）');
                  setTab('list');
                }}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>
  );
}

export function MediaDrawer({
  open,
  onOpenChange,
  editor,
  metadata,
  focusUrl,
  onNavigate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: Editor | null;
  metadata: Record<string, any>;
  focusUrl?: string;
  onNavigate: (position: number) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="wiki-media-drawer">
        <SheetHeader className="border-b pb-3">
          <SheetTitle>本文配图总览</SheetTitle>
        </SheetHeader>
        <MediaPanelContent
          active={open}
          editor={editor}
          metadata={metadata}
          focusUrl={focusUrl}
          onNavigate={onNavigate}
          onClose={() => onOpenChange(false)}
        />
      </SheetContent>
    </Sheet>
  );
}
