import { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  CaseSensitive,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Replace,
  ReplaceAll,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { findMatchesInDoc, scrollToSearchMatch, updateEditorSearchHighlight } from '@/editor/search-highlight';

/**
 * Floating ⌘F / ⌘H Find & Replace bar docked unobtrusively at the top-right of the writing canvas.
 * All single and batch replacements commit as native ProseMirror transactions (100% ⌘Z undoable).
 */
export function FindReplaceBar({
  open,
  showReplaceInitial,
  editor,
  contentVersion,
  onClose,
}: {
  open: boolean;
  showReplaceInitial: boolean;
  editor: Editor | null;
  contentVersion: number;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(showReplaceInitial);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matchIndex, setMatchIndex] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      if (showReplaceInitial) setShowReplace(true);
      // Pre-fill with current editor selection if short & single-line
      if (editor && !editor.state.selection.empty) {
        const selected = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ');
        if (selected && selected.length <= 60 && !selected.includes('\n')) {
          setQuery(selected);
        }
      }
      requestAnimationFrame(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      });
    }
  }, [open, showReplaceInitial, editor]);

  const matches = useMemo(
    () => (open && editor && query ? findMatchesInDoc(editor.state.doc, query, caseSensitive) : []),
    [open, editor, query, caseSensitive, contentVersion],
  );

  const clampedIndex = matches.length ? ((matchIndex % matches.length) + matches.length) % matches.length : 0;

  // Keep live visual highlights in sync across the entire document body
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (open && query) {
      updateEditorSearchHighlight(editor, { query, caseSensitive, activeIndex: clampedIndex });
    } else {
      updateEditorSearchHighlight(editor, { query: '' });
    }
  }, [editor, open, query, caseSensitive, clampedIndex]);

  useEffect(() => {
    return () => {
      updateEditorSearchHighlight(editor, { query: '' });
    };
  }, [editor]);

  const focusMatch = (idx: number) => {
    if (!editor || !matches.length) return;
    const normalized = ((idx % matches.length) + matches.length) % matches.length;
    setMatchIndex(normalized);
    updateEditorSearchHighlight(editor, { query, caseSensitive, activeIndex: normalized });
    const target = matches[normalized];
    scrollToSearchMatch(editor, target.from);
  };

  const replaceCurrent = () => {
    if (!editor || !matches.length) return;
    const target = matches[clampedIndex];
    editor
      .chain()
      .focus()
      .insertContentAt(target, replacement)
      .run();
  };

  const replaceAll = () => {
    if (!editor || !matches.length) return;
    const count = matches.length;
    const tr = editor.state.tr;
    // Apply from end to start so earlier document positions stay exact in a single undoable step.
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      if (replacement) tr.insertText(replacement, m.from, m.to);
      else tr.delete(m.from, m.to);
    }
    editor.view.dispatch(tr);
    editor.view.focus();
    toast.success(`已替换 ${count} 处匹配（可按 ⌘Z 一次撤销）`, { id: 'find-replace-all' });
  };

  if (!open) return null;

  return (
    <div
      className="wiki-find-replace-bar"
      role="dialog"
      aria-label="查找与替换"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
          editor?.commands.focus();
        }
      }}
    >
      <div className="wiki-fr-row">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={showReplace ? '收起替换栏' : '展开替换栏'}
          aria-expanded={showReplace}
          onClick={() => setShowReplace((prev) => !prev)}
        >
          {showReplace ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </Button>

        <div className="wiki-fr-input-wrap">
          <Search className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
          <Input
            ref={findInputRef}
            aria-label="查找正文内容"
            placeholder="查找正文…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setMatchIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                focusMatch(clampedIndex + (event.shiftKey ? -1 : 1));
              }
            }}
          />
          <button
            type="button"
            className="wiki-fr-flag-btn"
            data-active={caseSensitive || undefined}
            aria-label="区分大小写"
            title="区分大小写"
            onClick={() => setCaseSensitive((prev) => !prev)}
          >
            <CaseSensitive className="size-3.5" />
          </button>
        </div>

        <span className="wiki-fr-count tabular-nums" role="status">
          {query ? (matches.length ? `${clampedIndex + 1}/${matches.length}` : '0') : '—'}
        </span>

        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={!matches.length}
          aria-label="上一处"
          title="上一处 (Shift+Enter)"
          onClick={() => focusMatch(clampedIndex - 1)}
        >
          <ChevronLeft className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={!matches.length}
          aria-label="下一处"
          title="下一处 (Enter)"
          onClick={() => focusMatch(clampedIndex + 1)}
        >
          <ChevronRight className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="关闭查找栏"
          title="关闭 (Esc)"
          onClick={() => {
            onClose();
            editor?.commands.focus();
          }}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      {showReplace ? (
        <div className="wiki-fr-row wiki-fr-row--replace">
          <div className="w-6 shrink-0" aria-hidden="true" />
          <div className="wiki-fr-input-wrap">
            <Replace className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
            <Input
              aria-label="替换为"
              placeholder="替换为…"
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  replaceCurrent();
                }
              }}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={!matches.length}
            onClick={replaceCurrent}
          >
            替换
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={!matches.length}
            title="一次替换全部匹配（支持 ⌘Z 撤销）"
            onClick={replaceAll}
          >
            <ReplaceAll className="size-3" data-icon="inline-start" />
            全部
          </Button>
        </div>
      ) : null}
    </div>
  );
}
