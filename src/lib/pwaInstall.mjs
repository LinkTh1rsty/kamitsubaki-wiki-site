import { resolveLocaleCopy } from './i18n.mjs';

export function manifestHrefForLocale(locale = 'zh') {
  return ['zh-tw', 'zh-hk', 'ja', 'en'].includes(locale)
    ? `/manifest.${locale}.webmanifest`
    : '/manifest.webmanifest';
}

export function detectInstallPlatform(userAgent = '') {
  const ua = String(userAgent || '');
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|CriOS|FxiOS|OPR/i.test(ua);
  if (isIOS) return 'safari-ios';
  if (/Edg\//i.test(ua)) return 'edge-desktop';
  if (isAndroid && /Chrome|Chromium/i.test(ua)) return 'android-chrome';
  if (/Chrome|Chromium/i.test(ua)) return 'chrome-desktop';
  if (isSafari && /Macintosh|Mac OS X/i.test(ua)) return 'safari-macos';
  return 'other';
}

export function isStandaloneMode(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  if (win.navigator && win.navigator.standalone === true) return true;
  if (typeof win.matchMedia !== 'function') return false;
  return (
    win.matchMedia('(display-mode: standalone)').matches ||
    win.matchMedia('(display-mode: window-controls-overlay)').matches
  );
}

export function pwaInstallCopy(locale = 'zh') {
  return resolveLocaleCopy(
    {
      zh: {
        menuLabel: '安装桌面版',
        menuReadyHint: '可一键安装',
        menuGuideHint: '添加到桌面 / 程序坞',
        footerLabel: 'DESKTOP APP',
        eyebrow: 'KAMITSUBAKI OBSERVATORY · DESKTOP APP',
        title: '将神椿观测站 Wiki 添加到桌面',
        appName: '神椿观测站 Wiki',
        appDesc: '以独立窗口浏览神椿观测站 Wiki 的百科资料、音乐档案与 AI 观测台，随站点实时同步更新，无需下载安装包。',
        installNow: '一键安装到桌面',
        close: '知道了',
        closeAria: '关闭安装说明',
        installedNotice: '已将神椿观测站 Wiki 添加到桌面应用',
        dismissedNotice: '已取消安装，随时可在菜单或页脚再次添加',
        benefits: [
          '无浏览器地址栏的独立沉浸式窗口，阅读词条与使用 AI 观测台更专注',
          '固定到 macOS 程序坞 / Windows 任务栏，右键直达百科库、AI 观测台与我的空间',
          '随网页实时自动更新，不占额外硬盘空间，保持与当前账号登录态同步',
        ],
        stepsHeading: '在当前浏览器中添加到桌面',
        stepsByPlatform: {
          'chrome-desktop': [
            '点击 Chrome 地址栏右侧的「安装」图标（带向下箭头的显示器图标）。',
            '若未看到图标，点击右上角菜单 ⋮ →「投放、保存和分享」→「安装页面作为应用…」，然后点击「安装」。',
          ],
          'edge-desktop': [
            '点击 Edge 地址栏右侧的「应用可用」图标。',
            '或点击右上角菜单 ⋯ →「应用」→「将此站点作为应用安装」。',
          ],
          'safari-macos': [
            '在 macOS 顶部菜单栏点击「文件」→「添加到程序坞…」。',
            '确认应用名称与八角神椿图标后点击「添加」，即可从程序坞独立启动。',
          ],
          'safari-ios': [
            '点击 Safari 浏览器底部的「分享」按钮。',
            '在列表中选择「添加到主屏幕」，然后点击右上角「添加」。',
          ],
          'android-chrome': [
            '点击 Chrome 右上角菜单 ⋮。',
            '选择「添加到主屏幕」→「安装」，即可在手机桌面以独立应用打开。',
          ],
          other: [
            '推荐使用 Chrome、Edge 或 macOS Safari 打开本站，即可一键添加到桌面或程序坞。',
            '也可在浏览器菜单中寻找「安装应用」或「添加到主屏幕 / 程序坞」。',
          ],
        },
        note: '提示：独立窗口与当前浏览器共享登录状态、深浅主题与收藏书库。',
      },
      ja: {
        menuLabel: 'デスクトップ版を追加',
        menuReadyHint: 'ワンクリック追加',
        menuGuideHint: 'デスクトップ / Dock に追加',
        footerLabel: 'DESKTOP APP',
        eyebrow: 'KAMITSUBAKI OBSERVATORY · DESKTOP APP',
        title: '神椿観測所 Wiki をデスクトップに追加',
        appName: '神椿観測所 Wiki',
        appDesc: '独立したウィンドウで百科アーカイブや AI 観測スタジオを快適に閲覧できます。インストーラー不要で常に最新です。',
        installNow: '今すぐインストール',
        close: '閉じる',
        closeAria: 'インストール案内を閉じる',
        installedNotice: '神椿観測所 Wiki をデスクトップアプリに追加しました',
        dismissedNotice: 'キャンセルしました。メニューやフッターからいつでも追加できます',
        benefits: [
          'アドレスバーのないすっきりした専用ウィンドウで記事閲覧や AI 観測に集中',
          'macOS Dock や Windows タスクバーに固定し、右クリックで百科・観測台・マイスペースへ直行',
          'Web 版と常に自動同期され、ログイン状態やダークモード設定もそのまま引き継ぎ',
        ],
        stepsHeading: '現在のブラウザでの追加方法',
        stepsByPlatform: {
          'chrome-desktop': [
            'Chrome のアドレスバー右端にある「インストール」アイコンをクリックします。',
            '見当たらない場合は右上メニュー ⋮ →「キャスト、保存、共有」→「ページをアプリとしてインストール…」を選択します。',
          ],
          'edge-desktop': [
            'Edge のアドレスバー右端にある「アプリを利用できます」アイコンをクリックします。',
            'または右上メニュー ⋯ →「アプリ」→「このサイトをアプリとしてインストール」を選択します。',
          ],
          'safari-macos': [
            'macOS メニューバーの「ファイル」→「Dock に追加…」を選択します。',
            '名前とアイコンを確認して「追加」をクリックすると専用アプリとして起動できます。',
          ],
          'safari-ios': [
            'Safari 下部の「共有」ボタンをタップします。',
            '「ホーム画面に追加」を選び、右上の「追加」をタップしてください。',
          ],
          'android-chrome': [
            'Chrome 右上のメニュー ⋮ をタップします。',
            '「ホーム画面に追加」→「インストール」を選ぶとアプリとして起動できます。',
          ],
          other: [
            'Chrome、Edge、または macOS Safari で開くとデスクトップアプリとして簡単に追加できます。',
            'ブラウザメニュー内の「アプリをインストール」や「Dock / ホーム画面に追加」をご利用ください。',
          ],
        },
        note: '※ 現在のログイン状態・テーマ設定・お気に入りは独立ウィンドウにも共有されます。',
      },
      en: {
        menuLabel: 'Desktop app',
        menuReadyHint: 'One-click install',
        menuGuideHint: 'Add to Desktop / Dock',
        footerLabel: 'DESKTOP APP',
        eyebrow: 'KAMITSUBAKI OBSERVATORY · DESKTOP APP',
        title: 'Install Kamitsubaki Observatory Wiki',
        appName: 'Kamitsubaki Observatory Wiki',
        appDesc: 'Open the encyclopedia, discography archive, and Observer Studio in a clean standalone desktop window—always up to date.',
        installNow: 'Install Desktop App',
        close: 'Got it',
        closeAria: 'Close install guide',
        installedNotice: 'Kamitsubaki Observatory Wiki has been added as a desktop app',
        dismissedNotice: 'Install cancelled — you can install anytime from the menu or footer',
        benefits: [
          'Distraction-free standalone window with no browser address bar',
          'Pin to macOS Dock or Windows Taskbar with right-click shortcuts to Encyclopedia, Observer & Account',
          'Always synced with the live site—no manual updates and shares your current session',
        ],
        stepsHeading: 'How to add in this browser',
        stepsByPlatform: {
          'chrome-desktop': [
            'Click the Install icon on the right side of the Chrome address bar.',
            'Or open Chrome menu ⋮ → Cast, save, and share → Install page as app…',
          ],
          'edge-desktop': [
            'Click the App available icon in the Edge address bar.',
            'Or open Edge menu ⋯ → Apps → Install this site as an app.',
          ],
          'safari-macos': [
            'In the macOS menu bar, choose File → Add to Dock…',
            'Confirm the app name and icon, then click Add.',
          ],
          'safari-ios': [
            'Tap the Share button at the bottom of Safari.',
            'Choose Add to Home Screen, then tap Add.',
          ],
          'android-chrome': [
            'Tap the Chrome menu ⋮ at the top right.',
            'Select Add to Home screen → Install.',
          ],
          other: [
            'Open this site in Chrome, Edge, or macOS Safari to install it as a standalone desktop app.',
            'Or look for "Install app" / "Add to Dock" in your browser menu.',
          ],
        },
        note: 'Your sign-in session, theme preference, and collections stay shared with the desktop window.',
      },
    },
    locale,
  );
}
