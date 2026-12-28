const NOISE_SELECTOR = [
  '[data-ai-chat]',
  '[data-ai-launcher]',
  '[data-ai-bubble]',
  '[data-ai-toggle]',
  '[data-obs-rail]',
  '[data-obs-brief-card]',
  '[aria-live]',
  'script',
  'style',
  'nav',
  'footer',
  'form',
  'button',
  'dialog',
  'template',
].join(', ');

function compactText(value, maxLength) {
  return String(value || '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLength);
}

function hashTextFnv1a(value) {
  let hash = 0x811c9dc5;
  const input = String(value || '');
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function classifyWikiRouteKind(pathname) {
  const path = String(pathname || '/');
  if (path === '/' || /^\/(?:zh|zh-tw|zh-hk|ja|en)\/?$/iu.test(path)) {
    return 'home';
  }
  if (
    /\/database\/.+\/.+/u.test(path) ||
    /\/articles\/read\//u.test(path) ||
    path.includes('/artists/') ||
    path.includes('/projects/') ||
    path.includes('/logs/')
  ) {
    return 'article';
  }
  return 'page';
}

function isInsideObserverUi(node) {
  return Boolean(
    node?.closest?.('[data-ai-chat], [data-obs-rail], [data-obs-brief-card]'),
  );
}

function extractSectionsFromRoot(rootNode) {
  const sections = [];
  const seenAnchors = new Set();
  const headingNodes = Array.from(rootNode.querySelectorAll('h2, h3')).filter(
    (node) => !isInsideObserverUi(node),
  );

  let autoIndex = 0;
  for (const heading of headingNodes) {
    const title = compactText(heading.textContent, 100);
    if (!title) continue;
    if (!heading.id) {
      autoIndex += 1;
      heading.id = `obs-heading-${autoIndex}`;
    }
    const anchor = heading.id;
    if (seenAnchors.has(anchor)) continue;
    seenAnchors.add(anchor);

    let excerpt = '';
    let sibling = heading.nextElementSibling;
    while (sibling && !/^H[1-3]$/u.test(sibling.tagName) && excerpt.length < 200) {
      if (sibling.matches('p, li, blockquote')) {
        const piece = compactText(sibling.textContent, 200);
        if (piece) excerpt = excerpt ? `${excerpt} ${piece}`.slice(0, 200) : piece;
      }
      sibling = sibling.nextElementSibling;
    }
    sections.push({ title, anchor, excerpt });
    if (sections.length >= 10) break;
  }

  // Also capture structured entity archive disclosures (#entry-music, #entry-albums, #entry-live, etc.)
  const entityMain = rootNode.closest?.('.entity-reader') || document.querySelector('.entity-reader');
  if (entityMain && sections.length < 10) {
    const disclosures = Array.from(
      entityMain.querySelectorAll('details.reader-disclosure[id]'),
    );
    for (const disclosure of disclosures) {
      if (sections.length >= 10) break;
      const anchor = disclosure.id;
      if (!anchor || seenAnchors.has(anchor)) continue;
      const titleEl = disclosure.querySelector('.reader-disclosure-title');
      const countEl = disclosure.querySelector('.reader-disclosure-count');
      const title = compactText(titleEl?.textContent, 80);
      if (!title) continue;
      seenAnchors.add(anchor);

      const sampleRecords = Array.from(
        disclosure.querySelectorAll('.reader-record-text strong, .related-list a'),
      )
        .map((el) => compactText(el.textContent, 40))
        .filter(Boolean)
        .slice(0, 4);
      const countText = compactText(countEl?.textContent, 12);
      const excerpt = sampleRecords.length
        ? `${countText ? `共 ${Number.parseInt(countText, 10) || countText} 项：` : ''}${sampleRecords.join('、')}`
        : '';

      sections.push({ title, anchor, excerpt });
    }
  }

  return sections;
}

export function extractWikiPageContext(root, preResolvedRoot = null, preExtractedText = null) {
  const contextRoot =
    preResolvedRoot ||
    document.querySelector('[data-page-context-root]') ||
    Array.from(document.querySelectorAll('main')).find((node) => !isInsideObserverUi(node)) ||
    document.body;

  const title =
    Array.from(document.querySelectorAll('h1')).find((node) => !isInsideObserverUi(node))
      ?.textContent ||
    contextRoot?.querySelector('h1')?.textContent ||
    document.title ||
    '';
  const description =
    document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
  const headings = Array.from((contextRoot || document).querySelectorAll('h1, h2, h3'))
    .filter((heading) => !isInsideObserverUi(heading))
    .map((heading) => compactText(heading.textContent, 90))
    .filter(Boolean)
    .slice(0, 18);
  const sections = contextRoot ? extractSectionsFromRoot(contextRoot) : [];

  let rawText = typeof preExtractedText === 'string' ? preExtractedText : '';
  if (!rawText && contextRoot) {
    const cloned = contextRoot.cloneNode(true);
    if (cloned instanceof HTMLElement) {
      cloned.querySelectorAll(NOISE_SELECTOR).forEach((node) => node.remove());
      rawText = cloned.textContent || '';
    }
  }

  const pathname = window.location.pathname;
  const kind =
    contextRoot?.getAttribute?.('data-entity-kind') || classifyWikiRouteKind(pathname);
  const slug = contextRoot?.getAttribute?.('data-entity-id') || '';
  const text = compactText(rawText, kind === 'home' ? 12000 : 10000);
  const locale = root?.dataset?.locale || document.documentElement.lang || 'zh';
  const anchorSig = sections.map((s) => s.anchor).join(',');
  const contentHash = hashTextFnv1a(
    `${pathname}|${title}|${description}|${headings.join('|')}|${anchorSig}|${text.slice(0, 600)}`,
  );

  return {
    url: window.location.href,
    title: compactText(title, 160),
    description: compactText(description, 260),
    headings,
    sections,
    text,
    kind,
    slug,
    contentHash,
    locale,
  };
}
