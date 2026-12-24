import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionOptions, type SuggestionProps } from '@tiptap/suggestion';
import { computePosition, flip, offset, shift, type VirtualElement } from '@floating-ui/dom';
import { forwardRef, useEffect, useImperativeHandle, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

export interface SlashMenuItem {
  id: string;
  title: string;
  description: string;
  group?: string;
  searchTerms?: string[];
  icon: ReactNode;
  command: (props: { editor: Editor; range: Range }) => void;
}

interface SlashMenuListHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

interface SlashMenuListProps {
  items: SlashMenuItem[];
  command: (item: SlashMenuItem) => void;
}

const SlashMenuList = forwardRef<SlashMenuListHandle, SlashMenuListProps>(function SlashMenuList(
  { items, command },
  ref,
) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    setSelectedIndex(0);
  }, [items]);

  const selectItem = (index: number) => {
    const item = items[index];
    if (item) command(item);
  };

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
        event.preventDefault();
        selectItem(selectedIndex);
        return true;
      }
      return false;
    },
  }));

  if (!items.length) {
    return (
      <div className="wiki-slash-menu" role="listbox" aria-label="插入内容">
        <div className="wiki-slash-empty">没有匹配的内容</div>
      </div>
    );
  }

  return (
    <div className="wiki-slash-menu" role="listbox" aria-label="插入内容">
      <div className="wiki-slash-list">
        {items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={index === selectedIndex}
            data-selected={index === selectedIndex || undefined}
            className="wiki-slash-item"
            onMouseDown={(event) => {
              // Keep editor selection intact before executing insertion command.
              event.preventDefault();
              selectItem(index);
            }}
            onMouseEnter={() => setSelectedIndex(index)}
          >
            <span className="wiki-slash-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span className="wiki-slash-copy">
              <strong>{item.title}</strong>
              <small>{item.description}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
});

export function filterSlashItems(items: SlashMenuItem[], query: string): SlashMenuItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) => {
    if (item.title.toLowerCase().includes(needle)) return true;
    if (item.description.toLowerCase().includes(needle)) return true;
    return item.searchTerms?.some((term) => term.toLowerCase().includes(needle)) ?? false;
  });
}

function positionFloatingPopup(popup: HTMLElement, clientRect: (() => DOMRect | null) | null | undefined) {
  const rect = clientRect?.();
  if (!rect) return;
  const virtualEl: VirtualElement = {
    getBoundingClientRect: () => rect,
  };
  void computePosition(virtualEl, popup, {
    placement: 'bottom-start',
    strategy: 'fixed',
    middleware: [offset(6), flip({ padding: 12 }), shift({ padding: 12 })],
  }).then(({ x, y }) => {
    popup.style.left = `${Math.round(x)}px`;
    popup.style.top = `${Math.round(y)}px`;
  });
}

export function createSlashCommandExtension(getItems: () => SlashMenuItem[]) {
  const pluginKey = new PluginKey('wikiSlashCommand');

  return Extension.create({
    name: 'wikiSlashCommand',

    addProseMirrorPlugins() {
      const suggestionConfig: SuggestionOptions<SlashMenuItem, SlashMenuItem> = {
        editor: this.editor,
        pluginKey,
        char: '/',
        allowSpaces: false,
        startOfLine: false,
        items: ({ query }) => filterSlashItems(getItems(), query),
        command: ({ editor, range, props }) => {
          props.command({ editor, range });
        },
        render: () => {
          let popup: HTMLDivElement | null = null;
          let root: Root | null = null;
          let listRef: SlashMenuListHandle | null = null;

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

          const renderPopup = (props: SuggestionProps<SlashMenuItem, SlashMenuItem>) => {
            if (!popup || !root) return;
            root.render(
              <SlashMenuList
                ref={(instance) => {
                  listRef = instance;
                }}
                items={props.items}
                command={(item) => props.command(item)}
              />,
            );
            positionFloatingPopup(popup, props.clientRect);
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

      return [Suggestion(suggestionConfig)];
    },
  });
}
