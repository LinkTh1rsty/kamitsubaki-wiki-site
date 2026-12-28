import { memo, useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  FilePlus2,
  FileText,
  FlaskConical,
  HardDrive,
  Image as ImageIcon,
  Link2,
  ListTree,
  PanelLeftClose,
  Plus,
  Search,
  Trash2,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { editorHost } from '@/lib/editor-host';
import { workbenchText as t } from '@/lib/workbench-copy';
import { findTextMatches } from '@/lib/document-search';
import { scrollToSearchMatch, updateEditorSearchHighlight } from '@/editor/search-highlight';
import { documentTemplates, type DocumentTemplateType } from '@/lib/document-templates';
import type { CatalogEntry } from '../../server/local-api';
import type { VaultDraftRecord } from '@/lib/draft-vault';
import type { CloudDraftSummary } from '@/lib/cloud-sync';
import type { OutlineItem } from './properties-panel';
import { collectionLabels } from './library-sidebar';
import { EntityTypeIcon, KamitsubakiBrandWordmark } from './brand-assets';
import { HostNavigation } from './host-navigation';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Skeleton } from './ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

export type LeftSidebarTab = 'outline' | 'library' | 'drafts';

export type SidebarResourceItem = {
  label: string;
  kind: 'image' | 'media' | 'link';
  position: number;
  url?: string;
};

const pinnedIds = ['kaf', 'vwp', 'rim', 'harusaruhi', 'isekaijoucho', 'koko'];

function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return '';
  const delta = Date.now() - timestamp;
  if (delta < 60_000) return '刚刚';
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`;
  return new Date(timestamp).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

export const NavigationSidebar = memo(function NavigationSidebar({
  activeTab,
  onTabChange,
  onCollapse,
  onOpenPalette,
  editor,
  outline,
  activeOutline,
  resources,
  contentVersion,
  onNavigate,
  onRevealEdit,
  catalog,
  catalogLoading,
  catalogLocale,
  onCatalogLocaleChange,
  selectedPath,
  selectedKey,
  articleMode,
  localDrafts,
  cloudDrafts,
  charCount,
  onSelectEntry,
  onOpenDemo,
  onCreateDocument,
  onImportMarkdown,
  onSelectLocalDraft,
  onDeleteLocalDraft,
  onSelectCloudDraft,
}: {
  activeTab: LeftSidebarTab;
  onTabChange: (tab: LeftSidebarTab) => void;
  onCollapse: () => void;
  onOpenPalette: () => void;
  editor: Editor | null;
  outline: OutlineItem[];
  activeOutline: number | null;
  resources: SidebarResourceItem[];
  contentVersion: number;
  onNavigate: (position: number) => void;
  onRevealEdit: () => void;
  catalog: CatalogEntry[];
  catalogLoading: boolean;
  catalogLocale: string;
  onCatalogLocaleChange: (locale: string) => void;
  selectedPath: string;
  selectedKey: string;
  articleMode: boolean;
  localDrafts: VaultDraftRecord[];
  cloudDrafts: CloudDraftSummary[];
  charCount: number;
  onSelectEntry: (entry: CatalogEntry) => void;
  onOpenDemo: () => void;
  onCreateDocument: (type: DocumentTemplateType, locale: string) => void;
  onImportMarkdown: () => void;
  onSelectLocalDraft: (draft: VaultDraftRecord) => void;
  onDeleteLocalDraft: (docKey: string) => void;
  onSelectCloudDraft: (draft: CloudDraftSummary) => void;
}) {
  const [findQuery, setFindQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [catalogSearch, setCatalogSearch] = useState('');

  const matches = useMemo(
    () => (editor && findQuery ? findTextMatches(editor.state.doc, findQuery) : []),
    [editor, findQuery, contentVersion],
  );

  // Sync sidebar find query directly into live document highlight decorations
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (findQuery) {
      const clamped = matches.length ? ((matchIndex % matches.length) + matches.length) % matches.length : 0;
      updateEditorSearchHighlight(editor, { query: findQuery, caseSensitive: false, activeIndex: clamped });
    } else {
      updateEditorSearchHighlight(editor, { query: '' });
    }
  }, [editor, findQuery, matchIndex, matches.length]);

  const jumpMatch = (direction: number) => {
    if (!editor || !matches.length) return;
    const next = (matchIndex + direction + matches.length) % matches.length;
    setMatchIndex(next);
    updateEditorSearchHighlight(editor, { query: findQuery, caseSensitive: false, activeIndex: next });
    onRevealEdit();
    scrollToSearchMatch(editor, matches[next].from);
  };

  const filteredCatalog = useMemo(() => {
    const normalized = catalogSearch.trim().toLowerCase();
    return catalog
      .filter(
        (entry) =>
          entry.locale === catalogLocale &&
          (!normalized || `${entry.title} ${entry.romanized} ${entry.id}`.toLowerCase().includes(normalized)),
      )
      .sort((a, b) => {
        const ai = pinnedIds.indexOf(a.id);
        const bi = pinnedIds.indexOf(b.id);
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.title.localeCompare(b.title, 'zh');
      })
      .slice(0, normalized ? 80 : 32);
  }, [catalog, catalogLocale, catalogSearch]);

  const draftTotal = localDrafts.length + cloudDrafts.length;
  const readingMinutes = Math.max(1, Math.ceil(charCount / 400));
  const createTemplates = useMemo(
    () =>
      documentTemplates.filter((item) =>
        articleMode ? item.type === 'editorial-article' : item.type !== 'editorial-article',
      ),
    [articleMode],
  );

  return (
    <nav className="wiki-left-sidebar" aria-label={t('写作工作台导航')}>
      {/* 48px Brand Header — crisp official Kamitsubaki Wiki lockup */}
      <div className="wiki-left-brand">
        <div className="wiki-left-brand-copy">
          <KamitsubakiBrandWordmark height={26} />
          <span className="wiki-left-brand-badge">{articleMode ? '文章台' : '写作台'}</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="收起左侧导航栏"
          title="收起左侧导航栏 (⌘\\)"
          onClick={onCollapse}
        >
          <PanelLeftClose className="size-3.5" />
        </Button>
      </div>

      {/* Quick Command Search + New Document Action */}
      <div className="wiki-left-quickbar">
        <button
          type="button"
          className="wiki-left-cmd-trigger"
          aria-label="快速搜索词条与命令"
          onClick={onOpenPalette}
        >
          <Search className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
          <span className="truncate">搜索词条或命令…</span>
          <kbd className="wiki-kbd-chip">⌘K</kbd>
        </button>

        {articleMode ? (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="wiki-left-new-btn"
            aria-label="新建文章"
            title="新建文章"
            onClick={() => onCreateDocument('editorial-article', catalogLocale)}
          >
            <Plus className="size-4" />
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="wiki-left-new-btn"
                aria-label="新建词条"
                title="新建词条"
              >
                <Plus className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-44">
              <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                选择词条类型原地新建
              </DropdownMenuLabel>
              <DropdownMenuGroup>
                {createTemplates.map((tpl) => (
                  <DropdownMenuItem
                    key={tpl.type}
                    onSelect={() => onCreateDocument(tpl.type, catalogLocale)}
                  >
                    <EntityTypeIcon type={tpl.type} className="size-3.5 opacity-80" />
                    <span>{tpl.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Segmented 3-Tab Switch: Outline / Library / Drafts */}
      <div className="wiki-left-segment-wrap">
        <div className="wiki-left-segment" role="tablist" aria-label="左侧导航分区">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'outline'}
            data-active={activeTab === 'outline' || undefined}
            className="wiki-left-segment-btn"
            onClick={() => onTabChange('outline')}
          >
            <span>大纲</span>
            {outline.length > 0 ? <span className="wiki-left-segment-count">{outline.length}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'library'}
            data-active={activeTab === 'library' || undefined}
            className="wiki-left-segment-btn"
            onClick={() => onTabChange('library')}
          >
            <span>词条</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'drafts'}
            data-active={activeTab === 'drafts' || undefined}
            className="wiki-left-segment-btn"
            onClick={() => onTabChange('drafts')}
          >
            <span>草稿</span>
            {draftTotal > 0 ? <span className="wiki-left-segment-count">{draftTotal}</span> : null}
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="wiki-left-scroll">
        {activeTab === 'outline' ? (
          <div className="wiki-left-pane">
            {/* Inline Find in Document */}
            <div className="wiki-inline-find">
              <div className="wiki-inline-find-input">
                <Search className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <Input
                  aria-label="在正文中查找"
                  placeholder="文内查找并高亮…"
                  value={findQuery}
                  onChange={(event) => {
                    setFindQuery(event.target.value);
                    setMatchIndex(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      jumpMatch(event.shiftKey ? -1 : 1);
                    } else if (event.key === 'Escape' && findQuery) {
                      setFindQuery('');
                    }
                  }}
                />
                {findQuery ? (
                  <button
                    type="button"
                    className="wiki-prop-clear-search"
                    aria-label="清空查找高亮"
                    onClick={() => setFindQuery('')}
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </div>
              {findQuery ? (
                <div className="wiki-inline-find-bar">
                  <span className="text-[11px] text-muted-foreground tabular-nums" role="status">
                    {matches.length ? `${(matchIndex % matches.length) + 1} / ${matches.length}` : '无匹配'}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={!matches.length}
                      aria-label="上一处"
                      onClick={() => jumpMatch(-1)}
                    >
                      <ChevronLeft className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={!matches.length}
                      aria-label="下一处"
                      onClick={() => jumpMatch(1)}
                    >
                      <ChevronRight className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Chapter Outline */}
            <div className="wiki-left-section-head">
              <span className="inline-flex items-center gap-1.5">
                <ListTree className="size-3" aria-hidden="true" />
                章节大纲
              </span>
              <span className="tabular-nums">{outline.length} 节</span>
            </div>

            {outline.length > 0 ? (
              <div className="wiki-outline-tree" role="navigation" aria-label="文档章节">
                {outline.map((item, index) => {
                  const isActive = activeOutline === item.position;
                  return (
                    <button
                      key={`${item.position}:${index}`}
                      type="button"
                      className="wiki-outline-row"
                      data-active={isActive || undefined}
                      aria-current={isActive ? 'location' : undefined}
                      style={{ paddingLeft: 10 + Math.max(0, item.level - 2) * 12 }}
                      onClick={() => onNavigate(item.position)}
                    >
                      <span className="truncate">{item.text || '未命名章节'}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="wiki-left-empty">
                输入 <code>## </code> 或点击上方「标题」添加章节后，这里会自动同步大纲。
              </p>
            )}

            {/* In-Document Resources Quick Jump */}
            {resources.length > 0 ? (
              <div className="wiki-left-resources">
                <div className="wiki-left-section-head">
                  <span>文中素材定位</span>
                  <span className="tabular-nums">{resources.length}</span>
                </div>
                <div className="wiki-outline-tree">
                  {resources.slice(0, 24).map((item, idx) => (
                    <button
                      key={`${item.position}:${idx}`}
                      type="button"
                      className="wiki-left-resource-row"
                      onClick={() => onNavigate(item.position)}
                    >
                      {item.kind === 'image' ? (
                        <ImageIcon className="size-3.5 shrink-0 opacity-65" aria-hidden="true" />
                      ) : item.kind === 'media' ? (
                        <Tv className="size-3.5 shrink-0 opacity-65" aria-hidden="true" />
                      ) : (
                        <Link2 className="size-3.5 shrink-0 opacity-65" aria-hidden="true" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {activeTab === 'library' ? (
          <div className="wiki-left-pane">
            <div className="wiki-inline-find-input">
              <Search className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <Input
                aria-label="筛选词条库"
                placeholder="筛选词条名称 / 罗马字…"
                value={catalogSearch}
                onChange={(event) => setCatalogSearch(event.target.value)}
              />
            </div>

            <div className="wiki-left-locale-group" role="group" aria-label="词条语言">
              {(
                [
                  ['zh', '中文'],
                  ['ja', '日本語'],
                  ['en', 'EN'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="wiki-left-locale-btn"
                  data-active={catalogLocale === key || undefined}
                  aria-pressed={catalogLocale === key}
                  onClick={() => onCatalogLocaleChange(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {!editorHost() ? (
              <div className="wiki-left-group">
                <div className="wiki-left-section-head">
                  <span>功能示例</span>
                </div>
                <button
                  type="button"
                  className="wiki-left-entry-row"
                  data-active={selectedKey === 'demo' || undefined}
                  onClick={onOpenDemo}
                >
                  <FlaskConical className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">花譜 · 全功能示例</span>
                </button>
              </div>
            ) : null}

            <div className="wiki-left-section-head">
              <span>{catalogSearch.trim() ? '匹配词条' : '站内词条库'}</span>
              <span className="tabular-nums">{filteredCatalog.length}</span>
            </div>

            <div className="wiki-left-entry-list">
              {catalogLoading ? (
                Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-8 w-full rounded-md" />)
              ) : filteredCatalog.length > 0 ? (
                filteredCatalog.map((entry) => {
                  const isCurrent = selectedPath === entry.path;
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      className="wiki-left-entry-row"
                      data-active={isCurrent || undefined}
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={() => onSelectEntry(entry)}
                    >
                      <EntityTypeIcon type={entry.collection} className="size-3.5 shrink-0 opacity-65" />
                      <span className="truncate flex-1">{entry.title}</span>
                      <span className="wiki-left-entry-tag">
                        {collectionLabels[entry.collection] || entry.collection}
                      </span>
                    </button>
                  );
                })
              ) : (
                <p className="wiki-left-empty">没有找到匹配的词条。</p>
              )}
            </div>

            <div className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-start text-xs h-8"
                onClick={onImportMarkdown}
              >
                <Upload className="size-3.5" data-icon="inline-start" />
                导入本地 Markdown…
              </Button>
            </div>
          </div>
        ) : null}

        {activeTab === 'drafts' ? (
          <div className="wiki-left-pane">
            {cloudDrafts.length > 0 ? (
              <div className="wiki-left-group">
                <div className="wiki-left-section-head">
                  <span className="inline-flex items-center gap-1">
                    <Cloud className="size-3 text-primary" aria-hidden="true" />
                    云端跨设备草稿
                  </span>
                  <span className="tabular-nums">{cloudDrafts.length}</span>
                </div>
                <div className="wiki-left-entry-list">
                  {cloudDrafts.map((draft) => (
                    <button
                      key={draft.path}
                      type="button"
                      className="wiki-left-draft-row"
                      onClick={() => onSelectCloudDraft(draft)}
                    >
                      <Cloud className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] font-medium text-foreground">{draft.title}</div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          v{draft.version} · {formatRelativeTime(draft.updated)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="wiki-left-group">
              <div className="wiki-left-section-head">
                <span className="inline-flex items-center gap-1">
                  <HardDrive className="size-3" aria-hidden="true" />
                  本机草稿箱
                </span>
                <span className="tabular-nums">{localDrafts.length}</span>
              </div>
              {localDrafts.length > 0 ? (
                <div className="wiki-left-entry-list">
                  {localDrafts.map((draft) => {
                    const isCurrent = draft.key === selectedKey;
                    return (
                      <div
                        key={draft.key}
                        className="wiki-left-draft-row"
                        data-active={isCurrent || undefined}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectLocalDraft(draft)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onSelectLocalDraft(draft);
                          }
                        }}
                      >
                        <FileText className="size-3.5 shrink-0 opacity-65" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12.5px] font-medium text-foreground">
                            {draft.title || '未命名草稿'}
                          </div>
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            {isCurrent ? '正在编辑 · ' : ''}
                            {formatRelativeTime(draft.savedAt)}
                          </div>
                        </div>
                        {!isCurrent ? (
                          <button
                            type="button"
                            className="wiki-left-draft-del"
                            aria-label={`删除草稿 ${draft.title}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              onDeleteLocalDraft(draft.key);
                            }}
                          >
                            <Trash2 className="size-3" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="wiki-left-empty">编辑内容后会自动存入本机安全金库，刷新或断网也不会丢失。</p>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Quiet Footer: Host Links + Word Count Telemetry */}
      <div className="wiki-left-footer">
        {editorHost() ? (
          <div className="wiki-left-host-links">
            <HostNavigation />
          </div>
        ) : null}
        <div className="wiki-left-stats" aria-label="文档统计">
          <span className="tabular-nums">{charCount.toLocaleString('zh-CN')} 字</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">约 {readingMinutes} 分钟阅读</span>
        </div>
      </div>
    </nav>
  );
});
