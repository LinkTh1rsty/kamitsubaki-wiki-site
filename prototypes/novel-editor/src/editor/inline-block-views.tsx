import { useEffect, useRef, useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import {
  ArrowDown, ArrowUp, ChevronDown, ChevronRight, Clock, FileText, Music2,
  Pencil, Play, Plus, Sigma, Trash2, Tv, Ungroup, UserRound, X,
} from 'lucide-react';
import katex from 'katex';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SpeechBlockPreview, SpeechRoleSelect } from '@/components/speech-tools';
import { ensureSpeechRoleId } from '@/lib/speech-editor';
import { InlineNestedEditor } from './inline-nested-editor';
import { editorFetch as fetch, previewHTML, restoreBrowserImages } from '@/lib/editor-host';
import { resolveMediaEmbed } from '../../../../src/lib/mediaEmbed.mjs';
import { formatLyricTimestamp, parseLyricsBatch, validLyricsTiming } from '../../../../src/lib/editorLyrics.mjs';
import { sampleEditorPlayback } from '../../../../src/lib/editorPlaybackClock.mjs';
import { removeBlockEffect } from '@/lib/wiki-effects';
import { PlatformBadgeIcon } from '@/components/brand-assets';
import type { WikiBlockData } from '@/lib/wiki-document';

const PROVIDERS: [string, string][] = [
  ['youtube', 'YouTube'],
  ['bilibili', 'Bilibili'],
  ['spotify', 'Spotify'],
  ['apple-music', 'Apple Music'],
  ['netease', '网易云音乐'],
  ['qq-music', 'QQ 音乐'],
];

const MATH_TEMPLATES: [string, string][] = [
  ['x^2 + y^2 = 1', '平方和'],
  ['\\frac{a}{b}', '分数'],
  ['\\sqrt{x}', '平方根'],
  ['\\sum_{i=1}^{n} x_i', '求和'],
];

function MediaPlayerCard({ provider, url, caption }: { provider: string; url: string; caption?: string }) {
  const [playing, setPlaying] = useState(false);
  const media = resolveMediaEmbed(provider, url);
  if (playing && media) {
    return (
      <iframe
        src={media.src}
        title={caption || media.label}
        className="wiki-media-frame"
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        loading="lazy"
      />
    );
  }
  return (
    <div className="wiki-media-placeholder">
      <Play aria-hidden="true" />
      <strong>{caption || media?.label || '点击右上角粘贴官方媒体链接'}</strong>
      <p>{media ? '点击播放官方平台内容' : '支持 YouTube / Bilibili / Spotify / Apple Music / 网易云 / QQ 音乐'}</p>
      {media ? (
        <Button size="sm" variant="secondary" onClick={() => setPlaying(true)}>
          <Play data-icon="inline-start" />
          播放
        </Button>
      ) : null}
    </div>
  );
}

function PreservedAsyncPreview({ source }: { source: string }) {
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/__novel/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        await restoreBrowserImages(source);
        if (!controller.signal.aborted) setHtml(previewHTML(result.html));
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError('保留块预览暂不可用，原内容已完整保护。');
      });
    return () => controller.abort();
  }, [source]);
  return html ? (
    <div
      className="wiki-preserved-preview"
      onErrorCapture={(event) => {
        const img = event.target;
        if (img instanceof HTMLImageElement && img.closest('.wiki-speech-avatar')) img.hidden = true;
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <p className="text-xs text-muted-foreground">{error || '正在读取保留内容…'}</p>
  );
}

function InlineLyricsEditor({
  rows,
  onChange,
}: {
  rows: any[];
  onChange: (nextRows: any[]) => void;
}) {
  const [batchOpen, setBatchOpen] = useState(false);
  const [batch, setBatch] = useState('');
  const [layout, setLayout] = useState('original-only');
  const [importError, setImportError] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);

  const changeRow = (index: number, patch: any) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const importBatch = () => {
    try {
      const imported = parseLyricsBatch(batch, { layout }).rows;
      const isStarter = rows.length === 1 && rows[0].original === '歌词' && !rows[0].time && !rows[0].translation;
      const next = isStarter ? imported : [...rows, ...imported];
      if (!validLyricsTiming(next)) throw new Error('时间戳需要按顺序递增');
      onChange(next);
      setBatch('');
      setImportError('');
      setBatchOpen(false);
    } catch {
      setImportError('请检查歌词行数、译文配对或时间戳顺序。');
    }
  };

  const sampleTime = () => {
    const sample = sampleEditorPlayback(audioRef.current ? [audioRef.current] : [], []);
    return sample ? formatLyricTimestamp(sample.seconds, 3) : null;
  };

  return (
    <div className="wiki-inline-lyrics-editor" onMouseDown={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-border/60">
        <Button type="button" size="xs" variant="outline" onClick={() => setBatchOpen((v) => !v)}>
          {batchOpen ? '收起批量导入' : '批量粘贴歌词 / LRC'}
        </Button>
        <label className="wiki-audio-pick-btn">
          <span>加载音频校时</span>
          <input
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                setAudioUrl(URL.createObjectURL(file));
                setPlaying(false);
              }
            }}
          />
        </label>
        {audioUrl ? (
          <audio
            ref={audioRef}
            controls
            src={audioUrl}
            className="h-8 max-w-60"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
          />
        ) : null}
      </div>

      {batchOpen ? (
        <div className="space-y-2 rounded-md border border-border/70 bg-muted/40 p-2.5 my-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">粘贴格式：</span>
            <select
              className="wiki-inline-mini-select"
              value={layout}
              onChange={(event) => setLayout(event.target.value)}
            >
              <option value="original-only">每行一句原文</option>
              <option value="alternating">原文和译文交替</option>
              <option value="auto">自动识别 LRC 时间戳</option>
            </select>
          </div>
          <textarea
            className="wiki-inline-mini-textarea"
            rows={4}
            placeholder="一行一句，或直接粘贴 [00:12.340] 歌词…"
            value={batch}
            onChange={(event) => setBatch(event.target.value)}
          />
          {importError ? <p className="text-xs text-destructive">{importError}</p> : null}
          <div className="flex justify-end">
            <Button type="button" size="xs" disabled={!batch.trim()} onClick={importBatch}>
              导入歌词行
            </Button>
          </div>
        </div>
      ) : null}

      <div className="space-y-2 pt-2">
        {rows.map((row, index) => (
          <div key={index} className="wiki-lyric-edit-row">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums">第 {index + 1} 行</span>
              <div className="flex items-center gap-1">
                {playing ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const t = sampleTime();
                      if (t) changeRow(index, { time: t });
                    }}
                  >
                    <Clock className="size-3" data-icon="inline-start" />打点
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`删除第 ${index + 1} 行`}
                  onClick={() => onChange(rows.filter((_, i) => i !== index))}
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <input
                type="text"
                className="wiki-inline-mini-input"
                placeholder="原文"
                value={row.original || ''}
                onChange={(e) => changeRow(index, { original: e.target.value })}
              />
              <input
                type="text"
                className="wiki-inline-mini-input"
                placeholder="译文（可选）"
                value={row.translation || ''}
                onChange={(e) => changeRow(index, { translation: e.target.value })}
              />
              <input
                type="text"
                className="wiki-inline-mini-input"
                placeholder="振假名（可选）"
                value={row.kana || ''}
                onChange={(e) => changeRow(index, { kana: e.target.value })}
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  className="wiki-inline-mini-input flex-1"
                  placeholder="罗马字（可选）"
                  value={row.romaji || ''}
                  onChange={(e) => changeRow(index, { romaji: e.target.value })}
                />
                <input
                  type="text"
                  className="wiki-inline-mini-input w-24 tabular-nums"
                  placeholder="00:00.000"
                  value={row.time || ''}
                  onChange={(e) => changeRow(index, { time: e.target.value })}
                />
              </div>
            </div>
          </div>
        ))}
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => onChange([...rows, { original: '', kana: '', romaji: '', translation: '', time: '' }])}
        >
          <Plus className="size-3" data-icon="inline-start" />添加一行歌词
        </Button>
      </div>
    </div>
  );
}

/**
 * In-place interactive block renderer for all Wiki domain blocks.
 * - Details & Speech: truly editable inline right inside the canvas (zero modal, zero async preview flicker).
 * - Math / Media / Media-Switcher / Lyrics: collapsible inline configuration right inside the block.
 * - Never hijacks the right inspector and never locks global navigation.
 */
export function InlineBlockView(props: NodeViewProps) {
  const data = props.node.attrs.data as WikiBlockData;
  const [openDetails, setOpenDetails] = useState(true);
  const [speechRolePanelOpen, setSpeechRolePanelOpen] = useState(false);
  const [editing, setEditing] = useState(() => {
    if (data.type === 'media' && !data.url) return true;
    if (data.type === 'media-switcher' && !(data.items || []).some((item: any) => item?.url)) return true;
    return false;
  });

  const patchData = (patch: Partial<WikiBlockData>) => {
    props.updateAttributes({
      data: { ...data, ...patch },
      edited: true,
    });
  };

  if (data.type === 'speech-roles') {
    return <NodeViewWrapper className="speech-registry-node" contentEditable={false} aria-hidden="true" />;
  }

  // 1. Speech block: clean reader-identical two-column dialogue, click byline or hover pill to edit speaker
  if (data.type === 'speech') {
    const insertNextSpeech = () => {
      const pos = props.getPos();
      if (typeof pos !== 'number') return;
      const nextRoleId = ensureSpeechRoleId(props.editor, String(data.roleId || ''));
      const insertAt = pos + props.node.nodeSize;
      props.editor
        .chain()
        .focus()
        .insertContentAt(insertAt, {
          type: 'wikiBlock',
          attrs: {
            data: { type: 'speech', roleId: nextRoleId, text: '' },
            source: '',
            edited: true,
          },
        })
        .run();
    };
    return (
      <NodeViewWrapper
        className="speech-editor-block speech-editor-block--seamless"
        contentEditable={false}
        data-wiki-block="speech"
        data-role-open={speechRolePanelOpen || undefined}
      >
        <div className="wiki-speech-float-actions" onMouseDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="wiki-speech-float-btn"
            aria-expanded={speechRolePanelOpen}
            title="切换或编辑发言角色"
            onClick={() => setSpeechRolePanelOpen((prev) => !prev)}
          >
            <UserRound className="size-3" />
            <span>{speechRolePanelOpen ? '收起角色' : '角色'}</span>
          </button>
          <button
            type="button"
            className="wiki-speech-float-btn"
            title="在下方插入下一段对谈（多角色自动轮换）"
            onClick={insertNextSpeech}
          >
            <Plus className="size-3" />
            <span>下一段</span>
          </button>
          <button
            type="button"
            className="wiki-speech-float-btn wiki-speech-float-btn--danger"
            aria-label="删除对谈发言块"
            title="删除此段发言"
            onClick={() => props.deleteNode()}
          >
            <Trash2 className="size-3" />
          </button>
        </div>

        <div
          className="wiki-speech-seamless-wrap"
          onClick={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('.wiki-speech-byline') && !target.closest('a')) {
              e.stopPropagation();
              setSpeechRolePanelOpen((prev) => !prev);
            }
          }}
        >
          <SpeechBlockPreview editor={props.editor} roleId={data.roleId}>
            <InlineNestedEditor
              value={String(data.text || '')}
              locale={data.locale || 'zh'}
              placeholder="直接输入角色发言内容…"
              onChange={(text) => patchData({ text })}
            />
          </SpeechBlockPreview>
        </div>

        {speechRolePanelOpen ? (
          <div className="wiki-speech-role-popover" onMouseDown={(e) => e.stopPropagation()}>
            <div className="wiki-speech-role-popover-head">
              <span>发言角色设置</span>
              <button
                type="button"
                className="wiki-speech-float-btn"
                aria-label="关闭角色设置"
                onClick={() => setSpeechRolePanelOpen(false)}
              >
                <X className="size-3" />
              </button>
            </div>
            <SpeechRoleSelect
              editor={props.editor}
              value={data.roleId || ''}
              onChange={(roleId) => patchData({ roleId })}
            />
          </div>
        ) : null}
      </NodeViewWrapper>
    );
  }

  // 2. Details (Toggle) block: Notion-like inline title + direct nested editor inside
  if (data.type === 'details') {
    const unwrapDetails = () => {
      const pos = props.getPos();
      if (typeof pos === 'number') {
        removeBlockEffect(props.editor, pos);
      }
    };
    return (
      <NodeViewWrapper className="wiki-inline-details-block" contentEditable={false} data-wiki-block="details" data-open={openDetails || undefined}>
        <div className="wiki-inline-details-head" onMouseDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="wiki-details-chevron"
            aria-expanded={openDetails}
            aria-label={openDetails ? '收起折叠内容' : '展开折叠内容'}
            onClick={() => setOpenDetails((v) => !v)}
          >
            {openDetails ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
          <input
            type="text"
            className="wiki-details-title-input"
            aria-label="折叠标题"
            placeholder="折叠说明标题…"
            value={String(data.title || '')}
            onChange={(event) => patchData({ title: event.target.value })}
          />
          <div className="wiki-details-actions">
            <Button type="button" size="icon-xs" variant="ghost" title="取消折叠并展开为正文" aria-label="展开为正文" onClick={unwrapDetails}>
              <Ungroup className="size-3.5" />
            </Button>
            <Button type="button" size="icon-xs" variant="ghost" title="删除折叠块" aria-label="删除折叠块" onClick={() => props.deleteNode()}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>
        {openDetails ? (
          <div className="wiki-inline-details-body">
            <InlineNestedEditor
              value={String(data.text || '')}
              locale={data.locale || 'zh'}
              placeholder="在此输入折叠说明正文…"
              onChange={(text) => patchData({ text })}
            />
          </div>
        ) : null}
      </NodeViewWrapper>
    );
  }

  // 3. Display Math block: live KaTeX + click to edit LaTeX right in place
  if (data.type === 'math') {
    return (
      <NodeViewWrapper className="wiki-domain-block wiki-inline-block-card" contentEditable={false} data-wiki-block="math">
        <div className="wiki-block-header">
          <span>
            <Sigma className="size-3.5" aria-hidden="true" />
            独立数学公式
          </span>
          <div className="flex items-center gap-1">
            <Button type="button" size="xs" variant="ghost" onClick={() => setEditing((v) => !v)}>
              <Pencil className="size-3" data-icon="inline-start" />
              {editing ? '完成' : '编辑公式'}
            </Button>
            <Button type="button" size="icon-xs" variant="ghost" aria-label="删除公式块" onClick={() => props.deleteNode()}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>
        {editing ? (
          <div className="p-3 border-b border-border/60 space-y-2 bg-muted/25" onMouseDown={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap gap-1.5">
              {MATH_TEMPLATES.map(([tex, label]) => (
                <button
                  key={label}
                  type="button"
                  className="wiki-image-pill-btn"
                  onClick={() => patchData({ text: tex })}
                >
                  {label}
                </button>
              ))}
            </div>
            <textarea
              className="wiki-inline-mini-textarea font-mono text-xs"
              rows={2}
              autoFocus
              placeholder="输入 LaTeX，例如 x^2 + y^2 = 1"
              value={String(data.text || '')}
              onChange={(event) => patchData({ text: event.target.value })}
            />
          </div>
        ) : null}
        <div
          className="wiki-block-preview cursor-pointer"
          onClick={() => setEditing(true)}
          title="点击直接编辑公式"
        >
          <div
            className="wiki-math"
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(String(data.text || ''), {
                displayMode: data.display !== false,
                throwOnError: false,
                trust: false,
              }),
            }}
          />
        </div>
      </NodeViewWrapper>
    );
  }

  // 4. Media & Media-Switcher blocks
  if (data.type === 'media' || data.type === 'media-switcher') {
    const isSwitcher = data.type === 'media-switcher';
    const items = Array.isArray(data.items) ? data.items : [];
    const detectProvider = (url: string, fallback: string) =>
      PROVIDERS.find(([provider]) => resolveMediaEmbed(provider, url))?.[0] || fallback;

    return (
      <NodeViewWrapper className="wiki-domain-block wiki-inline-block-card" contentEditable={false} data-wiki-block={data.type}>
        <div className="wiki-block-header">
          <span>
            {isSwitcher ? (
              <Tv className="size-3.5" aria-hidden="true" />
            ) : (
              <PlatformBadgeIcon platform={data.provider} url={data.url} className="size-3.5" colored />
            )}
            {isSwitcher ? `多平台媒体切换${data.title ? ` · ${data.title}` : ''}` : '官方媒体嵌入'}
          </span>
          <div className="flex items-center gap-1">
            <Button type="button" size="xs" variant="ghost" onClick={() => setEditing((v) => !v)}>
              <Pencil className="size-3" data-icon="inline-start" />
              {editing ? '完成' : '配置链接'}
            </Button>
            <Button type="button" size="icon-xs" variant="ghost" aria-label="删除媒体块" onClick={() => props.deleteNode()}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>

        {editing ? (
          <div className="p-3 border-b border-border/60 space-y-2.5 bg-muted/25" onMouseDown={(e) => e.stopPropagation()}>
            {!isSwitcher ? (
              <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2">
                <select
                  className="wiki-inline-mini-select"
                  value={data.provider || 'youtube'}
                  onChange={(e) => patchData({ provider: e.target.value })}
                >
                  {PROVIDERS.map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
                <input
                  type="url"
                  className="wiki-inline-mini-input"
                  placeholder="粘贴 YouTube / Bilibili / Spotify / 网易云链接（自动识别平台）"
                  value={String(data.url || '')}
                  onChange={(e) => {
                    const url = e.target.value;
                    patchData({ url, provider: detectProvider(url, data.provider || 'youtube') });
                  }}
                />
                <input
                  type="text"
                  className="wiki-inline-mini-input sm:col-span-2"
                  placeholder="媒体说明（可选）"
                  value={String(data.caption || '')}
                  onChange={(e) => patchData({ caption: e.target.value })}
                />
              </div>
            ) : (
              <div className="space-y-2">
                <input
                  type="text"
                  className="wiki-inline-mini-input w-full"
                  placeholder="合集标题（如：视听资料）"
                  value={String(data.title || '')}
                  onChange={(e) => patchData({ title: e.target.value })}
                />
                {items.map((item: any, idx: number) => (
                  <div key={idx} className="grid grid-cols-[120px_1fr_auto] gap-1.5 items-center">
                    <select
                      className="wiki-inline-mini-select"
                      value={item.provider || 'youtube'}
                      onChange={(e) => {
                        const next = items.map((entry: any, i: number) => (i === idx ? { ...entry, provider: e.target.value } : entry));
                        patchData({ items: next });
                      }}
                    >
                      {PROVIDERS.map(([code, label]) => (
                        <option key={code} value={code}>{label}</option>
                      ))}
                    </select>
                    <input
                      type="url"
                      className="wiki-inline-mini-input"
                      placeholder="粘贴官方链接"
                      value={String(item.url || '')}
                      onChange={(e) => {
                        const url = e.target.value;
                        const next = items.map((entry: any, i: number) =>
                          i === idx ? { ...entry, url, provider: detectProvider(url, entry.provider || 'youtube') } : entry,
                        );
                        patchData({ items: next });
                      }}
                    />
                    <div className="flex gap-0.5">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={idx === 0}
                        aria-label="上移"
                        onClick={() => {
                          const next = [...items];
                          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                          patchData({ items: next });
                        }}
                      >
                        <ArrowUp className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={idx === items.length - 1}
                        aria-label="下移"
                        onClick={() => {
                          const next = [...items];
                          [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                          patchData({ items: next });
                        }}
                      >
                        <ArrowDown className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={items.length <= 2}
                        aria-label="删除"
                        onClick={() => patchData({ items: items.filter((_: any, i: number) => i !== idx) })}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={items.length >= 6}
                  onClick={() => patchData({ items: [...items, { provider: 'youtube', url: '' }] })}
                >
                  <Plus className="size-3" data-icon="inline-start" />添加平台
                </Button>
              </div>
            )}
          </div>
        ) : null}

        <div className="wiki-block-preview">
          {isSwitcher ? (
            <Tabs defaultValue="0">
              <TabsList variant="line">
                {items.map((item: any, index: number) => (
                  <TabsTrigger value={String(index)} key={index} className="gap-1.5">
                    <PlatformBadgeIcon platform={item.provider} url={item.url} className="size-3.5" colored />
                    <span>{PROVIDERS.find(([code]) => code === item.provider)?.[1] || item.provider}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
              {items.map((item: any, index: number) => (
                <TabsContent value={String(index)} key={index}>
                  <MediaPlayerCard key={item.url} provider={item.provider} url={item.url} caption={item.caption || data.title} />
                </TabsContent>
              ))}
            </Tabs>
          ) : (
            <MediaPlayerCard key={data.url} provider={data.provider} url={data.url} caption={data.caption} />
          )}
        </div>
      </NodeViewWrapper>
    );
  }

  // 5. Lyrics timeline block
  if (data.type === 'lyrics') {
    const rows = Array.isArray(data.rows) ? data.rows : [];
    return (
      <NodeViewWrapper className="wiki-domain-block wiki-inline-block-card" contentEditable={false} data-wiki-block="lyrics">
        <div className="wiki-block-header">
          <span>
            <Music2 className="size-3.5" aria-hidden="true" />
            双语歌词时间轴 · {rows.length} 行
          </span>
          <div className="flex items-center gap-1">
            <Button type="button" size="xs" variant="ghost" onClick={() => setEditing((v) => !v)}>
              <Pencil className="size-3" data-icon="inline-start" />
              {editing ? '完成' : '编辑歌词'}
            </Button>
            <Button type="button" size="icon-xs" variant="ghost" aria-label="删除歌词块" onClick={() => props.deleteNode()}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>
        {editing ? (
          <div className="p-3 border-b border-border/60 bg-muted/20">
            <InlineLyricsEditor rows={rows} onChange={(nextRows) => patchData({ rows: nextRows })} />
          </div>
        ) : (
          <div className="wiki-block-preview">
            <div className="wiki-lyrics">
              {rows.map((row: any, index: number) => (
                <div className="wiki-lyric-row" key={index}>
                  <span className="wiki-timestamp tabular-nums">{row.units?.[0]?.time || row.time || '—'}</span>
                  <div>
                    <p>
                      {(row.units?.length ? row.units : [row]).map((unit: any, unitIndex: number) => (
                        <ruby key={unitIndex}>
                          {unit.original}
                          {unit.kana ? <rt>{unit.kana}</rt> : null}
                          {unit.romaji ? <rt className="roma">{unit.romaji}</rt> : null}
                        </ruby>
                      ))}
                    </p>
                    {row.translation ? <p className="wiki-lyric-translation">{row.translation}</p> : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </NodeViewWrapper>
    );
  }

  // 6. Preserved legacy HTML / custom syntax block (byte-exact protection)
  return (
    <NodeViewWrapper className="wiki-domain-block" contentEditable={false} data-wiki-block="preserved">
      <div className="wiki-block-header">
        <span>
          <FileText className="size-3.5" aria-hidden="true" />
          历史保留内容（原字节保真）
        </span>
        <Button type="button" size="icon-xs" variant="ghost" aria-label="删除保留块" onClick={() => props.deleteNode()}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <div className="wiki-block-preview">
        <PreservedAsyncPreview source={String(props.node.attrs.source || data.text || '')} />
      </div>
    </NodeViewWrapper>
  );
}
