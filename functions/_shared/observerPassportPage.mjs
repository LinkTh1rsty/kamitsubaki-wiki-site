const locales = new Set(['zh', 'zh-tw', 'zh-hk', 'ja', 'en']);
const origin = 'https://kamitsubaki.wiki';
const escape = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);

const apiBase = (env) =>
  String(
    env.PUBLIC_AI_OBSERVER_API_BASE ||
      env.ARTICLE_API_URL ||
      env.PUBLIC_ARTICLE_API_URL ||
      'https://api.kamitsubaki.wiki',
  ).replace(/\/$/, '');

const noStore = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};
const publicHtmlCache = {
  'Cache-Control': 'public, max-age=30, s-maxage=120, stale-while-revalidate=600',
  'X-Content-Type-Options': 'nosniff',
};

const VALID_IDENTIFIER_RE = /^@?[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/;

const errorCopy = (locale, status) => {
  const notFound = status === 404;
  if (locale === 'en') {
    return {
      title: notFound ? 'Observer Passport not found' : 'Observer Passport temporarily unavailable',
      body: notFound
        ? 'No public observer passport matches this Observer ID or @username.'
        : 'The passport service is temporarily unavailable. Please try again later.',
      back: 'Open Passport Studio',
    };
  }
  if (locale === 'ja') {
    return {
      title: notFound ? '観測者パスポートが見つかりません' : 'パスポートを読み込めませんでした',
      body: notFound
        ? '指定された観測者番号または @ユーザー名 の公開パスポートは見つかりませんでした。'
        : '現在パスポートサービスを利用できません。しばらくしてからお試しください。',
      back: 'パスポート工房へ戻る',
    };
  }
  return {
    title: notFound ? '找不到该观测者护照' : '观测者护照暂时无法访问',
    body: notFound
      ? '请核对 6 位观测号或 @用户名 是否正确，或确认对方已公开个人档案。'
      : '护照档案服务暂时不可用，请稍后再试。',
    back: '制作我的观测者护照',
  };
};

const siteTitleFor = (loc) =>
  loc === 'en'
    ? 'Kamitsubaki Observatory Wiki'
    : loc === 'ja'
      ? '神椿観測所 Wiki'
      : loc === 'zh-tw' || loc === 'zh-hk'
        ? '神椿觀測站 Wiki'
        : '神椿观测站 Wiki';

const renderErrorPage = (locale, status) => {
  const safeLocale = locales.has(locale) ? locale : 'zh';
  const c = errorCopy(safeLocale, status);
  const html = `<!doctype html><html lang="${safeLocale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(c.title)} · ${escape(siteTitleFor(safeLocale))}</title><style>body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;background:#0a0a0c;color:#eceef2;font:15px/1.7 system-ui,-apple-system,sans-serif}main{max-width:460px;padding:28px;border:1px solid rgb(255 255 255/.14);border-radius:12px;background:#121318}h1{margin:0 0 10px;font-size:20px}p{margin:0 0 20px;color:#a9b0bd}a{display:inline-flex;align-items:center;padding:10px 16px;border-radius:8px;background:#eceef2;color:#0a0a0c;text-decoration:none;font-weight:600;font-size:14px}@media(prefers-color-scheme:light){body{background:#f7f7f8;color:#14161a}main{background:#fff;border-color:rgb(0 0 0/.12)}p{color:#555d6b}a{background:#14161a;color:#fff}}</style></head><body><main><h1>${escape(c.title)}</h1><p>${escape(c.body)}</p><a href="/${safeLocale}/passport/">${escape(c.back)}</a></main></body></html>`;
  return new Response(html, {
    status,
    headers: { ...noStore, 'Content-Type': 'text/html; charset=utf-8' },
  });
};

export async function renderObserverPassportPage(context) {
  const { request, env, params } = context;
  const locale = String(params.locale || '');
  const rawIdentifier = decodeURIComponent(String(params.identifier || '')).trim();
  const identifier = rawIdentifier.replace(/^@+/, '');

  if (!locales.has(locale) || !VALID_IDENTIFIER_RE.test(identifier)) {
    return renderErrorPage(locale, 404);
  }

  const reqUrl = new URL(request.url);
  const canUseEdgeHtmlCache =
    request.method === 'GET' &&
    !request.headers.get('Cookie') &&
    !reqUrl.searchParams.has('edit') &&
    !reqUrl.searchParams.has('preview') &&
    !reqUrl.searchParams.has('stamp');
  const edgeCache = canUseEdgeHtmlCache ? globalThis.caches?.default : null;
  const cacheKeyReq = canUseEdgeHtmlCache
    ? new Request(`${reqUrl.origin}/${locale}/passport/${encodeURIComponent(identifier.toLowerCase())}/`, {
        method: 'GET',
      })
    : null;

  if (edgeCache && cacheKeyReq) {
    try {
      const hit = await edgeCache.match(cacheKeyReq);
      if (hit) {
        const hitHeaders = new Headers(hit.headers);
        hitHeaders.set('X-SSR-Cache', 'hit');
        return new Response(hit.body, { status: hit.status, headers: hitHeaders });
      }
    } catch {}
  }

  let apiData;
  let asset;
  try {
    const assetUrl = new URL(`/${locale}/passport/`, request.url);
    const [response, assetResponse] = await Promise.all([
      fetch(
        `${apiBase(env)}/api/public/v1/profiles/${encodeURIComponent(identifier)}?locale=${encodeURIComponent(locale)}`,
        {
          signal: AbortSignal.timeout(8000),
          headers: { Accept: 'application/json' },
          cf: { cacheTtl: 30, cacheEverything: true },
        },
      ),
      env.ASSETS.fetch(new Request(assetUrl)),
    ]);

    if (response.status === 404) return renderErrorPage(locale, 404);
    if (!response.ok) throw new Error('Profile service unavailable');
    const json = await response.json();
    apiData = json?.data;
    asset = assetResponse;
  } catch {
    return renderErrorPage(locale, 503);
  }

  // Canonical 302 redirect (short UID -> @handle, old @handle -> new @handle), preserving page/desk params
  if (apiData?.redirect && apiData.canonicalIdentifier) {
    const targetUrl = new URL(`/${locale}/passport/${encodeURIComponent(apiData.canonicalIdentifier)}/`, reqUrl.origin);
    reqUrl.searchParams.forEach((v, k) => {
      if (k !== 'u') targetUrl.searchParams.set(k, v);
    });
    return new Response(null, {
      status: 302,
      headers: { Location: `${targetUrl.pathname}${targetUrl.search}`, ...noStore },
    });
  }

  if (!asset || !asset.ok) return renderErrorPage(locale, 503);

  let html = await asset.text();
  const replace = (pattern, value) => {
    html = html.replace(pattern, () => value);
  };

  replace(/data-passport-identifier=""/, `data-passport-identifier="${escape(identifier)}"`);

  if (apiData?.private) {
    const brand = siteTitleFor(locale);
    const privateTitle =
      locale === 'en'
        ? `Private Observer Passport · ${brand}`
        : locale === 'ja'
          ? `非公開パスポート · ${brand}`
          : locale === 'zh-tw' || locale === 'zh-hk'
            ? `私密觀測者護照 · ${brand}`
            : `私密观测者护照 · ${brand}`;
    replace(/<title>[^<]*<\/title>/, `<title>${escape(privateTitle)}</title>`);
    replace(/<meta name="robots"[^>]*>/, `<meta name="robots" content="noindex, nofollow">`);
    replace(
      /<script type="application\/json" data-ssr-passport-profile><\/script>/,
      `<script type="application/json" data-ssr-passport-profile>${JSON.stringify({ private: true }).replace(/</g, '\\u003c')}</script>`,
    );
    return new Response(html, {
      status: 200,
      headers: { ...noStore, 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  const profile = apiData?.profile;
  if (!profile) return renderErrorPage(locale, 404);

  const isSuspended = Boolean(apiData?.suspended || profile.status === 'suspended');
  const isModerated = Boolean(profile.passport3dModerated);
  const canonicalId = profile.canonicalIdentifier || profile.handle || profile.observerUid || identifier;
  const brand = siteTitleFor(locale);
  const idLabel =
    locale === 'en'
      ? 'Observer ID'
      : locale === 'ja'
        ? '観測者番号'
        : locale === 'zh-tw' || locale === 'zh-hk'
          ? '觀測號'
          : '观测号';
  const handleSuffix = profile.handle ? ` (@${profile.handle})` : '';
  const displayTitle = isSuspended
    ? locale === 'en'
      ? `Observer Passport [Suspended] · ${brand}`
      : locale === 'ja'
        ? `観測者パスポート（利用停止中） · ${brand}`
        : locale === 'zh-tw' || locale === 'zh-hk'
          ? `觀測者護照（已封禁） · ${brand}`
          : `观测者护照（已封禁） · ${brand}`
    : locale === 'en'
      ? `${profile.displayName}${handleSuffix}'s 3D Observer Passport · ${idLabel} ${profile.observerUid} · ${brand}`
      : locale === 'ja'
        ? `${profile.displayName}${handleSuffix} の観測者パスポート · ${idLabel} ${profile.observerUid} · ${brand}`
        : locale === 'zh-tw' || locale === 'zh-hk'
          ? `${profile.displayName}${handleSuffix} 的觀測者護照 · ${idLabel} ${profile.observerUid} · ${brand}`
          : `${profile.displayName}${handleSuffix} 的观测者护照 · ${idLabel} ${profile.observerUid} · ${brand}`;

  const coverMotto = profile.observerProfile?.passportSync?.design3d?.coverMotto || '';
  const summary = isSuspended
    ? locale === 'en'
      ? `This observer account is currently suspended on ${brand}.`
      : locale === 'ja'
        ? `この観測者アカウントは現在利用停止中です。`
        : locale === 'zh-tw' || locale === 'zh-hk'
          ? `該觀測者帳號目前處於封禁狀態。`
          : `该观测者账号目前处于封禁状态。`
    : coverMotto ||
      profile.bio ||
      (locale === 'en'
        ? `Flip through ${profile.displayName}'s customizable 3D Kamitsubaki Observer Passport (${idLabel} ${profile.observerUid}).`
        : locale === 'ja'
          ? `${profile.displayName} のカスタム 3D 神椿観測者パスポート（${idLabel} ${profile.observerUid}）を閲覧できます。`
          : locale === 'zh-tw' || locale === 'zh-hk'
            ? `翻閱 ${profile.displayName} 的專屬 3D 神椿觀測者護照（${idLabel} ${profile.observerUid}）。`
            : `翻阅 ${profile.displayName} 的专属 3D 神椿观测者护照（${idLabel} ${profile.observerUid}）。`);

  const canonicalUrl = `${origin}/${locale}/passport/${encodeURIComponent(canonicalId)}/`;
  const ogImage =
    !isSuspended && profile.banner?.mode === 'gallery' && profile.banner.imageUrl
      ? profile.banner.imageUrl.startsWith('/')
        ? `${origin}${profile.banner.imageUrl}`
        : profile.banner.imageUrl
      : !isSuspended && profile.avatarUrl && /^https:\/\//.test(profile.avatarUrl)
        ? profile.avatarUrl
        : `${origin}/og-default.png`;

  const meta = (attr, value) => `<meta ${attr} content="${escape(value)}">`;
  replace(/<title>[^<]*<\/title>/, `<title>${escape(displayTitle)}</title>`);
  replace(/<meta name="description"[^>]*>/, meta('name="description"', summary));
  if (html.includes('name="robots"')) {
    replace(
      /<meta name="robots"[^>]*>/,
      meta(
        'name="robots"',
        !isSuspended && !isModerated && profile.allowSearchIndexing
          ? 'index, follow, max-image-preview:large'
          : 'noindex, nofollow',
      ),
    );
  } else {
    html = html.replace(
      '</head>',
      `${meta(
        'name="robots"',
        !isSuspended && profile.allowSearchIndexing
          ? 'index, follow, max-image-preview:large'
          : 'noindex, nofollow',
      )}\n</head>`,
    );
  }
  replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${escape(canonicalUrl)}">`);
  for (const [prop, val] of Object.entries({
    'og:type': 'profile',
    'og:title': displayTitle,
    'og:description': summary,
    'og:url': canonicalUrl,
    'og:image': ogImage,
  })) {
    if (html.includes(`property="${prop}"`)) {
      replace(new RegExp(`<meta property="${prop}"[^>]*>`), meta(`property="${prop}"`, val));
    } else {
      html = html.replace('</head>', `${meta(`property="${prop}"`, val)}\n</head>`);
    }
  }
  for (const [name, val] of Object.entries({
    'twitter:title': displayTitle,
    'twitter:description': summary,
    'twitter:image': ogImage,
  })) {
    if (html.includes(`name="${name}"`)) {
      replace(new RegExp(`<meta name="${name}"[^>]*>`), meta(`name="${name}"`, val));
    }
  }

  // Rewrite alternate/hreflang links to preserve this observer's passport path
  html = html.replace(
    /<(link|a)\b([^>]*?)\bhref="(?:https?:\/\/[^"]+)?\/(zh|zh-tw|zh-hk|ja|en)\/passport\/"([^>]*?)>/g,
    (match, tag, before, targetLocale, after) => {
      if (!/\bhreflang=/.test(before + after)) return match;
      const prefix = tag === 'link' ? origin : '';
      return `<${tag}${before}href="${prefix}/${targetLocale}/passport/${encodeURIComponent(canonicalId)}/"${after}>`;
    },
  );

  html = html.replace(
    '</head>',
    `<link rel="preconnect" href="${escape(apiBase(env))}" crossorigin>\n</head>`,
  );

  const ssrPayload = isSuspended
    ? { suspended: true, identifier: canonicalId }
    : isModerated
      ? { moderated: true, identifier: canonicalId }
      : { identifier: canonicalId, profile };

  replace(
    /<script type="application\/json" data-ssr-passport-profile><\/script>/,
    `<script type="application/json" data-ssr-passport-profile>${JSON.stringify(ssrPayload).replace(/</g, '\\u003c')}</script>`,
  );

  const response = new Response(html, {
    status: 200,
    headers: {
      ...(isSuspended || isModerated ? noStore : publicHtmlCache),
      'Content-Type': 'text/html; charset=utf-8',
      'X-SSR-Cache': isSuspended || isModerated ? 'bypass-moderated' : edgeCache ? 'miss' : 'bypass',
    },
  });

  if (!isSuspended && !isModerated && edgeCache && cacheKeyReq) {
    const writeTask = edgeCache.put(cacheKeyReq, response.clone()).catch(() => {});
    if (typeof context.waitUntil === 'function') context.waitUntil(writeTask);
  }

  return response;
}
