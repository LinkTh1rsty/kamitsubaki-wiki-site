// Browsers index a rule by a class, id, attribute or tag in its last compound. A list such as
// :is(.a, .b) or :where(.a, .b) gives them no single key, so the rule is tested on every element.
// Splitting the list gives each branch a key while keeping its matches, specificity and position.
const maxBranches = 40;

function closing(text, open) {
  let depth = 0;
  let quote = '';
  for (let i = open; i < text.length; i += 1) {
    const char = text[i];
    if (char === '\\') { i += 1; continue; }
    if (quote) { if (char === quote) quote = ''; continue; }
    if (char === '"' || char === "'") quote = char;
    else if (char === '(' || char === '[') depth += 1;
    else if (char === ')' || char === ']') { depth -= 1; if (!depth) return i; }
  }
  return -1;
}

export function splitList(text) {
  const parts = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\') { i += 1; continue; }
    if (text[i] === '(' || text[i] === '[') { const end = closing(text, i); if (end < 0) return [text.trim()]; i = end; continue; }
    if (text[i] === ',') { parts.push(text.slice(start, i).trim()); start = i + 1; }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

// Tokens of a complex selector, or null when the syntax is outside what this parser handles.
function tokenize(text) {
  const tokens = [];
  for (let i = 0; i < text.length;) {
    const char = text[i];
    const combinator = /^\s*[>+~]\s*|^\s+/.exec(text.slice(i));
    if (combinator) { tokens.push({type: 'combinator', start: i, end: i += combinator[0].length}); continue; }
    if (char === '[') { const end = closing(text, i); if (end < 0) return null; tokens.push({type: 'attribute', start: i, end: i = end + 1}); continue; }
    if (char === '*') { tokens.push({type: 'universal', start: i, end: i += 1}); continue; }
    const name = /^(::?|\.|#)?((?:\\[\s\S]|[\w-]|[^\x00-\x7f])+)/.exec(text.slice(i));
    if (!name) return null;
    const start = i;
    i += name[0].length;
    const type = {'.': 'class', '#': 'id', ':': 'pseudo', '::': 'element'}[name[1]] || 'tag';
    const token = {type, name: name[2].toLowerCase(), start, end: i};
    if (text[i] === '(') { const end = closing(text, i); if (end < 0) return null; token.args = text.slice(i + 1, end); token.end = i = end + 1; }
    tokens.push(token);
  }
  return tokens;
}

const isList = token => token.type === 'pseudo' && token.args !== undefined && ['is', 'where'].includes(token.name);
const legacyElements = new Set(['before', 'after', 'first-line', 'first-letter']);

function subject(tokens) {
  return tokens.slice(tokens.findLastIndex(token => token.type === 'combinator') + 1);
}

function hasKey(selector) {
  const tokens = tokenize(selector);
  return Boolean(tokens) && subject(tokens).some(token => ['class', 'id', 'attribute', 'tag'].includes(token.type)
    || (isList(token) && splitList(token.args).length === 1 && hasKey(token.args)));
}

function specificity(selector) {
  const total = [0, 0, 0];
  const tokens = tokenize(selector);
  if (!tokens) return null;
  for (const token of tokens) {
    if (token.type === 'id') total[0] += 1;
    else if (token.type === 'class' || token.type === 'attribute') total[1] += 1;
    else if (token.type === 'tag' || token.type === 'element') total[2] += 1;
    else if (token.type === 'pseudo') {
      if (token.name === 'where') continue;
      if (legacyElements.has(token.name)) { total[2] += 1; continue; }
      if (!['is', 'not', 'has'].includes(token.name)) {
        if (token.args !== undefined && !['lang', 'dir'].includes(token.name)) return null;
        total[1] += 1;
        continue;
      }
      const branches = splitList(token.args).map(specificity);
      if (branches.includes(null)) return null;
      const highest = branches.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0];
      highest.forEach((value, index) => { total[index] += value; });
    }
  }
  return total;
}

export function bucketSelector(selector) {
  if (hasKey(selector) || selector.includes('&')) return [selector];
  const tokens = tokenize(selector);
  if (!tokens) return [selector];
  for (const token of subject(tokens)) {
    if (!isList(token)) continue;
    const branches = splitList(token.args);
    if (branches.length < 2 || branches.length > maxBranches || !branches.every(hasKey)) continue;
    const before = selector.slice(0, token.start);
    const after = selector.slice(token.end);
    const weights = branches.map(specificity);
    const even = token.name === 'where' || (!weights.includes(null) && new Set(weights.map(String)).size === 1);
    // Uneven :is() branches all weigh as much as the heaviest one, so the original list stays as a filter.
    return branches.map(branch => even
      ? `${before}:${token.name}(${branch})${after}`
      : `${before}:where(${branch}):is(${token.args})${after}`);
  }
  return [selector];
}

// daisyUI ships every tab style with .tab; the site only uses the boxed one.
export const unusedClasses = /^dui-(?:tabs-(?:border|lift|top|bottom|xs|sm|md|lg|xl)|tab-content)$/;

// True when a selector can only match an element carrying a class the site never renders.
export function needsUnusedClass(selector) {
  return Boolean(tokenize(selector)?.some(token => (token.type === 'class' && unusedClasses.test(token.name))
    || (isList(token) && splitList(token.args).every(needsUnusedClass))));
}

export default function bucketSelectors() {
  return {
    postcssPlugin: 'wiki-bucket-selectors',
    OnceExit(root) {
      root.walkRules(rule => {
        if (rule.parent?.type === 'rule' || (rule.parent?.type === 'atrule' && /keyframes$/i.test(rule.parent.name))) return;
        if (!/:(?:is|where)\(|\.dui-tab/i.test(rule.selector)) return;
        const selectors = splitList(rule.selector);
        const next = selectors.flatMap(bucketSelector).filter(selector => !needsUnusedClass(selector));
        if (!next.length) rule.remove();
        else if (next.length !== selectors.length || next.some((selector, index) => selector !== selectors[index])) rule.selector = next.join(',');
      });
      root.walkAtRules(/^(?:media|supports|layer|container)$/, rule => { if (rule.nodes && !rule.nodes.length) rule.remove(); });
    },
  };
}
bucketSelectors.postcss = true;
