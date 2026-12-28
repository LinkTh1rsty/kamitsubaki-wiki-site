import { Extension, type AnyExtension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DOMParser as PMDOMParser, type Node as PMNode } from '@tiptap/pm/model';
import {
  MarkdownSerializer,
  defaultMarkdownSerializer,
  type MarkdownSerializerState,
} from 'prosemirror-markdown';
import MarkdownIt from 'markdown-it';

export interface WikiMarkdownOptions {
  html: boolean;
  tightLists: boolean;
  bulletListMarker: string;
  transformPastedText: boolean;
  transformCopiedText: boolean;
}

export interface WikiMarkdownStorage {
  parser: {
    md: MarkdownIt;
    parse: (content: string, options?: { inline?: boolean }) => string;
  };
  serializer: {
    serialize: (content: PMNode) => string;
  };
  getMarkdown: () => string;
}

declare module '@tiptap/core' {
  interface Storage {
    markdown: WikiMarkdownStorage;
  }
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function renderTaskListPlugin(md: MarkdownIt) {
  md.core.ruler.after('inline', 'wiki-task-lists', (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'inline') continue;
      if (i < 2 || tokens[i - 1].type !== 'paragraph_open' || tokens[i - 2].type !== 'list_item_open') {
        continue;
      }
      const inlineToken = tokens[i];
      const match = inlineToken.content.match(/^\[([ xX])\]\s+/);
      if (!match) continue;
      const checked = match[1].toLowerCase() === 'x';
      inlineToken.content = inlineToken.content.slice(match[0].length);
      if (inlineToken.children?.length) {
        const firstText = inlineToken.children[0];
        if (firstText.type === 'text') {
          firstText.content = firstText.content.replace(/^\[([ xX])\]\s+/, '');
        }
      }
      const listItemOpen = tokens[i - 2];
      listItemOpen.attrSet('data-type', 'taskItem');
      listItemOpen.attrSet('data-checked', checked ? 'true' : 'false');

      // Mark enclosing bullet_list_open as taskList.
      let depth = 0;
      for (let j = i - 3; j >= 0; j--) {
        if (tokens[j].type === 'bullet_list_close') depth++;
        else if (tokens[j].type === 'bullet_list_open') {
          if (depth === 0) {
            tokens[j].attrSet('data-type', 'taskList');
            break;
          }
          depth--;
        }
      }
    }
  });
}

function quoteTitle(title: string): string {
  return `"${title.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function buildMarkdownSerializer(editor: Editor, options: WikiMarkdownOptions) {
  const nodes: Record<string, (state: MarkdownSerializerState, node: PMNode, parent: PMNode, index: number) => void> = {
    blockquote(state, node) {
      state.wrapBlock('> ', null, node, () => state.renderContent(node));
    },
    codeBlock(state, node) {
      const fence = '```';
      const lang = String(node.attrs.language || '');
      state.write(`${fence}${lang}\n`);
      state.text(node.textContent, false);
      state.ensureNewLine();
      state.write(fence);
      state.closeBlock(node);
    },
    heading(state, node) {
      state.write(`${state.repeat('#', node.attrs.level)} `);
      state.renderInline(node);
      state.closeBlock(node);
    },
    horizontalRule(state, node) {
      state.write(node.attrs.markup || '---');
      state.closeBlock(node);
    },
    bulletList(state, node) {
      state.renderList(node, '  ', () => `${options.bulletListMarker || '-'} `);
    },
    orderedList(state, node) {
      const start = Number(node.attrs.start) || 1;
      const maxW = String(start + node.childCount - 1).length;
      const space = state.repeat(' ', maxW + 2);
      state.renderList(node, space, (i) => {
        const nStr = String(start + i);
        return `${state.repeat(' ', maxW - nStr.length)}${nStr}. `;
      });
    },
    listItem(state, node) {
      state.renderContent(node);
    },
    taskList(state, node) {
      state.renderList(node, '  ', (i) => {
        const child = node.child(i);
        return child?.attrs?.checked ? '- [x] ' : '- [ ] ';
      });
    },
    taskItem(state, node) {
      state.renderContent(node);
    },
    paragraph(state, node) {
      state.renderInline(node);
      state.closeBlock(node);
    },
    image(state, node) {
      const alt = state.esc(String(node.attrs.alt || ''));
      const src = String(node.attrs.src || '');
      const title = node.attrs.title ? ` ${quoteTitle(String(node.attrs.title))}` : '';
      state.write(`![${alt}](${src}${title})`);
    },
    hardBreak(state, node, parent, index) {
      for (let i = index + 1; i < parent.childCount; i++) {
        if (parent.child(i).type !== node.type) {
          state.write('\\\n');
          return;
        }
      }
    },
    text(state, node) {
      state.text(node.text || '', !(state as any).inAutolink);
    },
  };

  const marks: Record<string, any> = {
    italic: { open: '*', close: '*', mixable: true, expelEnclosingWhitespace: true },
    bold: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    underline: { open: '<u>', close: '</u>', mixable: true, expelEnclosingWhitespace: true },
    highlight: { open: '<mark>', close: '</mark>', mixable: true, expelEnclosingWhitespace: true },
    code: defaultMarkdownSerializer.marks.code,
    link: {
      open(_state: MarkdownSerializerState, mark: any, parent: PMNode, index: number) {
        const isPlainUrl =
          !mark.attrs.title &&
          parent.child(index).isText &&
          parent.child(index).text === mark.attrs.href &&
          /^https?:\/\//i.test(mark.attrs.href || '');
        if (isPlainUrl) {
          (_state as any).inAutolink = true;
          return '<';
        }
        return '[';
      },
      close(state: MarkdownSerializerState, mark: any, parent: PMNode, index: number) {
        const isPlainUrl =
          !mark.attrs.title &&
          parent.child(index - 1)?.isText &&
          parent.child(index - 1).text === mark.attrs.href &&
          /^https?:\/\//i.test(mark.attrs.href || '');
        if (isPlainUrl) {
          (state as any).inAutolink = undefined;
          return '>';
        }
        const href = String(mark.attrs.href || '').replace(/[()]/g, '\\$&');
        const title = mark.attrs.title ? ` ${quoteTitle(String(mark.attrs.title))}` : '';
        return `](${href}${title})`;
      },
      mixable: true,
    },
  };

  // Pull extension-provided custom markdown serializers (nodes & marks).
  for (const ext of editor.extensionManager.extensions as AnyExtension[]) {
    const extStorage = (editor.storage as Record<string, any>)[ext.name];
    const spec = extStorage?.markdown?.serialize;
    if (!spec) continue;
    if (ext.type === 'node' && typeof spec === 'function') {
      nodes[ext.name] = (state, node, parent, index) => {
        spec.call({ editor, options: ext.options }, state, node, parent, index);
      };
    } else if (ext.type === 'mark' && typeof spec === 'object') {
      marks[ext.name] = spec;
    }
  }

  const pmSerializer = new MarkdownSerializer(nodes, marks, { strict: false });

  return {
    serialize(content: PMNode): string {
      return pmSerializer.serialize(content, {
        tightLists: options.tightLists,
      });
    },
  };
}

function buildMarkdownParser(editor: Editor, options: WikiMarkdownOptions) {
  const md = new MarkdownIt({
    html: options.html,
    linkify: false,
    breaks: false,
  });
  renderTaskListPlugin(md);

  for (const ext of editor.extensionManager.extensions as AnyExtension[]) {
    const extStorage = (editor.storage as Record<string, any>)[ext.name];
    const setup = extStorage?.markdown?.parse?.setup;
    if (typeof setup === 'function') {
      setup.call({ editor, options: ext.options }, md);
    }
  }

  return {
    md,
    parse(content: string, parseOptions?: { inline?: boolean }): string {
      const normalized = String(content ?? '').replace(/\r\n/g, '\n');
      if (parseOptions?.inline) {
        return md.renderInline(normalized);
      }
      return md.render(normalized);
    },
  };
}

function looksLikeMarkdown(text: string): boolean {
  if (!text || text.length > 200_000) return false;
  return (
    /(^|\n)(#{1,6}\s|>\s|[-*+]\s|\d+\.\s|```|---$|\|.+\|)/m.test(text) ||
    /\*\*[^*\n]+\*\*|~~[^~\n]+~~|\[[^\]]+\]\([^)]+\)|\[\[[a-z0-9-]+(?:\|[^\]]+)?\]\]|\{\{[a-z-]+::/i.test(text)
  );
}

export const WikiMarkdown = Extension.create<WikiMarkdownOptions, WikiMarkdownStorage>({
  name: 'markdown',

  priority: 50,

  addOptions() {
    return {
      html: true,
      tightLists: true,
      bulletListMarker: '-',
      transformPastedText: true,
      transformCopiedText: true,
    };
  },

  addStorage() {
    return {
      parser: {
        md: new MarkdownIt({ html: true }),
        parse: (content: string) => content,
      },
      serializer: {
        serialize: () => '',
      },
      getMarkdown: () => '',
    };
  },

  onBeforeCreate() {
    const parser = buildMarkdownParser(this.editor, this.options);
    const serializer = buildMarkdownSerializer(this.editor, this.options);
    this.storage.parser = parser;
    this.storage.serializer = serializer;
    this.storage.getMarkdown = () => serializer.serialize(this.editor.state.doc);
  },

  addProseMirrorPlugins() {
    const options = this.options;
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('wikiMarkdownClipboard'),
        props: {
          clipboardTextParser: (text, $context, plain) => {
            if (plain || !options.transformPastedText || !looksLikeMarkdown(text)) {
              return null as any;
            }
            const inlineOnly = !text.includes('\n') && $context.parent.inlineContent;
            const html = editor.storage.markdown.parser.parse(text, { inline: inlineOnly });
            const wrapper = document.createElement('div');
            wrapper.innerHTML = html;
            return PMDOMParser.fromSchema(editor.schema).parseSlice(wrapper, {
              preserveWhitespace: true,
              context: $context,
            });
          },
          clipboardTextSerializer: (slice) => {
            if (!options.transformCopiedText) return '';
            try {
              const doc = editor.schema.topNodeType.createAndFill(null, slice.content);
              if (doc) return editor.storage.markdown.serializer.serialize(doc);
            } catch {
              // Fall back to default plain text serialization for partial slices.
            }
            return slice.content.textBetween(0, slice.content.size, '\n\n');
          },
        },
      }),
    ];
  },
});

export { escapeHtmlAttr };
