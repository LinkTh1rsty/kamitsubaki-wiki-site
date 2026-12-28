import { useEffect, useMemo, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { createWikiExtensions } from './extensions';
import { exportWikiDocument, loadWikiDocument, type LoadedWikiDocument } from '@/lib/wiki-document';

/**
 * Borderless inline nested editor used directly inside Details and Speech blocks.
 * Eliminates the old modal/form wrapper and async preview network flicker while
 * preserving 100% of the byte-exact Markdown round-trip contract.
 */
export function InlineNestedEditor({
  value,
  locale = 'zh',
  placeholder = '在这里直接输入正文…',
  onChange,
}: {
  value: string;
  locale?: string;
  placeholder?: string;
  onChange: (markdown: string) => void;
}) {
  const initialRef = useRef(value);
  const loadedRef = useRef<LoadedWikiDocument | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const lastEmittedRef = useRef(value);

  const extensions = useMemo(
    () => createWikiExtensions(undefined, true, false),
    [],
  );

  const editor = useEditor({
    immediatelyRender: true,
    extensions,
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: {
        class: 'wiki-prose wiki-nested-inline-prose',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': placeholder,
      },
    },
    onCreate: ({ editor: created }) => {
      loadedRef.current = loadWikiDocument(
        created as Editor,
        `---\nschemaVersion: 2\nid: nested-inline\nlocale: ${locale}\nentityType: editorial-article\ntitle: 正文\n---\n\n${initialRef.current}`,
      );
    },
    onUpdate: ({ editor: updated }) => {
      if (!loadedRef.current) return;
      const serialized = exportWikiDocument(
        updated as Editor,
        loadedRef.current.context,
        loadedRef.current.metadata,
      );
      const sep = serialized.indexOf('\n---\n', 4);
      const body = sep >= 0 ? serialized.slice(sep + 5).replace(/^\n/, '').trimEnd() : '';
      lastEmittedRef.current = body;
      onChangeRef.current(body);
    },
  });

  // Sync external updates (e.g. undo/redo from parent document) without resetting cursor during local typing.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    loadedRef.current = loadWikiDocument(
      editor as Editor,
      `---\nschemaVersion: 2\nid: nested-inline\nlocale: ${locale}\nentityType: editorial-article\ntitle: 正文\n---\n\n${value}`,
    );
  }, [editor, value, locale]);

  return (
    <div
      className="wiki-inline-nested-editor"
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
