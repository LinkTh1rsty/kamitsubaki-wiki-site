import observerSidebarCssUrl from '../styles/observerSidebar.css?url';
import { ensureStylesheet, scheduleIdle } from '../lib/lazyAsset.js';
import { extractWikiPageContext } from '../lib/aiPageContext.mjs';
import {
  buildAiLocaleRequest,
  convertAiResponseText,
  isTraditionalAiResponseLocale,
  loadTraditionalConverters,
} from '../lib/aiResponseLocale.mjs';
import { createIcon } from '../lib/icons.mjs';
import { splitHighlightedInquirySegments } from '../lib/observerIntelUi.mjs';
import {
  createEntityMediaSlot,
  fetchObserverPageBrief,
  jumpToArticleAnchor,
} from '../lib/observerBriefHelpers.mjs';

function initBriefCard(card) {
  if (!(card instanceof HTMLElement) || card.dataset.initialized === 'true') return;
  card.dataset.initialized = 'true';

  const copy = JSON.parse(card.dataset.copy || '{}');
  const locale = card.dataset.locale || document.documentElement.lang || 'zh';
  const apiBase = card.dataset.apiBase || 'https://api.kamitsubaki.wiki';
  const metaEl = card.querySelector('[data-obs-brief-meta]');
  const panelEl = card.querySelector('[data-obs-brief-panel]');
  const summaryEl = card.querySelector('[data-obs-brief-summary]');
  const chipsEl = card.querySelector('[data-obs-brief-chips]');
  const expandedEl = card.querySelector('[data-obs-brief-expanded]');
  const highlightsEl = card.querySelector('[data-obs-brief-highlights]');
  const followupsEl = card.querySelector('[data-obs-brief-followups]');
  const toggleBtn = card.querySelector('[data-obs-brief-toggle]');
  const toggleLabel = card.querySelector('[data-obs-brief-toggle-label]');
  const openRailBtn = card.querySelector('[data-obs-brief-open-rail]');

  let loadPromise = null;
  let loadedState = 'idle'; // 'idle' | 'loading' | 'ready' | 'empty'

  const renderBrief = (brief, localeCode) => {
    const highlights = Array.isArray(brief?.highlights) ? brief.highlights : [];
    const recommendations = Array.isArray(brief?.recommendations) ? brief.recommendations : [];
    const followups = Array.isArray(brief?.followups) ? brief.followups : [];
    const hasData = Boolean(brief && (brief.summary || highlights.length || recommendations.length));

    if (!hasData) {
      loadedState = 'empty';
      card.dataset.state = 'empty';
      if (summaryEl instanceof HTMLElement) {
        summaryEl.textContent = convertAiResponseText(copy.unavailable || '', localeCode);
      }
      return false;
    }

    loadedState = 'ready';
    card.dataset.state = 'ready';

    // Update fixed single-line header badge without altering card height (0 CLS).
    if (metaEl instanceof HTMLElement) {
      const parts = [];
      if (highlights.length && copy.readyHighlights) {
        parts.push(String(copy.readyHighlights).replace('{n}', String(highlights.length)));
      }
      if (recommendations.length && copy.readyRelated) {
        parts.push(String(copy.readyRelated).replace('{n}', String(Math.min(recommendations.length, 4))));
      }
      const badge = parts.length ? parts.join(' · ') : (copy.readySummary || '');
      metaEl.textContent = convertAiResponseText(badge, localeCode);
    }

    if (summaryEl instanceof HTMLElement) {
      summaryEl.textContent = convertAiResponseText(brief.summary || '', localeCode);
    }

    if (chipsEl instanceof HTMLElement && recommendations.length) {
      chipsEl.replaceChildren();
      const label = document.createElement('div');
      label.className = 'obs-brief__links-label';
      label.textContent = convertAiResponseText(copy.relatedLabel || '关联档案', localeCode);
      chipsEl.append(label);

      const grid = document.createElement('div');
      grid.className = 'obs-brief__cards';
      for (const rec of recommendations.slice(0, 4)) {
        if (!rec?.url || !rec?.title) continue;
        const cardLink = document.createElement('a');
        cardLink.className = 'obs-brief__card';
        cardLink.href = rec.url;

        const media = createEntityMediaSlot(rec, 'obs-brief__card-media');
        const main = document.createElement('div');
        main.className = 'obs-brief__card-main';

        const top = document.createElement('div');
        top.className = 'obs-brief__card-top';
        const titleSpan = document.createElement('strong');
        titleSpan.className = 'obs-brief__card-title';
        titleSpan.textContent = convertAiResponseText(rec.title, localeCode);
        const arrow = document.createElement('span');
        arrow.className = 'obs-brief__card-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '↗';
        top.append(titleSpan, arrow);
        main.append(top);

        const metaParts = [];
        if (rec.relationLabel) metaParts.push(convertAiResponseText(rec.relationLabel, localeCode));
        if (rec.year && !String(rec.subtitle || '').includes(rec.year)) metaParts.push(rec.year);
        else if (rec.subtitle) metaParts.push(convertAiResponseText(rec.subtitle, localeCode));

        if (metaParts.length) {
          const meta = document.createElement('span');
          meta.className = 'obs-brief__card-meta';
          meta.textContent = metaParts.join(' · ');
          main.append(meta);
        }

        cardLink.append(media, main);
        grid.append(cardLink);
      }
      chipsEl.append(grid);
      chipsEl.hidden = false;
    }

    if (highlightsEl instanceof HTMLElement && highlights.length) {
      highlightsEl.replaceChildren();
      highlights.slice(0, 3).forEach((item, index) => {
        const li = document.createElement('li');
        li.className = 'obs-notes__item';

        const num = document.createElement('span');
        num.className = 'obs-notes__index';
        num.setAttribute('aria-hidden', 'true');
        num.textContent = String(index + 1).padStart(2, '0');

        const body = document.createElement('div');
        body.className = 'obs-notes__content';

        const hasValidAnchor = Boolean(item.anchor && document.getElementById(item.anchor));
        if (item.sectionTitle) {
          if (hasValidAnchor) {
            const secBtn = document.createElement('button');
            secBtn.type = 'button';
            secBtn.className = 'obs-notes__section obs-notes__section--jump';
            secBtn.title = copy.jump || '跳转章节';
            const secLabel = document.createElement('span');
            secLabel.textContent = convertAiResponseText(item.sectionTitle, localeCode);
            const secArrow = document.createElement('span');
            secArrow.className = 'obs-notes__jump-glyph';
            secArrow.setAttribute('aria-hidden', 'true');
            secArrow.textContent = '↓';
            secBtn.append(secLabel, secArrow);
            secBtn.addEventListener('click', () => jumpToArticleAnchor(item.anchor));
            body.append(secBtn);
          } else {
            const secSpan = document.createElement('strong');
            secSpan.className = 'obs-notes__section';
            secSpan.textContent = convertAiResponseText(item.sectionTitle, localeCode);
            body.append(secSpan);
          }
        }

        const textP = document.createElement('p');
        textP.className = 'obs-notes__text';
        textP.textContent = convertAiResponseText(item.text || '', localeCode);
        body.append(textP);

        li.append(num, body);
        highlightsEl.append(li);
      });
      if (expandedEl instanceof HTMLElement) expandedEl.hidden = false;
    }

    if (followupsEl instanceof HTMLElement && followups.length) {
      followupsEl.replaceChildren();
      followups.slice(0, 3).forEach((prompt, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'obs-quick-chip';
        btn.style.setProperty('--obs-stagger', `${idx * 40}ms`);
        const localized = convertAiResponseText(prompt, localeCode);

        const indexEl = document.createElement('span');
        indexEl.className = 'obs-quick-chip__index';
        indexEl.setAttribute('aria-hidden', 'true');
        indexEl.textContent = String(idx + 1).padStart(2, '0');

        const text = document.createElement('span');
        text.className = 'obs-quick-chip__text';
        for (const seg of splitHighlightedInquirySegments(localized)) {
          if (seg.highlight) {
            const term = document.createElement('span');
            term.className = 'obs-quick-chip__term';
            term.textContent = seg.text;
            text.append(term);
          } else {
            text.append(document.createTextNode(seg.text));
          }
        }

        const arrow = document.createElement('span');
        arrow.className = 'obs-quick-chip__arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.append(createIcon('arrow-up-right', { width: 11, height: 11 }, document));

        btn.append(indexEl, text, arrow);
        btn.addEventListener('click', (event) => {
          window.dispatchEvent(
            new CustomEvent('wiki:open-observer', {
              detail: { prompt: localized, trigger: event.currentTarget },
            }),
          );
        });
        followupsEl.append(btn);
      });
      followupsEl.hidden = false;
    }

    return true;
  };

  const ensureLoaded = () => {
    if (loadPromise) return loadPromise;
    loadedState = 'loading';
    card.dataset.state = 'loading';
    loadPromise = (async () => {
      const localeRequest = buildAiLocaleRequest(locale);
      if (isTraditionalAiResponseLocale(localeRequest.locale)) {
        await loadTraditionalConverters().catch(() => {});
      }
      const pageContext = extractWikiPageContext(card);
      const brief = await fetchObserverPageBrief(apiBase, localeRequest.locale, pageContext);
      renderBrief(brief, localeRequest.locale);
    })();
    return loadPromise;
  };

  openRailBtn?.addEventListener('click', (event) => {
    window.dispatchEvent(
      new CustomEvent('wiki:open-observer', {
        detail: { trigger: event.currentTarget },
      }),
    );
  });

  toggleBtn?.addEventListener('click', () => {
    if (!(panelEl instanceof HTMLElement)) return;
    const nextOpen = panelEl.hidden;
    if (nextOpen) void ensureStylesheet(observerSidebarCssUrl, 'obs-sidebar');
    panelEl.hidden = !nextOpen;
    card.dataset.expanded = String(nextOpen);
    toggleBtn.setAttribute('aria-expanded', String(nextOpen));
    if (toggleLabel) {
      toggleLabel.textContent = nextOpen
        ? copy.collapse || '收起导读'
        : copy.expand || '展开导读';
    }
    if (nextOpen && (loadedState === 'idle' || loadedState === 'loading')) {
      if (summaryEl instanceof HTMLElement && !summaryEl.textContent) {
        summaryEl.textContent = copy.loading || '正在生成本页导读…';
      }
      void ensureLoaded();
    }
  });

  // Prefetch silently during idle time so expanding on click is instantaneous while keeping CLS = 0.
  scheduleIdle(() => {
    void ensureLoaded();
  });
}

function bootBriefCards() {
  document.querySelectorAll('[data-obs-brief-card]').forEach((card) => {
    initBriefCard(card);
  });
}

bootBriefCards();
document.addEventListener('astro:page-load', bootBriefCards);
