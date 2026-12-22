import { resolveLocaleCopy } from './i18n.mjs';

/**
 * Determine whether the current build is a non-production Cloudflare Pages or
 * GitHub Actions pull-request preview build.
 */
export function isPreviewBuild(env = typeof process !== 'undefined' ? process.env : undefined) {
  const viteEnv = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  if (viteEnv?.PUBLIC_PREVIEW_MODE === 'true') return true;
  if (env?.PUBLIC_PREVIEW_MODE === 'true') return true;
  if (env?.CF_PAGES === '1' && env?.CF_PAGES_BRANCH && env.CF_PAGES_BRANCH !== 'main') {
    return true;
  }
  return false;
}

/**
 * Determine in the browser whether the page is running inside a preview build
 * or a Cloudflare Pages *.pages.dev preview host.
 */
export function isPreviewRuntime(win = typeof window !== 'undefined' ? window : undefined, doc = typeof document !== 'undefined' ? document : undefined) {
  try {
    if (doc?.documentElement?.dataset?.previewMode === 'true') return true;
    const host = String(win?.location?.hostname || '').toLowerCase();
    if (host.endsWith('.pages.dev')) return true;
  } catch {
    // Ignore restricted contexts.
  }
  return false;
}

export function previewBannerCopy(locale = 'zh') {
  return resolveLocaleCopy(
    {
      zh: {
        badge: 'PR 预览环境',
        message: '仅用于审校词条排版与静态内容；账号登录、数据统计与地图服务已自动隔离。',
        liveLink: '访问正式站 ↗',
      },
      'zh-tw': {
        badge: 'PR 預覽環境',
        message: '僅用於審校詞條排版與靜態內容；帳號登入、資料統計與地圖服務已自動隔離。',
        liveLink: '造訪正式站 ↗',
      },
      'zh-hk': {
        badge: 'PR 預覽環境',
        message: '僅用於審校詞條排版與靜態內容；帳戶登入、數據統計與地圖服務已自動隔離。',
        liveLink: '前往正式站 ↗',
      },
      ja: {
        badge: 'PR プレビュー環境',
        message: '記事レイアウト・内容確認用の静的プレビューです。ログイン・計測・地図 API は自動的に遮断されています。',
        liveLink: '本番サイトへ ↗',
      },
      en: {
        badge: 'PR Preview',
        message: 'Static content review only — account sign-in, analytics, and third-party map keys are isolated.',
        liveLink: 'Open live site ↗',
      },
    },
    locale,
  );
}
