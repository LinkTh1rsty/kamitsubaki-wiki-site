import { workbenchText as t } from '@/lib/workbench-copy';
import {
  editorFetch as fetch,
  editorHost,
  previewAssetUrl,
  previewHTML,
  restoreBrowserImages,
} from '@/lib/editor-host';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, Loader2 } from 'lucide-react';
import { Alert, AlertDescription } from './ui/alert';
import { ReaderInfoBox } from './reader-info-box';
import { KamitsubakiLongWatermark, PlatformBadgeIcon } from './brand-assets';
import { entityTypeLabels } from './properties-panel';
import { metadataDisplayLabel } from '@/lib/metadata-guide';
import type { WikiMetadata } from '@/lib/wiki-document';
import type { entityInfoModel } from '../../../../src/lib/entityInfoModel.mjs';
import { entityCompleteness } from '../../../../src/lib/entityCompleteness.mjs';
import { enhanceReader } from '../../../../src/lib/readerEnhancements.mjs';
import { initializeReaderInteractions } from '../../../../src/lib/readerInteractions.mjs';
import { initWikiPreviews } from '../../../../src/lib/wikiPreviews';

type RenderedPreview = {
  html: string;
  previews: Record<string, any>;
  metadata: WikiMetadata;
  info: ReturnType<typeof entityInfoModel>;
  missing: string[];
  version: number;
};

type TocHeading = { id: string; text: string; depth: number };

const LOCALE_LABELS: Record<string, string> = {
  zh: '简体中文',
  'zh-tw': '繁體中文',
  'zh-hk': '繁體中文',
  ja: '日本語',
  en: 'English',
};

const TIER_LABELS: Record<string, string> = {
  complete: '完整',
  good: '良好',
  brief: '简略',
  stub: '待补全',
};

async function jsonRequest(url: string, options: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, options);
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('阅读预览服务暂时无法连接，不影响正文编辑与本地保存。');
  }
  const raw = await response.text();
  let body: any = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  if (!response.ok || !body || typeof body !== 'object') {
    const msg = typeof body?.error === 'string' ? body.error : body?.error?.message;
    throw new Error(msg || '阅读预览服务暂时无法连接，不影响正文编辑与本地保存。');
  }
  return body;
}

export function PreviewPane({
  source,
  title,
  compact = false,
  split = false,
  debounceMs = 0,
}: {
  source: string;
  title: string;
  compact?: boolean;
  split?: boolean;
  debounceMs?: number;
}) {
  const [rendered, setRendered] = useState<RenderedPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [headings, setHeadings] = useState<TocHeading[]>([]);
  const [activeHeading, setActiveHeading] = useState('');
  const renderSequence = useRef(0);
  const scrollRef = useRef<HTMLElement>(null);
  const previewRoot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setError('');
      setLoading(true);
      jsonRequest('/__novel/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source }),
        signal: controller.signal,
      })
        .then(async (result) => {
          await restoreBrowserImages(source);
          if (!controller.signal.aborted) {
            setRendered({
              ...result,
              html: previewHTML(result.html),
              version: ++renderSequence.current,
            });
          }
        })
        .catch((err) => {
          if (err.name !== 'AbortError') setError(err.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [source, debounceMs]);

  useEffect(() => {
    if (!rendered || !previewRoot.current) return;
    const root = previewRoot.current;
    let active = true;
    document.documentElement.classList.add('has-js');
    enhanceReader(root, rendered.metadata.locale || 'zh');

    const siteOrigin = (editorHost()?.siteOrigin || 'https://kamitsubaki.wiki').replace(/\/$/, '');
    root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
      if (!link.getAttribute('href')?.startsWith('#')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        if (link.getAttribute('href')?.startsWith('/')) {
          link.href = siteOrigin + link.getAttribute('href');
        }
      }
    });

    // Extract h2/h3 headings to build identical in-reader TOC navigation
    const nextHeadings: TocHeading[] = [];
    root.querySelectorAll<HTMLElement>('h2, h3').forEach((el, idx) => {
      if (!el.id) el.id = `preview-sec-${idx + 1}`;
      nextHeadings.push({
        id: el.id,
        text: (el.textContent || '').trim(),
        depth: el.tagName === 'H2' ? 2 : 3,
      });
    });
    setHeadings(nextHeadings);
    setActiveHeading(nextHeadings[0]?.id || '');

    const stopInteractions = initializeReaderInteractions(root);
    const previews = Object.fromEntries(
      Object.entries(rendered.previews || {}).map(([id, preview]) => [
        id,
        { ...preview, url: preview.url?.startsWith('/') ? siteOrigin + preview.url : preview.url },
      ]),
    );
    const stopPreviews = initWikiPreviews(root, previews);
    import('../../../../src/scripts/mediaSwitcher.js').then((module) => {
      if (active) (module.initializeMediaSwitchers as (root: ParentNode) => void)(root);
    });

    return () => {
      active = false;
      stopInteractions();
      stopPreviews();
    };
  }, [rendered]);

  const meta = rendered?.metadata || {};
  const article = meta.entityType === 'editorial-article';
  const romanized = String(meta.romanizedName || meta.romanizedTitle || '').trim();
  const coverSrc = String(meta?.presentation?.image || meta?.image || '').trim();
  const localeCode = String(meta.locale || 'zh');
  const typeLabel = entityTypeLabels[String(meta.entityType || '')] || (article ? '文章' : '词条');
  const sources: any[] = Array.isArray(meta.sources) ? meta.sources.filter(Boolean) : [];
  const permanentArchive = meta.lifecycle?.archive?.mode === 'permanent';

  const completeness = useMemo(() => {
    if (!rendered || article || compact) return null;
    try {
      return entityCompleteness(meta as any);
    } catch {
      return null;
    }
  }, [rendered, article, compact, meta]);

  // Apply entity-specific theme accent exactly like EntityArticle.astro
  const themeStyle = useMemo(() => {
    const theme = meta.theme;
    if (!theme || typeof theme !== 'object') return undefined;
    const style: Record<string, string> = {};
    if (theme.accentColor) style['--wiki-accent-color'] = String(theme.accentColor);
    if (theme.mutedColor) style['--wiki-muted-color'] = String(theme.mutedColor);
    if (theme.surfaceColor) style['--wiki-surface-color'] = String(theme.surfaceColor);
    if (theme.highlightColor) style['--wiki-highlight-color'] = String(theme.highlightColor);
    return Object.keys(style).length ? (style as React.CSSProperties) : undefined;
  }, [meta.theme]);

  const scrollToHeading = (id: string) => {
    const target = previewRoot.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    const container = scrollRef.current;
    if (!target || !container) return;
    setActiveHeading(id);
    container.scrollTo({
      top: container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top - 28,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  if (compact) {
    return (
      <section className="wiki-review-reader reader-surface wiki-theme-shell" style={themeStyle}>
        {error ? (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : !rendered ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('正在读取阅读器预览…')}
          </p>
        ) : (
          <div className="wiki-preview-reader-layout" data-kind={article ? 'article' : 'entity'}>
            <div
              key={rendered.version}
              ref={previewRoot}
              onErrorCapture={(event) => {
                const image = event.target;
                if (image instanceof HTMLImageElement && image.closest('.wiki-speech-avatar')) image.hidden = true;
              }}
              className="wiki-reader wiki-prose wiki-artist-prose wiki-preview-prose"
              dangerouslySetInnerHTML={{ __html: rendered.html }}
            />
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      ref={scrollRef}
      className={`wiki-preview-pane reader-surface entity-reader wiki-theme-shell ${split ? 'wiki-preview-pane--split' : ''}`}
      style={themeStyle}
      aria-label="神椿 Wiki 同源阅读器预览"
    >
      {/* Subtle blurred cover artwork ambiance (matches Reader.astro) */}
      {coverSrc && !split ? (
        <div className="wiki-preview-artwork" aria-hidden="true">
          <img src={previewAssetUrl(coverSrc)} alt="" loading="lazy" />
        </div>
      ) : null}

      <div className="wiki-preview-inner">
        {/* Live Sync Indicator in Split Mode */}
        {split ? (
          <div className="wiki-split-preview-banner">
            <span>同源阅读器实时预览</span>
            {loading ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Loader2 className="size-3 animate-spin" />
                同步渲染中…
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground">与主站阅读页一致</span>
            )}
          </div>
        ) : null}

        {/* Identical WikiArticleHeader structure */}
        <header className="wiki-article-header wiki-preview-article-header">
          <div className="wiki-article-context">
            <nav aria-label="Breadcrumb" className="wiki-article-breadcrumb">
              <span>首页</span>
              <span aria-hidden="true">/</span>
              <span>{article ? '专栏文章' : '词条数据库'}</span>
              <span aria-hidden="true">/</span>
              <span>{typeLabel}</span>
            </nav>
            <span className="wiki-preview-locale-chip">{LOCALE_LABELS[localeCode] || localeCode}</span>
          </div>

          <div className="wiki-article-title-row">
            <div className="wiki-article-heading">
              <h1 className="wiki-page-title">{title || (article ? '未命名文章' : '未命名词条')}</h1>
              {romanized && romanized !== title ? <p>{romanized}</p> : null}
            </div>
          </div>

          {meta.summary ? <p className="wiki-article-description">{String(meta.summary)}</p> : null}
        </header>

        {meta.contentStatus === 'stub' ? (
          <div className="archive-notice archive-notice--stub">
            <span>待补全条目 · 欢迎补充更多官方资料与来源</span>
          </div>
        ) : null}

        {permanentArchive ? (
          <aside className="archive-notice">
            <span className="eyebrow">STATUS: PERMANENT OBSERVATION</span>
            <h2>永久观测归档条目</h2>
            {meta.lifecycle?.archive?.archiveNote ? <p>{String(meta.lifecycle.archive.archiveNote)}</p> : null}
          </aside>
        ) : null}

        {error ? (
          <div className="mt-5">
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        ) : !rendered ? (
          <div className="wiki-preview-loading" role="status">
            <Loader2 className="size-4 animate-spin" />
            <span>{t('正在加载主站同源阅读器预览…')}</span>
          </div>
        ) : (
          <div
            className="wiki-preview-grid"
            data-kind={article ? 'article' : 'entity'}
            data-has-toc={!split && headings.length > 0 ? 'true' : undefined}
            data-split={split ? 'true' : undefined}
          >
            {/* Left Sticky Reader TOC (Full Preview Mode) */}
            {!split && headings.length > 0 ? (
              <aside className="wiki-preview-toc" aria-label="章节目录">
                <div className="wiki-preview-toc-title">目录 · {headings.length}</div>
                <nav className="wiki-preview-toc-list">
                  {headings.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      className="wiki-preview-toc-item"
                      data-depth={h.depth}
                      data-active={activeHeading === h.id || undefined}
                      onClick={() => scrollToHeading(h.id)}
                    >
                      <span className="truncate">{h.text}</span>
                    </button>
                  ))}
                </nav>
              </aside>
            ) : null}

            {/* Center Article Prose */}
            <div className="wiki-preview-body-col">
              <article
                key={rendered.version}
                ref={previewRoot}
                onErrorCapture={(event) => {
                  const image = event.target;
                  if (image instanceof HTMLImageElement && image.closest('.wiki-speech-avatar')) image.hidden = true;
                }}
                className="wiki-reader wiki-prose wiki-artist-prose wiki-preview-prose"
                dangerouslySetInnerHTML={{ __html: rendered.html }}
              />

              {/* Identical Reference Sources Section */}
              {sources.length > 0 ? (
                <section className="wiki-preview-sources" aria-label="参考资料来源">
                  <h2>参考资料与来源 · {sources.length}</h2>
                  <ul>
                    {sources.map((src, idx) => (
                      <li key={idx}>
                        <PlatformBadgeIcon url={src.url} className="size-3.5 shrink-0 opacity-70 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          {src.url ? (
                            <a href={src.url} target="_blank" rel="noopener noreferrer">
                              <span>{src.title || src.url}</span>
                              <ArrowUpRight className="size-3 inline ml-1 opacity-65" />
                            </a>
                          ) : (
                            <span>{src.title || '未命名来源'}</span>
                          )}
                          {src.publisher || src.publishedAt ? (
                            <small>
                              {[src.publisher, src.publishedAt].filter(Boolean).join(' · ')}
                            </small>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <div className="wiki-preview-footer-mark">
                <KamitsubakiLongWatermark maxWidth={200} />
              </div>
            </div>

            {/* Right Sidebar: Identical EntityInfoBox + EntryCompleteness */}
            {!article && rendered.info ? (
              <aside className="wiki-preview-side-col">
                <ReaderInfoBox model={rendered.info} />
                {completeness ? (
                  <section className="wiki-preview-completeness" data-tier={completeness.tier}>
                    <div className="wiki-preview-completeness-kicker">ENTRY COMPLETENESS</div>
                    <div className="wiki-preview-completeness-row">
                      <strong className="tabular-nums">{completeness.score}</strong>
                      <span className="wiki-completeness-tier" data-tier={completeness.tier}>
                        {TIER_LABELS[completeness.tier] || completeness.tier}
                      </span>
                    </div>
                    <div className="wiki-completeness-track" aria-hidden="true">
                      <div
                        className="wiki-completeness-fill"
                        data-tier={completeness.tier}
                        style={{ width: `${Math.max(4, Math.min(100, completeness.score))}%` }}
                      />
                    </div>
                    {completeness.missing.length > 0 ? (
                      <p className="wiki-preview-completeness-hint">
                        建议补充：{completeness.missing.map((m) => metadataDisplayLabel(m.field)).join('、')}
                      </p>
                    ) : (
                      <p className="wiki-preview-completeness-hint">核心推荐资料已完整收录。</p>
                    )}
                  </section>
                ) : null}
              </aside>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
