import {SpeechRoleSelect} from '@/components/speech-tools';
import {documentSpeechRoles} from '@/lib/speech-editor';
import {speechMarkdown} from '../../../../src/lib/speech.mjs';
import {editorHost,previewAssetUrl,retainBrowserImage} from '@/lib/editor-host';
import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { Plus, Trash2, AlertCircle, Clock, ArrowUp, ArrowDown } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { FieldGroup, Field, FieldLabel } from '@/components/ui/field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { TextField, ChoiceField } from '@/components/form-fields';
import { CatalogContext, EntityPicker, EntrySearch } from '@/components/entity-picker';
import { MediaRightsFields } from '@/components/media-rights-fields';
import { PublicGalleryPicker } from '@/components/public-gallery-picker';
import { RichContentField } from './rich-content-field';
import katex from 'katex';
import { renderNestedMarkdown } from './extensions';
import { inlineLabels, blockLabels, serializeInline } from './extensions';
import { normalizeImageSize } from '@/lib/image-format';
import { safeUrl } from '../../../../src/lib/visualEditor.mjs';
import { renderInlineShortcode } from '../../../../src/lib/wikiInlineShortcodes.mjs';
import { resolveMediaEmbed } from '../../../../src/lib/mediaEmbed.mjs';
import { sampleEditorPlayback } from '../../../../src/lib/editorPlaybackClock.mjs';
import { validLyricsTiming, parseLyricsBatch, formatLyricTimestamp } from '../../../../src/lib/editorLyrics.mjs';
import { editAnchorSignature, storeNodeEdit, type StoredNodeEdit } from '@/lib/node-edit-draft';
import { blockWithoutEffect, inlineWithoutEffect, removeInlineEffect, removeBlockEffect } from '@/lib/wiki-effects';
import { closeHistory } from '@tiptap/pm/history';
const ImageUploader = lazy(() => import('@/components/image-uploader').then(module => ({default: module.ImageUploader})));
import { ImageUploadContext } from '@/lib/image-upload-context';
import type { ArticleImage } from '@/lib/article-document';
import { isPrivateArticleAssetUrl, isPrivateEntryAssetUrl, type GalleryReuseInfo } from '@/lib/review-attachments';
import { uploadGalleryFiles } from '../../../../src/lib/galleryUploadQueue.mjs';

export type NodeEditTarget = { editor: Editor; type: 'wikiInline' | 'wikiBlock' | 'image' | 'link'; attrs: any; draftAttrs?: any; position?: number; range: { from: number; to: number } };
const providers: [string, string][] = [['youtube', 'YouTube'], ['bilibili', 'Bilibili'], ['spotify', 'Spotify'], ['apple-music', 'Apple Music'], ['netease', '网易云音乐'], ['qq-music', 'QQ 音乐']];
export async function uploadLocalImage(file: File, signal?: AbortSignal) {
  if(editorHost())return retainBrowserImage(file);
  const [result] = await uploadGalleryFiles([{ id: crypto.randomUUID(), file, metadata: {}, url: '/__novel/assets' }], {signal});
  if (result?.error) throw result.error;
  if (!result?.response?.url) throw Error('图片保存回执不完整，请重试。');
  return result.response.url as string;
}
function InlineFields({ attrs, setAttrs }: { attrs: any; setAttrs: (attrs: any) => void }) {
  if (attrs.kind === 'wiki-link') return <FieldGroup><EntityPicker label="关联词条" value={attrs.args[0] || ''} onChange={id => setAttrs({ ...attrs, args: [id, attrs.args[1] || ''], source: '', syntax: 'wiki-link' })} /><TextField label="显示文字（可选）" value={attrs.args[1] || ''} onChange={label => setAttrs({ ...attrs, args: [attrs.args[0], label], source: '' })} description="留空会显示词条名称。" /></FieldGroup>;
  const labels = attrs.kind === 'ruby' ? ['文字', '振假名', '罗马字（可选）'] : attrs.kind === 'abbr' ? ['缩写', '完整名称'] : attrs.kind === 'time' ? ['显示文字', '日期或时间'] : attrs.kind === 'zh-variant' ? ['简体中文', '台湾繁体', '香港繁体'] : attrs.kind === 'math' ? ['公式'] : ['文字'];
  return <FieldGroup><ChoiceField label="格式" value={attrs.kind} onChange={kind => setAttrs({ ...attrs, kind, source: '', syntax: kind === 'math' ? 'math' : 'shortcode' })} options={Object.entries(inlineLabels)} />
    {labels.map((label, index) => <TextField key={label} label={label} value={attrs.args[index] || ''} onChange={value => { const args = [...attrs.args]; args[index] = value; setAttrs({ ...attrs, args, source: '' }); }} />)}
    {attrs.args[0] && (attrs.kind === 'math' || renderInlineShortcode(attrs.kind, attrs.args)) ? <div className="wiki-content-preview" aria-label="格式预览" dangerouslySetInnerHTML={{ __html: attrs.kind === 'math' ? katex.renderToString(attrs.args[0], { throwOnError: false, trust: false }) : renderNestedMarkdown(serializeInline({ ...attrs, source: '' })) }} /> : <p className="wiki-node-editor-help">填好上面的文字后，这里会显示效果预览。</p>}
  </FieldGroup>;
}
function MediaFields({ item, onChange }: { item: any; onChange: (item: any) => void }) {
  return <FieldGroup><ChoiceField label="媒体平台" value={item.provider || 'youtube'} onChange={provider => onChange({ ...item, provider })} options={providers} />
    <TextField label="媒体链接" value={item.url || ''} onChange={url => onChange({ ...item, url, provider: providers.find(([provider]) => resolveMediaEmbed(provider, url))?.[0] || item.provider })} placeholder="粘贴官方平台链接" />
  </FieldGroup>;
}
function LyricsFields({ rows, onChange }: { rows: any[]; onChange: (rows: any[]) => void }) {
  const [batch, setBatch] = useState(''); const [layout, setLayout] = useState('original-only'); const [importError, setImportError] = useState('');
  const [audioUrl, setAudioUrl] = useState(''); const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  const importLines = () => {
    try {
      const imported = parseLyricsBatch(batch, { layout }).rows;
      const next = rows.length === 1 && rows[0].original === '歌词' && !rows[0].time && !rows[0].translation ? imported : [...rows, ...imported];
      if (!validLyricsTiming(next)) throw new Error('时间需要依次递增。');
      onChange(next); setBatch(''); setImportError('');
    } catch { setImportError('请检查歌词行数、原文译文配对和时间顺序。'); }
  };
  const sampleTime = () => { const sample = sampleEditorPlayback(audio.current ? [audio.current] : [], []); return sample ? formatLyricTimestamp(sample.seconds, 3) : null; };
  const changeRow = (index: number, patch: any) => onChange(rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  return <FieldGroup><details className="wiki-lyrics-import"><summary>批量添加歌词</summary><FieldGroup><ChoiceField label="粘贴格式" value={layout} onChange={setLayout} options={[["original-only", "每行一句原文"], ["alternating", "原文和译文交替"], ["auto", "识别带时间的歌词"]]} /><TextField label="粘贴歌词" value={batch} onChange={setBatch} multiline placeholder="一行一句，也可以粘贴 LRC 歌词" /><Button variant="outline" disabled={!batch.trim()} onClick={importLines}>添加这些歌词</Button>{importError ? <p role="alert">{importError}</p> : null}</FieldGroup></details>
    <Field><FieldLabel htmlFor="lyrics-audio">播放音频校时</FieldLabel><input id="lyrics-audio" type="file" accept="audio/*" onChange={event => { const file = event.target.files?.[0]; if (file) { setAudioUrl(URL.createObjectURL(file)); setPlaying(false); } }} />{audioUrl ? <audio ref={audio} controls src={audioUrl} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} /> : <p>选择音频并播放后，点击歌词旁的“记录时间”。</p>}</Field>
    {rows.map((row, index) => <section key={index} className="wiki-lyric-fields">
    <div className="flex items-center justify-between"><strong>第 {index + 1} 行</strong><Button size="icon-sm" variant="ghost" aria-label={`删除第 ${index + 1} 行歌词`} onClick={() => onChange(rows.filter((_row, rowIndex) => rowIndex !== index))}><Trash2 /></Button></div>
    {(row.units?.length ? row.units : [row]).map((unit: any, unitIndex: number) => {
      const changeUnit = (patch: any) => row.units?.length ? changeRow(index, { units: row.units.map((value: any, key: number) => key === unitIndex ? { ...value, ...patch } : value) }) : changeRow(index, patch);
      return <div className="grid gap-3 sm:grid-cols-2" key={unitIndex}><TextField label={row.units?.length ? `原文片段 ${unitIndex + 1}` : '原文'} value={unit.original || ''} onChange={original => changeUnit({ original })} />
        <TextField label={`时间戳 ${row.units?.length ? unitIndex + 1 : ''}`} value={unit.time || ''} onChange={time => changeUnit({ time })} placeholder="00:01.000" /><Button size="sm" variant="outline" disabled={!playing} onClick={() => { const time = sampleTime(); if (time) changeUnit({ time }); }}><Clock data-icon="inline-start" />记录时间</Button>
        <TextField label={`振假名 ${row.units?.length ? unitIndex + 1 : ''}`} value={unit.kana || ''} onChange={kana => changeUnit({ kana })} />
        <TextField label={`罗马字 ${row.units?.length ? unitIndex + 1 : ''}`} value={unit.romaji || ''} onChange={romaji => changeUnit({ romaji })} />{row.units?.length > 1 ? <Button variant="ghost" size="sm" onClick={() => changeRow(index, { units: row.units.filter((_: any, key: number) => key !== unitIndex) })}>删除片段 {unitIndex + 1}</Button> : null}</div>;
    })}
    <TextField label="译文" value={row.translation || ''} onChange={translation => changeRow(index, { translation })} />
    <Button size="sm" variant="outline" onClick={() => changeRow(index, { units: [...(row.units?.length ? row.units : [{ original: row.original, kana: row.kana, romaji: row.romaji, time: row.time }]), { original: '', kana: '', romaji: '', time: '' }] })}><Plus data-icon="inline-start" />添加逐字片段</Button>
  </section>)}<Button variant="outline" onClick={() => onChange([...rows, { original: '', kana: '', romaji: '', translation: '', time: '' }])}><Plus data-icon="inline-start" />添加歌词行</Button></FieldGroup>;
}
function DomainFields({ attrs, setAttrs, onNestedPending, locale, editor }: { editor: Editor; attrs: any; setAttrs: (attrs: any) => void; onNestedPending: (pending: boolean) => void; locale: string }) {
  const data = attrs.data;
  const change = (patch: any) => setAttrs({ ...attrs, edited: true, data: { ...data, ...patch } });
  if(data.type==='speech')return <FieldGroup><SpeechRoleSelect editor={editor} value={data.roleId||''} onChange={roleId=>change({roleId})}/><Field><FieldLabel>发言正文</FieldLabel><RichContentField value={data.text||''} onChange={text=>change({text})} locale={locale} pendingDraft={attrs.pendingNested} onPendingChange={onNestedPending} onPendingDraft={draft => setAttrs((current: any) => { const next = { ...current }; if (draft) next.pendingNested = draft; else delete next.pendingNested; return next; })}/></Field></FieldGroup>;
  if (data.type === 'preserved') return <Alert><AlertDescription>这是保留的旧内容，保存时会完整保留原文。可在正文中移动或删除它。</AlertDescription></Alert>;
  if (data.type === 'lyrics') return <LyricsFields rows={data.rows || []} onChange={rows => change({ rows })} />;
  if (data.type === 'media') return <FieldGroup><MediaFields item={data} onChange={value => change(value)} /><TextField label="来源说明" value={data.caption || ''} onChange={caption => change({ caption })} /></FieldGroup>;
  if (data.type === 'media-switcher') return <FieldGroup><TextField label="标题" value={data.title || ''} onChange={title => change({ title })} />{(data.items || []).map((item: any, index: number) => <section className="wiki-media-fields" key={index}>
    <div className="flex items-center justify-between"><strong>媒体 {index + 1}</strong><div className="flex gap-1"><Button variant="ghost" size="icon-sm" disabled={index === 0} aria-label={`上移媒体 ${index + 1}`} onClick={() => { const items = [...data.items]; [items[index - 1], items[index]] = [items[index], items[index - 1]]; change({ items }); }}><ArrowUp /></Button><Button variant="ghost" size="icon-sm" disabled={index === data.items.length - 1} aria-label={`下移媒体 ${index + 1}`} onClick={() => { const items = [...data.items]; [items[index], items[index + 1]] = [items[index + 1], items[index]]; change({ items }); }}><ArrowDown /></Button><Button variant="ghost" size="icon-sm" disabled={data.items.length <= 2} aria-label={`删除媒体 ${index + 1}`} onClick={() => change({ items: data.items.filter((_item: any, key: number) => key !== index) })}><Trash2 /></Button></div></div>
    <MediaFields item={item} onChange={value => change({ items: data.items.map((entry: any, key: number) => key === index ? value : entry) })} />
  </section>)}<Button variant="outline" disabled={data.items.length >= 6} onClick={() => change({ items: [...data.items, { provider: 'youtube', url: '' }] })}><Plus data-icon="inline-start" />添加媒体</Button></FieldGroup>;
  if (data.type === 'details') return <FieldGroup><TextField label="折叠标题" value={data.title || ''} onChange={title => change({ title })} /><Field><FieldLabel>说明正文</FieldLabel><RichContentField value={data.text || ''} onChange={text => change({ text })} locale={data.locale || locale} pendingDraft={attrs.pendingNested} onPendingChange={onNestedPending} onPendingDraft={draft => setAttrs((current: any) => { const next = { ...current }; if (draft) next.pendingNested = draft; else delete next.pendingNested; return next; })} /></Field></FieldGroup>;
  if (data.type === 'math') return <FieldGroup><ChoiceField label="常用公式" value="custom" onChange={text => { if (text !== 'custom') change({ text }); }} options={[["custom", "选择模板或直接输入"], ["x^2 + y^2 = 1", "平方和"], ["\\frac{a}{b}", "分数"], ["\\sqrt{x}", "平方根"], ["\\sum_{i=1}^{n} x_i", "求和"]]} /><TextField label="公式" value={data.text || ''} onChange={text => change({ text })} placeholder="例如 x² 或 x^2" /><div className="wiki-content-preview" aria-label="公式预览" dangerouslySetInnerHTML={{ __html: katex.renderToString(data.text || '', { displayMode: true, throwOnError: false, trust: false }) }} /></FieldGroup>;
  return <Alert><AlertDescription>此内容会按原格式保留。</AlertDescription></Alert>;
}
// Used in the block itself or the persistent inspector. It deliberately has no
// modal, focus trap, backdrop, or close-on-outside-click behavior.
export function NodeEditor({ target, onClose, locale, onDirty, onDraft }: { target: NodeEditTarget | null; onClose: () => void; locale: string; onDirty?: (dirty: boolean) => void; onDraft?: (draft: StoredNodeEdit | null) => void }) {
  const catalog = useContext(CatalogContext);
  const imageScope = useContext(ImageUploadContext);
  const resolveTitle = (id: string) => (catalog.entries.find(entry => entry.id === id && entry.locale === locale) || catalog.entries.find(entry => entry.id === id))?.title;
  const [lastTarget, setLastTarget] = useState(target);
  const [attrs, setAttrs] = useState<any>(() => target ? structuredClone(target.draftAttrs || target.attrs) : null);
  const [imageTab, setImageTab] = useState<'upload' | 'gallery' | 'link'>('upload');
  const attrsRef = useRef(attrs); attrsRef.current = attrs;
  const signature = useRef('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [nestedPending, setNestedPending] = useState(false);
  const root = useRef<HTMLElement>(null);
  const activeTarget = useRef(target); activeTarget.current = target;
  const anchor = useRef<{ position?: number; from: number; to: number; invalid: boolean }>({ from: 0, to: 0, invalid: false });
  useEffect(() => {
    if (!target) return;
    anchor.current = { position: target.position, ...target.range, invalid: false };
    signature.current = editAnchorSignature(target.editor, target);
    const moved = ({ transaction }: any) => {
      if (!transaction.docChanged) return;
      const current = anchor.current;
      if (current.position !== undefined) {
        const result = transaction.mapping.mapResult(current.position, 1);
        current.position = result.pos; current.invalid ||= result.deleted;
      }
      current.from = transaction.mapping.map(current.from, 1); current.to = transaction.mapping.map(current.to, -1);
      if (!current.invalid && JSON.stringify(attrsRef.current) !== JSON.stringify(target.attrs)) onDraft?.(storeNodeEdit(target, attrsRef.current, current.position, current, signature.current));
    };
    target.editor.on('transaction', moved);
    return () => { target.editor.off('transaction', moved); };
  }, [target, onDraft]);
  useEffect(() => { onDirty?.(Boolean(nestedPending || target && attrs && JSON.stringify(attrs) !== JSON.stringify(target.attrs))); }, [attrs, target, onDirty, nestedPending]);
  useEffect(() => {
    if (!target || !attrs) return;
    onDraft?.(JSON.stringify(attrs) === JSON.stringify(target.attrs) ? null : storeNodeEdit(target, attrs, anchor.current.position, anchor.current, signature.current));
  }, [attrs, target, onDraft]);
  useEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      root.current?.scrollIntoView({ block: 'nearest' });
      const field = root.current?.querySelector<HTMLInputElement>('input:not([type=file]),textarea');
      field?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  if (target !== lastTarget) {
    setLastTarget(target); setAttrs(target ? structuredClone(target.draftAttrs || target.attrs) : null); setError(''); setUploading(false); setNestedPending(false); setImageTab('upload');
  }
  const applyImageNode = (overrideAttrs?: any) => {
    const active = overrideAttrs || attrs;
    if (!target || !active) return;
    if (target.editor.isDestroyed || anchor.current.invalid) return setError('当前内容已关闭或移除，请重新选择。');
    const range = { from: anchor.current.from, to: anchor.current.to };
    const position = anchor.current.position;
    const nextAttrs = structuredClone(active);
    delete nextAttrs.pendingNested;
    delete nextAttrs.imageSource; delete nextAttrs.imageNotes; delete nextAttrs.galleryInfo;
    nextAttrs.size = normalizeImageSize(nextAttrs.size);
    if (!safeUrl(active.src)) return setError('请先上传图片、从公共图库点选，或填写以 HTTPS / `/` 开头的站内图片地址。');
    if (active.creditUrl && !/^https?:\/\//i.test(String(active.creditUrl).trim())) return setError('署名角标链接需要为完整的 HTTP / HTTPS 地址。');
    if (position !== undefined) {
      const node = target.editor.state.doc.nodeAt(position);
      if (!node || node.type.name !== 'image') return setError('该图片的位置已改变，请重新选择。');
      target.editor.chain().focus().command(({ tr }) => { tr.setNodeMarkup(position!, undefined, { ...node.attrs, ...nextAttrs }); return true; }).run();
    } else {
      target.editor.chain().focus().insertContentAt(range, { type: 'image', attrs: nextAttrs }).run();
    }
    const galleryInfo: GalleryReuseInfo | undefined = active.galleryInfo;
    if (galleryInfo?.galleryId) {
      imageScope?.remember({
        url: galleryInfo.src,
        alt: active.alt || galleryInfo.title || '',
        source: galleryInfo.sourceUrl || galleryInfo.sourceTitle || '',
        gallery: galleryInfo,
      });
    } else {
      const saved = imageScope?.lookup(active.src).attachment;
      const mergedNote: ArticleImage | undefined = active.imageNotes
        ? { ...active.imageNotes, alt: active.alt || active.imageNotes.alt || '', caption: active.caption || '' }
        : saved?.staged?.image
          ? { ...saved.staged.image, alt: active.alt || saved.staged.image.alt || '', caption: active.caption || '' }
          : undefined;
      if (saved) {
        imageScope?.remember({
          ...saved,
          alt: active.alt || '',
          source: mergedNote?.sourceUrl || mergedNote?.sourceTitle || active.imageSource || saved.source,
          ...(saved.staged ? {
            staged: {
              ...saved.staged,
              alt: active.alt || '',
              source: mergedNote?.sourceUrl || mergedNote?.sourceTitle || active.imageSource || saved.staged.source,
              ...(mergedNote ? { image: { ...mergedNote, assetId: saved.staged.id } } : {}),
            },
          } : {}),
        });
      }
    }
    onClose();
  };
  const save = () => {
    if (!target || !attrs) return;
    if (target.type === 'image') { applyImageNode(); return; }
    if (target.editor.isDestroyed || anchor.current.invalid) return setError('当前内容已关闭或移除，请重新选择。');
    const range = { from: anchor.current.from, to: anchor.current.to };
    const position = anchor.current.position;
    const count = target.type === 'wikiInline' ? inlineLabels[attrs.kind] ? ({ ruby: 3, abbr: 2, time: 2, 'zh-variant': 3, 'wiki-link': 2 } as Record<string, number>)[attrs.kind] || 1 : attrs.args.length : 0;
    const nextAttrs = structuredClone(attrs);
    delete nextAttrs.pendingNested;
    if (target.type === 'wikiInline') nextAttrs.args = attrs.args.slice(0, count).filter((arg: string, index: number) => attrs.kind !== 'ruby' || index < 2 || arg);
    if (target.type === 'wikiInline' && !attrs.args[0]?.trim()) return setError('请填写文字或公式。');
    if (target.type === 'wikiInline' && inlineLabels[attrs.kind] && !['math', 'wiki-link'].includes(attrs.kind) && nextAttrs.args.some((arg: string) => /[{}\r\n]/.test(arg))) return setError('特殊格式的文字不能包含大括号或换行，请改用正文。');
    if (target.type === 'wikiInline' && inlineLabels[attrs.kind] && !['math', 'wiki-link'].includes(attrs.kind) && !renderInlineShortcode(attrs.kind, nextAttrs.args)) return setError('请补全该格式需要的内容。');
    if (target.type === 'wikiInline' && attrs.kind === 'wiki-link' && (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(attrs.args[0] || '') || /[\]\r\n]/.test(attrs.args[1] || ''))) return setError('请选择词条，显示文字不能包含方括号或换行。');
    if (target.type === 'link' && !safeUrl(attrs.href)) return setError('请填写 HTTPS 链接或以 / 开头的站内地址。');
    if (target.type === 'wikiBlock') {
      const data = attrs.data;
      if (['details', 'media-switcher'].includes(data.type) && /[{}\r\n]/.test(data.title || '')) return setError('标题不能包含大括号或换行。');
      if (data.type === 'lyrics' && (!data.rows?.length || !validLyricsTiming(data.rows) || data.rows.some((row: any) => !(row.units?.length ? row.units.map((unit: any) => unit.original).join('') : row.original)?.trim()))) return setError('歌词不能为空；时间戳需使用 00:01.000 格式，并按时间递增。');
      if (data.type === 'media' && !resolveMediaEmbed(data.provider, data.url)) return setError('媒体链接无法识别，请检查平台和链接。');
      if (data.type === 'media-switcher' && (!data.title?.trim() || data.items.length < 2 || data.items.some((item: any) => !resolveMediaEmbed(item.provider, item.url)))) return setError('请填写标题，并提供至少两个有效媒体链接。');
      if(data.type==='speech'){if(!documentSpeechRoles(target.editor).some(r=>r.id===data.roleId))return setError('请先添加并选择有效的发言角色。');try{speechMarkdown(data.roleId,data.text||'');}catch(e:any){return setError(e.message);}}
      if (data.type === 'details' && !data.title?.trim()) return setError('请填写折叠标题。');
      nextAttrs.data.locale = locale;
    }
    if (target.type === 'link') {
      const chain = target.editor.chain().focus();
      if (range.from === range.to || attrs.text !== target.attrs.text) chain.insertContentAt(range, { type: 'text', text: attrs.text || attrs.href, marks: [{ type: 'link', attrs: { href: attrs.href } }] }).run();
      else chain.setTextSelection(range).setLink({ href: attrs.href }).run();
    } else if (position !== undefined) {
      const node = target.editor.state.doc.nodeAt(position);
      if (!node || node.type.name !== target.type) return setError('该内容的位置已改变，请重新选择。');
      target.editor.chain().focus().command(({ tr }) => { tr.setNodeMarkup(position!, undefined, { ...node.attrs, ...nextAttrs }); return true; }).run();
    } else target.editor.chain().focus().insertContentAt(range, { type: target.type, attrs: nextAttrs, ...(target.type === 'wikiInline' ? { marks: target.editor.state.doc.resolve(range.from).marks().map(mark => mark.toJSON()) } : {}) }).run();
    onClose();
  };
  const removeEffect = () => {
    if (!target || !attrs || nestedPending) return;
    if (target.editor.isDestroyed || anchor.current.invalid) return setError('当前内容已关闭或移除，请重新选择。');
    const { position, from, to } = anchor.current;
    if (target.type === 'wikiInline') {
      if (position !== undefined) {
        if (!removeInlineEffect(target.editor, position, attrs, resolveTitle)) return setError('该内容的位置已改变，请重新选择。');
      } else if (JSON.stringify(attrs) !== JSON.stringify(target.attrs) || from === to) {
        const marks = target.editor.state.doc.resolve(from).marks();
        const node = target.editor.schema.nodes.wikiInline.create(attrs, null, marks);
        const plain = inlineWithoutEffect(target.editor, node, attrs, resolveTitle);
        target.editor.view.dispatch(closeHistory(target.editor.state.tr).replaceWith(from, to, plain));
      }
    } else if (target.type === 'wikiBlock') {
      if (position !== undefined) {
        if (!removeBlockEffect(target.editor, position, attrs.data, locale)) return setError('此内容无法转换为普通段落。');
      } else {
        const plain = blockWithoutEffect(target.editor, attrs.data, locale);
        if (!plain) return;
        target.editor.view.dispatch(closeHistory(target.editor.state.tr).replaceWith(from, to, plain));
      }
    } else if (target.type === 'link') {
      if (attrs.text !== target.attrs.text || from === to) {
        const marks = target.editor.state.doc.resolve(from).marks().filter(mark => mark.type.name !== 'link');
        target.editor.view.dispatch(closeHistory(target.editor.state.tr).replaceWith(from, to, attrs.text ? target.editor.schema.text(attrs.text, marks) : []));
      } else target.editor.chain().setTextSelection({ from, to }).unsetLink().run();
    }
    onClose(); target.editor.view.focus();
  };
  const removeLabel = target?.type === 'wikiInline' ? attrs.kind === 'wiki-link' ? '取消词条链接' : '取消特殊效果' : target?.type === 'link' ? '移除链接' : target?.type === 'wikiBlock' ? ({ details: '取消折叠', lyrics: '转为普通歌词', media: '转为普通链接', 'media-switcher': '展开为平台链接', math: '转为普通文字' } as Record<string, string>)[attrs?.data?.type] : undefined;
  const title = target?.type === 'wikiInline' ? inlineLabels[attrs?.kind] || '特殊语法' : target?.type === 'wikiBlock' ? blockLabels[attrs?.data?.type] || 'Wiki 内容' : target?.type === 'image' ? '图片与来源' : '链接';
  if (!target) return null;

  const currentImageLookup = target.type === 'image' && attrs?.src ? imageScope?.lookup(attrs.src) : undefined;
  const isGallerySelected = Boolean(attrs?.galleryInfo?.galleryId || currentImageLookup?.attachment?.gallery?.galleryId || currentImageLookup?.image?.galleryId);
  const currentMediaNote: ArticleImage = {
    author: '',
    sourceTitle: '',
    sourceUrl: '',
    rightsBasis: '',
    rightsEvidence: '',
    syncToGallery: false,
    ...(currentImageLookup?.image || {}),
    ...(attrs?.galleryInfo ? {
      galleryId: attrs.galleryInfo.galleryId,
      src: attrs.galleryInfo.src,
      author: attrs.galleryInfo.author || '',
      sourceTitle: attrs.galleryInfo.sourceTitle || '',
      sourceUrl: attrs.galleryInfo.sourceUrl || '',
      rightsBasis: attrs.galleryInfo.rightsBasis || 'official',
      rightsEvidence: '',
    } : {}),
    ...(attrs?.imageNotes || {}),
    alt: attrs?.alt || '',
    caption: attrs?.caption || '',
  };
  const showStructuredRights = Boolean(
    imageScope && (
      isGallerySelected ||
      isPrivateEntryAssetUrl(attrs?.src || '') ||
      isPrivateArticleAssetUrl(attrs?.src || '') ||
      String(attrs?.src || '').startsWith('/images/novel-prototype/') ||
      Boolean(currentImageLookup?.attachment?.staged)
    ),
  );

  return <section ref={root} className="wiki-node-editor" aria-label={`编辑${title}`} contentEditable={false}><header className="wiki-node-editor-heading"><h3>{target.position === undefined ? '添加' : '编辑'}{title}</h3><p>{target?.type === 'wikiBlock' && attrs?.data?.type === 'lyrics' ? '原文、注音、译文和校时在这里一起编辑。' : '完成后应用到正文；取消会保留原来的内容。'}</p></header>
    <div className="wiki-node-editor-fields" key={target?.range.from + '-' + target?.type + '-' + target?.position}>{attrs && target ? target.type === 'wikiInline' ? <InlineFields attrs={attrs} setAttrs={setAttrs} /> : target.type === 'wikiBlock' ? <DomainFields editor={target.editor} attrs={attrs} setAttrs={setAttrs} onNestedPending={setNestedPending} locale={locale} /> : target.type === 'image' ? <FieldGroup>
      <Tabs value={imageTab} onValueChange={v => setImageTab(v as any)}>
        <TabsList className="w-full">
          <TabsTrigger value="upload" className="flex-1">上传 / 微调</TabsTrigger>
          <TabsTrigger value="gallery" className="flex-1">公共图库直选</TabsTrigger>
          <TabsTrigger value="link" className="flex-1">站内素材 / 链接</TabsTrigger>
        </TabsList>
        <TabsContent value="upload" className="space-y-3 pt-2">
          {imageScope ? (
            <Suspense fallback={<p role="status">正在准备上传界面…</p>}>
              <ImageUploader
                key={target.range.from + ':' + target.type}
                source={attrs.imageSource ?? currentImageLookup?.attachment?.source ?? ''}
                image={currentMediaNote}
                currentUrl={attrs.src}
                dark={document.documentElement.classList.contains('dark')}
                onBusy={setUploading}
                onUploaded={asset => {
                  if (activeTarget.current !== target) return;
                  setAttrs((current: any) => ({
                    ...current,
                    src: asset.url,
                    alt: current.alt || asset.alt || '',
                    width: null,
                    height: null,
                    galleryInfo: asset.gallery || undefined,
                    imageSource: current.imageSource ?? asset.source,
                    imageNotes: asset.staged?.image || current.imageNotes,
                  }));
                  toast.success(asset.gallery ? '已复用公共图库原图，点击完成编辑插入正文。' : '图片已暂存至 R2，点击完成编辑插入正文。');
                }}
              />
            </Suspense>
          ) : null}
        </TabsContent>
        <TabsContent value="gallery" className="pt-2">
          <PublicGalleryPicker
            selectedUrl={attrs.src}
            onSelect={picked => {
              const next = {
                ...attrs,
                src: picked.url,
                alt: attrs.alt || picked.alt,
                width: null,
                height: null,
                galleryInfo: picked.gallery,
                imageNotes: undefined,
              };
              if (target.position === undefined) {
                applyImageNode(next);
                toast.success('已从公共图库一键插入正文（已自动继承版权信息）');
              } else {
                setAttrs(next);
                toast.success('已切换为公共图库图片，点击「完成编辑」应用');
              }
            }}
          />
        </TabsContent>
        <TabsContent value="link" className="space-y-3 pt-2">
          <details><summary className="wiki-link-picker-heading">从站内词条封面选择</summary><EntrySearch imagesOnly onSelect={entry => setAttrs({ ...attrs, src: entry.image || '', alt: entry.title, caption: '站内词条：' + entry.title, galleryInfo: undefined })} /></details>
          <TextField label="图片地址" value={attrs.src || ''} onChange={src => setAttrs({ ...attrs, src, galleryInfo: undefined })} placeholder="https://… 或 /images/…" />
        </TabsContent>
      </Tabs>

      {safeUrl(attrs.src) ? <img className="wiki-dialog-image-preview" src={previewAssetUrl(attrs.src)} alt={attrs.alt || '所选图片预览'} /> : null}

      <ChoiceField
        label="排版尺寸"
        value={normalizeImageSize(attrs.size)}
        onChange={size => setAttrs({ ...attrs, size, ...(size !== 'default' ? { width: null, height: null } : {}) })}
        options={[
          ['compact', '小图居中（适合图标、局部截图）'],
          ['default', '标准居中（正文默认）'],
          ['wide', '宽幅强调（适合大图、舞台横照）'],
          ['float-right', '右侧悬浮配文（桌面端文字环绕）'],
        ]}
      />
      <TextField label="图片内容描述（alt）" value={attrs.alt || ''} onChange={alt => setAttrs({ ...attrs, alt })} description="图片无法加载时显示，也帮助无障碍读者理解画面内容。" />
      <TextField label="图片下方的图注（可选）" value={attrs.caption || ''} onChange={caption => setAttrs({ ...attrs, caption })} multiline description="显示在正文图片下方；也可在画布中直接点击图注修改。" />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="右下角署名角标（可选）" value={attrs.credit || ''} onChange={credit => setAttrs({ ...attrs, credit })} placeholder="例如 © KAMITSUBAKI STUDIO" />
        <TextField label="署名角标链接（可选）" value={attrs.creditUrl || ''} onChange={creditUrl => setAttrs({ ...attrs, creditUrl })} placeholder="https://…" />
      </div>
      {attrs.width ? <Button variant="outline" size="sm" onClick={() => setAttrs({ ...attrs, width: null, height: null })}>恢复图片原始大小</Button> : null}

      {showStructuredRights && imageScope ? (
        <>
          <Separator />
          <MediaRightsFields
            value={currentMediaNote}
            onChange={next => setAttrs({ ...attrs, imageNotes: next })}
            scopeKey={imageScope.key}
            locale={imageScope.locale}
            authorName={imageScope.authorName}
            documentTitle={imageScope.documentTitle}
            readonlyGallery={isGallerySelected}
            showSyncToGallery
          />
        </>
      ) : null}
    </FieldGroup> : <FieldGroup><details><summary className="wiki-link-picker-heading">选择 Wiki 词条链接</summary><EntrySearch onSelect={entry => { if (entry.url) setAttrs({ ...attrs, href: entry.url, text: entry.title }); else setError('这个旧词条暂时没有可用的阅读链接。'); }} /></details><TextField label="链接地址" value={attrs.href || ''} onChange={href => setAttrs({ ...attrs, href })} /><TextField label="显示文字" value={attrs.text || ''} onChange={text => setAttrs({ ...attrs, text })} /></FieldGroup> : null}</div>
    {error ? <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert> : null}
    {nestedPending ? <p role="status">请先完成说明内的内容编辑。</p> : null}{removeLabel ? <p className="wiki-node-editor-help">取消效果会保留已填写的正文，可通过撤销恢复。</p> : null}<Separator /><footer className="wiki-node-editor-actions">{removeLabel ? <Button variant="ghost" className="mr-auto" disabled={uploading || nestedPending} onClick={removeEffect}>{removeLabel}</Button> : null}<Button variant="outline" onClick={onClose}>取消编辑</Button><Button disabled={uploading || nestedPending} onClick={save}>{uploading ? '正在保存图片…' : '完成编辑'}</Button></footer>
  </section>;
}
