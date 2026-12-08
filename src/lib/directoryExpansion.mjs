import { expandRecordBatch } from './recordExpansion.mjs';

const panelLoads = new WeakMap();

export async function expandDirectoryBatch(panel, button) {
  let state = panelLoads.get(panel);
  if (!state) {
    state = { pending: null, request: null };
    panelLoads.set(panel, state);
  }

  const parent = panel.parentElement;
  const more = parent.querySelector('.artist-expand-btn');
  const error = parent.querySelector('[data-directory-error]');
  if (button.hasAttribute('data-artist-collapse')) {
    state.request?.abort();
    error.hidden = true;
    expandRecordBatch(panel, button);
    return;
  }
  if (state.request) return;

  const inner = panel.querySelector('.artist-collapsible__inner');
  const total = Number(panel.dataset.total);
  const batchSize = Number(panel.dataset.directoryBatchSize);
  const next = Math.min(total, Number(panel.dataset.shown || 0) + Number(panel.dataset.pageSize));
  const needed = next - inner.children.length;
  error.hidden = true;
  if (needed > 0 && !state.pending?.childElementCount) {
    const batch = Math.floor(inner.children.length / batchSize);
    const request = state.request = new AbortController();
    more.setAttribute('aria-disabled', 'true');
    panel.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(`${panel.dataset.directorySrc}${batch}/`, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) throw new Error('Directory request failed');
      const html = await response.text();
      if (request.signal.aborted || !panel.isConnected) return;
      // Parse the static, same-origin fragment inside an inert template.
      const wrapper = document.createElement('template');
      wrapper.innerHTML = html;
      const fragment = wrapper.content.querySelector('template[data-directory-batch]')?.content;
      if (fragment?.childElementCount !== Math.min(batchSize, total - batch * batchSize) ||
          ![...fragment.children].every(row => row.matches('a.directory-record[href][hidden]'))) {
        throw new Error('Invalid directory fragment');
      }
      state.pending = fragment;
    } catch {
      if (!request.signal.aborted && panel.isConnected) {
        error.textContent = error.dataset.directoryError;
        error.hidden = false;
      }
      return;
    } finally {
      state.request = null;
      more.removeAttribute('aria-disabled');
      panel.removeAttribute('aria-busy');
    }
  }

  for (let count = 0; count < needed; count++) {
    inner.append(state.pending.firstElementChild);
  }
  if (!state.pending?.childElementCount) state.pending = null;
  expandRecordBatch(panel, button);
}
