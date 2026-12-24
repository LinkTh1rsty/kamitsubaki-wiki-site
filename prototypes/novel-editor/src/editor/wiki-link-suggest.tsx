import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionOptions, type SuggestionProps } from '@tiptap/suggestion';
import { computePosition, flip, offset, shift, type VirtualElement } from '@floating-ui/dom';
import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { CatalogEntry } from '../../server/local-api';
import { collectionLabels } from '@/components/library-sidebar';
import { EntityTypeIcon } from '@/components/brand-assets';

interface WikiLinkListHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

const WikiLinkList = forwardRef<
  WikiLinkListHandle,
  { items: CatalogEntry[]; query: string; trigger: string; command: (item: CatalogEntry) => void }
>(function WikiLinkList({ items, query, trigger, command }, ref) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    setSelectedIndex(0);
  }, [items]);

  useImperativeHandle(ref, () => ({
    onKeyDown(event: KeyboardEvent) {
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
        return true;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
        return true;
      }
      if (event.key === 'Enter') {
        const picked = items[selectedIndex];
        if (!picked) return false;
        event.preventDefault();
        command(picked);
        return true;
      }
      return false;
    },
  }));

  return (
    <div className="wiki-slash-menu wiki-link-suggest" role="listbox" aria-label="站内词条联想">
      <div className="wiki-link-suggest-head">
        <span>引用站内词条（{trigger}）</span>
        <span className="text-[11px] text-muted-foreground">{query ? `匹配 “${query}”` : '输入名称或 ID 检索'}</span>
      </div>
      {!items.length ? (
        <div className="wiki-slash-empty">没有找到匹配的站内词条</div>
      ) : (
        <div className="wiki-slash-list">
          {items.map((entry, index) => (
            <button
              key={entry.path}
              type="button"
              role="option"
              aria-selected={index === selectedIndex}
              data-selected={index === selectedIndex || undefined}
              className="wiki-slash-item"
              onMouseDown={(event) => {
                event.preventDefault();
                command(entry);
              }}
              onMouseEnter={() => setSelectedIndex(index)}
            >
              <span className="wiki-slash-icon" aria-hidden="true">
                <EntityTypeIcon type={entry.collection} className="size-3.5" />
              </span>
              <span className="wiki-slash-copy flex-1">
                <strong>{entry.title}</strong>
                <small>
                  {collectionLabels[entry.collection] || entry.collection} · {entry.id}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

function positionPopup(popup: HTMLElement, clientRect: (() => DOMRect | null) | null | undefined) {
  const rect = clientRect?.();
  if (!rect) return;
  const virtualEl: VirtualElement = { getBoundingClientRect: () => rect };
  void computePosition(virtualEl, popup, {
    placement: 'bottom-start',
    strategy: 'fixed',
    middleware: [offset(6), flip({ padding: 12 }), shift({ padding: 12 })],
  }).then(({ x, y }) => {
    popup.style.left = `${Math.round(x)}px`;
    popup.style.top = `${Math.round(y)}px`;
  });
}

function createTriggerPlugin(
  editor: Editor,
  pluginKey: PluginKey,
  char: '[[' | '@',
  getCatalog: () => { entries: CatalogEntry[]; locale: string },
) {
  const config: SuggestionOptions<CatalogEntry, CatalogEntry> = {
    editor,
    pluginKey,
    char,
    allowSpaces: char === '[[',
    startOfLine: false,
    allow: ({ state, range }) => {
      if (char !== '@') return true;
      // Avoid triggering `@` inside email addresses or alphanumeric identifiers.
      const before = range.from > 1 ? state.doc.textBetween(range.from - 1, range.from) : '';
      return !before || !/[a-zA-Z0-9._-]/.test(before);
    },
    items: ({ query }) => {
      const { entries, locale } = getCatalog();
      const needle = query.trim().toLowerCase();
      const preferred = entries.filter((item) => item.locale === locale);
      const pool = preferred.length ? preferred : entries;
      return pool
        .filter(
          (item) =>
            !needle ||
            `${item.title} ${item.romanized || ''} ${item.id}`.toLowerCase().includes(needle),
        )
        .slice(0, 12);
    },
    command: ({ editor: activeEditor, range, props }: { editor: Editor; range: Range; props: CatalogEntry }) => {
      activeEditor
        .chain()
        .focus()
        .insertContentAt(range, {
          type: 'wikiInline',
          attrs: {
            kind: 'wiki-link',
            syntax: 'wiki-link',
            args: [props.id, ''],
            source: `[[${props.id}]]`,
          },
        })
        .run();
    },
    render: () => {
      let popup: HTMLDivElement | null = null;
      let root: Root | null = null;
      let listRef: WikiLinkListHandle | null = null;

      const cleanup = () => {
        if (root) {
          const mounted = root;
          root = null;
          queueMicrotask(() => mounted.unmount());
        }
        popup?.remove();
        popup = null;
        listRef = null;
      };

      const renderPopup = (props: SuggestionProps<CatalogEntry, CatalogEntry>) => {
        if (!popup || !root) return;
        root.render(
          <WikiLinkList
            ref={(inst) => {
              listRef = inst;
            }}
            items={props.items}
            query={props.query}
            trigger={char}
            command={(entry) => props.command(entry)}
          />,
        );
        positionPopup(popup, props.clientRect);
      };

      return {
        onStart: (props) => {
          popup = document.createElement('div');
          popup.className = 'wiki-floating-layer';
          popup.style.position = 'fixed';
          popup.style.zIndex = '60';
          document.body.appendChild(popup);
          root = createRoot(popup);
          renderPopup(props);
        },
        onUpdate: (props) => {
          renderPopup(props);
        },
        onKeyDown: ({ event }) => {
          if (event.key === 'Escape') {
            cleanup();
            return true;
          }
          return listRef?.onKeyDown(event) ?? false;
        },
        onExit: () => {
          cleanup();
        },
      };
    },
  };
  return Suggestion(config);
}

/**
 * Dual-trigger Wiki entity mention suggestion: supports both `[[` and `@`.
 */
export function createWikiLinkSuggestExtension(
  getCatalog: () => { entries: CatalogEntry[]; locale: string },
) {
  const bracketsKey = new PluginKey('wikiLinkSuggestBrackets');
  const atKey = new PluginKey('wikiLinkSuggestAt');

  return Extension.create({
    name: 'wikiLinkSuggest',

    addProseMirrorPlugins() {
      return [
        createTriggerPlugin(this.editor, bracketsKey, '[[', getCatalog),
        createTriggerPlugin(this.editor, atKey, '@', getCatalog),
      ];
    },
  });
}
