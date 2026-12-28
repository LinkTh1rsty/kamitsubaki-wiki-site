import { readdir, readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));

const KNOWN_STACK = [
  { pkg: 'astro', name: 'Astro', license: 'MIT', category: 'framework', url: 'https://astro.build', role: { zh: '静态站点与多语言页面构建框架', ja: '静的サイト・多言語ページ構築フレームワーク', en: 'Static site & multi-locale page framework' } },
  { pkg: 'tailwindcss', name: 'Tailwind CSS', license: 'MIT', category: 'framework', url: 'https://tailwindcss.com', role: { zh: '原子化设计系统与样式引擎', ja: 'ユーティリティベースのデザインシステム', en: 'Utility-first styling engine' } },
  { pkg: '@codemirror/view', name: 'CodeMirror 6', license: 'MIT', category: 'editor', url: 'https://codemirror.net', role: { zh: '在线词条源码与 YAML 编辑器', ja: 'ソースコード・YAML エディター', en: 'Markdown & YAML source editor' } },
  { pkg: '@tiptap/core', name: 'Tiptap', license: 'MIT', category: 'editor', url: 'https://tiptap.dev', role: { zh: '所见即所得富文本与 Markdown 编辑工作台', ja: 'WYSIWYG・Markdown 編集ワークベンチ', en: 'Rich-text & Markdown editing workbench' } },
  { pkg: 'pagefind', name: 'Pagefind', license: 'MIT', category: 'search', url: 'https://pagefind.app', role: { zh: '静态全站全文检索引擎', ja: '静的全文検索エンジン', en: 'Static full-text search engine' } },
  { pkg: 'fuse.js', name: 'Fuse.js', license: 'Apache-2.0', category: 'search', url: 'https://www.fusejs.io', role: { zh: '客户端模糊检索与目录过滤', ja: 'クライアントサイド曖昧検索', en: 'Client-side fuzzy search' } },
  { pkg: 'lucide', name: 'Lucide Icons', license: 'ISC', category: 'ui', url: 'https://lucide.dev', role: { zh: '站内界面线性图标库', ja: 'UI アイコンセット', en: 'Interface icon library' } },
  { pkg: 'simple-icons', name: 'Simple Icons', license: 'CC0-1.0', category: 'ui', url: 'https://simpleicons.org', role: { zh: '社交与同好群平台品牌图标', ja: 'ブランド・プラットフォームアイコン', en: 'Platform & community brand icons' } },
  { pkg: 'photoswipe', name: 'PhotoSwipe', license: 'MIT', category: 'media', url: 'https://photoswipe.com', role: { zh: '图片档案灯箱与缩放浏览', ja: '画像アーカイブのライトボックス表示', en: 'Image archive lightbox viewer' } },
  { pkg: 'three', name: 'Three.js', license: 'MIT', category: 'media', url: 'https://threejs.org', role: { zh: '互动彩蛋与 3D 视觉实验', ja: '3D ビジュアル・インタラクティブ演出', en: 'Interactive 3D visuals & seasonal effects' } },
  { pkg: '@fullcalendar/core', name: 'FullCalendar', license: 'MIT', category: 'ui', url: 'https://fullcalendar.io', role: { zh: '观测者企划与演出活动日历', ja: '企画・イベントカレンダー', en: 'Community & live events calendar' } },
  { pkg: '@uppy/core', name: 'Uppy', license: 'MIT', category: 'media', url: 'https://uppy.io', role: { zh: '图库与编辑器媒体上传队列', ja: '画像・メディアアップローダー', en: 'Media upload pipeline' } },
  { pkg: 'dexie', name: 'Dexie.js', license: 'Apache-2.0', category: 'storage', url: 'https://dexie.org', role: { zh: '编辑器本地 IndexedDB 草稿与时光机快照库', ja: 'ローカル下書き・スナップショット IndexedDB 管理', en: 'IndexedDB draft vault & snapshots' } },
  { pkg: 'katex', name: 'KaTeX', license: 'MIT', category: 'content', url: 'https://katex.org', role: { zh: '词条与专栏数学公式排版', ja: '数式組版エンジン', en: 'Mathematical typesetting' } },
  { pkg: 'dompurify', name: 'DOMPurify', license: 'Apache-2.0 / MPL-2.0', category: 'content', url: 'https://github.com/cure53/DOMPurify', role: { zh: '富文本与动态 HTML 安全消毒', ja: 'HTML サニタイザー', en: 'HTML sanitization & XSS protection' } },
  { pkg: 'opencc-js', name: 'OpenCC-js', license: 'MIT', category: 'content', url: 'https://github.com/nk2028/opencc-js', role: { zh: '简体中文与台港繁体实时转换', ja: '簡体字・繁体字変換', en: 'Simplified / Traditional Chinese conversion' } },
  { pkg: 'kuroshiro', name: 'Kuroshiro & Wanakana', license: 'MIT', category: 'content', url: 'https://kuroshiro.org', role: { zh: '日语歌词假名注音与罗马音标注', ja: '日本語歌詞の振り仮名・ローマ字生成', en: 'Japanese furigana & romaji annotation' } },
  { pkg: 'daisyui', name: 'daisyUI', license: 'MIT', category: 'ui', url: 'https://daisyui.com', role: { zh: '基础语义控件原语参考', ja: 'UI コントロールプリミティブ', en: 'Base UI control primitives' } },
  { pkg: 'qrcode', name: 'node-qrcode', license: 'MIT', category: 'ui', url: 'https://github.com/soldair/node-qrcode', role: { zh: '赞赏渠道与分享二维码生成', ja: 'QR コード生成', en: 'QR code generation' } },
  { pkg: 'eventsource-parser', name: 'eventsource-parser', license: 'MIT', category: 'content', url: 'https://github.com/rexxars/eventsource-parser', role: { zh: 'AI 观测助手流式响应解析', ja: 'AI アシスタントの SSE ストリーム解析', en: 'SSE stream parser for AI Observer' } },
];

const LICENSE_FILE_META = {
  'community-groups-china-map-MIT.txt': { name: 'Chinese Global Compliant Geodata', license: 'MIT' },
  'community-groups-japan-map.txt': { name: 'Japan Vector Map (GSI / dataofjapan)', license: 'GSI Terms / MIT' },
  'daisyui.txt': { name: 'daisyUI', license: 'MIT' },
  'dexie.txt': { name: 'Dexie.js', license: 'Apache-2.0' },
  'eventsource-parser.txt': { name: 'eventsource-parser', license: 'MIT' },
  'fullcalendar-core.txt': { name: '@fullcalendar/core', license: 'MIT' },
  'fullcalendar-daygrid.txt': { name: '@fullcalendar/daygrid', license: 'MIT' },
  'fullcalendar-interaction.txt': { name: '@fullcalendar/interaction', license: 'MIT' },
  'fullcalendar-list.txt': { name: '@fullcalendar/list', license: 'MIT' },
  'fuse.js.txt': { name: 'Fuse.js', license: 'Apache-2.0' },
  'grand-luxury-tree.txt': { name: 'Grand Luxury Tree (Seasonal Easter Egg)', license: 'MIT' },
  'pagefind.txt': { name: 'Pagefind', license: 'MIT' },
  'photoswipe.txt': { name: 'PhotoSwipe', license: 'MIT' },
  'qrcode.txt': { name: 'qrcode', license: 'MIT' },
  'three.txt': { name: 'Three.js', license: 'MIT' },
  'uppy-core.txt': { name: '@uppy/core', license: 'MIT' },
  'uppy-dashboard.txt': { name: '@uppy/dashboard', license: 'MIT' },
  'uppy-locales.txt': { name: '@uppy/locales', license: 'MIT' },
  'uppy-status-bar.txt': { name: '@uppy/status-bar', license: 'MIT' },
  'uppy-xhr-upload.txt': { name: '@uppy/xhr-upload', license: 'MIT' },
  'LICENSE-lucide.txt': { name: 'Lucide Icons', license: 'ISC' },
};

let cachedInventory = null;

export async function getOpenSourceInventory() {
  if (cachedInventory) return cachedInventory;

  let pkgJson = { dependencies: {}, devDependencies: {} };
  try {
    pkgJson = JSON.parse(await readFile(join(siteRoot, 'package.json'), 'utf8'));
  } catch {}

  const allDeps = { ...(pkgJson.dependencies || {}), ...(pkgJson.devDependencies || {}) };
  const coreStack = KNOWN_STACK.map((item) => {
    const rawVer = allDeps[item.pkg] || '';
    const version = rawVer ? String(rawVer).replace(/^[\^~]/, '') : '';
    return { ...item, version };
  });

  const bundledLicenses = [];
  const licenseDirs = [
    { dir: join(siteRoot, 'licenses'), filter: (name) => name.endsWith('.txt') },
    { dir: join(siteRoot, 'public/icons'), filter: (name) => name === 'LICENSE-lucide.txt' },
  ];

  for (const { dir, filter } of licenseDirs) {
    try {
      const files = (await readdir(dir)).filter(filter).sort();
      for (const file of files) {
        const text = (await readFile(join(dir, file), 'utf8')).trim();
        const meta = LICENSE_FILE_META[file] || {
          name: basename(file, '.txt'),
          license: /apache/i.test(text) ? 'Apache-2.0' : /isc/i.test(text) ? 'ISC' : 'MIT / Custom',
        };
        bundledLicenses.push({
          file,
          name: meta.name,
          license: meta.license,
          text,
        });
      }
    } catch {}
  }

  const openDatasets = [
    {
      name: 'Countries States Cities Database',
      license: 'ODbL',
      url: 'https://github.com/dr5hn/countries-states-cities-database',
      note: { zh: '全球国家、省州与城市层级标准地点目录', ja: '世界の国・地域・都市ディレクトリデータ', en: 'Global country, state, and city directory' },
    },
    {
      name: 'GeoNames',
      license: 'CC BY 4.0',
      url: 'https://www.geonames.org/',
      note: { zh: '地理实体命名与多语地名参考', ja: '多言語地名・地理データベース', en: 'Multilingual geographical names reference' },
    },
    {
      name: 'Wikidata',
      license: 'CC0 1.0',
      url: 'https://www.wikidata.org/',
      note: { zh: '开放知识图谱实体对齐与多语标签', ja: 'オープンナレッジグラフの多言語ラベル', en: 'Open entity identifiers & multilingual labels' },
    },
    {
      name: 'Chinese Global Compliant Geodata',
      license: 'MIT (Repo) / Tianditu',
      url: 'https://github.com/JayMuShui/chinese-global-compliant-geodata',
      note: { zh: '观测地图中国区矢量行政边界数据', ja: '中国地域のベクター地図データ', en: 'China vector administrative boundaries for Observer Map' },
    },
    {
      name: 'GSI Global Map Japan (via dataofjapan/land)',
      license: 'GSI Terms',
      url: 'https://www.gsi.go.jp/kankyochiri/gm_jpn.html',
      note: { zh: '观测地图日本都道府县矢量边界数据', ja: '国土地理院「地球地図日本」都道府県ベクター地図', en: 'Japan prefecture vector boundaries' },
    },
    {
      name: 'Vant Area Data',
      license: 'MIT',
      url: 'https://github.com/youzan/vant/tree/main/packages/vant-area-data',
      note: { zh: '中文省市区行政编码映射', ja: '中国行政区画コードデータ', en: 'Chinese administrative division codes' },
    },
  ];

  cachedInventory = { coreStack, bundledLicenses, openDatasets };
  return cachedInventory;
}
