const INLINE_TOKEN_RE = /(`[^`\r\n]+`|https:\/\/[^\s<>'"`\u3000-\u303F\u3040-\u30FF\u3400-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]+)/g;
const TRAILING_PUNCT_RE = /[),.;:!?\]}>，。；：！？、》）】」』]+$/;

export function parseRichInline(line) {
  const source = String(line ?? '');
  const tokens = [];
  let cursor = 0;
  INLINE_TOKEN_RE.lastIndex = 0;
  for (const match of source.matchAll(INLINE_TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      tokens.push({ type: 'text', value: source.slice(cursor, start) });
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`') && raw.length > 2) {
      const code = raw.slice(1, -1);
      if (code.trim()) {
        tokens.push({ type: 'code', value: code });
      } else {
        tokens.push({ type: 'text', value: raw });
      }
      cursor = start + raw.length;
    } else if (raw.startsWith('https://')) {
      const stripped = raw.replace(TRAILING_PUNCT_RE, '');
      const tail = raw.slice(stripped.length);
      let validUrl = '';
      try {
        const parsed = new URL(stripped);
        if (parsed.protocol === 'https:') validUrl = parsed.href;
      } catch {
        validUrl = '';
      }
      if (validUrl) {
        tokens.push({ type: 'link', href: validUrl, label: stripped });
        if (tail) tokens.push({ type: 'text', value: tail });
      } else {
        tokens.push({ type: 'text', value: raw });
      }
      cursor = start + raw.length;
    } else {
      tokens.push({ type: 'text', value: raw });
      cursor = start + raw.length;
    }
  }
  if (cursor < source.length) {
    tokens.push({ type: 'text', value: source.slice(cursor) });
  }
  return tokens;
}

export function appendRichInline(target, text) {
  const doc = target.ownerDocument;
  const lines = String(text ?? '').split(/\r?\n/);
  lines.forEach((line, lineIndex) => {
    if (lineIndex > 0) target.append(doc.createElement('br'));
    for (const token of parseRichInline(line)) {
      if (token.type === 'code') {
        const code = doc.createElement('code');
        code.className = 'own-review-inline-code';
        code.textContent = token.value;
        target.append(code);
      } else if (token.type === 'link') {
        const link = doc.createElement('a');
        link.className = 'own-review-inline-link';
        link.href = token.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = token.label;
        target.append(link);
      } else if (token.value) {
        target.append(doc.createTextNode(token.value));
      }
    }
  });
}

export function appendRichBlocks(container, text, { singleParagraph = false } = {}) {
  const doc = container.ownerDocument;
  const raw = String(text ?? '');
  if (!raw) {
    const p = doc.createElement('p');
    container.append(p);
    return;
  }
  if (singleParagraph) {
    const p = doc.createElement('p');
    appendRichInline(p, raw);
    container.append(p);
    return;
  }
  const paragraphs = raw.split(/\r?\n[ \t]*\r?\n/);
  for (const para of paragraphs) {
    const p = doc.createElement('p');
    appendRichInline(p, para);
    container.append(p);
  }
}
