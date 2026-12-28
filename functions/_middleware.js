// Cloudflare Pages middleware: harden *.pages.dev preview deployments.
// Production custom domains pass straight through with zero behavioral change.

const PREVIEW_BLOCKED_PATTERNS = [
  /^\/_AMapService(?:\/|$)/i,
  /^\/(?:(?:zh|zh-tw|zh-hk|ja|en)\/)?ui-preview(?:\/|$)/i,
  /^\/\.well-known\/wiki-release\.json$/i,
];

export function isPagesPreviewHost(hostname) {
  return String(hostname || '').toLowerCase().endsWith('.pages.dev');
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (!isPagesPreviewHost(url.hostname)) {
    return context.next();
  }

  const securityHeaders = {
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  };

  if (PREVIEW_BLOCKED_PATTERNS.some((pattern) => pattern.test(url.pathname))) {
    return new Response('Not available in preview deployment.', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        ...securityHeaders,
      },
    });
  }

  const upstream = await context.next();
  const headers = new Headers(upstream.headers);
  for (const [key, value] of Object.entries(securityHeaders)) {
    headers.set(key, value);
  }
  headers.delete('Server');
  headers.delete('X-Powered-By');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}
