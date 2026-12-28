import { SpeechImportDialog } from '@/components/speech-tools';
import { ensureSpeechRoleId } from '@/lib/speech-editor';
import { workbenchText as t } from '@/lib/workbench-copy';
import { useContext, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import {
  Bold,
  Italic,
  Strikethrough,
  Underline,
  Code,
  Link,
  Image,
  LayoutGrid,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Table2,
  Undo2,
  Redo2,
  Plus,
  Highlighter,
  Type,
  EyeOff,
  ChevronDown,
  Music2,
  Tv,
  Sigma,
  ChevronRight,
  Eraser,
  MessageSquare,
  FileInput,
  Link2,
  Search,
  Sparkles,
  Keyboard,
  Clock,
  Info,
  Subscript,
  Superscript,
} from 'lucide-react';
import { RubyGlyphIcon } from '@/components/brand-assets';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { inlineLabels } from './extensions';
import type { NodeEditTarget } from './node-dialog';
import { TableInsertDialog } from './table-controls';
import { createDomainBlock } from '@/lib/wiki-document';
import { useContainerWidth } from '@/lib/use-container-width';
import { visibleToolbarShortcuts, toolbarShortcutPriority } from '@/lib/toolbar-layout';
import { clearSelectedFormatting, directEffectMarks, toggleInlineEffect } from '@/lib/wiki-effects';
import { CatalogContext } from '@/components/entity-picker';

function useTitleResolver() {
  const { entries, locale } = useContext(CatalogContext);
  return (id: string) =>
    (entries.find((entry) => entry.id === id && entry.locale === locale) || entries.find((entry) => entry.id === id))
      ?.title;
}

type OpenTarget = (target: NodeEditTarget) => void;

function insertionRange(editor: Editor) {
  const selection = editor.state.selection;
  return selection instanceof NodeSelection && selection.node.isBlock
    ? { from: selection.to, to: selection.to }
    : { from: selection.from, to: selection.to };
}

export function openInline(editor: Editor, kind: string, open: OpenTarget) {
  if (directEffectMarks[kind]) {
    toggleInlineEffect(editor, kind);
    return;
  }
  const { from, to } = insertionRange(editor);
  const selected = editor.state.doc.textBetween(from, to, ' ');
  open({
    editor,
    type: 'wikiInline',
    range: { from, to },
    attrs: {
      kind,
      args: kind === 'wiki-link' ? ['', selected] : [selected, '', ''],
      syntax: kind === 'wiki-link' ? 'wiki-link' : kind === 'math' ? 'math' : 'shortcode',
      source: '',
    },
  });
}

export function openDomain(editor: Editor, type: string, _open?: OpenTarget) {
  let speechRoleId = '';
  if (type === 'speech') {
    speechRoleId = ensureSpeechRoleId(editor);
  }
  const { from, to } = insertionRange(editor);
  const data = {
    ...createDomainBlock(type),
    ...(type === 'speech' ? { roleId: speechRoleId } : {}),
  };
  editor
    .chain()
    .focus()
    .insertContentAt({ from, to }, { type: 'wikiBlock', attrs: { data, source: '', edited: true } })
    .run();
}

export function openImage(editor: Editor, open: OpenTarget) {
  const { from, to } = insertionRange(editor);
  open({
    editor,
    type: 'image',
    range: { from, to },
    attrs: { src: '', alt: '', caption: '', title: null, size: 'default', credit: '', creditUrl: '' },
  });
}

export function insertEmptyImageGrid(editor: Editor) {
  const { to } = insertionRange(editor);
  editor.chain().focus().insertContentAt(to, { type: 'imageGrid', attrs: { cols: 2, caption: '', items: [] } }).run();
}

export function openLink(editor: Editor, open: OpenTarget) {
  if (editor.isActive('link') && editor.state.selection.empty) editor.commands.extendMarkRange('link');
  const { from, to } = insertionRange(editor);
  open({
    editor,
    type: 'link',
    range: { from, to },
    attrs: { href: editor.getAttributes('link').href || '', text: editor.state.doc.textBetween(from, to, ' ') },
  });
}

function Action({
  label,
  icon: Icon,
  onClick,
  active = false,
  disabled = false,
}: {
  label: string;
  icon: any;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="wiki-tb-icon-btn"
          data-active={active || undefined}
          aria-label={t(label)}
          aria-pressed={active || undefined}
          disabled={disabled}
          onClick={onClick}
        >
          <Icon className="size-[15px]" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{t(label)}</TooltipContent>
    </Tooltip>
  );
}

export function FormatActions({ editor, open }: { editor: Editor; open: OpenTarget }) {
  const resolveTitle = useTitleResolver();
  return (
    <>
      <Action label={t('加粗')} icon={Bold} active={editor.isActive('bold')} disabled={!editor.can().toggleBold()} onClick={() => editor.chain().focus().toggleBold().run()} />
      <Action label={t('斜体')} icon={Italic} active={editor.isActive('italic')} disabled={!editor.can().toggleItalic()} onClick={() => editor.chain().focus().toggleItalic().run()} />
      <Action label={t('下划线')} icon={Underline} active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()} />
      <Action label={t('删除线')} icon={Strikethrough} active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()} />
      <Action label={t('高亮')} icon={Highlighter} active={editor.isActive('highlight')} onClick={() => editor.chain().focus().toggleHighlight().run()} />
      <Action label={t('行内代码')} icon={Code} active={editor.isActive('code')} onClick={() => editor.chain().focus().toggleCode().run()} />
      <span className="wiki-tb-sep" aria-hidden="true" />
      <Action label={t('外部链接')} icon={Link} active={editor.isActive('link')} onClick={() => openLink(editor, open)} />
      <Action label={t('转为站内词条链接')} icon={Link2} onClick={() => openInline(editor, 'wiki-link', open)} />
      <Action label={t('振假名注音')} icon={RubyGlyphIcon} onClick={() => openInline(editor, 'ruby', open)} />
      <Action label={t('剧透遮罩')} icon={EyeOff} active={editor.isActive('wikiSpoiler')} onClick={() => openInline(editor, 'spoiler', open)} />
      <Action label={t('取消特殊效果')} icon={Eraser} onClick={() => clearSelectedFormatting(editor, false, resolveTitle)} />
    </>
  );
}

export function EditorToolbar({
  editor,
  open,
  editingContent = false,
  findActive = false,
  onOpenFind,
  onOpenSpeechImport,
}: {
  editor: Editor | null;
  open: OpenTarget;
  editingContent?: boolean;
  findActive?: boolean;
  onOpenFind?: () => void;
  onOpenSpeechImport?: () => void;
}) {
  const resolveTitle = useTitleResolver();
  const [tableOpen, setTableOpen] = useState(false);
  const [localSpeechImportOpen, setLocalSpeechImportOpen] = useState(false);
  const triggerSpeechImport = () => {
    if (onOpenSpeechImport) onOpenSpeechImport();
    else setLocalSpeechImportOpen(true);
  };
  const { ref, width } = useContainerWidth<HTMLDivElement>();
  const visible = visibleToolbarShortcuts(width);

  if (!editor) return <div ref={ref} className="wiki-format-toolbar" />;

  const heading = editor.isActive('heading') ? String(editor.getAttributes('heading').level) : 'paragraph';

  const formats = [
    { id: 'bold', label: '加粗', icon: Bold, run: () => editor.chain().focus().toggleBold().run(), can: editor.can().toggleBold(), active: editor.isActive('bold') },
    { id: 'italic', label: '斜体', icon: Italic, run: () => editor.chain().focus().toggleItalic().run(), can: editor.can().toggleItalic(), active: editor.isActive('italic') },
    { id: 'link', label: '链接', icon: Link, run: () => openLink(editor, open), can: true, active: editor.isActive('link') },
    { id: 'underline', label: '下划线', icon: Underline, run: () => editor.chain().focus().toggleUnderline().run(), can: editor.can().toggleUnderline(), active: editor.isActive('underline') },
    { id: 'strike', label: '删除线', icon: Strikethrough, run: () => editor.chain().focus().toggleStrike().run(), can: editor.can().toggleStrike(), active: editor.isActive('strike') },
    { id: 'highlight', label: '高亮', icon: Highlighter, run: () => editor.chain().focus().toggleHighlight().run(), can: editor.can().toggleHighlight(), active: editor.isActive('highlight') },
    { id: 'bulletList', label: '项目列表', icon: List, run: () => editor.chain().focus().toggleBulletList().run(), can: editor.can().toggleBulletList(), active: editor.isActive('bulletList') },
    { id: 'orderedList', label: '编号列表', icon: ListOrdered, run: () => editor.chain().focus().toggleOrderedList().run(), can: editor.can().toggleOrderedList(), active: editor.isActive('orderedList') },
    { id: 'taskList', label: '任务列表', icon: ListTodo, run: () => editor.chain().focus().toggleTaskList().run(), can: editor.can().toggleTaskList(), active: editor.isActive('taskList') },
    { id: 'blockquote', label: '引用', icon: Quote, run: () => editor.chain().focus().toggleBlockquote().run(), can: editor.can().toggleBlockquote(), active: editor.isActive('blockquote') },
    { id: 'code', label: '行内代码', icon: Code, run: () => editor.chain().focus().toggleCode().run(), can: editor.can().toggleCode(), active: editor.isActive('code') },
    { id: 'codeBlock', label: '代码块', icon: Code, run: () => editor.chain().focus().toggleCodeBlock().run(), can: editor.can().toggleCodeBlock(), active: editor.isActive('codeBlock') },
    { id: 'remove-effects', label: '取消特殊效果', icon: Eraser, run: () => clearSelectedFormatting(editor, false, resolveTitle), can: !editingContent, active: false },
    { id: 'clear', label: '清除文字格式', icon: Eraser, run: () => clearSelectedFormatting(editor, true, resolveTitle), can: !editingContent, active: false },
  ];

  const inserts = [
    { id: 'image', label: '图片与来源', icon: Image, run: () => openImage(editor, open) },
    { id: 'image-grid', label: '多图并排画廊', icon: LayoutGrid, run: () => insertEmptyImageGrid(editor) },
    { id: 'table', label: '表格', icon: Table2, run: () => setTableOpen(true) },
    ...(!editingContent
      ? [
          { id: 'speech', label: '对谈发言', icon: MessageSquare, run: () => openDomain(editor, 'speech', open) },
          { id: 'speech-import', label: '批量导入对谈', icon: FileInput, run: triggerSpeechImport },
        ]
      : []),
    { id: 'wiki-link', label: '站内词条链接 [[', icon: Link2, run: () => openInline(editor, 'wiki-link', open) },
    { id: 'details', label: '折叠说明', icon: ChevronRight, run: () => openDomain(editor, 'details', open) },
    { id: 'media', label: '音视频媒体', icon: Tv, run: () => openDomain(editor, 'media', open) },
    { id: 'media-switcher', label: '多源媒体切换', icon: Tv, run: () => openDomain(editor, 'media-switcher', open) },
    { id: 'lyrics', label: '歌词时间轴', icon: Music2, run: () => openDomain(editor, 'lyrics', open) },
    { id: 'math', label: '独立公式', icon: Sigma, run: () => openDomain(editor, 'math', open) },
    { id: 'ruby', label: '振假名注音', icon: RubyGlyphIcon, run: () => openInline(editor, 'ruby', open) },
    { id: 'spoiler', label: '剧透遮罩', icon: EyeOff, run: () => openInline(editor, 'spoiler', open) },
  ];

  const shortcuts = [
    ...formats,
    ...inserts.map((action) => ({
      ...action,
      can: true,
      active: action.id === 'spoiler' && editor.isActive('wikiSpoiler'),
    })),
  ];

  const visibleIds = toolbarShortcutPriority.filter((id) => visible.has(id));

  return (
    <div className="wiki-toolbar-stack">
      <div
        ref={ref}
        className="wiki-format-toolbar"
        role="toolbar"
        aria-label={t('正文格式工具栏')}
        data-shortcuts={visible.size}
      >
        <div className="wiki-tb-group">
          <Action label={t('撤销')} icon={Undo2} disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()} />
          <Action label={t('重做')} icon={Redo2} disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()} />
        </div>

        <span className="wiki-tb-sep" aria-hidden="true" />

        <Select
          disabled={!editor.can().setParagraph() && !editor.can().setHeading({ level: 2 })}
          value={heading}
          onValueChange={(value) =>
            value === 'paragraph'
              ? editor.chain().focus().setParagraph().run()
              : editor.chain().focus().setHeading({ level: Number(value) as any }).run()
          }
        >
          <SelectTrigger size="sm" aria-label={t('段落样式')} className="wiki-tb-heading-select" style={{ width: width < 440 ? 78 : 92 }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="paragraph">{t('正文')}</SelectItem>
              {[1, 2, 3, 4, 5, 6].map((level) => (
                <SelectItem value={String(level)} key={level}>
                  {t('标题')} {level}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>

        {visibleIds.length > 0 ? (
          <>
            <span className="wiki-tb-sep" aria-hidden="true" />
            <div className="wiki-tb-group">
              {visibleIds.map((id) => {
                const action = shortcuts.find((item) => item.id === id);
                if (!action) return null;
                return (
                  <Action
                    key={id}
                    label={action.label}
                    icon={action.icon}
                    active={action.active}
                    disabled={!action.can}
                    onClick={action.run}
                  />
                );
              })}
            </div>
          </>
        ) : null}

        <span className="wiki-tb-sep" aria-hidden="true" />

        <div className="wiki-tb-group">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="wiki-tb-menu-btn">
                <span>{t('格式')}</span>
                <ChevronDown className="size-3.5 opacity-65" data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-44">
              <DropdownMenuGroup>
                {formats.map((action) => (
                  <DropdownMenuItem key={action.id} disabled={!action.can} onSelect={action.run}>
                    <action.icon className="size-3.5" />
                    <span className="flex-1">{action.label}</span>
                    {action.active ? <span className="text-primary text-xs">✓</span> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="secondary" size="sm" className="wiki-tb-insert-btn">
                <Plus className="size-3.5" data-icon="inline-start" />
                <span>{t('插入')}</span>
                <ChevronDown className="size-3.5 opacity-65" data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-48">
              <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                常用组件与排版
              </DropdownMenuLabel>
              <DropdownMenuGroup>
                {inserts.map((action) => (
                  <DropdownMenuItem key={action.id} onSelect={action.run}>
                    <action.icon className="size-3.5" />
                    <span>{action.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                更多行内效果
              </DropdownMenuLabel>
              <DropdownMenuGroup>
                {Object.entries(inlineLabels)
                  .filter(([kind]) => !['ruby', 'spoiler', 'wiki-link'].includes(kind))
                  .map(([kind, label]) => {
                    const InlineIcon =
                      kind === 'math'
                        ? Sigma
                        : kind === 'kbd'
                          ? Keyboard
                          : kind === 'time'
                            ? Clock
                            : kind === 'abbr'
                              ? Info
                              : kind === 'sub'
                                ? Subscript
                                : kind === 'sup'
                                  ? Superscript
                                  : kind === 'small'
                                    ? Type
                                    : Sparkles;
                    return (
                      <DropdownMenuItem key={kind} onSelect={() => openInline(editor, kind, open)}>
                        <InlineIcon className="size-3.5 opacity-80" />
                        <span>{label}</span>
                      </DropdownMenuItem>
                    );
                  })}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {onOpenFind ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={findActive ? 'default' : 'outline'}
                  size="sm"
                  className="wiki-tb-find-btn"
                  data-active={findActive || undefined}
                  aria-label="查找与替换 (⌘F)"
                  aria-pressed={findActive}
                  onClick={onOpenFind}
                >
                  <Search className="size-3.5" data-icon="inline-start" />
                  <span>查找</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">查找正文并高亮匹配（⌘F / ⌘H）</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>

      {!onOpenSpeechImport ? (
        <SpeechImportDialog editor={editor} open={localSpeechImportOpen} onClose={() => setLocalSpeechImportOpen(false)} />
      ) : null}
      <TableInsertDialog editor={editor} open={tableOpen} onClose={() => setTableOpen(false)} />
    </div>
  );
}
