import { useEffect, useMemo, useState } from 'react';
import { Command } from 'cmdk';
import {
  Clock, Cloud, Code2, Columns2, Download, Eye, FileInput, HardDrive, Images,
  Languages, Maximize2, MessageSquare, Moon, Search, Send, SlidersHorizontal, Sun, Trash2, Upload,
} from 'lucide-react';
import { EntityTypeIcon } from './brand-assets';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import type { CatalogEntry } from '../../server/local-api';
import type { VaultDraftRecord } from '@/lib/draft-vault';
import type { CloudDraftSummary } from '@/lib/cloud-sync';
import { documentTemplates, type DocumentTemplateType } from '@/lib/document-templates';
import { collectionLabels } from './library-sidebar';

const pinnedIds = ['kaf', 'vwp', 'rim', 'harusaruhi', 'isekaijoucho', 'koko'];

export function CommandPalette({
  open,
  onOpenChange,
  catalog,
  catalogLoading,
  locale,
  onLocaleChange,
  localDrafts,
  cloudDrafts,
  selectedPath,
  selectedKey,
  articleMode,
  dark,
  view,
  onSelectEntry,
  onSelectLocalDraft,
  onDeleteLocalDraft,
  onSelectCloudDraft,
  onCreateDocument,
  onToggleView,
  onOpenInspector,
  onOpenFind,
  onInsertSpeech,
  onOpenSpeechImport,
  onExport,
  onImport,
  onReview,
  onToggleTheme,
  onToggleFocusMode,
  focusMode = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  catalog: CatalogEntry[];
  catalogLoading: boolean;
  locale: string;
  onLocaleChange: (locale: string) => void;
  localDrafts: VaultDraftRecord[];
  cloudDrafts: CloudDraftSummary[];
  selectedPath: string;
  selectedKey: string;
  articleMode: boolean;
  dark: boolean;
  view: 'edit' | 'split' | 'source' | 'preview' | 'review';
  onSelectEntry: (entry: CatalogEntry) => void;
  onSelectLocalDraft: (draft: VaultDraftRecord) => void;
  onDeleteLocalDraft: (docKey: string) => void;
  onSelectCloudDraft: (draft: CloudDraftSummary) => void;
  onCreateDocument: (type: DocumentTemplateType, locale: string) => void;
  onToggleView: (target: 'edit' | 'split' | 'source' | 'preview') => void;
  onOpenInspector: (tab: 'outline' | 'properties' | 'media' | 'history' | 'reference') => void;
  onOpenFind?: () => void;
  onInsertSpeech?: () => void;
  onOpenSpeechImport?: () => void;
  onExport: () => void;
  onImport: () => void;
  onReview: () => void;
  onToggleTheme: () => void;
  onToggleFocusMode?: () => void;
  focusMode?: boolean;
}) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const filteredCatalog = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalog
      .filter(
        (entry) =>
          entry.locale === locale &&
          (!needle ||
            `${entry.title} ${entry.romanized || ''} ${entry.id}`.toLowerCase().includes(needle)),
      )
      .sort((a, b) => {
        const ai = pinnedIds.indexOf(a.id);
        const bi = pinnedIds.indexOf(b.id);
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.title.localeCompare(b.title, 'zh');
      })
      .slice(0, needle ? 40 : 12);
  }, [catalog, locale, query]);

  const runAndClose = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="wiki-cmdk-dialog p-0 gap-0 overflow-hidden sm:max-w-xl"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>快速切换文档与命令</DialogTitle>
          <DialogDescription>搜索词条、切换本机或云端草稿、新建文档或执行工作台操作。</DialogDescription>
        </DialogHeader>
        <Command label="全局命令与文档切换" shouldFilter={false} className="wiki-cmdk-root">
          <div className="wiki-cmdk-input-wrap">
            <Search className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="搜索词条、草稿、新建类型或操作… (ESC 关闭)"
              className="wiki-cmdk-input"
              autoFocus
            />
            {!articleMode ? (
              <div className="wiki-cmdk-locales" role="group" aria-label="筛选词条语言">
                {[
                  ['zh', '中'],
                  ['ja', '日'],
                  ['en', 'EN'],
                ].map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    className="wiki-cmdk-locale-btn"
                    data-active={locale === code || undefined}
                    onClick={() => onLocaleChange(code)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <Command.List className="wiki-cmdk-list">
            <Command.Empty className="wiki-cmdk-empty">没有找到匹配的词条或命令。</Command.Empty>

            {/* Quick workbench actions */}
            {!query.trim() || '检查投稿源码预览大纲属性配图历史导入导出主题对谈访谈对话发言'.includes(query.trim()) || /^[a-z]+$/i.test(query.trim()) ? (
              <Command.Group heading="工作台操作" className="wiki-cmdk-group">
                {onInsertSpeech ? (
                  <Command.Item
                    value="action-speech 插入对谈 访谈 对话 发言 speech dialogue interview"
                    className="wiki-cmdk-item"
                    onSelect={() => runAndClose(onInsertSpeech)}
                  >
                    <MessageSquare className="size-4" />
                    <span>插入对谈发言块</span>
                    <kbd className="wiki-cmdk-kbd">/对谈</kbd>
                  </Command.Item>
                ) : null}
                {onOpenSpeechImport ? (
                  <Command.Item
                    value="action-speech-import 批量导入对谈 访谈模板 对话导入 speech import"
                    className="wiki-cmdk-item"
                    onSelect={() => runAndClose(onOpenSpeechImport)}
                  >
                    <FileInput className="size-4" />
                    <span>批量导入对谈 / 访谈文本</span>
                  </Command.Item>
                ) : null}
                <Command.Item
                  value="action-review 检查与投稿 submit"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(onReview)}
                >
                  <Send className="size-4" />
                  <span>检查修改与投稿</span>
                  <kbd className="wiki-cmdk-kbd">投稿</kbd>
                </Command.Item>
                <Command.Item
                  value="action-source 源码 markdown source"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onToggleView(view === 'source' ? 'edit' : 'source'))}
                >
                  <Code2 className="size-4" />
                  <span>{view === 'source' ? '返回可视化正文' : '查看 / 编辑 Markdown 源码'}</span>
                </Command.Item>
                <Command.Item
                  value="action-preview 阅读页预览 preview"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onToggleView(view === 'preview' ? 'edit' : 'preview'))}
                >
                  <Eye className="size-4" />
                  <span>{view === 'preview' ? '返回编辑' : '主站同源阅读页预览'}</span>
                </Command.Item>
                <Command.Item
                  value="action-split 左右分屏预览 split live preview"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onToggleView(view === 'split' ? 'edit' : 'split'))}
                >
                  <Columns2 className="size-4" />
                  <span>{view === 'split' ? '退出左右分屏预览' : '开启左右分屏实时预览'}</span>
                </Command.Item>
                {onOpenFind ? (
                  <Command.Item
                    value="action-find 查找替换 replace search"
                    className="wiki-cmdk-item"
                    onSelect={() => runAndClose(onOpenFind)}
                  >
                    <Search className="size-4" />
                    <span>文内查找与批量替换</span>
                    <kbd className="wiki-cmdk-kbd">⌘F</kbd>
                  </Command.Item>
                ) : null}
                <Command.Item
                  value="action-reference 多语言对照翻译 translation reference"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onOpenInspector('reference'))}
                >
                  <Languages className="size-4" />
                  <span>打开多语言原文对照</span>
                </Command.Item>
                <Command.Item
                  value="action-media 配图总览 gallery images"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onOpenInspector('media'))}
                >
                  <Images className="size-4" />
                  <span>打开本文配图总览</span>
                </Command.Item>
                <Command.Item
                  value="action-history 历史快照时光机 history"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onOpenInspector('history'))}
                >
                  <Clock className="size-4" />
                  <span>打开版本历史与时光机</span>
                </Command.Item>
                <Command.Item
                  value="action-properties 属性 metadata"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onOpenInspector('properties'))}
                >
                  <SlidersHorizontal className="size-4" />
                  <span>打开文档属性面板</span>
                </Command.Item>
                <Command.Item
                  value="action-export 导出 export markdown"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(onExport)}
                >
                  <Download className="size-4" />
                  <span>导出 Markdown 备份</span>
                </Command.Item>
                <Command.Item
                  value="action-import 导入 import markdown"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(onImport)}
                >
                  <Upload className="size-4" />
                  <span>导入本地 Markdown 文件</span>
                </Command.Item>
                <Command.Item
                  value="action-focus 专注模式 隐藏侧栏 zen focus"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(() => onToggleFocusMode?.())}
                >
                  <Maximize2 className="size-4" />
                  <span>{focusMode ? '退出专注模式（恢复两侧栏）' : '进入专注写作模式（隐藏两侧栏）'}</span>
                  <kbd className="wiki-cmdk-kbd">⌘\</kbd>
                </Command.Item>
                <Command.Item
                  value="action-theme 深色浅色主题 theme dark light"
                  className="wiki-cmdk-item"
                  onSelect={() => runAndClose(onToggleTheme)}
                >
                  {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
                  <span>切换为{dark ? '浅色' : '深色'}主题</span>
                </Command.Item>
              </Command.Group>
            ) : null}

            {/* Cloud Drafts */}
            {cloudDrafts.length > 0 ? (
              <Command.Group heading="云端草稿（跨设备同步）" className="wiki-cmdk-group">
                {cloudDrafts
                  .filter(
                    (draft) =>
                      !query.trim() ||
                      `${draft.title} ${draft.path} ${draft.excerpt}`
                        .toLowerCase()
                        .includes(query.trim().toLowerCase()),
                  )
                  .slice(0, 8)
                  .map((draft) => (
                    <Command.Item
                      key={`cloud:${draft.path}`}
                      value={`cloud ${draft.title} ${draft.path}`}
                      className="wiki-cmdk-item"
                      onSelect={() => runAndClose(() => onSelectCloudDraft(draft))}
                    >
                      <Cloud className="size-4 text-emerald-500 shrink-0" />
                      <span className="truncate flex-1">{draft.title || '未命名草稿'}</span>
                      <span className="wiki-cmdk-meta">
                        v{draft.version} · {new Date(draft.updated).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
                      </span>
                    </Command.Item>
                  ))}
              </Command.Group>
            ) : null}

            {/* Local Drafts */}
            {localDrafts.length > 0 ? (
              <Command.Group heading="本机草稿箱" className="wiki-cmdk-group">
                {localDrafts
                  .filter(
                    (draft) =>
                      !query.trim() ||
                      `${draft.title} ${draft.path}`.toLowerCase().includes(query.trim().toLowerCase()),
                  )
                  .slice(0, 8)
                  .map((draft) => (
                    <Command.Item
                      key={`local:${draft.key}`}
                      value={`local ${draft.title} ${draft.key}`}
                      className="wiki-cmdk-item"
                      onSelect={() => runAndClose(() => onSelectLocalDraft(draft))}
                    >
                      <HardDrive className="size-4 text-muted-foreground shrink-0" />
                      <span className="truncate flex-1">
                        {draft.title || '未命名草稿'}
                        {draft.key === selectedKey ? '（当前）' : ''}
                      </span>
                      <span className="wiki-cmdk-meta">
                        {new Date(draft.savedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {draft.key !== selectedKey ? (
                        <button
                          type="button"
                          className="wiki-cmdk-inline-del"
                          aria-label={`删除本机草稿 ${draft.title}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onDeleteLocalDraft(draft.key);
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      ) : null}
                    </Command.Item>
                  ))}
              </Command.Group>
            ) : null}

            {/* New Document Templates */}
            <Command.Group heading="新建文档" className="wiki-cmdk-group">
              {documentTemplates
                .filter((tpl) => (articleMode ? tpl.type === 'editorial-article' : tpl.type !== 'editorial-article'))
                .filter(
                  (tpl) =>
                    !query.trim() ||
                    `新建 ${tpl.label} ${tpl.description} ${tpl.type}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                )
                .slice(0, query.trim() ? 10 : 4)
                .map((tpl) => (
                  <Command.Item
                    key={`new:${tpl.type}`}
                    value={`new ${tpl.label} ${tpl.type}`}
                    className="wiki-cmdk-item"
                    onSelect={() => runAndClose(() => onCreateDocument(tpl.type, locale))}
                  >
                    <EntityTypeIcon type={tpl.type} className="size-4 shrink-0 opacity-85" />
                    <span className="truncate flex-1">新建{tpl.label}</span>
                    <span className="wiki-cmdk-meta">{tpl.description.slice(0, 18)}</span>
                  </Command.Item>
                ))}
            </Command.Group>

            {/* Encyclopedia Catalog */}
            {!articleMode ? (
              <Command.Group
                heading={catalogLoading ? '正在读取全站词条库…' : query.trim() ? '匹配的站内词条' : '常用站内词条'}
                className="wiki-cmdk-group"
              >
                {filteredCatalog.map((entry) => (
                  <Command.Item
                    key={entry.path}
                    value={`entry ${entry.title} ${entry.id} ${entry.romanized || ''}`}
                    className="wiki-cmdk-item"
                    onSelect={() => runAndClose(() => onSelectEntry(entry))}
                  >
                    <EntityTypeIcon type={entry.collection} className="size-4 text-muted-foreground shrink-0" />
                    <span className="truncate flex-1">
                      {entry.title}
                      {selectedPath === entry.path ? '（当前）' : ''}
                    </span>
                    <span className="wiki-cmdk-meta">
                      {collectionLabels[entry.collection] || entry.collection}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
