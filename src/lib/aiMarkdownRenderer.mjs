let rendererPromise = null;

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

/**
 * Shared open-source Markdown + GFM + KaTeX + DOMPurify rendering pipeline.
 * Lazy-loaded only when the Observer Sidebar or Brief Card renders rich prose.
 */
export async function loadAiMarkdownRenderer() {
  if (!rendererPromise) {
    ensureKatexStylesheet();
    rendererPromise = Promise.all([
      import('dompurify'),
      import('katex'),
      import('micromark'),
      import('micromark-extension-gfm'),
      import('micromark-extension-math'),
    ])
      .then(([purifyMod, katexMod, micromarkMod, gfmMod, mathMod]) => {
        const DOMPurify = purifyMod.default || purifyMod;
        const katex = katexMod.default || katexMod;
        const { micromark } = micromarkMod;
        const { gfm, gfmHtml } = gfmMod;
        const { math, mathHtml } = mathMod;

        const render = (markdownText) => {
          const rawHtml = micromark(String(markdownText || ''), {
            extensions: [gfm(), math()],
            htmlExtensions: [
              gfmHtml(),
              mathHtml({
                displayMode: false,
                renderToString: (value, options) =>
                  katex.renderToString(value, {
                    displayMode: Boolean(options?.displayMode),
                    throwOnError: false,
                    strict: 'ignore',
                  }),
              }),
            ],
          });

          const cleanHtml = DOMPurify.sanitize(rawHtml, {
            USE_PROFILES: { html: true, mathMl: true },
            ALLOWED_URI_REGEXP: /^(?:https?:|\/|#)/iu,
            ADD_ATTR: ['target', 'rel'],
          });

          const template = document.createElement('template');
          template.innerHTML = cleanHtml;
          template.content.querySelectorAll('a[href]').forEach((anchor) => {
            const href = anchor.getAttribute('href') || '';
            if (/^https?:/iu.test(href)) {
              anchor.setAttribute('target', '_blank');
              anchor.setAttribute('rel', 'noopener noreferrer');
            }
          });
          return template.content;
        };

        return { render };
      })
      .catch((error) => {
        rendererPromise = null;
        throw error;
      });
  }
  return rendererPromise;
}
