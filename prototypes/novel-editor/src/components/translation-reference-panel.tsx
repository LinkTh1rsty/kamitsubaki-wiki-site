import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Globe, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { editorFetch as fetch } from '@/lib/editor-host';
import {
  loadTranslationReference,
  translationReferenceTargets,
} from '../../../../src/lib/editorTranslationReference.mjs';
import { importMarkdown } from '../../../../src/lib/visualEditor.mjs';

const LOCALE_LABELS: Record<string, string> = {
  zh: '简体中文',
  ja: '日本語',
  en: 'English',
};

type ReferenceBlock = {
  index: number;
  type: string;
  text: string;
  level?: number;
};

type LoadedRef = {
  status: 'ready' | 'missing' | 'error' | 'unavailable';
  locale: string;
  path: string;
  title?: string;
  blocks?: ReferenceBlock[];
};

function parseLocalMarkdownToBlocks(markdown: string, path: string, locale: string): LoadedRef {
  try {
    const collection = path.split('/')[2] || '';
    const imported = importMarkdown(markdown, collection, path);
    const blocks: ReferenceBlock[] = (imported.blocks || []).map((block: any, index: number) => {
      const text =
        block.text ??
        block.title ??
        block.caption ??
        (block.type === 'table'
          ? (block.rows || []).map((r: string[]) => r.join(' | ')).join('\n')
          : block.type === 'lyrics'
            ? (block.rows || []).map((r: any) => [r.original, r.translation].filter(Boolean).join(' / ')).join('\n')
            : '');
      return {
        index,
        type: String(block.type || 'paragraph'),
        text: String(text || '').trim(),
        level: block.level ? Number(block.level) : undefined,
      };
    });
    return {
      status: 'ready',
      locale,
      path,
      title: String(imported.meta?.name || imported.meta?.title || imported.meta?.id || ''),
      blocks: blocks.filter((b) => b.text),
    };
  } catch {
    return { status: 'error', locale, path };
  }
}

export function TranslationReferencePanel({
  currentPath,
  expectedEntityId,
  onOpenLocalePath,
}: {
  currentPath: string;
  expectedEntityId?: string;
  onOpenLocalePath?: (path: string) => void;
}) {
  const targets = useMemo(() => translationReferenceTargets(currentPath), [currentPath]);
  const [selectedLocale, setSelectedLocale] = useState<string>(() => targets[0]?.locale || 'ja');
  const [loaded, setLoaded] = useState<LoadedRef | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (targets.length && !targets.some((t) => t.locale === selectedLocale)) {
      setSelectedLocale(targets[0].locale);
    }
  }, [targets, selectedLocale]);

  useEffect(() => {
    const target = targets.find((t) => t.locale === selectedLocale);
    if (!target) {
      setLoaded(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoaded(null);

    const run = async () => {
      // First try local workbench source endpoint (works seamlessly in local dev & site host)
      try {
        const res = await fetch('/__novel/source?path=' + encodeURIComponent(target.path), {
          signal: controller.signal,
        });
        if (res.ok) {
          const payload = await res.json();
          if (typeof payload?.source === 'string' && !controller.signal.aborted) {
            setLoaded(parseLocalMarkdownToBlocks(payload.source, target.path, target.locale));
            return;
          }
        }
        if (res.status === 404 && !controller.signal.aborted) {
          setLoaded({ status: 'missing', locale: target.locale, path: target.path });
          return;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }

      // Fallback to published static editor-source bucket
      const result: any = await loadTranslationReference(currentPath, target.locale, {
        fetcher: fetch as any,
        signal: controller.signal,
        expectedEntityId,
      } as any);
      if (controller.signal.aborted) return;
      if (result.status === 'ready') {
        setLoaded({
          status: 'ready',
          locale: target.locale,
          path: target.path,
          title: result.title,
          blocks: (result.blocks || []).filter((b: any) => b.text),
        });
      } else if (result.status === 'missing') {
        setLoaded({ status: 'missing', locale: target.locale, path: target.path });
      } else if (result.status !== 'aborted') {
        setLoaded({ status: 'error', locale: target.locale, path: target.path });
      }
    };

    void run().finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [currentPath, selectedLocale, targets, expectedEntityId]);

  const copyBlock = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((prev) => (prev === idx ? null : prev)), 1500);
      toast.success('已复制参考段落', { id: 'ref-copy' });
    } catch {
      toast.error('无法访问剪贴板');
    }
  };

  if (!targets.length) {
    return (
      <div className="wiki-ref-panel">
        <div className="wiki-ref-empty">
          <Globe className="size-5 opacity-45" aria-hidden="true" />
          <strong>暂无可对照的其他语言版本</strong>
          <p>打开已有站内多语言词条后，可在这里并排查阅该词条的日文、英文或中文已发布原文。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="wiki-ref-panel">
      <div className="wiki-ref-head">
        <div className="wiki-left-locale-group" role="tablist" aria-label="对照语言">
          {targets.map((target) => (
            <button
              key={target.locale}
              type="button"
              role="tab"
              aria-selected={selectedLocale === target.locale}
              data-active={selectedLocale === target.locale || undefined}
              className="wiki-left-locale-btn"
              onClick={() => setSelectedLocale(target.locale)}
            >
              {LOCALE_LABELS[target.locale] || target.locale}
            </button>
          ))}
        </div>

        {loaded?.status === 'ready' && onOpenLocalePath ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-[11px] shrink-0"
            title="直接打开该语言版本进行编辑"
            onClick={() => onOpenLocalePath(loaded.path)}
          >
            <ExternalLink className="size-3" data-icon="inline-start" />
            去编辑
          </Button>
        ) : null}
      </div>

      {loading ? (
        <div className="wiki-ref-empty" role="status">
          <Loader2 className="size-4 animate-spin" />
          <p>正在读取 {LOCALE_LABELS[selectedLocale] || selectedLocale} 原文…</p>
        </div>
      ) : loaded?.status === 'missing' ? (
        <div className="wiki-ref-empty">
          <strong>尚无 {LOCALE_LABELS[selectedLocale] || selectedLocale} 版本</strong>
          <p>该词条目前还没有已发布的 {LOCALE_LABELS[selectedLocale] || selectedLocale} 文本。</p>
        </div>
      ) : loaded?.status === 'error' ? (
        <div className="wiki-ref-empty">
          <strong>暂时无法读取对照原文</strong>
          <p>请检查网络连接后重试。</p>
        </div>
      ) : loaded?.status === 'ready' ? (
        <div className="wiki-ref-content" lang={loaded.locale}>
          {loaded.title ? <h3 className="wiki-ref-title">{loaded.title}</h3> : null}
          <div className="wiki-ref-blocks">
            {(loaded.blocks || []).map((block) => (
              <div key={block.index} className="wiki-ref-block" data-type={block.type} data-level={block.level}>
                <div className="wiki-ref-block-text">{block.text}</div>
                <button
                  type="button"
                  className="wiki-ref-copy-btn"
                  aria-label="复制此段原文"
                  title="复制此段原文"
                  onClick={() => void copyBlock(block.text, block.index)}
                >
                  {copiedIdx === block.index ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
