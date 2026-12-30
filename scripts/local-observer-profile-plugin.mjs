import { resolveRequestLocale } from '../src/lib/localePreference.mjs';

/**
 * Local Vite dev middleware mirroring Cloudflare Pages Functions:
 * - `/u/{identifier}` -> 302 `/{preferredLocale}/u/{identifier}/`
 * - `/{locale}/u/{identifier}` -> transparently rewrites internal URL to `/{locale}/u/`
 * - `/passport/{identifier}` -> 302 `/{preferredLocale}/passport/{identifier}/`
 * - `/{locale}/passport/{identifier}` -> transparently rewrites internal URL to `/{locale}/passport/`
 *   so Astro dev serves the shell while the browser keeps the clean `/zh/passport/link_kaf/` URL.
 */
export default function localObserverProfile() {
  return {
    name: 'wiki-local-observer-profile',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!request.url) return next();
        const url = new URL(request.url, 'http://localhost');
        const pathname = url.pathname;

        // Root shortlink: /u/link_kaf -> /{preferredLocale}/u/link_kaf/
        const rootMatch = pathname.match(/^\/u\/([^/?#]+)\/?$/i);
        if (rootMatch && rootMatch[1] && !rootMatch[1].includes('.')) {
          const locale = resolveRequestLocale(request);
          const target = `/${locale}/u/${encodeURIComponent(decodeURIComponent(rootMatch[1]))}/${url.search}`;
          response.writeHead(302, {
            Location: target,
            Vary: 'Accept-Language, Cookie',
            'Cache-Control': 'private, no-store',
          });
          response.end();
          return;
        }

        // Localized clean profile route: /zh/u/link_kaf/ -> serve /zh/u/ transparently
        const localeMatch = pathname.match(/^\/(zh|zh-tw|zh-hk|ja|en)\/u\/([^/?#]+)\/?$/i);
        if (localeMatch && localeMatch[2] && !localeMatch[2].includes('.')) {
          const locale = localeMatch[1].toLowerCase();
          request.url = `/${locale}/u/${url.search}`;
        }

        // Root passport shortlink: /passport/link_kaf -> /{preferredLocale}/passport/link_kaf/
        const rootPassportMatch = pathname.match(/^\/passport\/([^/?#]+)\/?$/i);
        if (rootPassportMatch && rootPassportMatch[1] && !rootPassportMatch[1].includes('.')) {
          const locale = resolveRequestLocale(request);
          const rawId = decodeURIComponent(rootPassportMatch[1]).replace(/^@+/, '');
          const target = `/${locale}/passport/${encodeURIComponent(rawId)}/${url.search}`;
          response.writeHead(302, {
            Location: target,
            Vary: 'Accept-Language, Cookie',
            'Cache-Control': 'private, no-store',
          });
          response.end();
          return;
        }

        // Localized clean passport route: /zh/passport/link_kaf/ -> serve /zh/passport/ transparently
        const localePassportMatch = pathname.match(/^\/(zh|zh-tw|zh-hk|ja|en)\/passport\/([^/?#]+)\/?$/i);
        if (localePassportMatch && localePassportMatch[2] && !localePassportMatch[2].includes('.')) {
          const locale = localePassportMatch[1].toLowerCase();
          request.url = `/${locale}/passport/${url.search}`;
        }
        next();
      });
    },
  };
}
