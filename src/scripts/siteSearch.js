import { setLoadingStatus } from '../lib/loadingStatus.mjs';
import { lockModalScroll } from '../lib/modalScroll.mjs';
import { loadIdentityIndex, searchPagefind } from '../lib/pagefindSearch.mjs';
import { createIcon, setIconLabel } from '../lib/icons.mjs';
import { articleCopy } from '../lib/articleCopy.mjs';
import { normalizeSearchText, searchKindGroups, searchResultPath } from '../lib/siteSearch.mjs';
import { getSearchShortcut } from '../lib/searchShortcut.mjs';

let cjkModulePromise;
const enginePromises = new Map();

function updateSearchShortcutHints() {
  const shortcut = getSearchShortcut({
    platform: navigator.platform,
    userAgent: navigator.userAgent,
  });

  document.querySelectorAll('[data-search-shortcut]').forEach((hint) => {
    hint.textContent = shortcut;
  });
}

function readCopy(root) {
  try {
    return JSON.parse(root.dataset.copy || '{}');
  } catch {
    return {};
  }
}

function resultCount(copy, count) {
  const template = String(copy.resultCountTemplate || '{count} results');
  if (template.includes('|')) {
    const [singular, plural] = template.split('|');
    return (count === 1 ? singular : plural).replace('{count}', String(count));
  }
  return template.replace('{count}', String(count));
}

function identityIndexUrlFor(locale) {
  return `/pagefind/${locale}/identity-index.json`;
}

function loadEngine(locale) {
  if (!enginePromises.has(locale)) {
    const url = `/pagefind/${locale}/pagefind.js`;
    enginePromises.set(
      locale,
      import(/* @vite-ignore */ url)
        .then(async (engine) => {
          await engine.options({
            basePath: `/pagefind/${locale}/`,
            language: locale.startsWith('zh') ? 'zh' : locale,
          });
          return engine;
        })
        .catch((error) => {
          enginePromises.delete(locale);
          throw error;
        }),
    );
  }
  return enginePromises.get(locale);
}

function loadCjkHelpers() {
  if (!cjkModulePromise) {
    cjkModulePromise = import('../lib/cjkSearch.mjs')
      .then((module) => ({
        foldText: module.foldCjkSearchText || normalizeSearchText,
        foldChar: module.foldCjkChar || ((ch) => ch.normalize('NFKC').toLocaleLowerCase()),
      }))
      .catch(() => ({
        foldText: normalizeSearchText,
        foldChar: (ch) => ch.normalize('NFKC').toLocaleLowerCase(),
      }));
  }
  return cjkModulePromise;
}

function warmSearchEngine(locale) {
  void loadIdentityIndex(identityIndexUrlFor(locale)).catch(() => {});
  void loadEngine(locale).catch(() => {});
  void loadCjkHelpers().catch(() => {});
}

async function searchDynamicArticles(query, locale, apiBase, signal) {
  if (!apiBase || !query) return [];
  const contentLocale = locale.startsWith('zh') ? 'zh' : locale;
  const timeoutSignal = AbortSignal.timeout(3500);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  try {
    const response = await fetch(
      `${apiBase}/api/articles?locale=${encodeURIComponent(contentLocale)}&q=${encodeURIComponent(query)}&offset=0`,
      { signal: combinedSignal, headers: { Accept: 'application/json' } },
    );
    if (!response.ok) return [];
    const data = await response.json();
    const items = Array.isArray(data?.items) ? data.items.slice(0, 4) : [];
    return items
      .filter((item) => item && item.id && item.title)
      .map((item) => ({
        path: `/${locale}/articles/read/${encodeURIComponent(item.id)}/`,
        kind: 'article',
        title: String(item.title),
        description: String(item.summary || ''),
      }));
  } catch {
    return [];
  }
}

function findFoldedHighlightRanges(source, query, foldText, foldChar) {
  const foldedQuery = foldText(query);
  const tokens = [...new Set(foldedQuery.split(/\s+/u).filter(Boolean))].sort(
    (left, right) => right.length - left.length,
  );
  if (!tokens.length) return [];

  // Map every folded character index back to its original UTF-16 slice in `source`.
  const foldedChars = [];
  const charStartOffsets = [];
  const charEndOffsets = [];
  let offset = 0;

  for (const ch of source) {
    const start = offset;
    offset += ch.length;
    const folded = foldChar(ch);
    for (const foldedUnit of folded) {
      foldedChars.push(foldedUnit);
      charStartOffsets.push(start);
      charEndOffsets.push(offset);
    }
  }

  const foldedSource = foldedChars.join('');
  if (!foldedSource) return [];

  const rawRanges = [];
  for (const token of tokens) {
    let searchFrom = 0;
    while (searchFrom < foldedSource.length) {
      const hitIndex = foldedSource.indexOf(token, searchFrom);
      if (hitIndex === -1) break;
      const hitEndIndex = hitIndex + token.length - 1;
      if (hitIndex < charStartOffsets.length && hitEndIndex < charEndOffsets.length) {
        rawRanges.push([charStartOffsets[hitIndex], charEndOffsets[hitEndIndex]]);
      }
      searchFrom = hitIndex + token.length;
    }
  }

  if (!rawRanges.length) return [];
  rawRanges.sort((left, right) => left[0] - right[0] || right[1] - left[1]);

  const merged = [];
  for (const [start, end] of rawRanges) {
    if (!merged.length || start > merged[merged.length - 1][1]) {
      merged.push([start, end]);
    } else if (end > merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = end;
    }
  }
  return merged;
}

function appendHighlightedText(target, text, query, helpers) {
  const source = String(text || '');
  if (!source) return;
  const foldText = helpers?.foldText || normalizeSearchText;
  const foldChar = helpers?.foldChar || ((ch) => ch.normalize('NFKC').toLocaleLowerCase());
  const ranges = findFoldedHighlightRanges(source, query, foldText, foldChar);

  if (!ranges.length) {
    target.textContent = source;
    return;
  }

  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) {
      target.append(document.createTextNode(source.slice(cursor, start)));
    }
    const mark = document.createElement('mark');
    mark.textContent = source.slice(start, end);
    target.append(mark);
    cursor = end;
  }
  if (cursor < source.length) {
    target.append(document.createTextNode(source.slice(cursor)));
  }
}

function chooseResultSnippet(result, query, helpers) {
  const description = String(result.description || '').trim();
  const excerpt = String(result.excerpt || '').replace(/\s+/gu, ' ').trim();
  if (!description) return excerpt;
  if (!excerpt) return description;

  const foldText = helpers?.foldText || normalizeSearchText;
  const tokens = foldText(query).split(/\s+/u).filter(Boolean);
  if (!tokens.length) return description;

  const titleAndDesc = foldText(`${result.title || ''} ${description}`);
  const matchedInSummary = tokens.some((token) => titleAndDesc.includes(token));
  if (matchedInSummary) return description;

  const foldedExcerpt = foldText(excerpt);
  if (tokens.some((token) => foldedExcerpt.includes(token))) {
    return excerpt;
  }
  return description;
}

function createResult(result, query, copy, index, helpers) {
  const resultPath = searchResultPath(result.path || result.url);
  const link = document.createElement('a');
  link.className = 'site-search__result';
  link.id = `site-search-result-${index}`;
  link.href = resultPath;
  link.setAttribute('role', 'option');
  link.setAttribute('aria-selected', 'false');

  const meta = document.createElement('span');
  meta.className = 'site-search__result-meta';
  const kind = document.createElement('span');
  kind.textContent =
    copy.resultKinds?.[result.kind] ||
    copy.kinds?.[result.kind] ||
    String(result.kind || 'wiki').toUpperCase();
  const detail = document.createElement('span');
  detail.textContent = result.subtitle
    ? `${result.subtitle} · ${resultPath.replace(/\/$/, '')}`
    : resultPath.replace(/\/$/, '');
  meta.append(kind, detail);

  const title = document.createElement('strong');
  appendHighlightedText(title, result.title, query, helpers);

  const excerpt = document.createElement('span');
  excerpt.className = 'site-search__result-excerpt';
  appendHighlightedText(excerpt, chooseResultSnippet(result, query, helpers), query, helpers);

  const arrow = createIcon('arrow-right');

  link.append(meta, title, excerpt, arrow);
  return link;
}

function loadingMoreLabel(locale) {
  if (locale === 'ja') return '読み込み中…';
  if (locale === 'en') return 'Loading…';
  if (locale === 'zh-tw' || locale === 'zh-hk') return '載入中…';
  return '加载中…';
}

function showMoreLabel(locale, shown, total) {
  const labels = {
    zh: `继续查看 · ${shown}/${total}`,
    'zh-tw': `繼續查看 · ${shown}/${total}`,
    'zh-hk': `繼續查看 · ${shown}/${total}`,
    ja: `さらに表示 · ${shown}/${total}`,
    en: `Show more · ${shown}/${total}`,
  };
  return labels[locale] || `Show more · ${shown}/${total}`;
}

function initializeSearch(root) {
  if (!(root instanceof HTMLElement) || root.dataset.initialized === 'true') return;
  root.dataset.initialized = 'true';

  const copy = readCopy(root);
  const input = root.querySelector('[data-search-input]');
  const resultsRoot = root.querySelector('[data-search-results]');
  const status = root.querySelector('[data-search-status]');
  const close = root.querySelector('[data-search-close]');
  const form = root.querySelector('[data-search-form]');
  let engine;
  let queryGeneration = 0;
  let activeIndex = -1;
  let activeKind = '';
  let cjkHelpers = {
    foldText: normalizeSearchText,
    foldChar: (ch) => ch.normalize('NFKC').toLocaleLowerCase(),
  };
  let searchTimer = 0;
  let closeAnimationTimer = 0;
  let isComposing = false;
  let previouslyFocused = null;
  let releaseScroll = null;
  let matches = [];
  let shown = 0;
  let renderedCount = 0;
  let articleResults = [];
  let articleAbortController = null;
  const renderedUrls = new Set();

  if (
    !(input instanceof HTMLInputElement) ||
    !(resultsRoot instanceof HTMLElement) ||
    !(status instanceof HTMLElement)
  ) {
    return;
  }

  const resultLinks = () => [...resultsRoot.querySelectorAll('.site-search__result')];
  const isOpen = () => !root.hidden && !root.classList.contains('is-closing');

  const moreButton = document.createElement('button');
  moreButton.type = 'button';
  moreButton.className = 'site-search__more';
  moreButton.hidden = true;

  const articleLink = document.createElement('a');
  articleLink.dataset.articleSearchLink = '';
  articleLink.className = 'site-search__article-link';
  articleLink.hidden = true;

  // Deterministic DOM order: resultsRoot -> moreButton -> articleLink.
  resultsRoot.after(moreButton, articleLink);

  let batchGeneration = 0;

  const syncAriaExpanded = () => {
    input.setAttribute('aria-expanded', String(isOpen() && resultLinks().length > 0));
  };

  const updateStatusSummary = () => {
    const totalCount = Math.max(renderedCount, matches.length) + articleResults.length;
    const visibleCount = renderedCount + articleResults.length;
    status.textContent =
      shown < matches.length
        ? `${resultCount(copy, totalCount)} · ${visibleCount}/${totalCount}`
        : resultCount(copy, totalCount);
    syncAriaExpanded();
  };

  const showNext = async () => {
    const generation = queryGeneration;
    const query = input.value.trim();
    const locale = root.dataset.locale || 'zh';
    if (batchGeneration === generation) return;
    batchGeneration = generation;
    moreButton.disabled = true;
    moreButton.textContent = loadingMoreLabel(locale);

    try {
      const slice = matches.slice(shown, shown + 12);
      const batch = await Promise.all(slice.map((result) => result.data()));
      if (generation !== queryGeneration) return;

      const fragment = document.createDocumentFragment();
      for (const record of batch) {
        if (!record || record.__duplicate) continue;
        const normalizedPath = searchResultPath(record.url);
        if (renderedUrls.has(normalizedPath)) continue;
        renderedUrls.add(normalizedPath);

        const node = createResult(
          {
            path: record.url,
            ...record.meta,
            excerpt: record.plain_excerpt || record.excerpt || '',
          },
          query,
          copy,
          renderedCount,
          cjkHelpers,
        );
        fragment.append(node);
        renderedCount += 1;
      }

      const articleBucket = resultsRoot.querySelector('[data-article-results]');
      if (articleBucket) {
        articleBucket.before(fragment);
      } else {
        resultsRoot.append(fragment);
      }

      shown += slice.length;
      moreButton.hidden = shown >= matches.length;
      moreButton.textContent = showMoreLabel(locale, Math.min(shown, matches.length), matches.length);
      updateStatusSummary();
    } catch {
      if (generation === queryGeneration) {
        status.textContent = copy.error;
        moreButton.hidden = false;
        moreButton.textContent = copy.retry || 'Retry';
      }
    } finally {
      if (batchGeneration === generation) batchGeneration = 0;
      moreButton.disabled = false;
    }
  };

  moreButton.addEventListener('click', showNext);

  const finishClose = () => {
    root.hidden = true;
    if (root instanceof HTMLDialogElement && root.open) root.close();
    releaseScroll?.();
    releaseScroll = null;
    root.classList.remove('is-closing');
    document.documentElement.classList.remove('site-search-open');
    input.setAttribute('aria-expanded', 'false');
    if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    previouslyFocused = null;
  };

  const closeSearch = () => {
    if (root.hidden || root.classList.contains('is-closing')) return;
    root.classList.add('is-closing');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeAnimationTimer = window.setTimeout(finishClose, reducedMotion ? 0 : 190);
  };

  const setActive = (nextIndex) => {
    const links = resultLinks();
    if (!links.length) {
      activeIndex = -1;
      input.removeAttribute('aria-activedescendant');
      return;
    }

    activeIndex = (nextIndex + links.length) % links.length;
    links.forEach((link, index) => {
      const selected = index === activeIndex;
      link.classList.toggle('is-active', selected);
      link.setAttribute('aria-selected', String(selected));
      if (selected) {
        input.setAttribute('aria-activedescendant', link.id);
        link.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const appendArticleResults = (dynamicArticles, query, generation) => {
    if (generation !== queryGeneration || !dynamicArticles.length) return;
    articleResults = dynamicArticles;

    const bucket = document.createElement('div');
    bucket.dataset.articleResults = '';
    bucket.className = 'site-search__article-group';
    dynamicArticles.forEach((record, index) => {
      const normalizedPath = searchResultPath(record.path);
      if (renderedUrls.has(normalizedPath)) return;
      renderedUrls.add(normalizedPath);
      bucket.append(
        createResult(record, query, copy, renderedCount + index + 1000, cjkHelpers),
      );
    });
    if (bucket.childElementCount > 0) {
      resultsRoot.append(bucket);
      updateStatusSummary();
    }
  };

  const render = async () => {
    const generation = ++queryGeneration;
    const query = input.value.trim();
    const locale = root.dataset.locale || 'zh';
    articleAbortController?.abort();
    articleAbortController = null;
    resultsRoot.replaceChildren();
    renderedUrls.clear();
    matches = [];
    shown = 0;
    renderedCount = 0;
    articleResults = [];
    moreButton.hidden = true;
    articleLink.hidden = !query;
    setIconLabel(articleLink, `${articleCopy(locale).searchLabel} ↗`);
    articleLink.href = `/${locale}/articles/?q=${encodeURIComponent(query)}`;
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');

    if (!query) {
      status.textContent = copy.idle;
      return;
    }

    setLoadingStatus(status, copy.loading);
    const shouldSearchArticles = !activeKind || activeKind === 'log';
    const currentArticleController = shouldSearchArticles ? new AbortController() : null;
    articleAbortController = currentArticleController;
    const articlePromise = shouldSearchArticles
      ? searchDynamicArticles(
          query,
          locale,
          root.dataset.articleApi || '',
          currentArticleController?.signal,
        )
      : Promise.resolve([]);

    let pagefindFailed = false;
    try {
      const [loadedEngine, loadedHelpers] = await Promise.all([
        engine ? Promise.resolve(engine) : loadEngine(locale),
        loadCjkHelpers(),
      ]);
      if (generation !== queryGeneration) return;
      engine = loadedEngine;
      cjkHelpers = loadedHelpers;

      const kinds = searchKindGroups[activeKind] || (activeKind ? [activeKind] : null);
      const result = await searchPagefind(engine, cjkHelpers.foldText(query), kinds, locale, {
        identityIndexUrl: identityIndexUrlFor(locale),
      });
      if (generation !== queryGeneration) return;
      matches = result;
    } catch {
      if (generation !== queryGeneration) return;
      pagefindFailed = true;
    }

    // Non-blocking local render: never wait up to 3.5s on remote `/api/articles`
    // before showing instant local Wiki hits.
    if (matches.length) {
      await showNext();
      window.dispatchEvent(
        new CustomEvent('wiki:analytics-event', {
          detail: { name: 'site_search', query, resultCount: matches.length, kind: activeKind || 'all' },
        }),
      );
      articlePromise.then((dynamicArticles) => {
        appendArticleResults(dynamicArticles, query, generation);
      });
      return;
    }

    const dynamicArticles = await articlePromise;
    if (generation !== queryGeneration) return;
    appendArticleResults(dynamicArticles, query, generation);

    if (pagefindFailed && !articleResults.length) {
      status.replaceChildren();
      const message = document.createElement('span');
      message.textContent = copy.error;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'site-search__retry-btn';
      retry.textContent = copy.retry || 'Retry';
      retry.onclick = render;
      status.append(message, retry);
      return;
    }

    if (!matches.length && !articleResults.length) {
      status.textContent = copy.empty;
      window.dispatchEvent(
        new CustomEvent('wiki:analytics-event', {
          detail: { name: 'site_search', query, resultCount: 0, kind: activeKind || 'all' },
        }),
      );
    } else if (articleResults.length) {
      window.dispatchEvent(
        new CustomEvent('wiki:analytics-event', {
          detail: { name: 'site_search', query, resultCount: articleResults.length, kind: activeKind || 'all' },
        }),
      );
    }
  };

  const openSearch = async () => {
    window.clearTimeout(closeAnimationTimer);
    const wasHidden = root.hidden;
    root.classList.remove('is-closing');
    warmSearchEngine(root.dataset.locale || 'zh');
    if (wasHidden) {
      previouslyFocused = document.activeElement;
      root.hidden = false;
      releaseScroll = lockModalScroll();
      try {
        if (root instanceof HTMLDialogElement) root.showModal();
      } catch (error) {
        releaseScroll?.();
        releaseScroll = null;
        root.hidden = true;
        throw error;
      }
      document.documentElement.classList.add('site-search-open');
    }
    window.requestAnimationFrame(() => input.focus());

    await render();
  };

  document.querySelectorAll('[data-search-open]').forEach((trigger) => {
    if (trigger.dataset.searchBound === 'true') return;
    trigger.dataset.searchBound = 'true';
    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const menu = trigger.closest('details');
      if (menu instanceof HTMLDetailsElement) menu.open = false;
      openSearch();
    });
  });

  window.addEventListener('wiki:open-search', (event) => {
    const detail = event instanceof CustomEvent ? event.detail : null;
    if (detail && typeof detail.query === 'string') {
      input.value = detail.query;
    }
    if (detail && typeof detail.kind === 'string') {
      const targetBtn = root.querySelector(`[data-search-kind="${CSS.escape(detail.kind)}"]`);
      if (targetBtn instanceof HTMLElement) {
        activeKind = detail.kind === 'all' ? '' : detail.kind;
        root.querySelectorAll('[data-search-kind]').forEach((candidate) => {
          const selected = candidate === targetBtn;
          candidate.classList.toggle('is-active', selected);
          candidate.setAttribute('aria-pressed', String(selected));
        });
      }
    }
    void openSearch();
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
      return;
    }

    if (!isOpen() || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    } else if (event.target !== input) {
      // Active-descendant navigation belongs to the query, not other focused controls.
      return;
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(activeIndex - 1);
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      resultLinks()[activeIndex]?.click();
    }
  });

  input.addEventListener('compositionstart', () => {
    isComposing = true;
  });

  input.addEventListener('compositionend', () => {
    isComposing = false;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(render, 50);
  });

  input.addEventListener('input', (event) => {
    if (isComposing || event.isComposing) return;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(render, 70);
  });

  resultsRoot.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    const links = resultLinks();
    const rank = Math.max(1, links.indexOf(link) + 1);
    const query = input.value.trim();
    const targetPath = searchResultPath(link.getAttribute('href') || '');
    const title = (link.querySelector('strong, .site-search__title')?.textContent || link.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    window.dispatchEvent(
      new CustomEvent('wiki:analytics-event', {
        detail: { name: 'search_select', query, rank, targetPath, title },
      }),
    );
  });

  root.querySelectorAll('[data-search-kind]').forEach((button) => {
    button.addEventListener('click', () => {
      activeKind = button.dataset.searchKind === 'all' ? '' : button.dataset.searchKind || '';
      root.querySelectorAll('[data-search-kind]').forEach((candidate) => {
        const selected = candidate === button;
        candidate.classList.toggle('is-active', selected);
        candidate.setAttribute('aria-pressed', String(selected));
      });
      render();
      input.focus();
    });
  });

  close?.addEventListener('click', closeSearch);
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const links = resultLinks();
    if (links.length) links[Math.max(activeIndex, 0)]?.click();
  });
  root.addEventListener('click', (event) => {
    if (event.target === root) closeSearch();
  });
  root.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeSearch();
  });
  root.addEventListener('close', () => {
    if (!root.hidden) finishClose();
  });
  window.addEventListener('pagehide', () => releaseScroll?.(), { once: true });
}

function bootSiteSearch() {
  updateSearchShortcutHints();
  const dialog = document.querySelector('[data-site-search]');
  if (dialog) initializeSearch(dialog);
}

bootSiteSearch();
document.addEventListener('astro:page-load', bootSiteSearch);
