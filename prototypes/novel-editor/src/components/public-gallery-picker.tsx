import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Search, CheckCircle2, ImageIcon } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { searchPublicGallery, type PublicGalleryItem } from '@/lib/media-workbench-client';
import type { GalleryReuseInfo } from '@/lib/review-attachments';

const BASIS_LABELS: Record<string, string> = {
  official: '官方公开',
  original: '原创摄影',
  authorized: '已获授权',
};

export function PublicGalleryPicker({
  onSelect,
  selectedUrl,
}: {
  onSelect: (item: { url: string; alt: string; gallery: GalleryReuseInfo }) => void;
  selectedUrl?: string;
}) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<PublicGalleryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (keyword: string, offset = 0, append = false) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const result = await searchPublicGallery({ q: keyword, offset, signal: controller.signal });
      if (controller.signal.aborted) return;
      setItems((prev) => (append ? [...prev, ...result.items] : result.items));
      setTotal(result.total);
      setNextOffset(result.nextOffset);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '公共图库读取失败');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(query, 0, false);
    }, query ? 240 : 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [query, load]);

  return (
    <div className="wiki-gallery-picker">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索角色、活动、标题或关键词…"
            aria-label="搜索公共图片库"
            className="pl-8"
          />
        </div>
        <span className="text-xs text-muted-foreground whitespace-nowrap">共 {total} 张</span>
      </div>
      <p className="wiki-node-editor-help">
        点选公共图库中已审核图片可直接插入正文，自动继承版权与来源信息，无需重复上传或填写授权。
      </p>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      {loading && !items.length ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          正在加载公共图库…
        </div>
      ) : !items.length ? (
        <div className="flex flex-col items-center justify-center gap-1 py-8 text-xs text-muted-foreground">
          <ImageIcon className="size-5 opacity-60" />
          <span>未找到匹配的公共图库图片</span>
        </div>
      ) : (
        <div className="wiki-gallery-picker-grid">
          {items.map((item) => {
            const active = selectedUrl === item.src;
            return (
              <button
                key={item.id}
                type="button"
                className="wiki-gallery-picker-card"
                data-selected={active || undefined}
                onClick={() =>
                  onSelect({
                    url: item.src,
                    alt: item.title || item.character || '公共图库配图',
                    gallery: {
                      galleryId: item.id,
                      src: item.src,
                      title: item.title,
                      author: item.author,
                      sourceTitle: item.sourceTitle,
                      sourceUrl: item.sourceUrl,
                      rightsBasis: item.rightsBasis || 'official',
                      width: item.width,
                      height: item.height,
                    },
                  })
                }
              >
                <div className="wiki-gallery-picker-thumb">
                  <img src={item.thumbnail || item.src} alt={item.title || item.id} loading="lazy" />
                  {active ? (
                    <span className="wiki-gallery-picker-check" aria-label="当前已选">
                      <CheckCircle2 className="size-4" />
                    </span>
                  ) : null}
                </div>
                <div className="wiki-gallery-picker-meta">
                  <strong title={item.title || item.id}>{item.title || item.character || item.id}</strong>
                  <div className="flex flex-wrap items-center gap-1">
                    {item.rightsBasis ? (
                      <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                        {BASIS_LABELS[item.rightsBasis] || item.rightsBasis}
                      </Badge>
                    ) : null}
                    {item.author ? <span className="truncate text-[11px] text-muted-foreground">{item.author}</span> : null}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {nextOffset !== null ? (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void load(query, nextOffset, true)}
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" data-icon="inline-start" /> : null}
            加载更多图库图片
          </Button>
        </div>
      ) : null}
    </div>
  );
}
