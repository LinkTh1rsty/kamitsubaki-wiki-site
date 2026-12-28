import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import { computePosition, flip, offset, shift, type VirtualElement } from '@floating-ui/dom';
import { Check, ExternalLink, Trash2, Unlink, X } from 'lucide-react';
import katex from 'katex';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CatalogContext, EntityPicker } from '@/components/entity-picker';
import { PublicGalleryPicker } from '@/components/public-gallery-picker';
import { MediaRightsFields } from '@/components/media-rights-fields';
import { ImageUploadContext } from '@/lib/image-upload-context';
import { inlineLabels, renderNestedMarkdown, serializeInline } from './extensions';
import { normalizeImageSize } from '@/lib/image-format';
import { safeUrl } from '../../../../src/lib/visualEditor.mjs';
import { renderInlineShortcode } from '../../../../src/lib/wikiInlineShortcodes.mjs';
import { removeInlineEffect } from '@/lib/wiki-effects';
import { isPrivateArticleAssetUrl, isPrivateEntryAssetUrl, type GalleryReuseInfo, type ReviewAttachment } from '@/lib/review-attachments';
import type { ArticleImage } from '@/lib/article-document';
import type { NodeEditTarget } from './node-dialog';

const ImageUploader = lazy(() =>
  import('@/components/image-uploader').then((module) => ({ default: module.ImageUploader })),
);

function getAnchorElement(target: NodeEditTarget): HTMLElement | VirtualElement | null {
  if (target.editor.isDestroyed) return null;
  if (target.position !== undefined) {
    const dom = target.editor.view.nodeDOM(target.position);
    if (dom instanceof HTMLElement) return dom;
  }
  try {
    const start = target.editor.view.coordsAtPos(target.range.from);
    const end = target.editor.view.coordsAtPos(target.range.to);
    return {
      getBoundingClientRect: () =>
        new DOMRect(
          Math.min(start.left, end.left),
          Math.min(start.top, end.top),
          Math.max(4, Math.abs(end.right - start.left)),
          Math.max(20, Math.abs(end.bottom - start.top)),
        ),
    };
  } catch {
    return null;
  }
}

/**
 * Lightweight, non-blocking Floating UI popover anchored directly to the active
 * inline node, link, or image insertion point. Never hijacks the right inspector
 * and never locks global navigation or saving.
 */
export function InlineNodePopover({
  target,
  locale,
  onClose,
}: {
  target: NodeEditTarget | null;
  locale: string;
  onClose: () => void;
}) {
  const catalog = useContext(CatalogContext);
  const imageScope = useContext(ImageUploadContext);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);
  const [attrs, setAttrs] = useState<any>(() => (target ? structuredClone(target.attrs) : null));
  const [imageTab, setImageTab] = useState<'upload' | 'gallery' | 'link'>('upload');
  const [error, setError] = useState('');

  useEffect(() => {
    setAttrs(target ? structuredClone(target.attrs) : null);
    setError('');
    setImageTab('upload');
  }, [target]);

  useEffect(() => {
    if (!target || !popoverRef.current) {
      setCoords(null);
      return;
    }
    const updatePos = () => {
      if (!popoverRef.current) return;
      const anchor = getAnchorElement(target);
      if (!anchor) return;
      void computePosition(anchor, popoverRef.current, {
        placement: 'bottom-start',
        strategy: 'fixed',
        middleware: [offset(8), flip({ padding: 14 }), shift({ padding: 14 })],
      }).then(({ x, y }) => {
        setCoords({ x: Math.round(x), y: Math.round(y) });
      });
    };
    updatePos();
    const raf = requestAnimationFrame(updatePos);
    const scrollParent = target.editor.view.dom.closest('.wiki-writing-scroll');
    scrollParent?.addEventListener('scroll', updatePos, { passive: true });
    window.addEventListener('resize', updatePos, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scrollParent?.removeEventListener('scroll', updatePos);
      window.removeEventListener('resize', updatePos);
    };
  }, [target, imageTab, attrs]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    const onMouseDown = (event: MouseEvent) => {
      const node = event.target as HTMLElement | null;
      if (!node) return;
      if (popoverRef.current?.contains(node)) return;
      // Do not dismiss when clicking inside radix portals (selects/dropdowns) or native dialogs.
      if (node.closest('[data-radix-popper-content-wrapper], dialog, [role="listbox"]')) return;
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown, true);
    };
  }, [target, onClose]);

  if (!target || !attrs) return null;

  const resolveTitle = (id: string) =>
    (
      catalog.entries.find((entry) => entry.id === id && entry.locale === locale) ||
      catalog.entries.find((entry) => entry.id === id)
    )?.title;

  const apply = (nextAttrs = attrs) => {
    const editor = target.editor;
    if (editor.isDestroyed) return;
    setError('');

    if (target.type === 'link') {
      const href = String(nextAttrs.href || '').trim();
      const text = String(nextAttrs.text || '').trim();
      if (!href) {
        editor.chain().focus().setTextSelection(target.range).unsetLink().run();
        onClose();
        return;
      }
      if (!safeUrl(href)) {
        setError('请输入以 https://、http:// 或 / 开头的有效链接。');
        return;
      }
      if (target.range.from === target.range.to) {
        editor
          .chain()
          .focus()
          .insertContentAt(target.range, {
            type: 'text',
            text: text || href,
            marks: [{ type: 'link', attrs: { href } }],
          })
          .run();
      } else {
        editor
          .chain()
          .focus()
          .setTextSelection(target.range)
          .extendMarkRange('link')
          .setLink({ href })
          .run();
      }
      onClose();
      return;
    }

    if (target.type === 'wikiInline') {
      const cleaned = {
        ...nextAttrs,
        args: Array.isArray(nextAttrs.args) ? nextAttrs.args.map((v: any) => String(v ?? '')) : [],
        source: '',
      };
      if (!cleaned.args[0]?.trim()) {
        setError('请填写主体文字或词条 ID。');
        return;
      }
      const nodeContent = { type: 'wikiInline', attrs: cleaned };
      if (target.position !== undefined) {
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            tr.setNodeMarkup(target.position!, undefined, cleaned);
            return true;
          })
          .run();
      } else {
        editor.chain().focus().insertContentAt(target.range, nodeContent).run();
      }
      onClose();
      return;
    }

    if (target.type === 'image') {
      const src = String(nextAttrs.src || '').trim();
      if (!src || !safeUrl(src)) {
        setError('请先上传图片、从公共图库选择或填写有效链接。');
        return;
      }
      const cleanImage = {
        src,
        alt: String(nextAttrs.alt || '').trim(),
        caption: String(nextAttrs.caption || '').trim(),
        title: nextAttrs.title || null,
        size: normalizeImageSize(nextAttrs.size),
        credit: String(nextAttrs.credit || '').trim(),
        creditUrl: String(nextAttrs.creditUrl || '').trim(),
      };
      if (target.position !== undefined) {
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            const existing = tr.doc.nodeAt(target.position!);
            if (existing?.type.name === 'image') {
              tr.setNodeMarkup(target.position!, undefined, { ...existing.attrs, ...cleanImage });
            }
            return true;
          })
          .run();
      } else {
        editor.chain().focus().insertContentAt(target.range, { type: 'image', attrs: cleanImage }).run();
      }
      onClose();
    }
  };

  const removeCurrent = () => {
    if (target.position === undefined || target.editor.isDestroyed) {
      onClose();
      return;
    }
    if (target.type === 'wikiInline') {
      if (removeInlineEffect(target.editor, target.position, attrs, resolveTitle)) {
        onClose();
        return;
      }
    }
    target.editor
      .chain()
      .focus()
      .deleteRange({ from: target.position, to: target.position + (target.editor.state.doc.nodeAt(target.position)?.nodeSize || 1) })
      .run();
    onClose();
  };

  const title =
    target.type === 'link'
      ? '编辑链接'
      : target.type === 'image'
        ? target.position !== undefined
          ? '图片与来源'
          : '插入图片'
        : inlineLabels[attrs.kind] || '行内格式';

  const currentMediaNote: ArticleImage | null =
    target.type === 'image' && attrs.src
      ? {
          alt: attrs.alt || '',
          caption: attrs.caption || '',
          author: '',
          sourceTitle: '',
          sourceUrl: '',
          rightsBasis: '',
          rightsEvidence: '',
          syncToGallery: false,
          ...(imageScope?.lookup(attrs.src)?.image || {}),
        }
      : null;

  const isPrivateImage =
    target.type === 'image' &&
    Boolean(attrs.src) &&
    (isPrivateEntryAssetUrl(attrs.src) || isPrivateArticleAssetUrl(attrs.src));

  const isGalleryImage = Boolean(
    target.type === 'image' && attrs.src && imageScope?.lookup(attrs.src)?.attachment?.gallery?.galleryId,
  );

  return (
    <div
      ref={popoverRef}
      className="wiki-inline-popover"
      data-kind={target.type}
      role="dialog"
      aria-label={title}
      style={{
        position: 'fixed',
        left: coords ? coords.x : -9999,
        top: coords ? coords.y : -9999,
        visibility: coords ? 'visible' : 'hidden',
      }}
    >
      <div className="wiki-inline-popover-head">
        <strong>{title}</strong>
        <Button type="button" size="icon-xs" variant="ghost" aria-label="关闭" onClick={onClose}>
          <X className="size-3.5" />
        </Button>
      </div>

      <div className="wiki-inline-popover-body">
        {target.type === 'link' ? (
          <div className="space-y-2.5">
            <label className="wiki-pop-field">
              <span>链接地址</span>
              <input
                type="url"
                autoFocus
                placeholder="https://... 或 /zh/..."
                value={attrs.href || ''}
                onChange={(event) => setAttrs({ ...attrs, href: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    apply();
                  }
                }}
              />
            </label>
            {target.range.from === target.range.to ? (
              <label className="wiki-pop-field">
                <span>显示文字</span>
                <input
                  type="text"
                  placeholder="留空则显示链接地址"
                  value={attrs.text || ''}
                  onChange={(event) => setAttrs({ ...attrs, text: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      apply();
                    }
                  }}
                />
              </label>
            ) : null}
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex gap-1">
                {attrs.href && safeUrl(attrs.href) ? (
                  <Button type="button" size="xs" variant="ghost" asChild>
                    <a href={attrs.href} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="size-3" data-icon="inline-start" />打开
                    </a>
                  </Button>
                ) : null}
                {target.editor.isActive('link') ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      target.editor.chain().focus().setTextSelection(target.range).unsetLink().run();
                      onClose();
                    }}
                  >
                    <Unlink className="size-3" data-icon="inline-start" />取消链接
                  </Button>
                ) : null}
              </div>
              <Button type="button" size="xs" onClick={() => apply()}>
                <Check className="size-3" data-icon="inline-start" />确定
              </Button>
            </div>
          </div>
        ) : null}

        {target.type === 'wikiInline' ? (
          <div className="space-y-2.5">
            {attrs.kind === 'wiki-link' ? (
              <>
                <EntityPicker
                  label="关联词条"
                  value={attrs.args?.[0] || ''}
                  onChange={(id) => setAttrs({ ...attrs, args: [id, attrs.args?.[1] || ''], syntax: 'wiki-link', source: '' })}
                />
                <label className="wiki-pop-field">
                  <span>自定义显示文字（可选）</span>
                  <input
                    type="text"
                    placeholder="留空默认显示词条名称"
                    value={attrs.args?.[1] || ''}
                    onChange={(event) =>
                      setAttrs({ ...attrs, args: [attrs.args?.[0] || '', event.target.value], source: '' })
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        apply();
                      }
                    }}
                  />
                </label>
              </>
            ) : (
              <>
                {(attrs.kind === 'ruby'
                  ? ['文字', '振假名', '罗马字（可选）']
                  : attrs.kind === 'abbr'
                    ? ['缩写', '完整名称']
                    : attrs.kind === 'time'
                      ? ['显示文字', 'ISO 日期或时间']
                      : attrs.kind === 'zh-variant'
                        ? ['简体中文', '台湾繁体', '香港繁体']
                        : attrs.kind === 'math'
                          ? ['LaTeX 公式']
                          : ['文字']
                ).map((fieldLabel, idx) => (
                  <label key={fieldLabel} className="wiki-pop-field">
                    <span>{fieldLabel}</span>
                    <input
                      type="text"
                      autoFocus={idx === 0}
                      value={attrs.args?.[idx] || ''}
                      onChange={(event) => {
                        const nextArgs = [...(attrs.args || [])];
                        nextArgs[idx] = event.target.value;
                        setAttrs({ ...attrs, args: nextArgs, source: '' });
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          apply();
                        }
                      }}
                    />
                  </label>
                ))}
                {attrs.args?.[0] && (attrs.kind === 'math' || renderInlineShortcode(attrs.kind, attrs.args)) ? (
                  <div
                    className="wiki-pop-preview"
                    aria-label="效果预览"
                    dangerouslySetInnerHTML={{
                      __html:
                        attrs.kind === 'math'
                          ? katex.renderToString(attrs.args[0], { throwOnError: false, trust: false })
                          : renderNestedMarkdown(serializeInline({ ...attrs, source: '' })),
                    }}
                  />
                ) : null}
              </>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              {target.position !== undefined ? (
                <Button type="button" size="xs" variant="ghost" onClick={removeCurrent}>
                  <Trash2 className="size-3" data-icon="inline-start" />
                  还原纯文字
                </Button>
              ) : (
                <span />
              )}
              <Button type="button" size="xs" onClick={() => apply()}>
                <Check className="size-3" data-icon="inline-start" />应用
              </Button>
            </div>
          </div>
        ) : null}

        {target.type === 'image' ? (
          <div className="space-y-3">
            <Tabs value={imageTab} onValueChange={(v) => setImageTab(v as any)}>
              <TabsList className="w-full">
                <TabsTrigger value="upload" className="flex-1 text-xs">上传 / 微调</TabsTrigger>
                <TabsTrigger value="gallery" className="flex-1 text-xs">公共图库</TabsTrigger>
                <TabsTrigger value="link" className="flex-1 text-xs">图片链接</TabsTrigger>
              </TabsList>

              <TabsContent value="upload" className="pt-2">
                <Suspense fallback={<p className="text-xs text-muted-foreground">正在加载上传组件…</p>}>
                  <ImageUploader
                    source={currentMediaNote?.sourceUrl || currentMediaNote?.sourceTitle || ''}
                    image={
                      currentMediaNote || {
                        alt: attrs.alt || '',
                        caption: attrs.caption || '',
                        author: '',
                        sourceTitle: '',
                        sourceUrl: '',
                        rightsBasis: '',
                        rightsEvidence: '',
                        syncToGallery: false,
                      }
                    }
                    dark={document.documentElement.classList.contains('dark')}
                    currentUrl={attrs.src || ''}
                    onBusy={() => {}}
                    onUploaded={(uploaded: ReviewAttachment) => {
                      const next = {
                        ...attrs,
                        src: uploaded.url,
                        alt: uploaded.alt || attrs.alt || '',
                        caption: attrs.caption || '',
                        credit: uploaded.gallery?.author || uploaded.staged?.image?.author || attrs.credit || '',
                        creditUrl: uploaded.gallery?.sourceUrl || uploaded.staged?.image?.sourceUrl || attrs.creditUrl || '',
                      };
                      setAttrs(next);
                      apply(next);
                    }}
                  />
                </Suspense>
              </TabsContent>

              <TabsContent value="gallery" className="pt-2">
                <PublicGalleryPicker
                  onSelect={(picked: { url: string; alt: string; gallery: GalleryReuseInfo }) => {
                    imageScope?.remember({
                      url: picked.url,
                      alt: picked.alt,
                      source: picked.gallery.sourceUrl || picked.gallery.sourceTitle || '',
                      gallery: picked.gallery,
                    });
                    const next = {
                      ...attrs,
                      src: picked.url,
                      alt: picked.alt || attrs.alt || '',
                      credit: picked.gallery.author || attrs.credit || '',
                      creditUrl: picked.gallery.sourceUrl || attrs.creditUrl || '',
                    };
                    setAttrs(next);
                    apply(next);
                  }}
                />
              </TabsContent>

              <TabsContent value="link" className="space-y-2.5 pt-2">
                <label className="wiki-pop-field">
                  <span>图片地址</span>
                  <input
                    type="text"
                    placeholder="https://images.kamitsubaki.wiki/... 或 /images/..."
                    value={attrs.src || ''}
                    onChange={(event) => setAttrs({ ...attrs, src: event.target.value })}
                  />
                </label>
                <label className="wiki-pop-field">
                  <span>替代说明（Alt）</span>
                  <input
                    type="text"
                    placeholder="简述图片内容"
                    value={attrs.alt || ''}
                    onChange={(event) => setAttrs({ ...attrs, alt: event.target.value })}
                  />
                </label>
                <div className="flex justify-end">
                  <Button type="button" size="xs" onClick={() => apply()}>
                    <Check className="size-3" data-icon="inline-start" />应用链接
                  </Button>
                </div>
              </TabsContent>
            </Tabs>

            {currentMediaNote && (isPrivateImage || isGalleryImage) && imageScope ? (
              <div className="border-t pt-2.5">
                <MediaRightsFields
                  value={currentMediaNote}
                  onChange={(nextNote) => {
                    imageScope.updateMediaNote(attrs.src, nextNote);
                    if (nextNote.alt !== attrs.alt) {
                      setAttrs({ ...attrs, alt: nextNote.alt });
                    }
                  }}
                  scopeKey={imageScope.key}
                  locale={imageScope.locale}
                  authorName={imageScope.authorName}
                  documentTitle={imageScope.documentTitle}
                  readonlyGallery={isGalleryImage}
                  showAltField
                  showSyncToGallery
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? <p className="mt-2 text-xs text-destructive" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
