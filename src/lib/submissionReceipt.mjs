export function showContributionReceipt(root, {
  id,
  state,
  href,
  title,
  recordLabel,
  linkLabel,
  secondaryHref,
  secondaryLabel,
  tone = 'success',
  scroll = false,
}) {
  const receipt = root.querySelector('[data-submission-receipt]');
  if (!receipt || !id) return;
  receipt.dataset.tone = tone;
  const idEl = receipt.querySelector('[data-receipt-id]');
  if (idEl) idEl.textContent = id;
  const stateEl = receipt.querySelector('[data-receipt-state]');
  if (stateEl) stateEl.textContent = state || '';
  const linkEl = receipt.querySelector('[data-receipt-link]');
  if (linkEl && href) {
    linkEl.href = href;
    if (linkLabel) linkEl.textContent = linkLabel;
  }
  const titleEl = receipt.querySelector('[data-receipt-title]') || receipt.querySelector('.submission-receipt__details strong');
  if (title && titleEl) titleEl.textContent = title;
  if (recordLabel) {
    const labelEl = receipt.querySelector('[data-receipt-record-label]');
    if (labelEl) labelEl.textContent = recordLabel;
    else {
      const small = receipt.querySelector('.submission-receipt__details small');
      if (small?.firstChild) small.firstChild.textContent = recordLabel + ' · ';
    }
  }
  const secondaryEl = receipt.querySelector('[data-receipt-secondary]');
  if (secondaryEl) {
    if (secondaryHref) {
      secondaryEl.href = secondaryHref;
      if (secondaryLabel) secondaryEl.textContent = secondaryLabel;
      secondaryEl.hidden = false;
    } else {
      secondaryEl.hidden = true;
    }
  }
  receipt.hidden = false;
  if (scroll && typeof receipt.scrollIntoView === 'function') {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    receipt.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' });
  }
}

export function hideContributionReceipt(root) {
  const receipt = root.querySelector('[data-submission-receipt]');
  if (receipt) receipt.hidden = true;
}
