import {SpeechBlockPreview} from '@/components/speech-tools';
import {editorFetch as fetch,previewAssetUrl,previewHTML,restoreBrowserImages} from '@/lib/editor-host';
import { Extension, Node, Mark, mergeAttributes, nodeInputRule, type Editor } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import TiptapImage from '@tiptap/extension-image';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import { Placeholder, CharacterCount } from '@tiptap/extensions';
import { useContext, useEffect, useRef, useState } from 'react';
import {closeHistory} from '@tiptap/pm/history';
import { WikiMarkdown } from './wiki-markdown';
import { BlockDragHandle } from './drag-scrolling';
import { InlineBlockView } from './inline-block-views';
import {imageDimension, imageFigureAttributes, imageMarkdown, normalizeImageSize, publicImageAttributes, type ImageLayoutSize} from '@/lib/image-format';
import { CatalogContext } from '@/components/entity-picker';
import { ImageUploadContext } from '@/lib/image-upload-context';
import {
  adoptDuplicateTask,
  compressAndUploadOversizedTask,
  enqueueMediaUpload,
  forceUploadDuplicateTask,
  openImageQuickEdit,
  retryMediaTask,
  useMediaTasks,
} from '@/lib/media-workbench-client';
import {
  isImageLikeFile,
  mergeImageWithNextIntoGrid,
  replaceEditorImageUrl,
  type ImageGridItem,
} from '@/lib/editor-image-ops';
import { isPrivateArticleAssetUrl, isPrivateEntryAssetUrl, isUploadingAssetUrl } from '@/lib/review-attachments';
import { isMediaRefComplete } from '../../../../src/lib/mediaRightsPresets.mjs';
import { formatMediaBytes } from '../../../../src/lib/mediaPreprocess.mjs';
import {
  Pencil, Play, ImageIcon, Music2, ChevronRight, FileText, Sigma, Tv,
  Loader2, RefreshCw, Scissors, LayoutGrid, Plus, Trash2, ArrowLeft, ArrowRight,
  Sparkles, AlertTriangle, CheckCircle2, Star, Upload, Ungroup,
} from 'lucide-react';
import katex from 'katex';
import MarkdownIt from 'markdown-it';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { blockMarkdown, escapeHtml, safeUrl } from '../../../../src/lib/visualEditor.mjs';
import { splitShortcodeArguments } from '../../../../src/lib/shortcodeArguments.mjs';
import { renderInlineShortcode } from '../../../../src/lib/wikiInlineShortcodes.mjs';
import { resolveMediaEmbed } from '../../../../src/lib/mediaEmbed.mjs';
import type { WikiBlockData } from '@/lib/wiki-document';

export type EditNode = (editor: Editor, position: number) => void;
const e = (value: any) => escapeHtml(String(value ?? ''));
const pipeSafe = (source: string) => source.replace(/\\*\|/g, value => value.length % 2 === 0 ? value : '\\' + value);
const prose = new MarkdownIt({ html: false, breaks: true });
prose.inline.ruler.before('text', 'wiki-inline', (state, silent) => {
  const remaining = state.src.slice(state.pos);
  const match = remaining.match(/^\{\{([a-z-]+)(::(?:\\.|[^{}])*)\}\}/);
  const math = remaining.match(/^\$([^$\n]+)\$/);
  const attrs = match ? parseInlineSource(match[0]) : null;
  if (!attrs && !math) return false;
  if (!silent) {
    const token = state.push('html_inline', '', 0);
    const rendered = attrs && renderInlineShortcode(attrs.kind, attrs.args);
    token.content = math ? katex.renderToString(math[1], { throwOnError: false, trust: false })
      : typeof rendered === 'string' ? rendered : e(rendered?.value || match![0]);
  }
  state.pos += (match?.[0] || math![0]).length;
  return true;
});
export const renderNestedMarkdown = (source: string) => prose.render(source);
export const inlineLabels: Record<string, string> = { 'wiki-link': '词条链接', ruby: '振假名注音', spoiler: '剧透遮罩', mark: '高亮', abbr: '缩写说明', kbd: '按键', time: '日期', small: '小字', sub: '下标', sup: '上标', 'zh-variant': '中文变体', ja: '日语文本', math: '行内公式' };
export const blockLabels: Record<string, string> = { speech:'发言', 'speech-roles':'角色配置', media: '媒体', 'media-switcher': '媒体切换', details: '折叠说明', lyrics: '歌词时间轴', math: '数学公式', preserved: '保留内容' };
export function parseInlineSource(source: string) {
  const match = source.match(/^\{\{([a-z-]+)(::(?:\\.|[^{}])*)\}\}$/);
  return match ? { kind: match[1], args: splitShortcodeArguments(match[2]) as string[], syntax: 'shortcode', source } : null;
}
export function serializeInline(attrs: any) {
  if (attrs.source) return attrs.source;
  if (attrs.syntax === 'wiki-link' || attrs.kind === 'wiki-link') return `[[${attrs.args[0]}${attrs.args[1] ? '|' + attrs.args[1] : ''}]]`;
  if (attrs.syntax === 'math') return `$${attrs.args[0]}$`;
  if (attrs.syntax === 'html' && attrs.kind === 'ruby') return `<ruby>${e(attrs.args[0])}${attrs.args[1] ? `<rt class="furi">${e(attrs.args[1])}</rt>` : ''}${attrs.args[2] ? `<rt class="roma">${e(attrs.args[2])}</rt>` : ''}</ruby>`;
  return `{{${attrs.kind}::${(attrs.args as string[]).map(value => String(value).replaceAll('\\', '\\\\').replaceAll('::', '\\:\\:')).join('::')}}}`;
}
export function renderInlineAttributes(attrs: any) {
  if (attrs.kind === 'wiki-link') return e(serializeInline(attrs));
  if (attrs.kind === 'ruby') return `<ruby>${e(attrs.args[0])}${attrs.args[1] ? `<rt class="furi">${e(attrs.args[1])}</rt>` : ''}${attrs.args[2] ? `<rt class="roma">${e(attrs.args[2])}</rt>` : ''}</ruby>`;
  return renderInlineShortcode(attrs.kind, attrs.args);
}
function InlineView(props: NodeViewProps) {
  const attrs = props.node.attrs;
  const { entries, locale } = useContext(CatalogContext);
  const entry = attrs.kind === 'wiki-link' ? entries.find(entry => entry.id === attrs.args[0] && entry.locale === locale) || entries.find(entry => entry.id === attrs.args[0]) : null;
  const rendered = renderInlineAttributes(attrs);
  const content = attrs.kind === 'wiki-link' ? `<span class="wiki-link">${e(attrs.args[1] || entry?.title || attrs.args[0])}</span>` : attrs.kind === 'math' ? katex.renderToString(attrs.args[0] || '', { throwOnError: false, trust: false }) : typeof rendered === 'string' ? rendered : e(rendered?.value || attrs.args[0] || serializeInline(attrs));
  const triggerEdit = () => { const pos = props.getPos(); if (typeof pos !== 'number') return; props.editor.commands.setNodeSelection(pos); props.extension.options.onEdit?.(props.editor, pos); };
  return <NodeViewWrapper as="span" className={`wiki-inline wiki-inline-${attrs.kind}`} contentEditable={false}>
    <span role="button" tabIndex={0} title={`${inlineLabels[attrs.kind] || '特殊语法'} · 点击编辑`} onClick={triggerEdit}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); triggerEdit(); } }} dangerouslySetInnerHTML={{ __html: content }} />
  </NodeViewWrapper>;
}
function MediaPanel({ provider, url, caption }: { provider: string; url: string; caption?: string }) {
  const [playing, setPlaying] = useState(false);
  const media = resolveMediaEmbed(provider, url);
  if (playing && media) return <iframe src={media.src} title={caption || media.label} className="wiki-media-frame" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />;
  return <div className="wiki-media-placeholder">
    <Play aria-hidden="true" /><strong>{caption || media?.label || '添加媒体链接'}</strong>
    <p>{media ? '点击播放官方平台内容' : '点击编辑，填写平台和链接'}</p>
    {media ? <Button size="sm" variant="secondary" onClick={() => setPlaying(true)}><Play data-icon="inline-start" />播放</Button> : null}
  </div>;
}
function PreservedPreview({ source }: { source: string }) {
  const [html, setHtml] = useState(''); const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/__novel/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source }), signal: controller.signal }).then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.error); restoreBrowserImages(source).then(()=>setHtml(previewHTML(result.html))); }).catch(error => { if (error.name !== 'AbortError') setError('预览暂时无法读取，原有内容仍完整保留。'); });
    return () => controller.abort();
  }, [source]);
  return html ? <div className="wiki-preserved-preview" onErrorCapture={event=>{const image=event.target;if(image instanceof HTMLImageElement&&image.closest('.wiki-speech-avatar'))image.hidden=true;}} dangerouslySetInnerHTML={{ __html: html }} /> : <p>{error || '正在读取原有内容…'}</p>;
}
function BlockView(props: NodeViewProps) {
  const data = props.node.attrs.data as WikiBlockData;
  const edit = () => { const pos = props.getPos(); if (typeof pos !== 'number') return; props.editor.commands.setNodeSelection(pos); props.extension.options.onEdit?.(props.editor, pos); };
  if(data.type==='speech-roles')return <NodeViewWrapper className="speech-registry-node" contentEditable={false} aria-hidden="true"/>;
  if(data.type==='speech')return <NodeViewWrapper className="speech-editor-block" contentEditable={false} data-wiki-block="speech"><SpeechBlockPreview editor={props.editor} roleId={data.roleId}><PreservedPreview source={data.text||''}/></SpeechBlockPreview><Button className="speech-edit-button" size="icon-sm" variant="ghost" aria-label="编辑发言" onClick={edit}><Pencil/></Button><div data-node-editor-slot/></NodeViewWrapper>;
  const Icon = data.type === 'lyrics' ? Music2 : data.type === 'math' ? Sigma : data.type === 'details' ? ChevronRight : data.type === 'preserved' ? FileText : Tv;
  return <NodeViewWrapper className="wiki-domain-block" contentEditable={false} data-wiki-block={data.type}>
    <div className="wiki-block-header"><span><Icon aria-hidden="true" />{blockLabels[data.type] || data.type}{data.title ? ` · ${data.title}` : ''}</span>{data.type !== 'preserved' ? <Button size="sm" variant="ghost" aria-label={`编辑${blockLabels[data.type] || '片段'}`} onClick={edit}><Pencil data-icon="inline-start" />编辑</Button> : <span>原有内容</span>}</div>
    <div data-node-editor-slot />
    <div className="wiki-block-preview">{data.type === 'media-switcher' ? <Tabs defaultValue="0">
      <TabsList variant="line">{(data.items || []).map((item: any, index: number) => <TabsTrigger value={String(index)} key={index}>{({ youtube: 'YouTube', bilibili: 'Bilibili', spotify: 'Spotify', 'apple-music': 'Apple Music', netease: '网易云音乐', 'qq-music': 'QQ 音乐' } as any)[item.provider] || item.provider}</TabsTrigger>)}</TabsList>
      {(data.items || []).map((item: any, index: number) => <TabsContent value={String(index)} key={index}><MediaPanel key={item.url} provider={item.provider} url={item.url} caption={item.caption || data.title} /></TabsContent>)}
    </Tabs> : data.type === 'media' ? <MediaPanel key={data.url} provider={data.provider} url={data.url} caption={data.caption} />
      : data.type === 'details' ? <details open><summary>{data.title || '补充说明'}</summary><div className="wiki-nested-prose"><PreservedPreview source={data.text || ''} /></div></details>
        : data.type === 'lyrics' ? <div className="wiki-lyrics">{(data.rows || []).map((row: any, index: number) => <div className="wiki-lyric-row" key={index}>
          <span className="wiki-timestamp">{row.units?.[0]?.time || row.time || '—'}</span><div>
            <p>{(row.units?.length ? row.units : [row]).map((unit: any, unitIndex: number) => <ruby key={unitIndex}>{unit.original}{unit.kana ? <rt>{unit.kana}</rt> : null}{unit.romaji ? <rt className="roma">{unit.romaji}</rt> : null}</ruby>)}</p>
            {row.translation ? <p className="wiki-lyric-translation">{row.translation}</p> : null}
          </div></div>)}</div>
          : data.type === 'math' ? <div className="wiki-math" dangerouslySetInnerHTML={{ __html: katex.renderToString(data.text || '', { displayMode: data.display !== false, throwOnError: false, trust: false }) }} />
            : <PreservedPreview source={props.node.attrs.source || data.text} />}</div>
  </NodeViewWrapper>;
}

const IMAGE_SIZE_OPTIONS: { id: ImageLayoutSize; label: string }[] = [
  { id: 'compact', label: '小图' },
  { id: 'default', label: '默认' },
  { id: 'wide', label: '宽幅' },
  { id: 'float-right', label: '右浮' },
];

function ImageView(props: NodeViewProps) {
  const attrs = props.node.attrs;
  const scope = useContext(ImageUploadContext);
  const tasks = useMediaTasks(scope?.key);
  const task = tasks.find(item => item.tempUrl === attrs.src || item.finalUrl === attrs.src);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [editingCaption, setEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState(String(attrs.caption || ''));
  const [editingCredit, setEditingCredit] = useState(false);
  const [creditDraft, setCreditDraft] = useState(String(attrs.credit || ''));
  const [quickEditing, setQuickEditing] = useState(false);
  const [resizingWidth, setResizingWidth] = useState<number | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setCaptionDraft(String(attrs.caption || '')); }, [attrs.caption]);
  useEffect(() => { setCreditDraft(String(attrs.credit || '')); }, [attrs.credit]);

  const startResize = (direction: -1 | 1) => (event: React.PointerEvent<HTMLDivElement>) => {
    if (!image || !container) return;
    event.preventDefault();
    event.stopPropagation();
    const targetEl = event.currentTarget;
    targetEl.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = image.getBoundingClientRect().width;
    const maxWidth = Math.max(200, container.getBoundingClientRect().width);
    const minWidth = 120;
    const naturalRatio =
      image.naturalWidth > 0 && image.naturalHeight > 0
        ? image.naturalHeight / image.naturalWidth
        : image.getBoundingClientRect().height / Math.max(1, startWidth);
    props.editor.view.dispatch(closeHistory(props.editor.state.tr));
    let latestWidth = Math.round(startWidth);
    const onMove = (moveEvent: PointerEvent) => {
      const delta = (moveEvent.clientX - startX) * direction * 2;
      latestWidth = Math.round(Math.max(minWidth, Math.min(maxWidth, startWidth + delta)));
      setResizingWidth(latestWidth);
    };
    const onEnd = () => {
      targetEl.removeEventListener('pointermove', onMove);
      targetEl.removeEventListener('pointerup', onEnd);
      targetEl.removeEventListener('pointercancel', onEnd);
      setResizingWidth(null);
      if (props.editor.isDestroyed) return;
      const pos = props.getPos();
      if (typeof pos !== 'number') return;
      const current = props.editor.state.doc.nodeAt(pos);
      if (current?.type.name !== 'image' || current.attrs.src !== attrs.src) return;
      props.updateAttributes({
        width: latestWidth,
        height: Math.max(1, Math.round(latestWidth * naturalRatio)),
      });
      props.editor.view.dispatch(closeHistory(props.editor.state.tr));
    };
    targetEl.addEventListener('pointermove', onMove);
    targetEl.addEventListener('pointerup', onEnd);
    targetEl.addEventListener('pointercancel', onEnd);
  };

  const size = normalizeImageSize(attrs.size);
  const src = String(attrs.src || '');
  const resolvedSrc = task?.previewUrl || previewAssetUrl(src);
  const lookup = scope?.lookup(src);
  const attachment = lookup?.attachment;
  const mediaInfo = lookup?.image;
  const isPrivate = isPrivateEntryAssetUrl(src) || isPrivateArticleAssetUrl(src) || src.startsWith('/images/novel-prototype/');
  const isGalleryReuse = Boolean(attachment?.gallery?.galleryId || mediaInfo?.galleryId);
  const isComplete = isGalleryReuse || (mediaInfo ? isMediaRefComplete({ ...mediaInfo, alt: attrs.alt || mediaInfo.alt }) : !isPrivate);
  const isCover = scope?.purpose === 'entry' && Boolean(src) && scope.getCoverUrl?.() === src;

  const canMergeNext = (() => {
    try {
      const pos = props.getPos();
      if (typeof pos !== 'number') return false;
      const nextPos = pos + props.node.nodeSize;
      const next = nextPos < props.editor.state.doc.content.size ? props.editor.state.doc.nodeAt(nextPos) : null;
      return Boolean(next && (next.type.name === 'image' || next.type.name === 'imageGrid'));
    } catch {
      return false;
    }
  })();

  const startReplaceFile = (file: File) => {
    if (!scope || !isImageLikeFile(file)) return;
    const pos = props.getPos();
    const newTask = enqueueMediaUpload(file, {
      scopeKey: scope.key,
      purpose: scope.purpose,
      alt: attrs.alt || '',
      caption: attrs.caption || '',
      initialNotes: mediaInfo,
      callbacks: {
        isCurrent: () => scope.isCurrent() && !props.editor.isDestroyed,
        onRemember: next => scope.remember(next),
        onReplaceUrl: (oldUrl, newUrl, { attachment: uploaded }) => {
          replaceEditorImageUrl(props.editor, oldUrl, newUrl, uploaded.alt);
        },
      },
    });
    if (typeof pos === 'number') {
      props.updateAttributes({ src: newTask.tempUrl, width: null, height: null });
    }
  };

  const handleQuickEdit = async () => {
    if (!scope || !src) return;
    setQuickEditing(true);
    try {
      const edited = await openImageQuickEdit(src, { locale: scope.locale });
      if (edited?.file) startReplaceFile(edited.file);
    } catch (error: any) {
      toast.error(error?.message || '无法加载图片进行编辑');
    } finally {
      setQuickEditing(false);
    }
  };

  const commitCaption = () => {
    setEditingCaption(false);
    const trimmed = captionDraft.trim();
    if (trimmed !== String(attrs.caption || '')) {
      props.updateAttributes({ caption: trimmed });
      if (src) scope?.updateMediaNote(src, { caption: trimmed });
    }
  };

  const commitCredit = () => {
    setEditingCredit(false);
    const trimmed = creditDraft.trim();
    if (trimmed !== String(attrs.credit || '')) {
      props.updateAttributes({ credit: trimmed });
    }
  };

  return <NodeViewWrapper ref={setContainer} as="figure" className="wiki-article-image" data-size={size} data-selected={props.selected || undefined} contentEditable={false}>
    <input ref={replaceInputRef} type="file" className="hidden" accept="image/png,image/jpeg,image/webp,image/gif,.heic,.heif,.avif" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) startReplaceFile(file); event.currentTarget.value = ''; }} />

    <div className="wiki-image-toolbar" role="toolbar" aria-label="图片快捷操作">
      <div className="wiki-image-size-group" role="group" aria-label="版式尺寸">
        {IMAGE_SIZE_OPTIONS.map(opt => (
          <button
            key={opt.id}
            type="button"
            className="wiki-image-pill-btn"
            data-active={size === opt.id || undefined}
            onClick={() => props.updateAttributes({ size: opt.id, ...(opt.id !== 'default' ? { width: null, height: null } : {}) })}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {isUploadingAssetUrl(src) && task ? (
        <span className="wiki-image-status-chip" data-tone="uploading">
          <Loader2 className="size-3 animate-spin" />
          {task.status === 'uploading' ? `${task.progress}%` : task.status === 'checking-dup' ? '查重中' : task.status === 'duplicate' ? '可复用图库' : task.status === 'oversized' ? '超 20 MiB' : task.status === 'error' ? '上传失败' : '预处理'}
        </span>
      ) : isGalleryReuse ? (
        <button type="button" className="wiki-image-status-chip" data-tone="gallery" onClick={() => scope?.openMediaDrawer?.(src)} title="公共图库已审图片，自动继承版权">
          <CheckCircle2 className="size-3" />图库复用
        </button>
      ) : isPrivate ? (
        <button type="button" className="wiki-image-status-chip" data-tone={isComplete ? 'ready' : 'pending'} onClick={() => { if (scope?.openMediaDrawer) { scope.openMediaDrawer(src); return; } const pos = props.getPos(); if (typeof pos === 'number') props.extension.options.onEdit?.(props.editor, pos); }} title={isComplete ? '来源与使用依据已完备' : '点击补全来源与授权说明'}>
          {isComplete ? <CheckCircle2 className="size-3" /> : <AlertTriangle className="size-3" />}
          {isComplete ? '来源完备' : '待补来源'}
        </button>
      ) : null}

      <div className="wiki-image-tool-actions">
        {safeUrl(src) ? <Button size="icon-xs" variant="ghost" title="旋转 / 裁剪 / 打码" aria-label="旋转裁剪打码" disabled={quickEditing} onClick={() => void handleQuickEdit()}>{quickEditing ? <Loader2 className="animate-spin" /> : <Scissors />}</Button> : null}
        <Button size="icon-xs" variant="ghost" title="更换本地图片" aria-label="更换图片" onClick={() => replaceInputRef.current?.click()}><Upload /></Button>
        {canMergeNext ? <Button size="icon-xs" variant="ghost" title="与下方图片合并为并排画廊" aria-label="合并为并排画廊" onClick={() => { const pos = props.getPos(); if (typeof pos === 'number' && mergeImageWithNextIntoGrid(props.editor, pos)) toast.success('已合并为多图并排画廊'); }}><LayoutGrid /></Button> : null}
        {scope?.purpose === 'entry' && scope.setAsCover && src && !isUploadingAssetUrl(src) ? (
          <Button size="icon-xs" variant={isCover ? 'secondary' : 'ghost'} title={isCover ? '当前词条封面图' : '设为词条封面图'} aria-label="设为词条封面" onClick={() => { scope.setAsCover?.(src); toast.success('已设为词条封面图'); }}><Star className={isCover ? 'fill-current' : ''} /></Button>
        ) : null}
        <Button size="icon-xs" variant="ghost" title="编辑完整图片属性与版权" aria-label="编辑图片与来源" onClick={() => { const pos = props.getPos(); if (typeof pos === 'number') props.extension.options.onEdit?.(props.editor, pos); }}><Pencil /></Button>
      </div>
    </div>

    <div className="wiki-image-frame" data-resizing={resizingWidth !== null || undefined}>
      {safeUrl(src) ? (
        <img
          ref={setImage}
          src={resolvedSrc}
          alt={attrs.alt || ''}
          title={attrs.title || undefined}
          width={imageDimension(attrs.width) || undefined}
          height={imageDimension(attrs.height) || undefined}
          style={{ width: resizingWidth !== null ? resizingWidth : size === 'default' && imageDimension(attrs.width) ? imageDimension(attrs.width)! : undefined, height: 'auto' }}
          loading="lazy"
          draggable={false}
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            const pos = props.getPos();
            if (typeof pos === 'number') props.editor.commands.setNodeSelection(pos);
            props.editor.view.focus();
          }}
        />
      ) : (
        <div className="wiki-media-placeholder" onClick={() => { const pos = props.getPos(); if (typeof pos === 'number') props.extension.options.onEdit?.(props.editor, pos); }}>
          <ImageIcon /><span>点击上传图片或从公共图库选择</span>
        </div>
      )}
      {props.selected && size === 'default' && safeUrl(src) ? (
        <>
          <div className="wiki-image-resize-handle" data-side="left" role="slider" aria-label="调整图片宽度" aria-orientation="horizontal" onPointerDown={startResize(-1)} />
          <div className="wiki-image-resize-handle" data-side="right" role="slider" aria-label="调整图片宽度" aria-orientation="horizontal" onPointerDown={startResize(1)} />
        </>
      ) : null}

      {task && ['preparing', 'checking-dup', 'uploading'].includes(task.status) ? (
        <div className="wiki-image-upload-overlay">
          <div className="wiki-image-upload-pill">
            <Loader2 className="size-3.5 animate-spin" />
            <span>
              {task.status === 'preparing' ? '正在预处理（剥离 GPS 隐私）…' : task.status === 'checking-dup' ? '正在检索公共图库查重…' : `正在上传图片 · ${task.progress}%`}
            </span>
          </div>
          <div className="wiki-upload-progress-track">
            <div className="wiki-upload-progress-bar" style={{ width: `${task.progress}%` }} />
          </div>
        </div>
      ) : null}

      {task && task.status === 'oversized' ? (
        <div className="wiki-image-upload-overlay" data-tone="warn">
          <p className="text-xs font-medium">{task.error || `图片 ${formatMediaBytes(task.size)} 超过 20 MiB 上限`}</p>
          <Button type="button" size="xs" onClick={() => void compressAndUploadOversizedTask(task.tempUrl)}>一键瘦身至 20 MiB 内并上传</Button>
        </div>
      ) : null}

      {task && task.status === 'error' ? (
        <div className="wiki-image-upload-overlay" data-tone="error">
          <p className="text-xs">{task.error}</p>
          <Button type="button" size="xs" variant="secondary" onClick={() => retryMediaTask(task.tempUrl)}><RefreshCw className="size-3" data-icon="inline-start" />原地重试上传</Button>
        </div>
      ) : null}
    </div>

    {task && task.status === 'duplicate' && task.duplicateMatch ? (
      <div className="wiki-upload-callout mt-2" data-tone="info">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-sky-500" />
            公共图库已有相同原图「<strong>{task.duplicateMatch.title || task.duplicateMatch.id}</strong>」
          </span>
          <div className="flex gap-1.5">
            <Button type="button" size="xs" onClick={() => adoptDuplicateTask(task.tempUrl)}>一键复用（免上传免填版权）</Button>
            <Button type="button" size="xs" variant="outline" onClick={() => forceUploadDuplicateTask(task.tempUrl)}>仍作为新图上传</Button>
          </div>
        </div>
      </div>
    ) : null}

    <figcaption className="wiki-image-caption-bar">
      <div className="wiki-image-caption-main">
        {editingCaption ? (
          <input
            type="text"
            className="wiki-inline-caption-input"
            value={captionDraft}
            autoFocus
            placeholder="输入图片说明（回车保存）"
            onChange={event => setCaptionDraft(event.target.value)}
            onBlur={commitCaption}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commitCaption(); }
              if (event.key === 'Escape') { setCaptionDraft(String(attrs.caption || '')); setEditingCaption(false); }
            }}
          />
        ) : (
          <button
            type="button"
            className="wiki-inline-caption-trigger"
            data-empty={!attrs.caption || undefined}
            onClick={() => setEditingCaption(true)}
            title="点击直接编辑图注"
          >
            {attrs.caption || attrs.alt || '点击添加图片说明…'}
          </button>
        )}
      </div>

      <div className="wiki-image-caption-credit">
        {editingCredit ? (
          <input
            type="text"
            className="wiki-inline-credit-input"
            value={creditDraft}
            autoFocus
            placeholder="署名角标，如 © KAMITSUBAKI"
            onChange={event => setCreditDraft(event.target.value)}
            onBlur={commitCredit}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commitCredit(); }
              if (event.key === 'Escape') { setCreditDraft(String(attrs.credit || '')); setEditingCredit(false); }
            }}
          />
        ) : (
          <button
            type="button"
            className="wiki-inline-credit-trigger"
            onClick={() => setEditingCredit(true)}
            title="点击添加或修改右下角来源署名角标"
          >
            {attrs.credit ? attrs.credit : '+ 署名角标'}
          </button>
        )}
      </div>
    </figcaption>
    <div data-node-editor-slot />
  </NodeViewWrapper>;
}

function ImageGridView(props: NodeViewProps) {
  const scope = useContext(ImageUploadContext);
  const tasks = useMediaTasks(scope?.key);
  const addInputRef = useRef<HTMLInputElement>(null);
  const cols = Math.max(2, Math.min(4, Number(props.node.attrs.cols) || 2));
  const caption = String(props.node.attrs.caption || '');
  const items: ImageGridItem[] = Array.isArray(props.node.attrs.items) ? props.node.attrs.items : [];
  const [captionDraft, setCaptionDraft] = useState(caption);
  useEffect(() => { setCaptionDraft(caption); }, [caption]);

  const updateItems = (nextItems: ImageGridItem[]) => {
    if (!nextItems.length) {
      props.deleteNode();
      return;
    }
    props.updateAttributes({ items: nextItems });
  };

  const addFilesToGrid = (files: FileList | null) => {
    if (!files || !scope) return;
    const valid = Array.from(files).filter(isImageLikeFile);
    if (!valid.length) return;
    const newItems: ImageGridItem[] = [];
    for (const file of valid) {
      const task = enqueueMediaUpload(file, {
        scopeKey: scope.key,
        purpose: scope.purpose,
        callbacks: {
          isCurrent: () => scope.isCurrent() && !props.editor.isDestroyed,
          onRemember: attachment => scope.remember(attachment),
          onReplaceUrl: (oldUrl, newUrl, { attachment }) => {
            replaceEditorImageUrl(props.editor, oldUrl, newUrl, attachment.alt);
          },
        },
      });
      newItems.push({ url: task.tempUrl, text: task.alt, caption: '' });
    }
    updateItems([...items, ...newItems]);
  };

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    const [picked] = next.splice(from, 1);
    next.splice(to, 0, picked);
    updateItems(next);
  };

  const splitToSingleImages = () => {
    const pos = props.getPos();
    if (typeof pos !== 'number' || !items.length) return;
    const nodes = items.map(item =>
      props.editor.schema.nodes.image.create({
        src: item.url,
        alt: item.text || '',
        caption: item.caption || '',
        title: null,
        size: 'default',
        credit: '',
        creditUrl: '',
      }),
    );
    const tr = props.editor.state.tr.replaceWith(pos, pos + props.node.nodeSize, nodes);
    props.editor.view.dispatch(tr);
    toast.success('已拆分为独立单图');
  };

  return <NodeViewWrapper className="wiki-image-grid-editor" data-selected={props.selected || undefined} contentEditable={false}>
    <input ref={addInputRef} type="file" multiple className="hidden" accept="image/png,image/jpeg,image/webp,image/gif,.heic,.heif,.avif" onChange={event => { addFilesToGrid(event.currentTarget.files); event.currentTarget.value = ''; }} />
    <div className="wiki-image-grid-head">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium">
        <LayoutGrid className="size-3.5" aria-hidden="true" />
        多图并排画廊 · {items.length} 张
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="wiki-image-size-group" role="group" aria-label="画廊列数">
          {[2, 3, 4].map(n => (
            <button key={n} type="button" className="wiki-image-pill-btn" data-active={cols === n || undefined} onClick={() => props.updateAttributes({ cols: n })}>{n} 列</button>
          ))}
        </div>
        <Button type="button" size="xs" variant="outline" onClick={() => addInputRef.current?.click()}>
          <Plus className="size-3" data-icon="inline-start" />加图
        </Button>
        <Button type="button" size="xs" variant="ghost" title="拆分为独立单图" onClick={splitToSingleImages}>
          <Ungroup className="size-3" data-icon="inline-start" />拆分
        </Button>
      </div>
    </div>

    {items.length ? (
      <div className="wiki-image-grid-cells" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {items.map((item, index) => {
          const task = tasks.find(t => t.tempUrl === item.url || t.finalUrl === item.url);
          const resolved = task?.previewUrl || previewAssetUrl(item.url);
          return (
            <div key={item.url + ':' + index} className="wiki-image-grid-cell">
              <div className="wiki-image-grid-thumb">
                <img src={resolved} alt={item.text || `画廊图 ${index + 1}`} loading="lazy" />
                {task && ['preparing', 'checking-dup', 'uploading'].includes(task.status) ? (
                  <div className="wiki-image-upload-overlay">
                    <Loader2 className="size-4 animate-spin" />
                    <span className="text-[11px]">{task.status === 'uploading' ? `${task.progress}%` : '处理中…'}</span>
                  </div>
                ) : null}
                {task && task.status === 'duplicate' && task.duplicateMatch ? (
                  <div className="wiki-image-upload-overlay" data-tone="info">
                    <Button type="button" size="xs" onClick={() => adoptDuplicateTask(task.tempUrl)}>复用图库原图</Button>
                    <Button type="button" size="xs" variant="outline" onClick={() => forceUploadDuplicateTask(task.tempUrl)}>继续上传</Button>
                  </div>
                ) : null}
                {task && task.status === 'oversized' ? (
                  <div className="wiki-image-upload-overlay" data-tone="warn">
                    <Button type="button" size="xs" onClick={() => void compressAndUploadOversizedTask(task.tempUrl)}>一键瘦身</Button>
                  </div>
                ) : null}
                {task && task.status === 'error' ? (
                  <div className="wiki-image-upload-overlay" data-tone="error">
                    <Button type="button" size="xs" variant="secondary" onClick={() => retryMediaTask(task.tempUrl)}>重试</Button>
                  </div>
                ) : null}
                <div className="wiki-image-grid-cell-actions">
                  <Button type="button" size="icon-xs" variant="secondary" disabled={index === 0} aria-label="左移" onClick={() => moveItem(index, index - 1)}><ArrowLeft /></Button>
                  <Button type="button" size="icon-xs" variant="secondary" disabled={index === items.length - 1} aria-label="右移" onClick={() => moveItem(index, index + 1)}><ArrowRight /></Button>
                  <Button type="button" size="icon-xs" variant="secondary" aria-label="删除" onClick={() => updateItems(items.filter((_, i) => i !== index))}><Trash2 /></Button>
                </div>
              </div>
              <input
                type="text"
                className="wiki-inline-caption-input text-xs"
                value={item.caption || ''}
                placeholder={`图 ${index + 1} 说明（可选）`}
                onChange={event => {
                  const next = items.map((entry, i) => i === index ? { ...entry, caption: event.target.value } : entry);
                  props.updateAttributes({ items: next });
                }}
              />
            </div>
          );
        })}
      </div>
    ) : (
      <div className="wiki-media-placeholder" onClick={() => addInputRef.current?.click()}>
        <ImageIcon /><span>点击选择 2~4 张图片组成并排画廊</span>
      </div>
    )}

    <div className="wiki-image-grid-foot">
      <input
        type="text"
        className="wiki-inline-caption-input"
        value={captionDraft}
        placeholder="合集总图注（可选，例如：现场舞台多视角对比）"
        onChange={event => setCaptionDraft(event.target.value)}
        onBlur={() => {
          if (captionDraft.trim() !== caption) props.updateAttributes({ caption: captionDraft.trim() });
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (captionDraft.trim() !== caption) props.updateAttributes({ caption: captionDraft.trim() });
          }
        }}
      />
    </div>
  </NodeViewWrapper>;
}

const SourceProvenance = Extension.create({
  name: 'wikiSourceProvenance',
  addGlobalAttributes() { return [{ types: ['doc'], attributes: { wikiMetadata: { default: null, rendered: false } } }, { types: ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'horizontalRule', 'table', 'image', 'imageGrid', 'wikiBlock'], attributes: { wikiSourceId: { default: null, rendered: false } } }]; },
});
function semanticMark(name: string, tag: string, attribute?: string) {
  return Mark.create({ name, addAttributes() { return attribute ? { value: { default: '', parseHTML: element => element.getAttribute(attribute) || '', rendered: false } } : {}; },
    parseHTML() { return [{ tag: tag === 'span' ? 'span.wiki-spoiler' : tag }]; },
    renderHTML({ HTMLAttributes, mark }) { return [tag, mergeAttributes(HTMLAttributes, tag === 'span' ? { class: 'wiki-spoiler' } : attribute ? { [attribute]: mark.attrs.value } : {}), 0]; },
    addStorage() { return { markdown: { serialize: { open: (_state: any, mark: any) => `<${tag}${tag === 'span' ? ' class="wiki-spoiler"' : attribute ? ` ${attribute}="${e(mark.attrs.value)}"` : ''}>`, close: `</${tag}>` } } }; },
  });
}

export function createWikiExtensions(onEdit?: EditNode, withViews = true, withDragHandle = true) {
  const inline = Node.create({
    name: 'wikiInline', inline: true, group: 'inline', atom: true, selectable: true,
    addOptions() { return { onEdit }; },
    addAttributes() { return { kind: { default: 'ruby' }, args: { default: [] }, syntax: { default: 'shortcode' }, source: { default: '' } }; },
    parseHTML() { return [
      { tag: 'code.math-inline', priority: 100, getAttrs: element => ({ kind: 'math', syntax: 'math', args: [(element as HTMLElement).textContent || ''], source: '' }) },
      { tag: 'span[data-wiki-inline]', getAttrs: element => { try { return JSON.parse(decodeURIComponent((element as HTMLElement).dataset.wikiInline || '')); } catch { return false; } } },
      { tag: 'ruby', getAttrs: element => { const el = element as HTMLElement; const copy = el.cloneNode(true) as HTMLElement; copy.querySelectorAll('rt,rp').forEach(node => node.remove()); return { kind: 'ruby', syntax: 'html', source: el.outerHTML, args: [copy.textContent || '', el.querySelector('rt.furi,rt:not(.roma)')?.textContent || '', el.querySelector('rt.roma')?.textContent || ''] }; } },
    ]; },
    renderHTML({ node }) { return ['span', { 'data-wiki-inline': encodeURIComponent(JSON.stringify(node.attrs)) }, node.attrs.args[0] || '']; },
    ...(withViews ? { addNodeView: () => ReactNodeViewRenderer(InlineView) } : {}),
    addInputRules() { return [nodeInputRule({ find: /\[\[([a-z0-9]+(?:-[a-z0-9]+)*)(?:\|([^\]\n]+))?\]\]$/, type: this.type, getAttributes: match => ({ kind: 'wiki-link', syntax: 'wiki-link', args: [match[1], match[2] || ''], source: match[0] }) }), nodeInputRule({ find: /\{\{([a-z-]+)(::(?:\\.|[^{}])*)\}\}$/, type: this.type, getAttributes: match => parseInlineSource(match[0]) || {} }), nodeInputRule({ find: /\$([^$\n]+)\$$/, type: this.type, getAttributes: match => ({ kind: 'math', syntax: 'math', args: [match[1]], source: match[0] }) })]; },
    addStorage() { return { markdown: {
      serialize(state: any, node: any) { const source = serializeInline(node.attrs); state.write(state.inTable ? pipeSafe(source) : source); },
      parse: { setup(md: any) {
        if (md.__wikiInline) return; md.__wikiInline = true;
        md.inline.ruler.before('text', 'wiki-shortcode', (state: any, silent: boolean) => {
          const reference = state.src.slice(state.pos).match(/^\[\[([a-z0-9]+(?:-[a-z0-9]+)*)(?:\|([^\]\n]+))?\]\]/);
          if (reference) {
            if (!silent) { const token = state.push('html_inline', '', 0); token.content = `<span data-wiki-inline="${encodeURIComponent(JSON.stringify({ kind: 'wiki-link', args: [reference[1], reference[2] || ''], syntax: 'wiki-link', source: reference[0] }))}">${e(reference[2] || reference[1])}</span>`; }
            state.pos += reference[0].length; return true;
          }
          const math = state.src.slice(state.pos).match(/^\$([^$\n]+)\$/);
          if (math) {
            if (!silent) { const token = state.push('html_inline', '', 0); token.content = `<span data-wiki-inline="${encodeURIComponent(JSON.stringify({ kind: 'math', args: [math[1]], syntax: 'math', source: math[0] }))}">${e(math[1])}</span>`; }
            state.pos += math[0].length; return true;
          }
          if (!state.src.startsWith('{{', state.pos)) return false;
          const match = state.src.slice(state.pos).match(/^\{\{([a-z-]+)(::(?:\\.|[^{}])*)\}\}/);
          if (!match) return false;
          const attrs = parseInlineSource(match[0]); if (!attrs) return false;
          if (!silent) { const token = state.push('html_inline', '', 0); token.content = `<span data-wiki-inline="${encodeURIComponent(JSON.stringify(attrs))}">${e(attrs.args[0])}</span>`; }
          state.pos += match[0].length; return true;
        });
      } },
    } }; },
  });
  const domain = Node.create({
    name: 'wikiBlock', group: 'block', atom: true, draggable: true, selectable: true,
    addOptions() { return { onEdit }; },
    addAttributes() { return { data: { default: {} }, source: { default: '' }, edited: { default: false } }; },
    parseHTML() { return [{ tag: 'div[data-wiki-block-data]', getAttrs: element => { try { return JSON.parse(decodeURIComponent((element as HTMLElement).dataset.wikiBlockData || '')); } catch { return false; } } }]; },
    renderHTML({ node }) { return ['div', { 'data-wiki-block-data': encodeURIComponent(JSON.stringify(node.attrs)) }, blockLabels[node.attrs.data.type] || 'Wiki 内容']; },
    ...(withViews ? { addNodeView: () => ReactNodeViewRenderer(InlineBlockView) } : {}),
    addStorage() { return { markdown: { serialize(state: any, node: any) {
      const data = node.attrs.data;
      const safeData = data?.type === 'speech' && !data.roleId ? { ...data, roleId: 'speaker_1' } : data;
      try {
        state.write(node.attrs.edited ? blockMarkdown(safeData, safeData?.locale || 'zh') : node.attrs.source || blockMarkdown(safeData));
      } catch {
        state.write(node.attrs.source || (safeData?.type === 'speech' ? `:::speech speaker_1\n${safeData.text || ''}\n:::` : ''));
      }
      state.closeBlock(node);
    } } }; },
  });
  const imageGrid = Node.create({
    name: 'imageGrid', group: 'block', atom: true, draggable: true, selectable: true,
    addAttributes() {
      return {
        cols: { default: 2 },
        caption: { default: '' },
        items: { default: [] },
      };
    },
    parseHTML() {
      return [{
        tag: 'div[data-wiki-image-grid]',
        getAttrs: element => {
          try { return JSON.parse(decodeURIComponent((element as HTMLElement).dataset.wikiImageGrid || '')); }
          catch { return false; }
        },
      }];
    },
    renderHTML({ node }) {
      return ['div', { 'data-wiki-image-grid': encodeURIComponent(JSON.stringify(node.attrs)) }, '多图画廊'];
    },
    ...(withViews ? { addNodeView: () => ReactNodeViewRenderer(ImageGridView) } : {}),
    addStorage() {
      return {
        markdown: {
          serialize(state: any, node: any) {
            state.write(blockMarkdown({
              type: 'image-grid',
              cols: node.attrs.cols || 2,
              caption: node.attrs.caption || '',
              items: node.attrs.items || [],
            }));
            state.closeBlock(node);
          },
        },
      };
    },
  });
  const image = TiptapImage.extend<{ onEdit?: EditNode }>({
    addOptions() { return { inline: false, HTMLAttributes: {}, resize: false as const, ...this.parent?.(), onEdit, allowBase64: false }; },
    addAttributes() {
      return {
        ...this.parent?.(),
        src: { default: null, parseHTML: element => (element.tagName === 'FIGURE' ? element.querySelector('img') : element)?.getAttribute('src') },
        alt: { default: null, parseHTML: element => (element.tagName === 'FIGURE' ? element.querySelector('img') : element)?.getAttribute('alt') },
        title: { default: null, parseHTML: element => (element.tagName === 'FIGURE' ? element.querySelector('img') : element)?.getAttribute('title') },
        caption: { default: '', parseHTML: element => element.tagName === 'FIGURE' ? element.querySelector('figcaption')?.textContent || '' : element.getAttribute('data-caption') || '' },
        size: { default: 'default', parseHTML: element => normalizeImageSize(element.getAttribute('data-size')) },
        credit: { default: '', parseHTML: element => element.getAttribute('data-credit') || '' },
        creditUrl: { default: '', parseHTML: element => element.getAttribute('data-credit-url') || '' },
        width: { default: null, parseHTML: element => { const img = element.tagName === 'FIGURE' ? element.querySelector('img') : element; return imageDimension(img?.getAttribute('width') || (img as HTMLElement)?.style.width); } },
        height: { default: null, parseHTML: element => { const img = element.tagName === 'FIGURE' ? element.querySelector('img') : element; return imageDimension(img?.getAttribute('height') || (img as HTMLElement)?.style.height); } },
      };
    },
    parseHTML() { return [{ tag: 'figure', priority: 100, getAttrs: element => imageFigureAttributes(element as HTMLElement) }, ...(this.parent?.() || [])]; },
    renderHTML({ node }) { const img: any = ['img', publicImageAttributes(node.attrs)]; return node.attrs.caption ? ['figure', img, ['figcaption', {}, node.attrs.caption]] : img; },
    ...(withViews ? { addNodeView: () => ReactNodeViewRenderer(ImageView) } : {}),
    addStorage() {
      return {
        markdown: {
          serialize(state: any, node: any) {
            state.write(imageMarkdown(node.attrs));
            state.closeBlock(node);
          },
        },
      };
    },
  });
  const alignedCell = (base: typeof TableCell | typeof TableHeader) => base.extend({
    addAttributes() { return { ...this.parent?.(), align: { default: null, parseHTML: element => {
      const align = element.getAttribute('align') || element.style.textAlign; return ['left', 'center', 'right'].includes(align) ? align : null;
    }, renderHTML: attributes => attributes.align ? { align: attributes.align, style: `text-align: ${attributes.align}` } : {} } }; },
  });
  const table = Table.extend({ addStorage() { return { markdown: { serialize(this: { editor: Editor }, state: any, node: any) {
    const rows: any[] = []; node.forEach((row: any) => rows.push(row));
    const cellsOf = (row: any) => { const cells: any[] = []; row.forEach((cell: any) => cells.push(cell)); return cells; };
    const first = rows[0] && cellsOf(rows[0]);
    const markdownCompatible = first?.length && rows.every((row, index) => cellsOf(row).length === first.length && cellsOf(row).every((cell, column) => (cell.attrs.align || null) === (first[column].attrs.align || null) && !cell.attrs.colwidth?.some((width: number) => width > 0) && cell.attrs.colspan === 1 && cell.attrs.rowspan === 1 && cell.childCount === 1 && cell.firstChild.type.name === 'paragraph' && (index === 0 ? cell.type.name === 'tableHeader' : cell.type.name === 'tableCell')));
    if (!markdownCompatible) {
      const serializer = DOMSerializer.fromSchema(this.editor.schema);
      const safeSerializer = new DOMSerializer({ ...serializer.nodes,
        wikiInline: (inline: any) => {
          if (inline.attrs.kind === 'math') return ['code', { class: 'math-inline' }, inline.attrs.args[0] || ''];
          const rendered = renderInlineAttributes(inline.attrs);
          const element = document.createElement('span');
          element.innerHTML = typeof rendered === 'string' ? rendered : e(rendered?.value || serializeInline(inline.attrs));
          return element;
        },
        wikiBlock: (block: any) => ['div', {}, block.attrs.source || blockMarkdown(block.attrs.data)],
      }, serializer.marks);
      const element = safeSerializer.serializeNode(node) as HTMLElement;
      element.querySelectorAll('[colwidth]').forEach(cell => { const widths = (cell.getAttribute('colwidth') || '').split(',').map(Number); if (widths.length && widths.every(width => width > 0 && width <= 4000)) cell.setAttribute('width', String(widths.reduce((total, width) => total + width, 0))); });
      state.write(element.outerHTML); state.closeBlock(node); return;
    }
    state.inTable = true;
    rows.forEach((row, index) => {
      state.write('| ');
      cellsOf(row).forEach((cell, column) => { if (column) state.write(' | '); state.renderInline(cell.firstChild); });
      state.write(' |'); state.ensureNewLine();
      if (index === 0) { state.write(`| ${first.map((cell: any) => ({ left: ':---', center: ':---:', right: '---:' } as any)[cell.attrs.align] || '---').join(' | ')} |`); state.ensureNewLine(); }
    });
    state.closeBlock(node); state.inTable = false;
  } } }; } });
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: true },
    }),
    Highlight.configure({ multicolor: false }),
    TaskList, TaskItem.configure({ nested: true }),
    table.configure({ resizable: true, allowTableNodeSelection: true }), TableRow, alignedCell(TableCell), alignedCell(TableHeader),
    Placeholder.configure({ placeholder: '输入 / 插入内容', includeChildren: true }), CharacterCount,
    SourceProvenance, inline, domain, imageGrid, image,
    semanticMark('wikiSpoiler', 'span'), semanticMark('wikiAbbr', 'abbr', 'title'), semanticMark('wikiKbd', 'kbd'), semanticMark('wikiTime', 'time', 'datetime'), semanticMark('wikiSmall', 'small'), semanticMark('wikiSub', 'sub'), semanticMark('wikiSup', 'sup'),
    ...(withViews && withDragHandle ? [BlockDragHandle] : []),
    WikiMarkdown.configure({ html: true, tightLists: true, transformPastedText: true, transformCopiedText: true }),
  ];
}
