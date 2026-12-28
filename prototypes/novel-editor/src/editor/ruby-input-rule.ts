import { Extension, InputRule } from '@tiptap/core';
import { rubySugarAtCaret } from '../../../../src/lib/editorRubyAssist.mjs';

const RUBY_SUGAR_RULE_RE = /\[([^\[\]{}\n]{1,80})\]\{([^\[\]{}\n]{1,80})\}$/u;

/**
 * Native Tiptap 3 InputRule bringing back the classic Kamitsubaki Wiki typing sugar:
 * typing `[花譜]{かふ}` immediately turns into a native `wikiInline` ruby node
 * while staying 100% undoable with ⌘Z.
 */
export const RubyInputRule = Extension.create({
  name: 'wikiRubyInputRule',

  addInputRules() {
    return [
      new InputRule({
        find: RUBY_SUGAR_RULE_RE,
        handler: ({ state, range, match }) => {
          const parsed = rubySugarAtCaret(match[0]);
          if (!parsed) return null;
          const nodeType = state.schema.nodes.wikiInline;
          if (!nodeType) return null;
          const base = parsed.text.trim();
          const kana = parsed.kana.trim();
          if (!base || !kana) return null;
          const node = nodeType.create({
            kind: 'ruby',
            syntax: 'shortcode',
            args: [base, kana, ''],
            source: `{{ruby|${base}|${kana}}}`,
          });
          state.tr.replaceWith(range.from, range.to, node);
        },
      }),
    ];
  },
});
