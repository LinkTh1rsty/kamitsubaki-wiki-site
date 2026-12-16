import { createDirectoryRecordElement, fetchDirectoryRoot } from './classificationDirectoryClient.mjs';

// Shared by homepage directories and reader record lists.
const panelObservers = new WeakMap();
function observePanelSize(collapsible) {
  const inner = collapsible.querySelector('.artist-collapsible__inner');
  if (!inner || typeof ResizeObserver !== 'function' || panelObservers.has(collapsible)) return;
  const observer = new ResizeObserver(() => {
    if (collapsible.dataset.expanded !== 'true') return;
    collapsible.style.setProperty('--artist-collapsible-height', `${inner.scrollHeight}px`);
  });
  observer.observe(inner);
  panelObservers.set(collapsible, observer);
}

export function setExpandablePanel(collapsible, button, expanded, updateLabel = true) {
  observePanelSize(collapsible);
  const inner = collapsible.querySelector('.artist-collapsible__inner');
  if (inner instanceof HTMLElement) {
    collapsible.style.setProperty('--artist-collapsible-height', `${inner.scrollHeight}px`);
  }
  button.setAttribute('aria-expanded', String(expanded));
  collapsible.dataset.expanded = String(expanded);
  collapsible.setAttribute('aria-hidden', String(!expanded));
  collapsible.inert = !expanded;
  if (updateLabel) {
    const label = button.getAttribute(expanded ? 'data-collapse-label' : 'data-expand-label') || '';
    const copy = button.querySelector('[data-artist-expand-copy]');
    if (copy) copy.textContent = label;
    button.setAttribute('aria-label', label);
  }
}

function applyBatchState(collapsible, inner, more, collapse, closing, shown, next, total) {
  const rows = [...inner.children];
  clearTimeout(collapsible._collapseTimer);
  collapsible.dataset.shown = String(next);
  if (closing) {
    rows.forEach(row => row.removeAttribute('data-revealed'));
    collapsible.dataset.expanded = 'false';
    collapsible.inert = true;
    collapsible.setAttribute('aria-hidden', 'true');
    // Keep the original height transition before removing rows from layout.
    collapsible._collapseTimer = setTimeout(() => rows.forEach(row => { row.hidden = true; }), 600);
  } else {
    rows.forEach((row, index) => {
      row.hidden = index >= next;
      if (index >= shown && index < next) {
        row.style.setProperty('--artist-row-order', String(index - shown));
        row.removeAttribute('data-revealed');
      }
    });
    collapsible.style.setProperty('--artist-collapsible-height', `${inner.scrollHeight}px`);
    collapsible.dataset.expanded = 'true';
    collapsible.inert = false;
    collapsible.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (collapsible.dataset.shown !== String(next)) return;
      rows.slice(0, next).forEach(row => row.setAttribute('data-revealed', ''));
    }));
  }
  more.hidden = next === total;
  more.setAttribute('aria-expanded', String(next > 0));
  const nextCount = Math.min(Number(collapsible.dataset.pageSize), total - next);
  more.querySelector('[data-artist-expand-count]').textContent = `＋${nextCount}`;
  more.setAttribute('aria-label', `${more.dataset.expandLabel} · ${nextCount}`);
  collapse.hidden = next === 0;
  if (closing) more.focus({ preventScroll: false });
  else if (more.hidden) collapse.focus({ preventScroll: true });
}

export function expandRecordBatch(collapsible, button, fetchImpl = globalThis.fetch) {
  observePanelSize(collapsible);
  const panel = collapsible.parentElement;
  const more = panel.querySelector('.artist-expand-btn');
  const collapse = panel.querySelector('[data-artist-collapse]');
  const inner = collapsible.querySelector('.artist-collapsible__inner');
  const pending = collapsible.querySelector('template[data-directory-overflow]');
  const total = Number(collapsible.dataset.total);
  const closing = button.hasAttribute('data-artist-collapse');
  const shown = Number(collapsible.dataset.shown || 0);
  const next = closing ? 0 : Math.min(total, shown + Number(collapsible.dataset.pageSize));

  if (!closing && inner.children.length < next) {
    if (pending) {
      // Materialize only the requested batch; untouched records stay inert.
      while (inner.children.length < next && pending.content.firstElementChild) {
        inner.append(pending.content.firstElementChild);
      }
    } else if (collapsible.dataset.overflowSrc && collapsible.dataset.overflowBranch) {
      if (collapsible.dataset.loadingOverflow === 'true') return;
      const src = collapsible.dataset.overflowSrc;
      const branchId = collapsible.dataset.overflowBranch;
      const offset = Number(collapsible.dataset.overflowOffset || collapsible.dataset.pageSize || 8);
      collapsible.dataset.loadingOverflow = 'true';
      more.disabled = true;
      return fetchDirectoryRoot(src, fetchImpl)
        .then((payload) => {
          const allOverflow = (payload?.branches?.[branchId]?.entries || []).slice(offset);
          const effectiveTotal = Math.min(total, allOverflow.length);
          const effectiveNext = Math.min(effectiveTotal, next);
          const fragment = collapsible.ownerDocument.createDocumentFragment();
          for (let index = inner.children.length; index < effectiveNext; index += 1) {
            fragment.append(
              createDirectoryRecordElement(allOverflow[index], index + offset, payload?.copy, {
                document: collapsible.ownerDocument,
                overflow: true,
              }),
            );
          }
          inner.append(fragment);
          applyBatchState(collapsible, inner, more, collapse, false, shown, effectiveNext, effectiveTotal);
        })
        .finally(() => {
          delete collapsible.dataset.loadingOverflow;
          more.disabled = false;
        });
    }
  }

  applyBatchState(collapsible, inner, more, collapse, closing, shown, next, total);
}
