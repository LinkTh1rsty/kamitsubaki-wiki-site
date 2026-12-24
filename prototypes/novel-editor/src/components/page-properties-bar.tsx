import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ImagePlus, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { WikiMetadata } from '@/lib/wiki-document';
import { previewAssetUrl } from '@/lib/editor-host';
import { entityCompleteness } from '../../../../src/lib/entityCompleteness.mjs';
import { EntityTypeIcon } from './brand-assets';
import { entityTypeLabels } from './properties-panel';

const PAGE_PROPS_PREF_KEY = 'kamitsubaki-workbench:show-page-props';

/**
 * Optional Notion-style inline page properties strip tucked directly below the title.
 * Shows cover thumbnail, entity type, live completeness score, tags, and summary
 * with one-click jump into the full right-hand Properties inspector.
 */
export function PagePropertiesBar({
  metadata,
  isNewDraft = false,
  onEditField,
}: {
  metadata: WikiMetadata;
  isNewDraft?: boolean;
  onEditField: (field?: string) => void;
}) {
  const [expanded, setExpanded] = useState(() => {
    if (isNewDraft) return false;
    try {
      return localStorage.getItem(PAGE_PROPS_PREF_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (isNewDraft) {
      setExpanded(false);
    } else {
      try {
        setExpanded(localStorage.getItem(PAGE_PROPS_PREF_KEY) !== 'false');
      } catch {
        setExpanded(true);
      }
    }
  }, [isNewDraft]);

  const toggle = () => {
    setExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PAGE_PROPS_PREF_KEY, String(next));
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  };

  const articleMode = metadata.entityType === 'editorial-article';
  const typeLabel = entityTypeLabels[metadata.entityType] || (articleMode ? '文章' : '词条');
  const coverUrl = String(metadata?.presentation?.image || metadata?.image || '').trim();
  const tags: string[] = Array.isArray(metadata.tags) ? metadata.tags.filter(Boolean) : [];
  const summary = String(metadata.summary || '').trim();

  const completeness = useMemo(() => {
    if (articleMode) return null;
    try {
      return entityCompleteness(metadata as any);
    } catch {
      return null;
    }
  }, [articleMode, metadata]);

  return (
    <div className="wiki-page-props-bar" data-expanded={expanded || undefined}>
      <div className="wiki-page-props-head">
        <button
          type="button"
          className="wiki-page-props-toggle"
          aria-expanded={expanded}
          onClick={toggle}
        >
          {expanded ? <ChevronDown className="size-3.5 opacity-60" /> : <ChevronRight className="size-3.5 opacity-60" />}
          <span className="wiki-page-props-type">
            <EntityTypeIcon type={metadata.entityType} className="size-3.5" />
            <span>{typeLabel}</span>
          </span>
          {metadata.id ? <code className="wiki-page-props-id">{metadata.id}</code> : null}
          {completeness ? (
            <span className="wiki-page-props-score tabular-nums" data-tier={completeness.tier}>
              <Sparkles className="size-3" aria-hidden="true" />
              完备度 {completeness.score}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          className="wiki-page-props-edit-btn"
          onClick={() => onEditField()}
        >
          <SlidersHorizontal className="size-3" aria-hidden="true" />
          <span>编辑属性</span>
        </button>
      </div>

      {expanded ? (
        <div className="wiki-page-props-body">
          {!articleMode ? (
            <button
              type="button"
              className="wiki-page-props-cover"
              title={coverUrl ? '点击更换封面图' : '点击设置封面图'}
              onClick={() => onEditField(metadata.schemaVersion === 2 ? 'presentation.image' : 'image')}
            >
              {coverUrl ? (
                <img src={previewAssetUrl(coverUrl)} alt="词条封面" />
              ) : (
                <span className="wiki-page-props-cover-empty">
                  <ImagePlus className="size-4 opacity-55" />
                  <small>设封面</small>
                </span>
              )}
            </button>
          ) : null}

          <div className="wiki-page-props-meta">
            <button
              type="button"
              className="wiki-page-props-summary"
              data-empty={!summary || undefined}
              onClick={() => onEditField('summary')}
            >
              {summary || '补充一句话简介，显示在词条卡片与悬停预览中…'}
            </button>

            <div className="wiki-page-props-tags">
              {tags.slice(0, 5).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="wiki-page-props-tag"
                  onClick={() => onEditField('tags')}
                >
                  #{tag}
                </button>
              ))}
              {tags.length > 5 ? (
                <span className="text-[11px] text-muted-foreground tabular-nums">+{tags.length - 5}</span>
              ) : null}
              {!articleMode && tags.length === 0 ? (
                <button
                  type="button"
                  className="wiki-page-props-add-tag"
                  onClick={() => onEditField('tags')}
                >
                  + 添加标签
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
