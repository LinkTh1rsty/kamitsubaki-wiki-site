---
book: repowiki
chapter: reader-and-i18n-pipeline
locale: zh
order: 4
title: "阅读器体系与多语言管线"
summary: "解析词条阅读器的 Markdown 渲染管线与安全白名单、关联跳转与引用解析、目录锚点与剧透展开交互，以及五语 locale 路由、繁简转换生成管线与主题动效无障碍规范。"
---

> 本章说明百科正文如何从 Markdown 源文本变成可阅读、可跳转、可切换语言的页面：渲染期由 unified/remark/rehype 插件链完成短代码解析、清洗与锚点加固，挂载后由浏览器端链接索引把实体引用改写为稳定站内地址，运行期由阅读器脚本挂载目录跳转、剧透遮罩与记录展开，语言层由 `[locale]` 路由与繁简转换管线把简体内容派生为台湾与香港繁体分支。

## 阅读层分层与主链路

阅读层不操作编辑器源文本，只在已渲染或已清洗的 DOM 上增强，四个阶段靠数据契约衔接（模块路径见文末对照表）：

| 阶段 | 输入 → 输出 |
|---|---|
| 渲染期 | Markdown 源文本 → 安全 HTML、`headings`、元数据 |
| 挂载后 | 正文 DOM 与 `article-links.json` → 稳定锚点、预览数据、缺失 ID |
| 运行期交互 | 已渲染 DOM → 复制按钮、滚动区、剧透状态、展开面板、目录高亮 |
| 语言层 | 简体内容与 locale → 五语页面与繁体产物 |

```text
Markdown 源文本 -> 渲染管线（短代码 / 清洗 / 锚点前缀 / 外链属性） -> 安全 HTML
实体注册表 -> article-links.json -> renderWikiLinks -> 带 data-wiki-id 的正文锚点
安全 HTML 与正文 DOM -> 阅读器增强与目录组件 -> 读者可见页面
```

管线只产出可读 HTML，脚本只在挂载后增强已发布 DOM，不侵入编辑态。

## Markdown 渲染管线

### 两条处理器与按需启用

`markdown.mjs` 导出 `siteMarkdownOptions`、`renderMarkdownDocument(markdown, options)` 与 `renderMarkdownFragment(markdown)`，按内容特征选择处理器：

| 维度 | 轻处理器 | 完整处理器 |
|---|---|---|
| 入口 | `renderMarkdownDocument` / `renderMarkdownFragment` | `siteMarkdownOptions`；同步路径为 `articleHTML(body, locale)` |
| Remark | 仅 `wikiRemarkPlugins` | `remarkMath` + `wikiRemarkPlugins`（Astro 处理器自带 GFM） |
| Rehype | `wikiRehypePlugins`、响应式图片、外链处理 | 再加 `rehype-katex` 与 Shiki（主题 `github-dark`） |
| 场景 | 纯 Wiki 元素、歌词控件、短片段 | 正文、实体页面、编辑器预览、测试断言 |

`needsFullMarkdownPipeline(source)` 仅在命中以下信号时启用重引擎：三反引号或波浪线围栏、行首四空格或制表符的缩进代码、双美元符号块级与单美元符号行内公式、LaTeX 环境起始标记，以及 code 元素上的 `math-inline`、`math-display`、`language-math` 类名。两套处理器各缓存一个 Promise。`renderMarkdownDocument` 先 `String(...).trim()`，空串返回空 HTML、空标题数组与空元数据，否则返回 `{ html, headings, metadata }`，`headings` 供目录组件消费。`articleHTML(body, locale)` 提供同步渲染，按区域码缓存处理器并本地化脚注：`zh` 映射「参考注释 / 返回正文」，`ja` 映射「脚注 / 本文に戻る」，非法 locale 落回 `zh`。

### 完整管线阶段

`wikiMarkdownPolicy.mjs` 是插件注册的唯一边界，导出 `wikiRemarkPlugins`、`wikiRehypePlugins`、`wikiExternalLinks`，两条路径共享同一策略。

| 阶段 | 插件或模块 | 输入 → 输出 | 关键行为 |
|---|---|---|---|
| 解析 | `remark-parse`、`remark-gfm`、`remark-math` | Markdown → mdast | 表格、删除线、任务列表、原始 HTML 与数学节点 |
| Wiki Remark | `remarkSpeech`、`remarkWikiShortcodes`、`remarkMediaEmbed`、`remarkImageCaptions` | mdast | 语音标注、短代码、媒体嵌入、图片说明 |
| 转换 | `remark-rehype`，允许危险 HTML | mdast → hast | 保留作者原始 HTML 供后续清洗 |
| 原始 HTML | `rehypeRawHtmlMarkdownLinks`、`rehype-raw` | hast | 恢复原始 HTML 内的 Markdown 链接，放行受控 HTML |
| 清洗 | `rehype-sanitize` + `wikiHtmlSchema` | hast | 移除未授权元素、事件属性、内联样式与危险协议 |
| 锚点与物化 | `rehypeDocumentAnchors`、`rehypeDetailsSummary`、`rehypeMaterializeMediaEmbeds`、`rehypeSpeech` | hast | 前缀化 `id`、`name` 与前端引用，规范折叠结构，按白名单生成 iframe，渲染发言节点 |
| 重引擎 | `responsiveMarkdownImages`、`rehype-katex`（`trust: false`、`throwOnError: false`）、Shiki | hast | 图片属性、受控 MathML 输出与高亮，仅完整处理器启用 |
| 收尾 | `wikiExternalLinks`、`rehype-stringify` | hast → 字符串 | 新窗口外链追加 `noopener`、`noreferrer` |

顺序即安全约定：**先清洗、后物化**，KaTeX 与媒体嵌入只能在 Sanitize 之后扩展。

### 安全策略与白名单

`htmlPolicy.mjs` 导出 `wikiHtmlSchema` 与 `clobberPrefix`（当前值 `wiki-content-`）。

| 项 | 取值或措施 |
|---|---|
| 白名单 schema | 决定可保留的元素、属性、类名与数据字段 |
| `clobberPrefix` | 给作者提供的 `id`、`name` 加前缀，防止 DOM Clobbering |
| 允许的扩展标签 | `abbr`、`button`、`cite`、`figcaption`、`figure`、`mark`、`small`、`time`、`u`、`wiki-speech`、`wiki-media-embed`、`wiki-media-switcher` |
| 移除项 | `style`、`iframe`、`object`、`embed`、`form` 与全部事件属性；iframe 仅由媒体物化阶段按白名单重建 |
| 链接与数学 | 拒绝 `javascript:`，新窗口外链加 `noopener`、`noreferrer`；Sanitize 优先于 KaTeX 且 `trust` 关闭 |

表格展示属性（`width`、`colspan`、`align`）属非可执行能力，予以保留。

### Wiki 短代码

短代码在 Markdown → AST 阶段展开，写法为双花括号包裹、名称与参数之间以及参数之间用双冒号分隔。块级由 `wikiShortcodes.mjs` 在 Remark 节点变换中处理（可嵌套折叠块、歌词控件、歌词时间戳），内联由 `wikiInlineShortcodes.mjs` 扫描文本子节点（注音、剧透、缩写、按键、时间、上下标、区域词形），参数统一交给 `shortcodeArguments.mjs`。

折叠块用段落文本提取函数匹配开标记与名称前加斜杠的闭标记，以 `depth` 计数支持嵌套；找不到闭合标记时整块原样保留，不产生半开标签；参数解析后递归处理子内容，包裹 `details` 与 `summary` 并转义标题。歌词控件按区域生成文案与按钮：`zh` 为「歌词显示」加翻译开关与罗马音、假名切换，`ja` 为「歌詞表示」且无翻译键，`en` 为「Lyric display」，三者均支持逐字歌词；正文存在 `[mm:ss.mmm]` 时间戳时追加播放、暂停与重置按钮，时间戳被替换为隐藏的 `lrc-tag`，`data-time` 为换算后的秒数，`hasLrcTimeline` 先排除代码节点。

| 名称 | 参数要求 | 输出语义 |
|---|---|---|
| `ruby` | 两个或三个非空值 | 注音元素，可选罗马音 |
| `spoiler` | 一个非空值 | 带 `tabindex` 的 `.wiki-spoiler` 元素 |
| `mark`、`kbd`、`small`、`sub`、`sup` | 一个非空值 | 对应语义标签 |
| `abbr` | 两个非空值 | 带 `title` 的缩写 |
| `time` | 两个非空值 | 带 `datetime` 的语义时间 |
| `ja` | 一个非空值 | `lang` 为 `ja` 的行内元素 |
| `zh-variant` | 三个非空值 | 按分支选取简体、台湾繁体或香港繁体词形 |

内联名称限定为小写字母与连字符；用户输入统一经 `escapeHtml`（覆盖 `&`、`<`、`>`、双引号与单引号）；未知名称或参数不足返回 `null`，原文保留，既不抛错也不静默吞掉作者写法；代码围栏与内联代码内的短代码不展开。`splitShortcodeArguments` 丢弃开头双冒号前缀，反斜杠转义，相邻两个冒号为分隔符，末尾残留反斜杠按原字符保留，每个参数最后 trim。

扩展顺序：内联优先，在 `renderInlineShortcode(name, args)` 增分支（判名称、判参数数量、转义、返回字符串或节点、保留 `null` 兜底）；需要跨段落或嵌套时再写块级变换（线性遍历 `node.children`、递归子树、与时间轴分支独立）；只注入类名或数据属性时优先写 Rehype 插件，产出必须落在 `wikiHtmlSchema` 允许范围内或排在 Sanitize 之前。

## 关联跳转与引用解析

### 数据流与解析器契约

`entityRegistry.mjs` 扫描 `src/content` 实体 Markdown、解析 frontmatter 并读取 `src/data/entity-redirects.json` 构建别名重定向表；`wikiLinks.mjs` 的 `renderWikiLinks(html, registry, locale)` 返回 `{ html, previews, missing }`，registry 契约为 `list(locale)`、`resolveEntity(id, locale)` 与旧链接场景的 `legacyRoutes`。解析分两阶段：先处理已有 a 标签，再扫描剩余纯文本中的实体引用；a、code、pre、script、style 区域用打开与关闭标签计数屏蔽。`previews[id]` 提供名称、标题、URL、类型、摘要与封面图，`missing` 收集未解析 ID；`wikiPreviews.ts` 依据 `data-wiki-id` 控制悬浮预览。

### 解析优先级与降级

作者书写的实体引用为双方括号包裹的 `kind:id`：先 `resolveEntity(id, locale)`，成功输出类名 `wiki-link` 且带 `data-wiki-id` 的锚点；失败记入 `missing` 并保留作者标签文本，标签缺失时退回 ID。已有的站内旧链接按区域、类型、可选子路径与查询串拆解，依次尝试 `legacyRoutes` 命中稳定 ID、`resolveEntity` 取最终 URL、以标签标题在 `referenceIndex` 做唯一性匹配；全部失败输出带 `title` 的 `wiki-unresolved-link` 行内元素。

| 引用类型 | 展示分类路径前缀 |
|---|---|
| 歌曲 / 专辑 | `music/songs` / `music/albums` |
| 艺人 | `artists` |
| 企划 | `projects` |
| 组织 | `studios` |
| 演出 | `lives` |

识别的实体类别包括曲目、唱片、人物、虚拟形象、组合、声库、企划、组织与演出，歌曲与专辑额外考虑表演者或主艺人。边界行为：旧站点域名前缀先剥离再按站内路径匹配；正式数据库路径与跨语言历史路径原样保留；远程或恶意地址改回原始路径；代码、注释、脚本、样式与已有锚点内部不替换。

### 页面挂载后与历史书签

`linkArticleBody(body, locale)` 只在 locale 变化时请求 `/{locale}/article-links.json`，用 `AbortSignal.timeout(15000)` 保护，失败时清空 pending 以便下次重试；随后用 Map 建立 ID 索引、构造轻量 registry，把正文 `innerHTML` 交给 `renderWikiLinks` 并写回。编辑器预览复用同一规则但叠加草稿覆盖层，使未保存引用也指向新名称；读者路径只用构建期注册表。

`savedEntryLink.mjs` 只做展示层升级：匹配 `/{locale}/artists/...`、`/{locale}/songs/...` 等历史路由，先查 `payload.redirects`，再试解码后的键，然后在 `entries` 与 `legacy` 中查找 URL；仅当目标以当前 locale 开头且不含反斜杠与空白时才替换，解码抛错、请求超时或索引异常时保留原始地址。`upgradeSavedEntryLink(anchor)` 按 locale 缓存索引并更新锚点 `href`，调用方为 `src/scripts/personalLibrary.js` 与 `src/scripts/accountPage.js`。排查顺序：索引请求是否成功、`missing` 内容、ID 拼写、别名是否登记在重定向表、标题匹配是否唯一、HTML 是否保留 `data-wiki-id`、草稿覆盖层与 source 是否同步。

## 目录跳转与标题锚点

### documentAnchors 的职责边界

`documentAnchors.mjs` 默认导出 `rehypeDocumentAnchors({ prefix })`，**不做 slug 推导**，只加固已存在的 `id`、以 `#` 开头的 `href` 与 ARIA 关联属性：未传 `prefix` 时原样返回；先收集所有字符串 `id`；对 `#` 片段尝试 `decodeURIComponent`，若「前缀 + 原值」已存在则优先沿用以保留人工引用，否则按前缀解析目标并用 `encodeURIComponent` 写回，解码失败保持不变；`ariaDescribedBy` 与 `ariaLabelledBy` 逐词替换。前缀契约来自 `htmlPolicy.mjs` 的 `clobberPrefix`，插件位于 Sanitize 之后、媒体与语音物化之前。

### headings 契约与目录组件

页面层从内容渲染结果取 `headings` 交给阅读器与 `TableOfContents.astro`，契约只有 `depth`（层级）、`slug`（稳定锚点名）、`text`（展示文字）三个字段。组件默认只渲染二级与三级标题，每项生成指向 `#slug` 的链接并带 `data-slug`，高亮时以「标题节点 id 等于链接 `data-slug`」配对，因此**标题 slug 必须与标题节点 id 完全一致**。当前实现没有去重计数器：同文本标题得到相同 slug，`getElementById` 只命中第一个，需要严格一一映射时应在上游渲染阶段去重。

### 滚动、偏移与高亮

点击目录链接的规则：非左键、带修饰键或目标不是 a 元素时跳过以保留系统原生行为；移动端先关闭详情面板；按 slug 查不到目标直接返回；用 `readingNavigation.mjs` 的 `getReadingAnchorOffset(target)` 计算偏移；先写入 URL hash 使刷新、后退与分享可复原；设置活动 slug 与 `aria-current`，给目标标题负值 `tabindex` 并聚焦；`prefers-reduced-motion: reduce` 生效时改用 `auto` 滚动。偏移量等于顶部固定栏（`.home-chrome` 或固定导航底部，默认 72 像素）加固定间距 20 像素、加 `[data-reader]` 的 `--reader-sticky-top`、加移动端目录 summary 高度，最后 `Math.ceil` 取整。

活动标题同步收集 `[h2[id], h3[id]]`、取可视范围内最靠顶的标题、更新同一 `[data-reader]` 作用域内所有目录的 `data-active` 与 `aria-current`、移动 `.toc-slider`（高度等于活动条目高度，位移等于 `offsetTop`）、贴近容器边缘时微调 `scrollTop`，并把滚动进度写入 `.wiki-toc-orb` 的 CSS 变量。监听集合包括 `scroll`、`resize`、`hashchange`、details 的 `toggle`、`ResizeObserver`、`wiki:toc-refresh` 与 `document.fonts.ready`，用 `ticking` 配合 `requestAnimationFrame` 节流，`__wikiTocCleanup` 集中回收。多语言下组件不改写 slug，只操作当前页面的 `pathname`、`search` 与 `hash`。

排查重点：slug 是否出现在标题节点 `id`、脚本是否等到页面加载事件、是否被修饰键保护拦截；锚点插件是否收到 `prefix`、百分号编码是否正确重编码、是否依赖已被移除的 `style` 定位；顶部导航类名与 `--reader-sticky-top` 是否正确；是否存在 `.toc-slider` 与多个 `[data-reader]` 作用域。

## 剧透遮罩与记录展开

### 剧透遮罩

遮罩容器使用 `.wiki-spoiler` 类名，渲染层把 `tabindex` 设为 `0`，安全策略放行该类名。`spoilerInteraction.mjs` 的 `handleSpoilerActivation(event)` 由 `readerInteractions.mjs` 的 `initializeReaderInteractions(root)` 在捕获阶段统一委托，决策顺序：非回车或空格的按键跳过；目标处于可编辑上下文直接返回，避免吞掉编辑器输入；向上查找最近的 `.wiki-spoiler`，找不到交由下游；已揭示且内部含有效超链接时放行默认跳转；否则同时阻止默认动作与事件冒泡；切换 `is-revealed` 并同步 `aria-expanded`，重复按键不重复切换。核心约定是「悬停只是预览，首次激活不是同意跳转」；样式层提供 `is-revealed`、`:focus-within`、`:hover` 与 `focus-visible` 分支，并在减少动态效果偏好下关闭过渡。

### 记录展开

| 标记 | 语义 |
|---|---|
| `[data-artist-collapsible]` | 面板根节点 |
| `.artist-collapsible__inner` | 行容器，用于测量高度 |
| `data-total`、`data-pageSize`、`data-shown` | 总数、每批行数、已展示上限 |
| 溢出区 `template` | 尚未投入布局的后备行 |
| `.artist-expand-btn`、`[data-artist-collapse]` | 「更多」与「收起」按钮 |

`recordExpansion.mjs` 导出 `setExpandablePanel(collapsible, button, expanded, updateLabel = true)` 与 `expandRecordBatch(collapsible, button)`：启动时读 `data-expanded`，为真值才自动展开；用 `ResizeObserver` 跟踪 inner 高度，实例以 `WeakMap` 跟踪避免重复安装，浏览器缺少该 API 时跳过副作用；高度经 CSS 变量 `--artist-collapsible-height` 传递；每次只从后备模板取出 `pageSize` 行，其余保持惰性；关闭时先锁定高度、约 600 毫秒后再隐藏行，重新打开前必须清除 `_collapseTimer`；同步维护 `inert`、`aria-hidden`、`aria-expanded`、按钮文案与计数，展开后经两次 `requestAnimationFrame` 再追加揭示标记；收起时焦点回到「更多」按钮。`src/scripts/readerRecordFilters.js` 按搜索词与年份过滤，自行维护局部已展示数量并在每次查询后重置到单页大小，同时保持外层 `data-expanded` 与 `aria-hidden` 一致，搜索组合期间用输入法事件保护避免多余重排。

## 多语言路由与 locale 回退

| code | languageTag | sourceLocale | OpenCC 目标 |
|---|---|---|---|
| `zh` | `zh-Hans-CN` | 无（默认源语言） | 归一化为简体 |
| `zh-tw` | `zh-Hant-TW` | `zh` | `twp` |
| `zh-hk` | `zh-Hant-HK` | `zh` | `hkp` |
| `ja` | `ja-JP` | 无 | 不参与简繁 |
| `en` | `en` | 无 | 不参与简繁 |

`i18n.mjs` 的 `localeProfiles` 冻结声明上述条目（含 `label`、`shortLabel`、`navShortLabel`、`dropdownLabel`），并导出 `supportedLocales`、`defaultLocale`（`zh`）、`localizedSiteNames`、`getLocaleProfile`、`getLanguageTag`、`getLocaleSource`、`getEditableLocale`、`resolveLocaleCopy`、`buildLocaleLinks`。路由为 `[locale]/*` 动态段，`buildLocaleLinks(_siteContent, currentLocale, currentPath)` 为每个语言返回「语言码 + 当前路径」形式的站内链接，全站统一为 `/zh/...`、`/zh-tw/...`、`/ja/...`、`/en/...`；`src/pages/[locale]/404.astro` 也参与语言分支，边缘函数侧语言不在允许列表时返回 404。

`resolveLocaleCopy(copyByLocale, locale, fallbackLocale = 'en')` 回退链为当前 locale → `sourceLocale`（两个繁体分支指向 `zh`）→ `fallbackLocale`；中文分支拿到文案后再交 `convertChineseValue(..., { ui: true })` 做 UI 级繁体适配，因此只提供简体文案也能得到繁体结果。`getEditableLocale` 对繁体分支回退到 `zh`，即繁体页面的可编辑源语言是简中；归属判断用 `isChineseContentLocale` 与 `isTraditionalChineseLocale`，不要手写字符串。

`CompactLanguageSwitcher.astro` 接收 `localeLinks`，把三个中文分支归入下拉组，`ja` 与 `en` 作平铺按钮，标注含 `role="group"`、`aria-haspopup="menu"`、`aria-expanded`、`aria-current="page"`、`lang` 与 `hreflang`，交互由 `src/scripts/languageSwitcher.js` 承担。语言偏好与主题偏好独立：建议对本地存储读写包裹异常处理，无设置时回退浏览器语言再回退 `zh`。

## 繁简转换管线

### 转换引擎与保护机制

`traditionalChinese.mjs` 基于 `opencc-js`，把简体、台湾与香港繁体以及日文纳入同一流程。

```text
文本与目标 locale -> NFC 归一化 -> 保护日文片段 -> 保护专有词 -> 归一化为简体 -> OpenCC 转为台湾或香港字形 -> 应用 UI 覆盖 -> 还原占位符 -> 写入缓存并返回
```

对外导出语言域与繁体分支判定（`isChineseContentLocale`、`isTraditionalChineseLocale`）、文本级主入口 `convertChineseText(text, locale, options)` 及其繁体包装 `convertTraditionalChinese`、递归转换对象与数组的 `convertChineseValue` 与 `convertTraditionalValue`、跳过标识键并重写链接前缀的 `convertChineseContentValue(value, locale, key, options)`、行级转换 `convertChineseMarkdown` 与 `convertTraditionalMarkdown`，以及返回词汇表副本的 `getTraditionalChineseDefinition`。

机制要点：转换器按 locale 懒初始化并用 Map 缓存；专有词按源词长度降序匹配，避免短词吞长词；日文假名范围与日文专用字形集合受保护，不会被当作简体字；受保护片段用统一格式的临时占位符遮蔽，转换后还原，残留占位符则抛异常以保证词典一致性；UI 覆盖表可对特定 UI 字符串做精确替换；文本缓存键为「locale + UI 标志 + 原文」，上限 50000 条，超限整表清空。

### Markdown 与结构化内容转换

`convertChineseMarkdown` 逐行处理并维持围栏、块级数学与日文 HTML 块三种状态：跳过围栏与反引号代码块、块级数学区间和日文 HTML 块内部；按 locale 选取区域词形短代码分支，并原样保留日文与含假名的注音短代码；改写 HTML 标签内与 Markdown 链接目标中的 `/zh` 前缀；原样保留 HTTP、HTTPS 与 mailto 绝对 URL；其余文本交给文本级转换，歌词控件短代码的区域参数同样替换为当前 locale。

`convertChineseContentValue` 对结构化内容更严格：翻译键、代码、slug 与各类 ID 原样返回；罗马化标题、日期与色彩字段原样返回；`href`、`image`、`sourceUrl` 等链接键把开头的 `/zh` 改写为当前 locale 前缀；普通字符串交给文本级转换；数组与对象逐项或按子 key 递归。非简体中文 locale 不进入该流程。

### 繁体分支生成与 generated 标记

`scripts/generate-traditional-chinese.mjs` 在构建期派生：定位 `src/content/site` 与 `docs/manuals`，目标语言固定为 `zh-tw` 与 `zh-hk`；遍历找到简体源文件并解析 YAML frontmatter，缺少 frontmatter 时报错；读取同名日文文件中可能存在的日文作品标题供还原；计算来源摘要，按 `serializeGeneratedMarkdown` 输出目标文件，frontmatter 追加 `locale`、`generated: true`、`generatedFrom: 'zh'` 与来源哈希；目标文件已存在且未带 `generated` 标记时视为人工维护文件，警告并跳过；最后删除不再被引用且仍带 `generated` 标记的残留文件。由此得到三条约束：正常繁体页面只能由生成管线产生；人工维护页面必须显式去掉 `generated` 标记，生成器不会静默覆盖；只有来源哈希变化才重新生成。

`src/i18n/traditional-data.generated.mjs` 导出两个不可手改对象：`traditionalDefinition`（版本为 1，词条含 `source`、可选 `preserve`、可选台湾与香港目标写法及 `category`）与 `uiOverrides`（以语言为键的简体到台繁、港繁精确替换表），由 `scripts/sync-traditional-definition.mjs` 从 `public/TraditionalChineseConvert.json` 同步，导入时冻结。排查时确认：词条是否需要 `preserve`、台繁与港繁写法是否分别填写、日文片段是否被保护集合覆盖、日志是否出现占位符残留异常、源文件是否缺少 frontmatter、繁体缺失是否因目标文件被当作人工文件跳过。

## 主题、动效与无障碍

`appearance.mjs` 是无副作用纯函数模块，定义 `themeStorageKey`、`accentStorageKey`、`occasionStorageKey` 三个存储键，`themeValues`（`light`、`dark`、`system`）、`accentValues`（`mono`、`blue`、`violet`、`amber`）、`occasionValues`（`on`、`off`）三组取值，`normalizeTheme`、`normalizeAccent`、`normalizeOccasion` 把非法值回退为默认值，`resolveTheme(preference, dark)` 在 `system` 模式下按媒体查询结果决定实际主题。`src/scripts/themeToggle.js` 负责数据属性与本地存储双向同步：点击主题、强调色与节庆按钮后应用并持久化，响应 `storage` 事件跨标签页同步，监听深色媒体查询变化重算主题，并对同一 `role="radiogroup"` 内的单选按钮提供箭头键与 Home / End 导航。UI Tokens 版本由 `uiTokensVersion.mjs` 在构建期读取 `public/ui-tokens.css` 并取 SHA-256 前 12 位十六进制；`scripts/sync-ui-tokens.mjs` 把样式序列化为后端模块、更新游戏页面样式引用并附加版本参数、导出折叠动效实现供边缘侧复用、复制终端字体与许可证，支持 `--check` 只校验并以非零码退出。

| 动效模块 | 职责 |
|---|---|
| `detailsMotion.mjs` | 折叠元素高度过渡，自动测量展开与收起高度，维护 `wiki:details-state` 事件 |
| `disclosureMotion.mjs` | 任意容器的高度与透明度过渡，返回 `{ setOpen, dispose }` |
| `navigationMotion.mjs` | 依据 History API 条目索引推导跳转方向（后退或前进） |
| `uiMotion.mjs` | 面板渐显位移与标签轨道滑块 |

四个模块都在进入动画前检测 `prefers-reduced-motion: reduce`，命中即跳过；动画实例以元素为键用 `WeakMap` 持有，元素回收后自动清理。

无障碍要点：剧透单元可聚焦且 `aria-expanded` 随揭示状态切换，确认键可在不触发跳转的前提下解锁内容；折叠面板收起时不可聚焦、隐藏区域不进入无障碍树；目录链接写入 `aria-current`，目标标题设置负值 `tabindex` 并聚焦；表格包装为可横向滚动区域并提供朗读标签，代码块提供复制按钮且失败时自动选中文本；减少动态效果偏好生效时滚动与过渡退化为无动画状态，这是符合规范的行为而非缺陷；语言切换链接保留 `lang` 与 `hreflang`。

## 模块职责对照表

| 模块或路径 | 核心职责 | 关键输入输出或依赖 |
|---|---|---|
| `src/lib/markdown.mjs`、`src/lib/articleMarkdownRenderer.mjs` | 站点级 Markdown 选项与同步文章渲染 | `siteMarkdownOptions`、`renderMarkdownDocument` → `{ html, headings, metadata }`；`articleHTML(body, locale)` |
| `src/lib/wikiMarkdownPolicy.mjs`、`src/lib/htmlPolicy.mjs` | 插件注册边界与白名单 | `wikiRemarkPlugins`、`wikiRehypePlugins`、`wikiExternalLinks`；`wikiHtmlSchema`、`clobberPrefix` |
| `src/lib/wikiShortcodes.mjs`、`src/lib/wikiInlineShortcodes.mjs`、`src/lib/shortcodeArguments.mjs` | 短代码与参数解析 | `renderInlineShortcode(name, args)` 未知返回 `null`；`splitShortcodeArguments` |
| `src/lib/documentAnchors.mjs` | 锚点安全加固 | `rehypeDocumentAnchors({ prefix })` |
| `src/lib/entityRegistry.mjs`、`src/lib/wikiLinks.mjs`、`src/lib/articleWikiLinks.ts`、`src/lib/savedEntryLink.mjs` | 注册表、引用解析、正文改写与书签升级 | `renderWikiLinks` → `{ html, previews, missing }`；`linkArticleBody`；`resolveSavedEntryPath`；`src/data/entity-redirects.json` |
| `src/lib/readerEnhancements.mjs`、`src/lib/readerInteractions.mjs`、`src/lib/spoilerInteraction.mjs`、`src/lib/recordExpansion.mjs` | 阅读器增强、事件委托、剧透与批量展开 | `enhanceReader(root, locale)`、`initializeReaderInteractions(root)`、`handleSpoilerActivation(event)`、`expandRecordBatch` |
| `src/lib/readingNavigation.mjs`、`src/components/TableOfContents.astro` | 滚动偏移与目录交互 | `getReadingAnchorOffset(target)`；消费 `{ depth, slug, text }`，监听 `wiki:toc-refresh` |
| `src/lib/i18n.mjs`、`src/lib/traditionalChinese.mjs`、`src/i18n/traditional-data.generated.mjs` | 语言元数据、文案回退与繁简转换 | `localeProfiles`、`resolveLocaleCopy`、`buildLocaleLinks`；`convertChineseText`、`convertChineseMarkdown`；`traditionalDefinition`、`uiOverrides` |
| `scripts/generate-traditional-chinese.mjs` | 繁体分支生成 | 输出带 `generated` 标记的繁体文件 |
| `src/lib/appearance.mjs`、`src/lib/uiTokensVersion.mjs` | 主题归一化与 Tokens 版本号 | 存储键与取值集合、`resolveTheme`；样式 SHA-256 前 12 位 |

## 延伸阅读

- 站点整体装配与内容契约见 [/zh/docs/repowiki/architecture-overview/](/zh/docs/repowiki/architecture-overview/)。
- 渲染与转换相关的构建脚本与校验见 [/zh/docs/repowiki/build-and-quality-toolchain/](/zh/docs/repowiki/build-and-quality-toolchain/)。
