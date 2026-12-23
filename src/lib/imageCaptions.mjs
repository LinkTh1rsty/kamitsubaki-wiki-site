import { splitShortcodeArguments } from './shortcodeArguments.mjs';

const VALID_SIZES = new Set(['compact', 'default', 'wide', 'float-right']);
const IMAGE_META_COMMENT = /^<!--\s*wiki-editor:image\s+(\{[\s\S]*?\})\s*-->$/;
const IMAGE_GRID_OPEN = /^\{\{image-grid(?:::(?:\\.|[^{}])*)?\}\}$/i;
const IMAGE_GRID_CLOSE = /^\{\{\/image-grid\}\}$/i;

function paragraphPlainText(node) {
  if (node?.type !== 'paragraph' || node.children?.length !== 1 || node.children[0].type !== 'text') {
    return null;
  }
  return node.children[0].value.trim();
}

function isStandaloneImageParagraph(node) {
  return node?.type === 'paragraph' && node.children?.length === 1 && node.children[0].type === 'image';
}

function safeCreditUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

export function parseImageMetaComment(raw) {
  const match = String(raw || '').trim().match(IMAGE_META_COMMENT);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const size = VALID_SIZES.has(parsed.size) ? parsed.size : 'default';
    const credit = typeof parsed.credit === 'string' ? parsed.credit.trim().slice(0, 300) : '';
    const creditUrl = safeCreditUrl(parsed.creditUrl) || '';
    const hasCaption = parsed.hasCaption === true;
    return { size, credit, creditUrl, hasCaption };
  } catch {
    return null;
  }
}

function buildCreditNode(credit, creditUrl) {
  if (!credit) return null;
  const href = safeCreditUrl(creditUrl);
  return {
    type: 'paragraph',
    data: {
      hName: 'span',
      hProperties: { className: ['wiki-figure__credit'] },
    },
    children: href
      ? [
          {
            type: 'link',
            url: href,
            children: [{ type: 'text', value: credit }],
          },
        ]
      : [{ type: 'text', value: credit }],
  };
}

function transformImageGrids(node) {
  if (!Array.isArray(node?.children)) return;
  const out = [];
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    const text = paragraphPlainText(child);
    if (!text || !IMAGE_GRID_OPEN.test(text)) {
      transformImageGrids(child);
      out.push(child);
      continue;
    }
    let closeIndex = i + 1;
    while (closeIndex < node.children.length) {
      const marker = paragraphPlainText(node.children[closeIndex]);
      if (marker && IMAGE_GRID_CLOSE.test(marker)) break;
      closeIndex += 1;
    }
    if (closeIndex >= node.children.length) {
      out.push(child);
      continue;
    }
    const rawArgs = text.slice('{{image-grid'.length, -2);
    const args = rawArgs.startsWith('::') ? splitShortcodeArguments(rawArgs) : [];
    const colsNum = Number(args[0]);
    const cols = Number.isInteger(colsNum) && colsNum >= 2 && colsNum <= 4 ? colsNum : 2;
    const captionText = String(args[1] || '').trim();

    const inner = node.children.slice(i + 1, closeIndex);
    const items = [];
    for (let j = 0; j < inner.length; j += 1) {
      const part = inner[j];
      if (!isStandaloneImageParagraph(part)) continue;
      const imgNode = part.children[0];
      let itemCaption = null;
      if (
        j + 2 < inner.length &&
        inner[j + 1]?.type === 'html' &&
        inner[j + 1].value.trim() === '<!-- wiki-editor:image-caption -->' &&
        inner[j + 2]?.type === 'paragraph'
      ) {
        itemCaption = inner[j + 2];
        j += 2;
      }
      items.push({
        type: 'paragraph',
        data: { hName: 'figure', hProperties: { className: ['wiki-image-grid__item'] } },
        children: itemCaption
          ? [imgNode, { ...itemCaption, data: { ...itemCaption.data, hName: 'figcaption' } }]
          : [imgNode],
      });
    }
    if (!items.length) {
      out.push(child);
      continue;
    }
    const children = [
      {
        type: 'paragraph',
        data: { hName: 'div', hProperties: { className: ['wiki-image-grid__items'] } },
        children: items,
      },
    ];
    if (captionText) {
      children.push({
        type: 'paragraph',
        data: { hName: 'figcaption' },
        children: [{ type: 'text', value: captionText }],
      });
    }
    out.push({
      type: 'paragraph',
      data: {
        hName: 'figure',
        hProperties: { className: ['wiki-image-grid', `wiki-image-grid--cols-${cols}`] },
      },
      children,
    });
    i = closeIndex;
  }
  node.children = out;
}

// The saved marker belongs to the preceding image, rather than an unrelated
// following paragraph. Supports both legacy <!-- wiki-editor:image-caption -->
// and structured <!-- wiki-editor:image {...} --> layout/credit markers, plus {{image-grid}}.
export default function remarkImageCaptions() {
  return (tree) => {
    transformImageGrids(tree);
    const visit = (node) => {
      if (!Array.isArray(node?.children)) return;
      for (let index = 1; index < node.children.length; index += 1) {
        const marker = node.children[index];
        const image = node.children[index - 1];
        if (marker?.type !== 'html' || !isStandaloneImageParagraph(image)) continue;

        const trimmed = marker.value.trim();
        if (trimmed === '<!-- wiki-editor:image-caption -->') {
          const caption = node.children[index + 1];
          if (caption?.type !== 'paragraph') continue;
          node.children.splice(index - 1, 3, {
            type: 'paragraph',
            data: { hName: 'figure' },
            children: [
              image.children[0],
              { ...caption, data: { ...caption.data, hName: 'figcaption' } },
            ],
          });
          index -= 1;
          continue;
        }

        const meta = parseImageMetaComment(trimmed);
        if (!meta) continue;
        const caption = meta.hasCaption ? node.children[index + 1] : null;
        const consumeCount = caption?.type === 'paragraph' ? 3 : 2;
        const figureClasses = ['wiki-figure'];
        if (meta.size && meta.size !== 'default') figureClasses.push(`wiki-figure--${meta.size}`);
        const creditNode = buildCreditNode(meta.credit, meta.creditUrl);

        const captionChildren = [];
        if (caption?.type === 'paragraph') captionChildren.push(...(caption.children || []));
        if (creditNode) captionChildren.push(creditNode);

        const figureChildren = [image.children[0]];
        if (captionChildren.length) {
          figureChildren.push({
            type: 'paragraph',
            data: { hName: 'figcaption' },
            children: captionChildren,
          });
        }

        node.children.splice(index - 1, consumeCount, {
          type: 'paragraph',
          data: { hName: 'figure', hProperties: { className: figureClasses } },
          children: figureChildren,
        });
        index -= 1;
      }
      node.children.forEach(visit);
    };
    visit(tree);
  };
}
