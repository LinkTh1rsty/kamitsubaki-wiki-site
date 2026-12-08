import { iconMarkup } from '../lib/icons.mjs';
import { state as centralAccountState } from './accountStore.js';

let stageMarkdownPromise = null;

function ensureKatexStylesheet() {
  if (typeof document === 'undefined') return;
  const href = document.body?.dataset?.katexCss;
  if (!href) return;
  if (document.querySelector(`link[rel="stylesheet"][href="${CSS.escape(href)}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
}

async function loadStageMarkdown() {
  if (!stageMarkdownPromise) {
    ensureKatexStylesheet();
    stageMarkdownPromise = Promise.all([
      import('katex'),
      import('micromark'),
      import('micromark-extension-gfm'),
      import('micromark-extension-math'),
    ])
      .then(([katexMod, micromarkMod, gfmMod, mathMod]) => ({
        katex: katexMod.default || katexMod,
        micromark: micromarkMod.micromark,
        gfm: gfmMod.gfm,
        gfmHtml: gfmMod.gfmHtml,
        math: mathMod.math,
        mathHtml: mathMod.mathHtml,
      }))
      .catch(() => {
        stageMarkdownPromise = null;
        return null;
      });
  }
  return stageMarkdownPromise;
}

function sanitizeStageHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const allowedTags = new Set([
    'A', 'BLOCKQUOTE', 'BR', 'CODE', 'DIV', 'EM', 'H1', 'H2', 'H3', 'H4', 'HR',
    'LI', 'OL', 'P', 'PRE', 'SPAN', 'STRONG', 'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'UL',
  ]);
  const allowedAttributes = new Set(['aria-hidden', 'class', 'colspan', 'href', 'rel', 'rowspan', 'target', 'title']);

  template.content.querySelectorAll('*').forEach((element) => {
    if (!allowedTags.has(element.tagName)) {
      element.replaceWith(document.createTextNode(element.textContent || ''));
      return;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith('on') || !allowedAttributes.has(name)) {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (name === 'href') {
        try {
          const parsed = new URL(attribute.value, window.location.origin);
          if (!['http:', 'https:'].includes(parsed.protocol)) {
            element.removeAttribute(attribute.name);
          }
        } catch {
          element.removeAttribute(attribute.name);
        }
      }
    }
  });

  template.content.querySelectorAll('a[href]').forEach((link) => {
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noreferrer');
  });

  return template.innerHTML;
}

function escapePlainText(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('\n', '<br>');
}

function parseHttpUrl(value) {
  try {
    const parsed = new URL(String(value || ''), window.location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function resolveSourceKind(source, sourceKinds = {}) {
  const type = String(source?.sourceType || '').toLowerCase();
  if (type === 'current-page') return sourceKinds.page || 'This page';
  if (type === 'official') return sourceKinds.official || 'Official';
  if (type === 'wiki') return sourceKinds.wiki || 'Wiki';
  if (type.startsWith('web')) return sourceKinds.web || 'Web';
  return sourceKinds.other || 'Source';
}

function openAiInObservatoryHub(promptText = '') {
  const dashboardTrigger = document.querySelector('[data-dashboard-open]');
  const aiTab = document.querySelector('[data-dashboard-tab="ai"]');
  const dialog = document.querySelector('[data-dashboard-dialog]');
  if (dashboardTrigger instanceof HTMLElement && !(dialog instanceof HTMLDialogElement && dialog.open)) {
    dashboardTrigger.click();
  }
  if (aiTab instanceof HTMLElement) {
    aiTab.click();
  }
  window.setTimeout(() => {
    const chatInput = document.querySelector('[data-dashboard-panel="ai"] [data-ai-input], [data-ai-chat] [data-ai-input]');
    if (chatInput instanceof HTMLTextAreaElement || chatInput instanceof HTMLInputElement) {
      if (promptText) {
        chatInput.value = promptText;
        chatInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      chatInput.focus();
    }
  }, 80);
}

function createStageController(stage, commandForm, onResumeStateChange) {
  if (!(stage instanceof HTMLElement) || stage.dataset.stageReady === 'true') return null;
  stage.dataset.stageReady = 'true';

  const closeBtn = stage.querySelector('[data-stage-close]');
  const titleNode = stage.querySelector('[data-stage-title]');
  const statusNode = stage.querySelector('[data-stage-status]');
  const retrievalBtn = stage.querySelector('[data-stage-retrieval]');
  const retrievalLabel = stage.querySelector('[data-stage-retrieval-label]');
  const newBtn = stage.querySelector('[data-stage-new]');
  const historyToggleBtn = stage.querySelector('[data-stage-history-toggle]');
  const historyDrawer = stage.querySelector('[data-stage-history]');
  const historyScrim = stage.querySelector('[data-stage-history-scrim]');
  const historyCloseBtn = stage.querySelector('[data-stage-history-close]');
  const historyList = stage.querySelector('[data-stage-history-list]');
  const scrollWrap = stage.querySelector('[data-stage-scroll]');
  const messagesWrap = stage.querySelector('[data-stage-messages]');
  const stageForm = stage.querySelector('[data-stage-form]');
  const stageInput = stage.querySelector('[data-stage-input]');
  const sendBtn = stage.querySelector('[data-stage-send]');
  const stopBtn = stage.querySelector('[data-stage-stop]');

  let copy = {};
  try {
    copy = JSON.parse(stage.dataset.copy || '{}');
  } catch {
    copy = {};
  }

  let isOpen = false;
  let isLeaving = false;
  let isHistoryOpen = false;
  let activeController = null;
  let requestSeq = 0;
  let currentThreadId = '';
  let lastUserPrompt = '';
  let cachedOriginRect = null;
  let morphTimer = 0;

  const prefersReducedMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const syncResumeBadge = () => {
    const hasMessages = Boolean(messagesWrap && messagesWrap.children.length > 0);
    onResumeStateChange?.(hasMessages);
  };

  const setBusy = (busy, statusText = '') => {
    stage.dataset.busy = busy ? 'true' : 'false';
    if (statusNode && statusText) statusNode.textContent = statusText;
    if (stopBtn instanceof HTMLElement) stopBtn.hidden = !busy;
    if (sendBtn instanceof HTMLElement) sendBtn.hidden = busy;
  };

  const scrollToBottom = (smooth = true) => {
    if (!(scrollWrap instanceof HTMLElement)) return;
    if (typeof scrollWrap.scrollTo === 'function') {
      scrollWrap.scrollTo({ top: scrollWrap.scrollHeight, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
    } else {
      scrollWrap.scrollTop = scrollWrap.scrollHeight;
    }
  };

  const resizeTextarea = () => {
    if (!(stageInput instanceof HTMLTextAreaElement)) return;
    stageInput.style.height = 'auto';
    stageInput.style.height = `${Math.min(160, Math.max(38, stageInput.scrollHeight))}px`;
  };

  const setHistoryOpen = (open) => {
    isHistoryOpen = Boolean(open);
    if (historyToggleBtn instanceof HTMLElement) {
      historyToggleBtn.setAttribute('aria-expanded', String(isHistoryOpen));
    }
    if (historyScrim instanceof HTMLElement) {
      historyScrim.hidden = !isHistoryOpen;
    }
    if (historyDrawer instanceof HTMLElement) {
      if (isHistoryOpen) {
        historyDrawer.hidden = false;
        void historyDrawer.offsetWidth;
        historyDrawer.classList.add('is-open');
        void loadHistoryThreads();
      } else {
        historyDrawer.classList.remove('is-open');
        window.setTimeout(() => {
          if (!isHistoryOpen) historyDrawer.hidden = true;
        }, prefersReducedMotion() ? 0 : 260);
      }
    }
  };

  const createUserMessageEl = (text) => {
    const article = document.createElement('article');
    article.className = 'home-ai-msg home-ai-msg--user';
    const bubble = document.createElement('div');
    bubble.className = 'home-ai-msg__bubble';
    bubble.textContent = text;
    article.append(bubble);
    return article;
  };

  const renderRichMarkdown = (target, mdRenderer, text, convertText) => {
    const localized = convertText(text);
    if (mdRenderer) {
      const html = mdRenderer.micromark(localized, {
        extensions: [mdRenderer.gfm(), mdRenderer.math()],
        htmlExtensions: [
          mdRenderer.gfmHtml(),
          mdRenderer.mathHtml({ katex: mdRenderer.katex, throwOnError: false, strict: false }),
        ],
      });
      target.innerHTML = sanitizeStageHtml(html);
    } else {
      target.innerHTML = sanitizeStageHtml(escapePlainText(localized));
    }
  };

  const createAssistantMessageBlock = (promptForActions) => {
    const article = document.createElement('article');
    article.className = 'home-ai-msg home-ai-msg--assistant';

    const role = document.createElement('div');
    role.className = 'home-ai-msg__role';
    role.innerHTML = `<span class="home-ai-msg__role-mark" aria-hidden="true">${iconMarkup('sparkles')}</span><span>${copy.aiLabel || 'AI Observer'}</span>`;

    const thinking = document.createElement('div');
    thinking.className = 'home-ai-msg__thinking';
    thinking.innerHTML = `<i></i><i></i><i></i><span>${copy.statusThinking || 'Thinking…'}</span>`;

    const body = document.createElement('div');
    body.className = 'home-ai-msg__body';
    body.hidden = true;

    const fallback = document.createElement('div');
    fallback.className = 'home-ai-msg__fallback';
    fallback.hidden = true;

    const sources = document.createElement('div');
    sources.className = 'home-ai-msg__sources';
    sources.hidden = true;

    const actions = document.createElement('div');
    actions.className = 'home-ai-msg__actions';
    actions.hidden = true;

    article.append(role, thinking, body, fallback, sources, actions);

    const seenUrls = new Set();

    const addSource = (source, convertText) => {
      const url = parseHttpUrl(source?.url);
      if (!url || !source?.title || seenUrls.has(url.href)) return;
      seenUrls.add(url.href);

      const chip = document.createElement('a');
      chip.className = 'home-ai-msg__source-chip';
      chip.href = url.href;
      chip.target = '_blank';
      chip.rel = 'noreferrer';

      const kind = document.createElement('span');
      kind.className = 'home-ai-msg__source-kind';
      kind.textContent = convertText(resolveSourceKind(source, copy.sourceKinds));

      const label = document.createElement('span');
      label.textContent = convertText(String(source.title));

      chip.append(kind, label);
      sources.append(chip);
      sources.hidden = false;
    };

    const showFallback = (message) => {
      thinking.hidden = true;
      article.dataset.streaming = 'false';
      fallback.innerHTML = '';
      const p = document.createElement('p');
      p.textContent = message || copy.offlineFallback || '';

      const btnRow = document.createElement('div');
      btnRow.className = 'home-ai-msg__fallback-actions';

      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'home-ai-msg__action-btn';
      retryBtn.innerHTML = `${iconMarkup('refresh-cw')}<span>${copy.retry || 'Retry'}</span>`;
      retryBtn.addEventListener('click', () => {
        if (promptForActions) {
          article.remove();
          void sendPrompt(promptForActions, { skipUserBubble: true });
        }
      });

      const hubBtn = document.createElement('button');
      hubBtn.type = 'button';
      hubBtn.className = 'home-ai-msg__action-btn home-ai-msg__action-btn--primary';
      hubBtn.innerHTML = `${iconMarkup('sparkles')}<span>${copy.openInHub || 'Continue in Hub'}</span>${iconMarkup('arrow-up-right')}`;
      hubBtn.addEventListener('click', () => {
        closeStage({ instant: true });
        openAiInObservatoryHub(promptForActions || lastUserPrompt);
      });

      btnRow.append(retryBtn, hubBtn);
      fallback.append(p, btnRow);
      fallback.hidden = false;
    };

    const showCompletedActions = (rawText) => {
      actions.innerHTML = '';

      if (rawText.trim()) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'home-ai-msg__action-btn';
        copyBtn.innerHTML = `${iconMarkup('copy')}<span>${copy.copy || 'Copy'}</span>`;
        copyBtn.addEventListener('click', async () => {
          if (!navigator.clipboard?.writeText) return;
          try {
            await navigator.clipboard.writeText(rawText.trim());
            const span = copyBtn.querySelector('span');
            if (span) span.textContent = copy.copied || 'Copied';
            window.setTimeout(() => {
              if (span) span.textContent = copy.copy || 'Copy';
            }, 1600);
          } catch {
            // Clipboard unavailable.
          }
        });
        actions.append(copyBtn);
      }

      if (promptForActions) {
        const regenBtn = document.createElement('button');
        regenBtn.type = 'button';
        regenBtn.className = 'home-ai-msg__action-btn';
        regenBtn.innerHTML = `${iconMarkup('refresh-cw')}<span>${copy.regenerate || 'Regenerate'}</span>`;
        regenBtn.addEventListener('click', () => {
          article.remove();
          void sendPrompt(promptForActions, { skipUserBubble: true });
        });
        actions.append(regenBtn);
      }

      const hubBtn = document.createElement('button');
      hubBtn.type = 'button';
      hubBtn.className = 'home-ai-msg__action-btn';
      hubBtn.innerHTML = `<span>${copy.openInHub || 'Continue in Hub'}</span>${iconMarkup('arrow-up-right')}`;
      hubBtn.addEventListener('click', () => {
        closeStage({ instant: true });
        openAiInObservatoryHub(promptForActions || lastUserPrompt);
      });
      actions.append(hubBtn);

      actions.hidden = false;
    };

    return { article, thinking, body, fallback, addSource, showFallback, showCompletedActions };
  };

  const sendPrompt = async (rawPrompt, { skipUserBubble = false } = {}) => {
    const prompt = String(rawPrompt || '').trim();
    if (!prompt || !(messagesWrap instanceof HTMLElement)) return;

    requestSeq += 1;
    const seq = requestSeq;
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    lastUserPrompt = prompt;

    if (!skipUserBubble) {
      messagesWrap.append(createUserMessageEl(prompt));
    }
    if (titleNode && (!currentThreadId || messagesWrap.children.length <= 2)) {
      titleNode.textContent = prompt.slice(0, 36);
    }

    const assistant = createAssistantMessageBlock(prompt);
    messagesWrap.append(assistant.article);
    syncResumeBadge();
    setBusy(true, copy.statusThinking || 'Thinking…');
    scrollToBottom(true);

    const locale = stage.dataset.locale || document.documentElement.lang || 'zh';
    const apiBase = stage.dataset.apiBase || 'https://api.kamitsubaki.wiki';
    const retrievalMode = stage.dataset.retrieval === 'forced' ? 'forced' : 'auto';

    let answerText = '';
    let hasDelta = false;
    let hasTerminalError = false;

    try {
      const [streamMod, localeMod, mdRenderer] = await Promise.all([
        import('../lib/aiStream.mjs'),
        import('../lib/aiResponseLocale.mjs'),
        loadStageMarkdown(),
      ]);
      if (seq !== requestSeq) return;

      const localeRequest = localeMod.buildAiLocaleRequest(locale);
      if (localeMod.isTraditionalAiResponseLocale(localeRequest.locale)) {
        await localeMod.loadTraditionalConverters().catch(() => {});
      }
      if (seq !== requestSeq) return;

      const convertText = (value) => localeMod.convertAiResponseText(value, localeRequest.locale);

      const response = await fetch(`${apiBase}/api/ai/v2/chat`, {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          agentId: 'observer',
          message: prompt,
          locale: localeRequest.locale,
          conversationId: currentThreadId || undefined,
          clientMessageId:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `stage-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          retrievalMode,
          pageContext: {
            url: window.location.href,
            title: document.title || '',
            path: window.location.pathname,
            kind: 'home',
            responseLocale: localeRequest.locale,
            responseLanguage: localeRequest.responseLanguage,
            responseInstruction: localeRequest.responseInstruction,
          },
        }),
      });

      if (seq !== requestSeq) {
        await response.body?.cancel?.().catch(() => {});
        return;
      }

      if (!response.ok) {
        if (response.status === 401 || response.status === 429) {
          assistant.showFallback(copy.loginFallback || copy.offlineFallback);
        } else if (response.status === 403) {
          assistant.showFallback(copy.challengeFallback || copy.offlineFallback);
        } else {
          assistant.showFallback(copy.offlineFallback);
        }
        setBusy(false, copy.statusOffline || 'Offline');
        return;
      }

      const contentType = response.headers.get('Content-Type') || '';
      if (!contentType.includes('text/event-stream') || !response.body) {
        assistant.showFallback(copy.offlineFallback);
        setBusy(false, copy.statusOffline || 'Offline');
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = streamMod.createAiStreamParser();

      while (true) {
        const { value, done } = await reader.read();
        if (seq !== requestSeq) {
          await reader.cancel().catch(() => {});
          return;
        }
        if (done) break;

        const events = parser.feed(decoder.decode(value, { stream: true }));
        for (const event of events) {
          if (event.type === 'thread' && event.data?.threadId) {
            currentThreadId = event.data.threadId;
            if (event.data.title && titleNode) {
              titleNode.textContent = convertText(event.data.title);
            }
          }
          if (event.type === 'delta' && typeof event.data?.text === 'string') {
            if (!hasDelta) {
              hasDelta = true;
              assistant.thinking.hidden = true;
              assistant.body.hidden = false;
              assistant.article.dataset.streaming = 'true';
              setBusy(true, copy.statusStreaming || 'Streaming…');
            }
            answerText += event.data.text;
            renderRichMarkdown(assistant.body, mdRenderer, answerText, convertText);
            scrollToBottom(false);
          }
          if (event.type === 'source') {
            assistant.addSource(event.data, convertText);
          }
          if (event.type === 'challenge_required') {
            hasTerminalError = true;
            assistant.showFallback(event.data?.message || copy.challengeFallback);
          }
          if (event.type === 'login_required') {
            hasTerminalError = true;
            assistant.showFallback(event.data?.message || copy.loginFallback);
          }
          if (event.type === 'error') {
            hasTerminalError = true;
            assistant.showFallback(event.data?.message || copy.offlineFallback);
          }
        }
      }

      if (seq !== requestSeq) return;
      assistant.article.dataset.streaming = 'false';
      if (!hasTerminalError) {
        if (answerText.trim()) {
          renderRichMarkdown(assistant.body, mdRenderer, answerText, convertText);
          assistant.showCompletedActions(answerText);
          setBusy(false, copy.statusReady || 'Ready');
        } else {
          assistant.showFallback(copy.emptyFallback || copy.offlineFallback);
          setBusy(false, copy.statusOffline || 'Offline');
        }
      } else {
        setBusy(false, copy.statusOffline || 'Offline');
      }
    } catch (error) {
      if (seq !== requestSeq) return;
      assistant.article.dataset.streaming = 'false';
      if (error?.name === 'AbortError') {
        assistant.thinking.hidden = true;
        if (answerText.trim()) {
          assistant.showCompletedActions(answerText);
        }
        setBusy(false, copy.statusStopped || 'Stopped');
      } else {
        assistant.showFallback(copy.offlineFallback);
        setBusy(false, copy.statusOffline || 'Offline');
      }
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
      scrollToBottom(true);
    }
  };

  const loadHistoryThreads = async () => {
    if (!(historyList instanceof HTMLElement)) return;
    if (centralAccountState.auth !== 'user') {
      historyList.innerHTML = '';
      const empty = document.createElement('div');
      empty.className = 'home-ai-stage__history-empty';
      empty.innerHTML = `<p>${copy.historyGuest || ''}</p>`;
      const cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'home-ai-stage__history-cta';
      cta.innerHTML = `${iconMarkup('sparkles')}<span>${copy.historySignIn || 'Sign in'}</span>`;
      cta.addEventListener('click', () => {
        closeStage({ instant: true });
        openAiInObservatoryHub('');
      });
      empty.append(cta);
      historyList.append(empty);
      return;
    }

    const apiBase = stage.dataset.apiBase || 'https://api.kamitsubaki.wiki';
    try {
      const response = await fetch(`${apiBase}/api/ai/v2/conversations?agentId=observer`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('history_failed');
      const data = await response.json();
      const threads = Array.isArray(data.conversations) ? data.conversations : [];
      historyList.innerHTML = '';
      if (!threads.length) {
        const empty = document.createElement('div');
        empty.className = 'home-ai-stage__history-empty';
        empty.textContent = copy.historyEmpty || 'No conversations yet.';
        historyList.append(empty);
        return;
      }

      threads.forEach((thread) => {
        const row = document.createElement('div');
        row.className = `home-ai-stage__history-item${thread.id === currentThreadId ? ' is-current' : ''}`;

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'home-ai-stage__history-open';
        const strong = document.createElement('strong');
        strong.textContent = thread.title || copy.defaultTitle || 'Observation';
        const small = document.createElement('small');
        small.textContent = thread.updatedAt ? String(thread.updatedAt).slice(0, 16).replace('T', ' ') : '';
        openBtn.append(strong, small);
        openBtn.addEventListener('click', () => {
          void openSavedThread(thread.id, thread.title);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'home-ai-stage__history-del';
        delBtn.setAttribute('aria-label', copy.historyDelete || 'Delete');
        delBtn.innerHTML = iconMarkup('trash-2');
        delBtn.addEventListener('click', async () => {
          await fetch(`${apiBase}/api/ai/v2/conversations/${encodeURIComponent(thread.id)}`, {
            method: 'DELETE',
            credentials: 'include',
            headers: { Accept: 'application/json' },
          }).catch(() => {});
          if (currentThreadId === thread.id) {
            startNewConversation();
          }
          void loadHistoryThreads();
        });

        row.append(openBtn, delBtn);
        historyList.append(row);
      });
    } catch {
      historyList.innerHTML = '';
      const empty = document.createElement('div');
      empty.className = 'home-ai-stage__history-empty';
      empty.textContent = copy.offlineFallback || '';
      historyList.append(empty);
    }
  };

  const openSavedThread = async (threadId, fallbackTitle = '') => {
    if (!threadId || !(messagesWrap instanceof HTMLElement)) return;
    const apiBase = stage.dataset.apiBase || 'https://api.kamitsubaki.wiki';
    setHistoryOpen(false);
    try {
      const [response, localeMod, mdRenderer] = await Promise.all([
        fetch(`${apiBase}/api/ai/v2/conversations/${encodeURIComponent(threadId)}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
        import('../lib/aiResponseLocale.mjs'),
        loadStageMarkdown(),
      ]);
      if (!response.ok) return;
      const data = await response.json();
      const locale = stage.dataset.locale || 'zh';
      const localeRequest = localeMod.buildAiLocaleRequest(locale);
      if (localeMod.isTraditionalAiResponseLocale(localeRequest.locale)) {
        await localeMod.loadTraditionalConverters().catch(() => {});
      }
      const convertText = (value) => localeMod.convertAiResponseText(value, localeRequest.locale);

      requestSeq += 1;
      activeController?.abort();
      currentThreadId = data.conversation?.id || data.thread?.id || threadId;
      if (titleNode) {
        titleNode.textContent = convertText(data.conversation?.title || fallbackTitle || copy.defaultTitle || '');
      }
      messagesWrap.innerHTML = '';
      for (const item of data.messages || []) {
        if (item.role === 'user') {
          messagesWrap.append(createUserMessageEl(item.content || ''));
        } else {
          const block = createAssistantMessageBlock('');
          block.thinking.hidden = true;
          block.body.hidden = false;
          renderRichMarkdown(block.body, mdRenderer, item.content || '', convertText);
          for (const source of item.sources || []) {
            block.addSource(source, convertText);
          }
          block.showCompletedActions(item.content || '');
          messagesWrap.append(block.article);
        }
      }
      syncResumeBadge();
      setBusy(false, copy.statusReady || 'Ready');
      scrollToBottom(false);
    } catch {
      // Ignore transient load error.
    }
  };

  const startNewConversation = () => {
    requestSeq += 1;
    activeController?.abort();
    activeController = null;
    currentThreadId = '';
    lastUserPrompt = '';
    if (messagesWrap instanceof HTMLElement) messagesWrap.innerHTML = '';
    if (titleNode) titleNode.textContent = copy.defaultTitle || 'AI Observer';
    setBusy(false, copy.statusReady || 'Ready');
    syncResumeBadge();
    if (stageInput instanceof HTMLTextAreaElement) {
      stageInput.value = '';
      resizeTextarea();
      stageInput.focus();
    }
  };

  const openStage = (initialPrompt = '') => {
    window.clearTimeout(morphTimer);
    isLeaving = false;

    const originRect =
      commandForm instanceof HTMLElement && typeof commandForm.getBoundingClientRect === 'function'
        ? commandForm.getBoundingClientRect()
        : null;
    if (originRect && originRect.width > 0 && originRect.height > 0) {
      cachedOriginRect = originRect;
    }

    if (!isOpen) {
      isOpen = true;
      stage.hidden = false;
      stage.classList.remove('is-leaving');
      document.documentElement.dataset.homeAiStage = 'entering';

      if (stageForm instanceof HTMLElement && cachedOriginRect && !prefersReducedMotion()) {
        const targetRect = stageForm.getBoundingClientRect();
        if (targetRect.width > 0 && targetRect.height > 0) {
          const dx = cachedOriginRect.left - targetRect.left;
          const dy = cachedOriginRect.top - targetRect.top;
          const sx = cachedOriginRect.width / targetRect.width;
          const sy = cachedOriginRect.height / targetRect.height;

          stageForm.style.transition = 'none';
          stageForm.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
          void stageForm.offsetWidth;

          window.requestAnimationFrame(() => {
            stageForm.style.transition = 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)';
            stageForm.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
            stage.classList.add('is-visible');
            document.documentElement.dataset.homeAiStage = 'open';
          });

          morphTimer = window.setTimeout(() => {
            stageForm.style.transition = '';
            stageForm.style.transform = '';
          }, 480);
        } else {
          stage.classList.add('is-visible');
          document.documentElement.dataset.homeAiStage = 'open';
        }
      } else {
        stage.classList.add('is-visible');
        document.documentElement.dataset.homeAiStage = 'open';
      }
    }

    if (initialPrompt) {
      void sendPrompt(initialPrompt);
    }

    window.setTimeout(() => {
      if (isOpen && stageInput instanceof HTMLTextAreaElement) {
        stageInput.focus({ preventScroll: true });
      }
    }, prefersReducedMotion() ? 20 : 280);
  };

  const closeStage = ({ instant = false } = {}) => {
    if (!isOpen || isLeaving) return;
    window.clearTimeout(morphTimer);
    setHistoryOpen(false);
    isLeaving = true;

    const finishClose = () => {
      isOpen = false;
      isLeaving = false;
      stage.hidden = true;
      stage.classList.remove('is-visible', 'is-leaving');
      if (stageForm instanceof HTMLElement) {
        stageForm.style.transition = '';
        stageForm.style.transform = '';
      }
      delete document.documentElement.dataset.homeAiStage;
      const homeInput = commandForm?.querySelector('[data-command-input]');
      if (homeInput instanceof HTMLInputElement && !instant) {
        homeInput.focus({ preventScroll: true });
      }
    };

    if (instant || prefersReducedMotion()) {
      finishClose();
      return;
    }

    document.documentElement.dataset.homeAiStage = 'leaving';
    stage.classList.add('is-leaving');

    if (stageForm instanceof HTMLElement && cachedOriginRect) {
      const currentRect = stageForm.getBoundingClientRect();
      if (currentRect.width > 0 && currentRect.height > 0) {
        const dx = cachedOriginRect.left - currentRect.left;
        const dy = cachedOriginRect.top - currentRect.top;
        const sx = cachedOriginRect.width / currentRect.width;
        const sy = cachedOriginRect.height / currentRect.height;

        stageForm.style.transition = 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease 120ms';
        stageForm.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
        stageForm.style.opacity = '0';
      }
    }

    stage.classList.remove('is-visible');
    morphTimer = window.setTimeout(() => {
      if (stageForm instanceof HTMLElement) {
        stageForm.style.opacity = '';
      }
      finishClose();
    }, 350);
  };

  closeBtn?.addEventListener('click', () => closeStage());
  newBtn?.addEventListener('click', () => startNewConversation());
  stopBtn?.addEventListener('click', () => activeController?.abort());
  historyToggleBtn?.addEventListener('click', () => setHistoryOpen(!isHistoryOpen));
  historyCloseBtn?.addEventListener('click', () => setHistoryOpen(false));
  historyScrim?.addEventListener('click', () => setHistoryOpen(false));

  retrievalBtn?.addEventListener('click', () => {
    const next = stage.dataset.retrieval === 'forced' ? 'auto' : 'forced';
    stage.dataset.retrieval = next;
    retrievalBtn.setAttribute('aria-pressed', String(next === 'forced'));
    if (retrievalLabel) {
      retrievalLabel.textContent = next === 'forced' ? copy.retrievalForced || 'Always search' : copy.retrievalAuto || 'Auto search';
    }
  });

  if (stageForm instanceof HTMLFormElement && stageInput instanceof HTMLTextAreaElement) {
    stageInput.addEventListener('input', resizeTextarea);
    stageInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        stageForm.requestSubmit();
      }
    });
    stageForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = stageInput.value.trim();
      if (!text || stage.dataset.busy === 'true') return;
      stageInput.value = '';
      resizeTextarea();
      void sendPrompt(text);
    });
  }

  document.addEventListener('keydown', (event) => {
    if (!isOpen || event.key !== 'Escape') return;
    event.preventDefault();
    if (isHistoryOpen) {
      setHistoryOpen(false);
    } else {
      closeStage();
    }
  });

  window.addEventListener('kamitsubaki-account-state', () => {
    if (isHistoryOpen) {
      void loadHistoryThreads();
    }
  });

  return { openStage, closeStage };
}

function initHomeCommandBar(root) {
  if (!(root instanceof HTMLElement) || root.dataset.commandReady === 'true') return;
  root.dataset.commandReady = 'true';

  const form = root.querySelector('[data-command-form]');
  const input = root.querySelector('[data-command-input]');
  const submitLabel = root.querySelector('[data-command-submit] span');
  const modesTrack = root.querySelector('[data-command-modes]');
  const indicator = root.querySelector('[data-command-indicator]');
  const modeButtons = Array.from(root.querySelectorAll('[data-command-mode]'));
  const chipGroups = Array.from(root.querySelectorAll('[data-command-chips]'));
  const resumeBtn = root.querySelector('[data-command-resume]');
  if (!(form instanceof HTMLFormElement) || !(input instanceof HTMLInputElement)) return;

  const stageElement = document.querySelector('[data-home-ai-stage]');
  const stageController = createStageController(stageElement, form, (hasMessages) => {
    if (resumeBtn instanceof HTMLElement) {
      resumeBtn.hidden = !hasMessages;
    }
  });

  let mode = root.dataset.mode === 'ai' ? 'ai' : 'search';

  const syncChipTabIndex = () => {
    chipGroups.forEach((group) => {
      if (!(group instanceof HTMLElement)) return;
      const visible = group.dataset.commandChips === mode;
      group.classList.toggle('is-visible', visible);
      group.setAttribute('aria-hidden', String(!visible));
      group.querySelectorAll('button').forEach((btn) => {
        if (visible) btn.removeAttribute('tabindex');
        else btn.setAttribute('tabindex', '-1');
      });
    });
  };

  const syncIndicator = (instant = false) => {
    if (!(modesTrack instanceof HTMLElement) || !(indicator instanceof HTMLElement)) return;
    const active = modeButtons.find((button) => button.dataset.commandMode === mode);
    if (!(active instanceof HTMLElement)) return;
    const width = active.offsetWidth;
    const left = active.offsetLeft;
    if (instant) indicator.style.transition = 'none';
    indicator.style.width = `${width}px`;
    indicator.style.transform = `translate3d(${left}px, 0, 0)`;
    modesTrack.dataset.indicatorReady = 'true';
    if (instant) {
      void indicator.offsetWidth;
      indicator.style.transition = '';
    }
  };

  const applyMode = (nextMode) => {
    const resolved = nextMode === 'ai' ? 'ai' : 'search';
    if (resolved === mode) return;
    mode = resolved;
    root.dataset.mode = mode;
    modeButtons.forEach((button) => {
      const selected = button.dataset.commandMode === mode;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    syncChipTabIndex();
    syncIndicator(false);

    const placeholder = mode === 'ai' ? root.dataset.aiPlaceholder : root.dataset.searchPlaceholder;
    const submitText = mode === 'ai' ? root.dataset.aiSubmit : root.dataset.searchSubmit;
    if (placeholder) {
      input.placeholder = placeholder;
      input.setAttribute('aria-label', placeholder);
    }
    if (submitLabel && submitText) submitLabel.textContent = submitText;
  };

  syncIndicator(true);
  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(() => syncIndicator(true)).catch(() => {});
  }
  window.addEventListener('resize', () => syncIndicator(true), { passive: true });

  input.addEventListener('input', () => {
    root.classList.toggle('has-input', input.value.trim().length > 0);
  });

  const submit = (rawQuery) => {
    const query = String(rawQuery ?? input.value).trim();
    const event = new CustomEvent('wiki:command-submit', {
      cancelable: true,
      detail: { mode, query, locale: root.dataset.locale || 'zh' },
    });
    if (!window.dispatchEvent(event)) return;

    if (mode === 'ai') {
      input.value = '';
      root.classList.remove('has-input');
      if (stageController) {
        stageController.openStage(query);
      } else {
        openAiInObservatoryHub(query);
      }
      return;
    }

    window.dispatchEvent(new CustomEvent('wiki:open-search', {
      detail: { query },
    }));
  };

  modeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      applyMode(button.dataset.commandMode || 'search');
    });
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(input.value);
  });

  root.querySelectorAll('[data-command-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const term = chip.getAttribute('data-command-chip') || '';
      if (mode === 'search') input.value = term;
      submit(term);
    });
  });

  resumeBtn?.addEventListener('click', () => {
    stageController?.openStage('');
  });
}

document.querySelectorAll('[data-home-command-bar]').forEach(initHomeCommandBar);
