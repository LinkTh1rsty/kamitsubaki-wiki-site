import { memo, useContext, useEffect, useMemo, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import type { Editor } from '@tiptap/core';
import {
  Heading2,
  Heading3,
  Type,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Code,
  Image,
  LayoutGrid,
  Table2,
  Tv,
  Music2,
  Sigma,
  ChevronRight,
  EyeOff,
  FileInput,
  MessageSquare,
  Link2,
} from 'lucide-react';
import { toast } from 'sonner';
import { createWikiExtensions, type EditNode } from './extensions';
import { createSlashCommandExtension, type SlashMenuItem } from './slash-menu';
import { createWikiLinkSuggestExtension } from './wiki-link-suggest';
import { RubyInputRule } from './ruby-input-rule';
import { SearchHighlightExtension } from './search-highlight';
import { FloatingTableBar } from './floating-table-bar';
import { loadWikiDocument, type LoadedWikiDocument } from '@/lib/wiki-document';
import { FormatActions, openInline, openDomain, openImage, insertEmptyImageGrid } from './toolbar';
import type { NodeEditTarget } from './node-dialog';
import { ImageUploadContext } from '@/lib/image-upload-context';
import { CatalogContext } from '@/components/entity-picker';
import { RubyGlyphIcon } from '@/components/brand-assets';
import { insertUploadingImages, isImageLikeFile } from '@/lib/editor-image-ops';

export const NovelSurface = memo(function NovelSurface({
  source,
  path,
  currentSource,
  onReady,
  onUpdate,
  onTransaction,
  open,
  onOpenSpeechImport,
}: {
  source: string;
  path: string;
  currentSource: () => string;
  onReady: (editor: Editor, loaded: LoadedWikiDocument) => void;
  onUpdate: (editor: Editor) => void;
  onTransaction: (editor: Editor, docChanged: boolean) => void;
  open: (target: NodeEditTarget) => void;
  onOpenSpeechImport?: () => void;
}) {
  const ready = useRef(false);
  const scope = useContext(ImageUploadContext);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const catalog = useContext(CatalogContext);
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  const callbacks = useRef({ currentSource, onReady, onUpdate, onTransaction, open, onOpenSpeechImport });
  callbacks.current = { currentSource, onReady, onUpdate, onTransaction, open, onOpenSpeechImport };
  const tableBarTickRef = useRef(0);

  const onEdit = useMemo<EditNode>(
    () => (editor, position) => {
      const node = editor.state.doc.nodeAt(position);
      if (!node || !['wikiInline', 'wikiBlock', 'image'].includes(node.type.name)) return;
      callbacks.current.open({
        editor,
        position,
        type: node.type.name as any,
        attrs: node.attrs,
        range: { from: position, to: position + node.nodeSize },
      });
    },
    [],
  );

  const slashItems = useMemo<SlashMenuItem[]>(
    () => [
      { id: 'paragraph', title: '正文', description: '普通段落', searchTerms: ['text', 'paragraph', 'zw'], icon: <Type className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).setParagraph().run() },
      { id: 'h2', title: '标题 2', description: '章节主标题', searchTerms: ['heading', 'h2', 'bt'], icon: <Heading2 className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run() },
      { id: 'h3', title: '标题 3', description: '小节标题', searchTerms: ['heading', 'h3', 'bt'], icon: <Heading3 className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).setHeading({ level: 3 }).run() },
      { id: 'image', title: '图片与来源', description: '上传本地图片、选公共图库或填链接', searchTerms: ['image', 'upload', 'gallery', 'tp'], icon: <Image className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openImage(editor, callbacks.current.open); } },
      { id: 'image-grid', title: '多图并排画廊', description: '2~4 列并排展示多张图片', searchTerms: ['grid', 'gallery', 'image-grid', 'photo', 'hl'], icon: <LayoutGrid className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); insertEmptyImageGrid(editor); } },
      { id: 'wiki-link', title: '站内词条链接', description: '引用站内词条（也可直接输入 [[ 或 @）', searchTerms: ['link', 'wiki', 'entity', 'ct'], icon: <Link2 className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openInline(editor, 'wiki-link', callbacks.current.open); } },
      { id: 'ruby', title: '振假名注音', description: '为日文汉字注音（也可输入 [漢字]{かな}）', searchTerms: ['ruby', 'furigana', 'zy'], icon: <RubyGlyphIcon className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openInline(editor, 'ruby', callbacks.current.open); } },
      { id: 'spoiler', title: '剧透遮罩', description: '遮罩需要点击展开的文字', searchTerms: ['spoiler', 'jt'], icon: <EyeOff className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openInline(editor, 'spoiler', callbacks.current.open); } },
      { id: 'details', title: '折叠说明', description: '画布内直接编辑的可折叠补充资料', searchTerms: ['details', 'fold', 'zd'], icon: <ChevronRight className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openDomain(editor, 'details', callbacks.current.open); } },
      { id: 'speech', title: '对谈发言', description: '访谈、节目对谈或带头像的角色发言块', searchTerms: ['speech', 'dialogue', 'interview', 'talk', '对谈', '访谈', '对话', '发言', 'dt', 'ft', 'dh', 'fy'], icon: <MessageSquare className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openDomain(editor, 'speech', callbacks.current.open); } },
      { id: 'speech-import', title: '批量导入对谈', description: '粘贴访谈对话文本或上传模板，批量识别角色并插入', searchTerms: ['speech-import', 'import', 'interview', 'dialogue', 'talk', '对谈', '访谈', '对话', '批量', '导入', 'dt', 'ft', 'dr'], icon: <FileInput className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); callbacks.current.onOpenSpeechImport?.(); } },
      { id: 'media-switcher', title: '多源媒体切换', description: '组合 YouTube / Bilibili / Spotify 等官方源', searchTerms: ['media-switcher', 'media', 'mt'], icon: <Tv className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openDomain(editor, 'media-switcher', callbacks.current.open); } },
      { id: 'media', title: '单个官方媒体', description: '嵌入单个官方平台视听内容', searchTerms: ['media', 'video', 'audio', 'mt'], icon: <Tv className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openDomain(editor, 'media', callbacks.current.open); } },
      { id: 'lyrics', title: '歌词时间轴', description: '双语歌词、注音与音频同步时间轴', searchTerms: ['lyrics', 'lrc', 'gc'], icon: <Music2 className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openDomain(editor, 'lyrics', callbacks.current.open); } },
      { id: 'table', title: '表格', description: '插入带表头的三列表格', searchTerms: ['table', 'bg'], icon: <Table2 className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
      { id: 'bullet', title: '项目列表', description: '无序列表', searchTerms: ['list', 'bullet', 'lb'], icon: <List className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).toggleBulletList().run() },
      { id: 'ordered', title: '编号列表', description: '有序列表', searchTerms: ['list', 'ordered', 'bh'], icon: <ListOrdered className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).toggleOrderedList().run() },
      { id: 'task', title: '任务列表', description: '可勾选的清单', searchTerms: ['task', 'todo', 'rw'], icon: <ListTodo className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).toggleTaskList().run() },
      { id: 'quote', title: '引用资料', description: '引用官方发言或文献', searchTerms: ['quote', 'yy'], icon: <Quote className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).toggleBlockquote().run() },
      { id: 'math', title: '独立公式', description: 'KaTeX 数学公式', searchTerms: ['math', 'latex', 'gs'], icon: <Sigma className="size-4" />, command: ({ editor, range }) => { editor.chain().focus().deleteRange(range).run(); openDomain(editor, 'math', callbacks.current.open); } },
      { id: 'code', title: '代码块', description: '带语法标识的代码', searchTerms: ['code', 'dm'], icon: <Code className="size-4" />, command: ({ editor, range }) => editor.chain().focus().deleteRange(range).toggleCodeBlock().run() },
    ],
    [],
  );

  const extensions = useMemo(
    () => [
      ...createWikiExtensions(onEdit),
      RubyInputRule,
      SearchHighlightExtension,
      createSlashCommandExtension(() => slashItems),
      createWikiLinkSuggestExtension(() => ({
        entries: catalogRef.current.entries,
        locale: catalogRef.current.locale,
      })),
    ],
    [onEdit, slashItems],
  );

  const instanceRef = useRef<Editor | null>(null);
  const initialSourceRef = useRef({ source, path });
  initialSourceRef.current = { source, path };

  const editor = useEditor({
    immediatelyRender: true,
    extensions,
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    onCreate: ({ editor: created }) => {
      instanceRef.current = created;
      try {
        const loaded = loadWikiDocument(
          created,
          callbacks.current.currentSource() || initialSourceRef.current.source,
          initialSourceRef.current.path,
        );
        ready.current = true;
        callbacks.current.onReady(created, loaded);
      } catch (error: any) {
        toast.error(error?.message || '文档载入失败');
      }
    },
    onUpdate: ({ editor: updated }) => {
      if (ready.current) callbacks.current.onUpdate(updated);
    },
    onTransaction: ({ editor: active, transaction }) => {
      tableBarTickRef.current += 1;
      if (ready.current) callbacks.current.onTransaction(active, transaction.docChanged);
    },
    editorProps: {
      attributes: {
        class: 'wiki-prose',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': '词条正文',
        'data-testid': 'novel-editor',
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files || []).filter(isImageLikeFile);
        if (!files.length || !instanceRef.current || !scopeRef.current) return false;
        event.preventDefault();
        insertUploadingImages(instanceRef.current, files, scopeRef.current);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = Array.from(event.dataTransfer?.files || []).filter(isImageLikeFile);
        if (!files.length || !instanceRef.current || !scopeRef.current) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        insertUploadingImages(instanceRef.current, files, scopeRef.current, { insertAt: coords?.pos });
        return true;
      },
    },
  });

  useEffect(() => {
    return () => {
      instanceRef.current = null;
    };
  }, []);

  return (
    <div className="wiki-novel-surface relative">
      <EditorContent editor={editor} />
      <FloatingTableBar editor={editor} version={tableBarTickRef.current} />
      {editor ? (
        <BubbleMenu
          editor={editor}
          options={{ placement: 'top', offset: 8 }}
          shouldShow={({ editor: current, state }) =>
            current.isEditable &&
            !state.selection.empty &&
            !current.isActive('codeBlock') &&
            !current.isActive('image') &&
            !current.isActive('wikiBlock') &&
            !current.isActive('imageGrid')
          }
          className="wiki-bubble-menu"
        >
          <FormatActions editor={editor} open={open} />
        </BubbleMenu>
      ) : null}
    </div>
  );
});
