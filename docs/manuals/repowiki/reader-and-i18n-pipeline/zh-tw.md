---
book: "repowiki"
chapter: "reader-and-i18n-pipeline"
locale: "zh-tw"
order: 4
title: "閱讀器體系與多語言管線"
summary: "解析詞條閱讀器的 Markdown 渲染管線與安全白名單、關聯跳轉與引用解析、目錄錨點與劇透展開互動，以及五語 locale 路由、繁簡轉換生成管線與主題動效無障礙規範。"
generatedFromHash: "625a952e145a316890f9"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 本章說明百科正文如何從 Markdown 源文本變成可閱讀、可跳轉、可切換語言的頁面：渲染期由 unified/remark/rehype 外掛鏈完成短程式碼解析、清洗與錨點加固，掛載後由瀏覽器端連結索引把實體引用改寫為穩定站內地址，執行期由閱讀器指令碼掛載目錄跳轉、劇透遮罩與記錄展開，語言層由 `[locale]` 路由與繁簡轉換管線把簡體內容派生為臺灣與香港繁體分支。

## 閱讀層分層與主鏈路

閱讀層不操作編輯器源文本，只在已渲染或已清洗的 DOM 上增強，四個階段靠資料契約銜接（模組路徑見文末對照表）：

| 階段 | 輸入 → 輸出 |
|---|---|
| 渲染期 | Markdown 源文本 → 安全 HTML、`headings`、後設資料 |
| 掛載後 | 正文 DOM 與 `article-links.json` → 穩定錨點、預覽資料、缺失 ID |
| 執行期互動 | 已渲染 DOM → 複製按鈕、滾動區、劇透狀態、展開面板、目錄高亮 |
| 語言層 | 簡體內容與 locale → 五語頁面與繁體產物 |

```text
Markdown 源文本 -> 渲染管线（短代码 / 清洗 / 锚点前缀 / 外链属性） -> 安全 HTML
实体注册表 -> article-links.json -> renderWikiLinks -> 带 data-wiki-id 的正文锚点
安全 HTML 与正文 DOM -> 阅读器增强与目录组件 -> 读者可见页面
```

管線只產出可讀 HTML，指令碼只在掛載後增強已釋出 DOM，不侵入編輯態。

## Markdown 渲染管線

### 兩條處理器與按需啟用

`markdown.mjs` 匯出 `siteMarkdownOptions`、`renderMarkdownDocument(markdown, options)` 與 `renderMarkdownFragment(markdown)`，按內容特徵選擇處理器：

| 維度 | 輕處理器 | 完整處理器 |
|---|---|---|
| 入口 | `renderMarkdownDocument` / `renderMarkdownFragment` | `siteMarkdownOptions`；同步路徑為 `articleHTML(body, locale)` |
| Remark | 僅 `wikiRemarkPlugins` | `remarkMath` + `wikiRemarkPlugins`（Astro 處理器自帶 GFM） |
| Rehype | `wikiRehypePlugins`、響應式圖片、外鏈處理 | 再加 `rehype-katex` 與 Shiki（主題 `github-dark`） |
| 場景 | 純 Wiki 元素、歌詞控制元件、短片段 | 正文、實體頁面、編輯器預覽、測試斷言 |

`needsFullMarkdownPipeline(source)` 僅在命中以下訊號時啟用重引擎：三反引號或波浪線圍欄、行首四空格或製表符的縮排程式碼、雙美元符號塊級與單美元符號行內公式、LaTeX 環境起始標記，以及 code 元素上的 `math-inline`、`math-display`、`language-math` 類名。兩套處理器各快取一個 Promise。`renderMarkdownDocument` 先 `String(...).trim()`，空串返回空 HTML、空標題陣列與空後設資料，否則返回 `{ html, headings, metadata }`，`headings` 供目錄元件消費。`articleHTML(body, locale)` 提供同步渲染，按區域碼快取處理器並本地化腳註：`zh` 對映「參考註釋 / 返回正文」，`ja` 對映「腳註 / 本文に戻る」，非法 locale 落回 `zh`。

### 完整管線階段

`wikiMarkdownPolicy.mjs` 是外掛註冊的唯一邊界，匯出 `wikiRemarkPlugins`、`wikiRehypePlugins`、`wikiExternalLinks`，兩條路徑共享同一策略。

| 階段 | 外掛或模組 | 輸入 → 輸出 | 關鍵行為 |
|---|---|---|---|
| 解析 | `remark-parse`、`remark-gfm`、`remark-math` | Markdown → mdast | 表格、刪除線、任務列表、原始 HTML 與數學節點 |
| Wiki Remark | `remarkSpeech`、`remarkWikiShortcodes`、`remarkMediaEmbed`、`remarkImageCaptions` | mdast | 語音標註、短程式碼、媒體嵌入、圖片說明 |
| 轉換 | `remark-rehype`，允許危險 HTML | mdast → hast | 保留作者原始 HTML 供後續清洗 |
| 原始 HTML | `rehypeRawHtmlMarkdownLinks`、`rehype-raw` | hast | 恢復原始 HTML 內的 Markdown 連結，放行受控 HTML |
| 清洗 | `rehype-sanitize` + `wikiHtmlSchema` | hast | 移除未授權元素、事件屬性、內聯樣式與危險協議 |
| 錨點與物化 | `rehypeDocumentAnchors`、`rehypeDetailsSummary`、`rehypeMaterializeMediaEmbeds`、`rehypeSpeech` | hast | 字首化 `id`、`name` 與前端引用，規範摺疊結構，按白名單生成 iframe，渲染髮言節點 |
| 重引擎 | `responsiveMarkdownImages`、`rehype-katex`（`trust: false`、`throwOnError: false`）、Shiki | hast | 圖片屬性、受控 MathML 輸出與高亮，僅完整處理器啟用 |
| 收尾 | `wikiExternalLinks`、`rehype-stringify` | hast → 字串 | 新視窗外鏈追加 `noopener`、`noreferrer` |

順序即安全約定：**先清洗、後物化**，KaTeX 與媒體嵌入只能在 Sanitize 之後擴充套件。

### 安全策略與白名單

`htmlPolicy.mjs` 匯出 `wikiHtmlSchema` 與 `clobberPrefix`（當前值 `wiki-content-`）。

| 項 | 取值或措施 |
|---|---|
| 白名單 schema | 決定可保留的元素、屬性、類名與資料欄位 |
| `clobberPrefix` | 給作者提供的 `id`、`name` 加字首，防止 DOM Clobbering |
| 允許的擴充套件標籤 | `abbr`、`button`、`cite`、`figcaption`、`figure`、`mark`、`small`、`time`、`u`、`wiki-speech`、`wiki-media-embed`、`wiki-media-switcher` |
| 移除項 | `style`、`iframe`、`object`、`embed`、`form` 與全部事件屬性；iframe 僅由媒體物化階段按白名單重建 |
| 連結與數學 | 拒絕 `javascript:`，新視窗外鏈加 `noopener`、`noreferrer`；Sanitize 優先於 KaTeX 且 `trust` 關閉 |

表格展示屬性（`width`、`colspan`、`align`）屬非可執行能力，予以保留。

### Wiki 短程式碼

短程式碼在 Markdown → AST 階段展開，寫法為雙花括號包裹、名稱與引數之間以及引數之間用雙冒號分隔。塊級由 `wikiShortcodes.mjs` 在 Remark 節點變換中處理（可巢狀摺疊塊、歌詞控制元件、歌詞時間戳），內聯由 `wikiInlineShortcodes.mjs` 掃描文本子節點（注音、劇透、縮寫、按鍵、時間、上下標、區域詞形），引數統一交給 `shortcodeArguments.mjs`。

摺疊塊用段落文本提取函式匹配開標記與名稱前加斜槓的閉標記，以 `depth` 計數支援巢狀；找不到閉合標記時整塊原樣保留，不產生半開標籤；引數解析後遞迴處理子內容，包裹 `details` 與 `summary` 並轉義標題。歌詞控制元件按區域生成文案與按鈕：`zh` 為「歌詞顯示」加翻譯開關與羅馬音、假名切換，`ja` 為「歌詞表示」且無翻譯鍵，`en` 為「Lyric display」，三者均支援逐字歌詞；正文存在 `[mm:ss.mmm]` 時間戳時追加播放、暫停與重置按鈕，時間戳被替換為隱藏的 `lrc-tag`，`data-time` 為換算後的秒數，`hasLrcTimeline` 先排除程式碼節點。

| 名稱 | 引數要求 | 輸出語義 |
|---|---|---|
| `ruby` | 兩個或三個非空值 | 注音元素，可選羅馬音 |
| `spoiler` | 一個非空值 | 帶 `tabindex` 的 `.wiki-spoiler` 元素 |
| `mark`、`kbd`、`small`、`sub`、`sup` | 一個非空值 | 對應語義標籤 |
| `abbr` | 兩個非空值 | 帶 `title` 的縮寫 |
| `time` | 兩個非空值 | 帶 `datetime` 的語義時間 |
| `ja` | 一個非空值 | `lang` 為 `ja` 的行內元素 |
| `zh-variant` | 三個非空值 | 按分支選取簡體、臺灣繁體或香港繁體詞形 |

內聯名稱限定為小寫字母與連字元；使用者輸入統一經 `escapeHtml`（覆蓋 `&`、`<`、`>`、雙引號與單引號）；未知名稱或引數不足返回 `null`，原文保留，既不拋錯也不靜默吞掉作者寫法；程式碼圍欄與內聯程式碼內的短程式碼不展開。`splitShortcodeArguments` 丟棄開頭雙冒號字首，反斜槓轉義，相鄰兩個冒號為分隔符，末尾殘留反斜槓按原字元保留，每個引數最後 trim。

擴充套件順序：內聯優先，在 `renderInlineShortcode(name, args)` 增分支（判名稱、判引數數量、轉義、返回字串或節點、保留 `null` 兜底）；需要跨段落或巢狀時再寫塊級變換（線性遍歷 `node.children`、遞迴子樹、與時間軸分支獨立）；只注入類名或資料屬性時優先寫 Rehype 外掛，產出必須落在 `wikiHtmlSchema` 允許範圍內或排在 Sanitize 之前。

## 關聯跳轉與引用解析

### 資料流與解析器契約

`entityRegistry.mjs` 掃描 `src/content` 實體 Markdown、解析 frontmatter 並讀取 `src/data/entity-redirects.json` 構建別名重定向表；`wikiLinks.mjs` 的 `renderWikiLinks(html, registry, locale)` 返回 `{ html, previews, missing }`，registry 契約為 `list(locale)`、`resolveEntity(id, locale)` 與舊連結場景的 `legacyRoutes`。解析分兩階段：先處理已有 a 標籤，再掃描剩餘純文本中的實體引用；a、code、pre、script、style 區域用開啟與關閉標籤計數遮蔽。`previews[id]` 提供名稱、標題、URL、型別、摘要與封面圖，`missing` 收集未解析 ID；`wikiPreviews.ts` 依據 `data-wiki-id` 控制懸浮預覽。

### 解析優先順序與降級

作者書寫的實體引用為雙方括號包裹的 `kind:id`：先 `resolveEntity(id, locale)`，成功輸出類名 `wiki-link` 且帶 `data-wiki-id` 的錨點；失敗記入 `missing` 並保留作者標籤文本，標籤缺失時退回 ID。已有的站內舊連結按區域、型別、可選子路徑與查詢串拆解，依次嘗試 `legacyRoutes` 命中穩定 ID、`resolveEntity` 取最終 URL、以標籤標題在 `referenceIndex` 做唯一性匹配；全部失敗輸出帶 `title` 的 `wiki-unresolved-link` 行內元素。

| 引用型別 | 展示分類路徑字首 |
|---|---|
| 歌曲 / 專輯 | `music/songs` / `music/albums` |
| 藝人 | `artists` |
| 企劃 | `projects` |
| 組織 | `studios` |
| 演出 | `lives` |

識別的實體類別包括曲目、唱片、人物、虛擬形象、組合、聲庫、企劃、組織與演出，歌曲與專輯額外考慮表演者或主藝人。邊界行為：舊站點域名字首先剝離再按站內路徑匹配；正式資料庫路徑與跨語言歷史路徑原樣保留；遠端或惡意地址改回原始路徑；程式碼、註釋、指令碼、樣式與已有錨點內部不替換。

### 頁面掛載後與歷史書籤

`linkArticleBody(body, locale)` 只在 locale 變化時請求 `/{locale}/article-links.json`，用 `AbortSignal.timeout(15000)` 保護，失敗時清空 pending 以便下次重試；隨後用 Map 建立 ID 索引、構造輕量 registry，把正文 `innerHTML` 交給 `renderWikiLinks` 並寫回。編輯器預覽複用同一規則但疊加草稿覆蓋層，使未儲存引用也指向新名稱；讀者路徑只用構建期登錄檔。

`savedEntryLink.mjs` 只做展示層升級：匹配 `/{locale}/artists/...`、`/{locale}/songs/...` 等歷史路由，先查 `payload.redirects`，再試解碼後的鍵，然後在 `entries` 與 `legacy` 中查詢 URL；僅當目標以當前 locale 開頭且不含反斜槓與空白時才替換，解碼拋錯、請求超時或索引異常時保留原始地址。`upgradeSavedEntryLink(anchor)` 按 locale 快取索引並更新錨點 `href`，呼叫方為 `src/scripts/personalLibrary.js` 與 `src/scripts/accountPage.js`。排查順序：索引請求是否成功、`missing` 內容、ID 拼寫、別名是否登記在重定向表、標題匹配是否唯一、HTML 是否保留 `data-wiki-id`、草稿覆蓋層與 source 是否同步。

## 目錄跳轉與標題錨點

### documentAnchors 的職責邊界

`documentAnchors.mjs` 預設匯出 `rehypeDocumentAnchors({ prefix })`，**不做 slug 推導**，只加固已存在的 `id`、以 `#` 開頭的 `href` 與 ARIA 關聯屬性：未傳 `prefix` 時原樣返回；先收集所有字串 `id`；對 `#` 片段嘗試 `decodeURIComponent`，若「字首 + 原值」已存在則優先沿用以保留人工引用，否則按字首解析目標並用 `encodeURIComponent` 寫回，解碼失敗保持不變；`ariaDescribedBy` 與 `ariaLabelledBy` 逐詞替換。字首契約來自 `htmlPolicy.mjs` 的 `clobberPrefix`，外掛位於 Sanitize 之後、媒體與語音物化之前。

### headings 契約與目錄元件

頁面層從內容渲染結果取 `headings` 交給閱讀器與 `TableOfContents.astro`，契約只有 `depth`（層級）、`slug`（穩定錨點名）、`text`（展示文字）三個欄位。元件預設只渲染二級與三級標題，每項生成指向 `#slug` 的連結並帶 `data-slug`，高亮時以「標題節點 id 等於連結 `data-slug`」配對，因此**標題 slug 必須與標題節點 id 完全一致**。當前實現沒有去重計數器：同文本標題得到相同 slug，`getElementById` 只命中第一個，需要嚴格一一對映時應在上游渲染階段去重。

### 滾動、偏移與高亮

點選目錄連結的規則：非左鍵、帶修飾鍵或目標不是 a 元素時跳過以保留系統原生行為；移動端先關閉詳情面板；按 slug 查不到目標直接返回；用 `readingNavigation.mjs` 的 `getReadingAnchorOffset(target)` 計算偏移；先寫入 URL hash 使重新整理、後退與分享可復原；設定活動 slug 與 `aria-current`，給目標標題負值 `tabindex` 並聚焦；`prefers-reduced-motion: reduce` 生效時改用 `auto` 滾動。偏移量等於頂部固定欄（`.home-chrome` 或固定導航底部，預設 72 畫素）加固定間距 20 畫素、加 `[data-reader]` 的 `--reader-sticky-top`、加移動端目錄 summary 高度，最後 `Math.ceil` 取整。

活動標題同步收集 `[h2[id], h3[id]]`、取可視範圍內最靠頂的標題、更新同一 `[data-reader]` 作用域內所有目錄的 `data-active` 與 `aria-current`、移動 `.toc-slider`（高度等於活動條目高度，位移等於 `offsetTop`）、貼近容器邊緣時微調 `scrollTop`，並把滾動進度寫入 `.wiki-toc-orb` 的 CSS 變數。監聽集合包括 `scroll`、`resize`、`hashchange`、details 的 `toggle`、`ResizeObserver`、`wiki:toc-refresh` 與 `document.fonts.ready`，用 `ticking` 配合 `requestAnimationFrame` 節流，`__wikiTocCleanup` 集中回收。多語言下元件不改寫 slug，只操作當前頁面的 `pathname`、`search` 與 `hash`。

排查重點：slug 是否出現在標題節點 `id`、指令碼是否等到頁面載入事件、是否被修飾鍵保護攔截；錨點外掛是否收到 `prefix`、百分號編碼是否正確重編碼、是否依賴已被移除的 `style` 定位；頂部導航類名與 `--reader-sticky-top` 是否正確；是否存在 `.toc-slider` 與多個 `[data-reader]` 作用域。

## 劇透遮罩與記錄展開

### 劇透遮罩

遮罩容器使用 `.wiki-spoiler` 類名，渲染層把 `tabindex` 設為 `0`，安全策略放行該類名。`spoilerInteraction.mjs` 的 `handleSpoilerActivation(event)` 由 `readerInteractions.mjs` 的 `initializeReaderInteractions(root)` 在捕獲階段統一委託，決策順序：非回車或空格的按鍵跳過；目標處於可編輯上下文直接返回，避免吞掉編輯器輸入；向上查詢最近的 `.wiki-spoiler`，找不到交由下游；已揭示且內部含有效超連結時放行預設跳轉；否則同時阻止預設動作與事件冒泡；切換 `is-revealed` 並同步 `aria-expanded`，重複按鍵不重複切換。核心約定是「懸停只是預覽，首次啟用不是同意跳轉」；樣式層提供 `is-revealed`、`:focus-within`、`:hover` 與 `focus-visible` 分支，並在減少動態效果偏好下關閉過渡。

### 記錄展開

| 標記 | 語義 |
|---|---|
| `[data-artist-collapsible]` | 面板根節點 |
| `.artist-collapsible__inner` | 行容器，用於測量高度 |
| `data-total`、`data-pageSize`、`data-shown` | 總數、每批行數、已展示上限 |
| 溢位區 `template` | 尚未投入佈局的後備行 |
| `.artist-expand-btn`、`[data-artist-collapse]` | 「更多」與「收起」按鈕 |

`recordExpansion.mjs` 匯出 `setExpandablePanel(collapsible, button, expanded, updateLabel = true)` 與 `expandRecordBatch(collapsible, button)`：啟動時讀 `data-expanded`，為真值才自動展開；用 `ResizeObserver` 跟蹤 inner 高度，例項以 `WeakMap` 跟蹤避免重複安裝，瀏覽器缺少該 API 時跳過副作用；高度經 CSS 變數 `--artist-collapsible-height` 傳遞；每次只從後備模板取出 `pageSize` 行，其餘保持惰性；關閉時先鎖定高度、約 600 毫秒後再隱藏行，重新開啟前必須清除 `_collapseTimer`；同步維護 `inert`、`aria-hidden`、`aria-expanded`、按鈕文案與計數，展開後經兩次 `requestAnimationFrame` 再追加揭示標記；收起時焦點回到「更多」按鈕。`src/scripts/readerRecordFilters.js` 按搜尋詞與年份過濾，自行維護區域性已展示數量並在每次查詢後重置到單頁大小，同時保持外層 `data-expanded` 與 `aria-hidden` 一致，搜尋組合期間用輸入法事件保護避免多餘重排。

## 多語言路由與 locale 回退

| code | languageTag | sourceLocale | OpenCC 目標 |
|---|---|---|---|
| `zh` | `zh-Hans-CN` | 無（預設源語言） | 歸一化為簡體 |
| `zh-tw` | `zh-Hant-TW` | `zh` | `twp` |
| `zh-hk` | `zh-Hant-HK` | `zh` | `hkp` |
| `ja` | `ja-JP` | 無 | 不參與簡繁 |
| `en` | `en` | 無 | 不參與簡繁 |

`i18n.mjs` 的 `localeProfiles` 凍結宣告上述條目（含 `label`、`shortLabel`、`navShortLabel`、`dropdownLabel`），並匯出 `supportedLocales`、`defaultLocale`（`zh`）、`localizedSiteNames`、`getLocaleProfile`、`getLanguageTag`、`getLocaleSource`、`getEditableLocale`、`resolveLocaleCopy`、`buildLocaleLinks`。路由為 `[locale]/*` 動態段，`buildLocaleLinks(_siteContent, currentLocale, currentPath)` 為每個語言返回「語言碼 + 當前路徑」形式的站內連結，全站統一為 `/zh/...`、`/zh-tw/...`、`/ja/...`、`/en/...`；`src/pages/[locale]/404.astro` 也參與語言分支，邊緣函式側語言不在允許列表時返回 404。

`resolveLocaleCopy(copyByLocale, locale, fallbackLocale = 'en')` 回退鏈為當前 locale → `sourceLocale`（兩個繁體分支指向 `zh`）→ `fallbackLocale`；中文分支拿到文案後再交 `convertChineseValue(..., { ui: true })` 做 UI 級繁體適配，因此只提供簡體文案也能得到繁體結果。`getEditableLocale` 對繁體分支回退到 `zh`，即繁體頁面的可編輯源語言是簡中；歸屬判斷用 `isChineseContentLocale` 與 `isTraditionalChineseLocale`，不要手寫字串。

`CompactLanguageSwitcher.astro` 接收 `localeLinks`，把三個中文分支歸入下拉組，`ja` 與 `en` 作平鋪按鈕，標註含 `role="group"`、`aria-haspopup="menu"`、`aria-expanded`、`aria-current="page"`、`lang` 與 `hreflang`，互動由 `src/scripts/languageSwitcher.js` 承擔。語言偏好與主題偏好獨立：建議對本地儲存讀寫包裹異常處理，無設定時回退瀏覽器語言再回退 `zh`。

## 繁簡轉換管線

### 轉換引擎與保護機制

`traditionalChinese.mjs` 基於 `opencc-js`，把簡體、臺灣與香港繁體以及日文納入同一流程。

```text
文本与目标 locale -> NFC 归一化 -> 保护日文片段 -> 保护专有词 -> 归一化为简体 -> OpenCC 转为台湾或香港字形 -> 应用 UI 覆盖 -> 还原占位符 -> 写入缓存并返回
```

對外匯出語言域與繁體分支判定（`isChineseContentLocale`、`isTraditionalChineseLocale`）、文本級主入口 `convertChineseText(text, locale, options)` 及其繁體包裝 `convertTraditionalChinese`、遞迴轉換物件與陣列的 `convertChineseValue` 與 `convertTraditionalValue`、跳過標識鍵並重寫連結字首的 `convertChineseContentValue(value, locale, key, options)`、行級轉換 `convertChineseMarkdown` 與 `convertTraditionalMarkdown`，以及返回詞彙表副本的 `getTraditionalChineseDefinition`。

機制要點：轉換器按 locale 懶初始化並用 Map 快取；專有詞按源詞長度降序匹配，避免短詞吞長詞；日文假名範圍與日文專用字形集合受保護，不會被當作簡體字；受保護片段用統一格式的臨時佔位符遮蔽，轉換後還原，殘留佔位符則拋異常以保證詞典一致性；UI 覆蓋表可對特定 UI 字串做精確替換；文本快取鍵為「locale + UI 標誌 + 原文」，上限 50000 條，超限整表清空。

### Markdown 與結構化內容轉換

`convertChineseMarkdown` 逐行處理並維持圍欄、塊級數學與日文 HTML 塊三種狀態：跳過圍欄與反引號程式碼塊、塊級數學區間和日文 HTML 塊內部；按 locale 選取區域詞形短程式碼分支，並原樣保留日文與含假名的注音短程式碼；改寫 HTML 標籤內與 Markdown 連結目標中的 `/zh` 字首；原樣保留 HTTP、HTTPS 與 mailto 絕對 URL；其餘文本交給文本級轉換，歌詞控制元件短程式碼的區域引數同樣替換為當前 locale。

`convertChineseContentValue` 對結構化內容更嚴格：翻譯鍵、程式碼、slug 與各類 ID 原樣返回；羅馬化標題、日期與色彩欄位原樣返回；`href`、`image`、`sourceUrl` 等連結鍵把開頭的 `/zh` 改寫為當前 locale 字首；普通字串交給文本級轉換；陣列與物件逐項或按子 key 遞迴。非簡體中文 locale 不進入該流程。

### 繁體分支生成與 generated 標記

`scripts/generate-traditional-chinese.mjs` 在構建期派生：定位 `src/content/site` 與 `docs/manuals`，目標語言固定為 `zh-tw` 與 `zh-hk`；遍歷找到簡體原始檔並解析 YAML frontmatter，缺少 frontmatter 時報錯；讀取同名日文檔案中可能存在的日文作品標題供還原；計算來源摘要，按 `serializeGeneratedMarkdown` 輸出目標檔案，frontmatter 追加 `locale`、`generated: true`、`generatedFrom: 'zh'` 與來源雜湊；目標檔案已存在且未帶 `generated` 標記時視為人工維護檔案，警告並跳過；最後刪除不再被引用且仍帶 `generated` 標記的殘留檔案。由此得到三條約束：正常繁體頁面只能由生成管線產生；人工維護頁面必須顯式去掉 `generated` 標記，生成器不會靜默覆蓋；只有來源雜湊變化才重新生成。

`src/i18n/traditional-data.generated.mjs` 匯出兩個不可手改物件：`traditionalDefinition`（版本為 1，詞條含 `source`、可選 `preserve`、可選臺灣與香港目標寫法及 `category`）與 `uiOverrides`（以語言為鍵的簡體到臺繁、港繁精確替換表），由 `scripts/sync-traditional-definition.mjs` 從 `public/TraditionalChineseConvert.json` 同步，匯入時凍結。排查時確認：詞條是否需要 `preserve`、臺繁與港繁寫法是否分別填寫、日文片段是否被保護集合覆蓋、日誌是否出現佔位符殘留異常、原始檔是否缺少 frontmatter、繁體缺失是否因目標檔案被當作人工檔案跳過。

## 主題、動效與無障礙

`appearance.mjs` 是無副作用純函式模組，定義 `themeStorageKey`、`accentStorageKey`、`occasionStorageKey` 三個儲存鍵，`themeValues`（`light`、`dark`、`system`）、`accentValues`（`mono`、`blue`、`violet`、`amber`）、`occasionValues`（`on`、`off`）三組取值，`normalizeTheme`、`normalizeAccent`、`normalizeOccasion` 把非法值回退為預設值，`resolveTheme(preference, dark)` 在 `system` 模式下按媒體查詢結果決定實際主題。`src/scripts/themeToggle.js` 負責資料屬性與本地儲存雙向同步：點選主題、強調色與節慶按鈕後應用並持久化，響應 `storage` 事件跨標籤頁同步，監聽深色媒體查詢變化重算主題，並對同一 `role="radiogroup"` 內的單選按鈕提供箭頭鍵與 Home / End 導航。UI Tokens 版本由 `uiTokensVersion.mjs` 在構建期讀取 `public/ui-tokens.css` 並取 SHA-256 前 12 位十六進位制；`scripts/sync-ui-tokens.mjs` 把樣式序列化為後端模組、更新遊戲頁面樣式引用並附加版本引數、匯出摺疊動效實現供邊緣側複用、複製終端字型與許可證，支援 `--check` 只校驗並以非零碼退出。

| 動效模組 | 職責 |
|---|---|
| `detailsMotion.mjs` | 摺疊元素高度過渡，自動測量展開與收起高度，維護 `wiki:details-state` 事件 |
| `disclosureMotion.mjs` | 任意容器的高度與透明度過渡，返回 `{ setOpen, dispose }` |
| `navigationMotion.mjs` | 依據 History API 條目索引推導跳轉方向（後退或前進） |
| `uiMotion.mjs` | 面板漸顯位移與標籤軌道滑塊 |

四個模組都在進入動畫前檢測 `prefers-reduced-motion: reduce`，命中即跳過；動畫例項以元素為鍵用 `WeakMap` 持有，元素回收後自動清理。

無障礙要點：劇透單元可聚焦且 `aria-expanded` 隨揭示狀態切換，確認鍵可在不觸發跳轉的前提下解鎖內容；摺疊面板收起時不可聚焦、隱藏區域不進入無障礙樹；目錄連結寫入 `aria-current`，目標標題設定負值 `tabindex` 並聚焦；表格包裝為可橫向滾動區域並提供朗讀標籤，程式碼塊提供複製按鈕且失敗時自動選中文本；減少動態效果偏好生效時滾動與過渡退化為無動畫狀態，這是符合規範的行為而非缺陷；語言切換連結保留 `lang` 與 `hreflang`。

## 模組職責對照表

| 模組或路徑 | 核心職責 | 關鍵輸入輸出或依賴 |
|---|---|---|
| `src/lib/markdown.mjs`、`src/lib/articleMarkdownRenderer.mjs` | 站點級 Markdown 選項與同步文章渲染 | `siteMarkdownOptions`、`renderMarkdownDocument` → `{ html, headings, metadata }`；`articleHTML(body, locale)` |
| `src/lib/wikiMarkdownPolicy.mjs`、`src/lib/htmlPolicy.mjs` | 外掛註冊邊界與白名單 | `wikiRemarkPlugins`、`wikiRehypePlugins`、`wikiExternalLinks`；`wikiHtmlSchema`、`clobberPrefix` |
| `src/lib/wikiShortcodes.mjs`、`src/lib/wikiInlineShortcodes.mjs`、`src/lib/shortcodeArguments.mjs` | 短程式碼與引數解析 | `renderInlineShortcode(name, args)` 未知返回 `null`；`splitShortcodeArguments` |
| `src/lib/documentAnchors.mjs` | 錨點安全加固 | `rehypeDocumentAnchors({ prefix })` |
| `src/lib/entityRegistry.mjs`、`src/lib/wikiLinks.mjs`、`src/lib/articleWikiLinks.ts`、`src/lib/savedEntryLink.mjs` | 登錄檔、引用解析、正文改寫與書籤升級 | `renderWikiLinks` → `{ html, previews, missing }`；`linkArticleBody`；`resolveSavedEntryPath`；`src/data/entity-redirects.json` |
| `src/lib/readerEnhancements.mjs`、`src/lib/readerInteractions.mjs`、`src/lib/spoilerInteraction.mjs`、`src/lib/recordExpansion.mjs` | 閱讀器增強、事件委託、劇透與批次展開 | `enhanceReader(root, locale)`、`initializeReaderInteractions(root)`、`handleSpoilerActivation(event)`、`expandRecordBatch` |
| `src/lib/readingNavigation.mjs`、`src/components/TableOfContents.astro` | 滾動偏移與目錄互動 | `getReadingAnchorOffset(target)`；消費 `{ depth, slug, text }`，監聽 `wiki:toc-refresh` |
| `src/lib/i18n.mjs`、`src/lib/traditionalChinese.mjs`、`src/i18n/traditional-data.generated.mjs` | 語言後設資料、文案回退與繁簡轉換 | `localeProfiles`、`resolveLocaleCopy`、`buildLocaleLinks`；`convertChineseText`、`convertChineseMarkdown`；`traditionalDefinition`、`uiOverrides` |
| `scripts/generate-traditional-chinese.mjs` | 繁體分支生成 | 輸出帶 `generated` 標記的繁體檔案 |
| `src/lib/appearance.mjs`、`src/lib/uiTokensVersion.mjs` | 主題歸一化與 Tokens 版本號 | 儲存鍵與取值集合、`resolveTheme`；樣式 SHA-256 前 12 位 |

## 延伸閱讀

- 站點整體裝配與內容契約見 [/zh/docs/repowiki/architecture-overview/](/zh-tw/docs/repowiki/architecture-overview/)。
- 渲染與轉換相關的構建指令碼與校驗見 [/zh/docs/repowiki/build-and-quality-toolchain/](/zh-tw/docs/repowiki/build-and-quality-toolchain/)。
