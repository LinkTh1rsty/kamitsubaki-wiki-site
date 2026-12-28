import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { findTextMatches } from '@/lib/document-search';

export type SearchHighlightState = {
  query: string;
  caseSensitive: boolean;
  activeIndex: number;
};

const EMPTY_SEARCH: SearchHighlightState = {
  query: '',
  caseSensitive: false,
  activeIndex: 0,
};

export const searchHighlightPluginKey = new PluginKey<{
  state: SearchHighlightState;
  decorations: DecorationSet;
}>('wikiSearchHighlight');

export function findMatchesInDoc(
  doc: ProseMirrorNode,
  query: string,
  caseSensitive: boolean,
): { from: number; to: number }[] {
  if (!query) return [];
  if (!caseSensitive) return findTextMatches(doc, query);
  const results: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    let index = 0;
    while (index <= node.text.length - query.length) {
      const found = node.text.indexOf(query, index);
      if (found < 0) break;
      results.push({ from: pos + found, to: pos + found + query.length });
      index = found + Math.max(1, query.length);
    }
  });
  return results;
}

function buildDecorations(doc: ProseMirrorNode, search: SearchHighlightState): DecorationSet {
  if (!search.query) return DecorationSet.empty;
  const matches = findMatchesInDoc(doc, search.query, search.caseSensitive);
  if (!matches.length) return DecorationSet.empty;
  const clamped = ((search.activeIndex % matches.length) + matches.length) % matches.length;
  const decos = matches.map((match, idx) =>
    Decoration.inline(match.from, match.to, {
      class: idx === clamped ? 'wiki-search-match wiki-search-match--active' : 'wiki-search-match',
    }),
  );
  return DecorationSet.create(doc, decos);
}

/**
 * Pure decoration-based live search highlight extension.
 * Highlights every occurrence in the document and emphasizes the active match
 * without mutating document content or polluting undo history.
 */
export const SearchHighlightExtension = Extension.create({
  name: 'wikiSearchHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: searchHighlightPluginKey,
        state: {
          init: () => ({ state: EMPTY_SEARCH, decorations: DecorationSet.empty }),
          apply(tr, prev, _oldState, newState) {
            const incoming = tr.getMeta(searchHighlightPluginKey) as SearchHighlightState | undefined;
            if (incoming) {
              return {
                state: incoming,
                decorations: buildDecorations(newState.doc, incoming),
              };
            }
            if (tr.docChanged && prev.state.query) {
              return {
                state: prev.state,
                decorations: buildDecorations(newState.doc, prev.state),
              };
            }
            return prev;
          },
        },
        props: {
          decorations(editorState) {
            return searchHighlightPluginKey.getState(editorState)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

export function updateEditorSearchHighlight(
  editor: Editor | null,
  next: Partial<SearchHighlightState>,
) {
  if (!editor || editor.isDestroyed) return;
  const payload: SearchHighlightState = {
    query: next.query ?? '',
    caseSensitive: Boolean(next.caseSensitive),
    activeIndex: next.activeIndex ?? 0,
  };
  queueMicrotask(() => {
    if (!editor || editor.isDestroyed) return;
    const current = searchHighlightPluginKey.getState(editor.state)?.state;
    if (
      current &&
      current.query === payload.query &&
      current.caseSensitive === payload.caseSensitive &&
      current.activeIndex === payload.activeIndex
    ) {
      return;
    }
    const tr = editor.state.tr.setMeta(searchHighlightPluginKey, payload).setMeta('addToHistory', false);
    editor.view.dispatch(tr);
  });
}

/** Smoothly scroll the active highlighted search match into the center of the writing viewport without popping BubbleMenu. */
export function scrollToSearchMatch(editor: Editor | null, pos: number) {
  if (!editor || editor.isDestroyed) return;
  requestAnimationFrame(() => {
    if (!editor || editor.isDestroyed) return;
    const activeEl = editor.view.dom.querySelector<HTMLElement>('.wiki-search-match--active');
    if (activeEl) {
      activeEl.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
      return;
    }
    const domAt = editor.view.domAtPos(pos);
    const el = domAt.node instanceof HTMLElement ? domAt.node : domAt.node.parentElement;
    el?.scrollIntoView({ block: 'center', inline: 'nearest' });
  });
}
