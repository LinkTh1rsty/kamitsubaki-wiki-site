/**
 * Kamitsubaki Observer Streaming Engine
 *
 * Pure ES module providing:
 * 1. `stabilizeStreamingMarkdown`: balances incomplete fenced code, inline code,
 *    bold markers, trailing partial links, and half-formed [S citations while streaming.
 * 2. `createSmoothStreamBuffer`: adaptive 60fps requestAnimationFrame character stepper
 *    using Unicode code points so multi-byte / surrogate characters never split mid-stream.
 * 3. `reconcileStreamingBlocks`: top-level block diffing against the active DOM container
 *    so settled paragraphs never flicker or lose text selection, while inserting an inline
 *    blinking caret strictly during active streaming.
 */

const BLOCK_TEXT_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6';
const NON_INLINE_TAIL_CLASSES = ['obs-table-scroll', 'obs-code-block'];

/**
 * Stabilize incomplete Markdown tails strictly while streaming so micromark does not
 * flash raw asterisks, unclosed code fences, half-written URLs, or half-formed `[S` tags.
 * Once streaming completes, callers should render the raw text directly.
 */
export function stabilizeStreamingMarkdown(rawText) {
  const source = String(rawText ?? '');
  if (!source) return '';

  const lines = source.split('\n');
  let fenceCount = 0;
  for (const line of lines) {
    if (/^\s*```/u.test(line)) {
      fenceCount += 1;
    }
  }

  const inUnclosedFence = fenceCount % 2 === 1;
  if (inUnclosedFence) {
    return `${source}\n\`\`\``;
  }

  const lastIndex = lines.length - 1;
  let lastLine = lines[lastIndex];

  // 1. Hide trailing half-formed citation such as `[S` or `[S1` (complete `[S1]` is kept).
  lastLine = lastLine.replace(/\[S\d*$/u, '');

  // 2. Replace trailing unclosed markdown link `[Label](https://...` or `[Label](` with `Label`.
  lastLine = lastLine.replace(/\[([^\]]+)\]\([^)\n]*$/u, '$1');

  // 3. Close odd inline backticks on the active tail line.
  const backticks = lastLine.match(/`/gu);
  if (backticks && backticks.length % 2 === 1) {
    lastLine = `${lastLine}\``;
  }

  // 4. Close odd bold `**` markers on the active tail line (without touching escaped `\**`).
  const cleanForBold = lastLine.replace(/\\./gu, '..');
  const boldMatches = cleanForBold.match(/\*\*/gu);
  if (boldMatches && boldMatches.length % 2 === 1) {
    // If trailing single `*` sits right after `**` or unfinished word, avoid doubling weirdly.
    lastLine = lastLine.endsWith('*') ? `${lastLine}*` : `${lastLine}**`;
  }

  lines[lastIndex] = lastLine;
  return lines.join('\n');
}

/**
 * Adaptive 60fps smoothing buffer between SSE chunks and DOM markdown rendering.
 */
export function createSmoothStreamBuffer({
  onRender,
  onIdle,
  reducedMotion = false,
  raf = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
    ? (cb) => window.requestAnimationFrame(cb)
    : (cb) => setTimeout(() => cb(Date.now()), 16),
  cancelRaf = typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function'
    ? (id) => window.cancelAnimationFrame(id)
    : (id) => clearTimeout(id),
  nowFn = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()),
} = {}) {
  let targetText = '';
  let codePoints = [];
  let displayedCount = 0;
  let upstreamDone = false;
  let aborted = false;
  let idleFired = false;
  let rafId = 0;
  let lastTickAt = 0;
  let carry = 0;

  const stopLoop = () => {
    if (rafId) {
      cancelRaf(rafId);
      rafId = 0;
    }
    lastTickAt = 0;
    carry = 0;
  };

  const getDisplayedText = () => {
    if (displayedCount <= 0) return '';
    if (displayedCount >= codePoints.length) return targetText;
    return codePoints.slice(0, displayedCount).join('');
  };

  const finishIfReady = () => {
    if (!upstreamDone || aborted) return false;
    if (displayedCount < codePoints.length) return false;
    stopLoop();
    if (!idleFired) {
      idleFired = true;
      onRender?.(targetText, { streaming: false });
      onIdle?.(targetText);
    }
    return true;
  };

  const computeCps = (backlog, isFinishing) => {
    let cps;
    if (backlog <= 18) {
      cps = 95;
    } else if (backlog <= 90) {
      cps = 110 + (backlog - 18) * 3.2;
    } else {
      cps = Math.min(720, 340 + (backlog - 90) * 4.5);
    }
    if (isFinishing) {
      cps = Math.max(220, cps * 1.35);
    }
    return cps;
  };

  const step = (timestamp) => {
    rafId = 0;
    if (aborted) return;

    const currentNow = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : nowFn();
    const dt = lastTickAt > 0 ? Math.min(48, Math.max(8, currentNow - lastTickAt)) : 16;
    lastTickAt = currentNow;

    const total = codePoints.length;
    const backlog = total - displayedCount;

    if (backlog > 0) {
      const cps = computeCps(backlog, upstreamDone);
      carry += (cps * dt) / 1000;
      const advance = Math.max(1, Math.floor(carry));
      carry = Math.max(0, carry - advance);
      displayedCount = Math.min(total, displayedCount + advance);

      const slice = getDisplayedText();
      const stillStreaming = !upstreamDone || displayedCount < total;
      onRender?.(slice, { streaming: stillStreaming });

      if (!stillStreaming) {
        if (!idleFired) {
          idleFired = true;
          onIdle?.(targetText);
        }
        return;
      }
    }

    if (!finishIfReady() && displayedCount < total) {
      rafId = raf(step);
    }
  };

  const ensureLoop = () => {
    if (aborted || idleFired || rafId) return;
    if (displayedCount >= codePoints.length) {
      finishIfReady();
      return;
    }
    lastTickAt = 0;
    rafId = raf(step);
  };

  return {
    push(chunk) {
      if (aborted || typeof chunk !== 'string' || !chunk) return;
      targetText += chunk;
      codePoints = Array.from(targetText);
      if (reducedMotion) {
        displayedCount = codePoints.length;
        onRender?.(targetText, { streaming: !upstreamDone });
        finishIfReady();
        return;
      }
      ensureLoop();
    },

    markUpstreamDone() {
      if (aborted) return;
      upstreamDone = true;
      if (reducedMotion) {
        displayedCount = codePoints.length;
        finishIfReady();
        return;
      }
      if (!finishIfReady()) {
        ensureLoop();
      }
    },

    abort() {
      if (aborted) return getDisplayedText();
      aborted = true;
      stopLoop();
      return getDisplayedText();
    },

    getDisplayedText,

    getTargetText() {
      return targetText;
    },

    isActive() {
      return !aborted && !idleFired && (rafId !== 0 || displayedCount < codePoints.length);
    },
  };
}

function findCaretTarget(root) {
  if (!(root instanceof Element)) return null;
  const lastBlock = root.lastElementChild;
  if (!lastBlock) return null;

  if (
    lastBlock.tagName === 'PRE' ||
    NON_INLINE_TAIL_CLASSES.some((cls) => lastBlock.classList?.contains(cls))
  ) {
    return null;
  }

  const descendants = lastBlock.querySelectorAll?.(BLOCK_TEXT_SELECTOR);
  if (descendants && descendants.length > 0) {
    const deepest = descendants[descendants.length - 1];
    if (deepest instanceof Element) return deepest;
  }

  if (lastBlock.matches?.(BLOCK_TEXT_SELECTOR)) {
    return lastBlock;
  }

  return lastBlock;
}

function removeExistingCarets(container) {
  container.querySelectorAll?.('.obs-stream-caret').forEach((caret) => caret.remove());
}

/**
 * Reconcile top-level DOM blocks inside `container` from `nextFragment` without disturbing
 * settled paragraphs, keeping selection intact while moving a live `.obs-stream-caret` when streaming.
 */
export function reconcileStreamingBlocks(container, nextFragment, { streaming = false, animateNew = true } = {}) {
  if (!container || !nextFragment) return;

  removeExistingCarets(container);

  const incoming = Array.from(nextFragment.children || []);
  if (!incoming.length) {
    const rawText = nextFragment.textContent || '';
    if (rawText) {
      const fallback = container.ownerDocument.createElement('p');
      fallback.textContent = rawText;
      incoming.push(fallback);
    } else {
      container.replaceChildren();
      return;
    }
  }

  const existing = Array.from(container.children || []);
  const stableLimit = Math.max(0, incoming.length - 1);

  for (let i = 0; i < incoming.length; i += 1) {
    const nextEl = incoming[i];
    const nextSig = `${nextEl.tagName}:${nextEl.innerHTML}`;
    const prevEl = existing[i];

    if (prevEl && i < stableLimit && prevEl.dataset?.obsBlockSig === nextSig) {
      continue;
    }

    if (nextEl.dataset) {
      nextEl.dataset.obsBlockSig = nextSig;
    }

    if (prevEl) {
      prevEl.replaceWith(nextEl);
    } else {
      if (animateNew && nextEl.classList) {
        nextEl.classList.add('obs-stream-block-enter');
      }
      container.append(nextEl);
    }
  }

  for (let i = incoming.length; i < existing.length; i += 1) {
    existing[i]?.remove();
  }

  if (streaming) {
    const doc = container.ownerDocument;
    const caret = doc.createElement('span');
    caret.className = 'obs-stream-caret';
    caret.setAttribute('aria-hidden', 'true');

    const target = findCaretTarget(container);
    if (target) {
      target.append(caret);
    } else {
      const tailLine = doc.createElement('p');
      tailLine.className = 'obs-stream-caret-line';
      tailLine.append(caret);
      container.append(tailLine);
    }
  }
}
