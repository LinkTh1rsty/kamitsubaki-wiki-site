---
book: "repowiki"
chapter: "architecture-overview"
locale: "zh-tw"
order: 1
title: "總體架構概覽"
summary: "解析站點整體架構：以 astro.config.mjs 為裝配中心的 Astro 靜態構建、Content Collection 與 Schema v2 內容契約、實體登錄檔執行時分層、邊緣函式邊界、構建流水線與外掛體系，以及 V3 遷移脈絡與開發者速查入口。"
generatedFromHash: "f8d8501099c923d19e48"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 本章從倉庫物理結構出發，說明站點如何以 `astro.config.mjs` 為裝配中心，把 `src/content` 的多語言詞條經內容集合與 Schema v2 校驗、由實體登錄檔建立索引與關係邊後渲染為靜態頁面，再由 Cloudflare Pages 函式補齊動態能力；隨後給出構建流水線、外掛體系、遷移脈絡與開發者速查表。

## 倉庫定位與能力矩陣

本倉庫是 KAMITSUBAKI Wiki 的前端資源、百科內容集合與投稿入口載體，把多語言詞條、曲目與專輯後設資料、活動記錄、文章專欄與相簿資料編譯為靜態頁面，是「Astro 靜態產出 + 邊緣函式 + 構建期內容校驗與釋出指令碼」的複合工程。

| 能力 | 承載位置 | 說明 |
|---|---|---|
| 站點頁面 | `src/pages`、`src/components`、`src/layouts`、`src/styles` | 按 `[locale]` 生成文章、資料庫、搜尋、時間軸、畫廊、社群頁面 |
| 百科內容 | `src/content` | 人物、組合、聲庫、曲目、唱片、企劃、組織、活動、設定等詞條與站點配置 |
| 內容契約與索引 | `src/lib/entityContract.mjs`、`entitySchema.mjs`、`entityRegistry.mjs`、`src/content.config.ts` | 實體型別、集合名、關係鍵、穩定 ID、Zod 校驗與登錄檔裝配 |
| 邊緣函式 | `functions` | 文章讀取、社群活動與系列、檢索分片、動態站點地圖 |
| 構建與審計 | `scripts`、`scripts/v3` | 60 餘個指令碼：內容校驗、縮圖、搜尋索引、UI 資產、遷移、釋出與審計 |
| 測試、編輯器與文件 | `tests`、`prototypes/novel-editor`、`docs`、`maintenance`、`licenses` | 測試由 `scripts/run-tests.mjs` 彙總；編輯器獨立構建後由 `public/_editor` 提供；文件含架構說明、手冊與運維流程 |

`output: 'static'` 需按構建期與執行期分開理解：產物是可直接部署的靜態檔案，頁面 HTML 在構建期生成；分類樹、登錄檔、內容校驗、搜尋與全文索引都在打包之前完成；邊緣函式由託管平臺按需執行，只承擔動態補充。因此程式碼改動必須重新構建，純文本改動先跑測試、型別檢查、文件檢查與內容校驗；跳轉依賴穩定實體 ID 而非物理路徑。

## 頂層目錄與關鍵配置

### 目錄職責

| 路徑 | 職責 | 關鍵產物或邊界 |
|---|---|---|
| `src/pages` | 檔案路由 | `[locale]` 多級路由與預渲染 JSON API，另有 `ai-index`、`chronicle`、`support` 等非 locale 路由 |
| `src/components`、`src/layouts`、`src/styles` | 表現層 | 實體展示、閱讀器、編輯器宿主、工作區殼層與樣式 |
| `src/lib` | 業務執行時庫 | 實體契約與登錄檔、Markdown 渲染、搜尋、繁簡轉換、編輯器、畫廊、社群 |
| `src/data` | 常量與受控資料 | 重定向表、歷史文章資料、導航分類與受控詞表 |
| `src/content` | 內容集合資料來源 | 九個實體集合、公告、日誌、編輯指南與站點配置 |
| `src/i18n`、`src/generated`、`src/scripts` | 國際化資料、生成產物與頁面指令碼 | 繁體定義等由指令碼生成 |
| `functions` | Cloudflare Pages 函式 | 文章、社群、檢索分片、動態 sitemap；`_shared` 存共享處理器 |
| `scripts`、`scripts/v3` | 構建、同步、校驗、遷移與審計指令碼 | 通過 `package.json` 暴露為命令 |
| `tests`、`public` | 測試與靜態資源 | 後端未檢出時跳過跨倉庫用例；資源構建時整體複製 |
| `docs`、`docs/v3/reports` | 文件與審計快照 | 遷移報告、內容佈局、校驗結果 |
| `promo*`、`prototypes`、`archive-service`、`maintenance`、`licenses` | 相鄰工程、原型與運維資產 | 不進入主站型別檢查與構建 |

### 關鍵配置檔案

| 檔案 | 關鍵項 | 行為 |
|---|---|---|
| `astro.config.mjs` | `site` | 取程序環境與 `loadEnv` 讀到的站點地址變數，否則回退 `src/lib/searchMetadata.mjs` 的生產來源常量 |
|  | `output` / `cacheDir` | 固定靜態輸出；快取目錄由 `WIKI_ASTRO_CACHE_DIR` 覆蓋 |
|  | `integrations` | 縮圖、搜尋索引、全文檢索三個整合 |
|  | `vite` | 快取由 `VITE_CACHE_DIR` 覆蓋；線上整合開關為真時固定埠；受信主機含開發子域；僅迴環來源轉發視覺探索路徑；外掛為工作區邊界、本地分片、字型策略與樣式引擎 |
|  | `markdown` | 關閉內建高亮，處理器為 `unified(siteMarkdownOptions)` |
| `astro.editor.config.mjs` | 繼承後區域性覆蓋 | 快取改為 `./.local/astro-editor`；關閉開發工具欄；Vite 快取指向臨時目錄；把 `/api/editor` 與 `/__local` 代理到 `http://127.0.0.1:8798`；展開主配置 Vite 選項以保留伺服器設定 |
| `src/content.config.ts` | 集合與公共校驗器 | 見下表；公共校驗器覆蓋語言、狀態、日期與時長格式、地址、SEO、許可與主題 |
| `tsconfig.json`、`src/env.d.ts` | 編譯範圍與型別 | 繼承 Astro 嚴格模板，以倉庫根為基準，排除構建產物、原型與宣傳工程；三斜線引用 `.astro/types.d.ts` |
| `pnpm-workspace.yaml`、`.npmrc` | 安裝約束 | 僅允許 `esbuild` 與 `sharp` 原生構建；關閉模組清理的互動確認 |
| `.node-version`、`.gitignore` | 執行時與忽略項 | 鎖定 `24.22.1` 並由 `scripts/check-node-version.mjs` 精確比較；忽略產物、快取、本地環境與生成的繁體內容 |

### 內容集合

| 集合 | 資料來源 | Schema 要點 |
|---|---|---|
| `site` | `src/content/site/*.json` | locale、導航項、Hero、區塊文案、頁尾、社交聯絡、直播事件 |
| 九個實體集合 | `src/content/<集合>/**/{zh,zh-tw,zh-hk,ja,en}.md` | 複用 `createEntitySchema(z)`，由後設資料載入器讀取 |
| `logs` | `src/content/logs` | 標題、摘要、日期、可選事件日期與來源、事件型別、排序、許可與 SEO |
| `announcements` | `src/content/announcements` | 標題、摘要、置頂、草稿、自動開啟、提醒版本、許可；無正文 |
| `editGuide` | `src/content/contribute/edit-guide` | 任務、地圖、課程、檢查清單與常見問題 |

公共校驗器的關鍵約束：語言限定為五種站點語言；內容狀態為草稿或已釋出且預設已釋出；日期接受年、年月、年月日三種形式，時長接受分秒或時分秒；地址必須是站內絕對路徑或 http/https；許可共四種碼，其中中國版知識共享許可通過 `superRefine` 強制要求署名、來源標題、來源地址與改動說明。

## 執行時分層與模組職責

### 四層抽象

| 層 | 代表路徑 | 職責與邊界 |
|---|---|---|
| 路由層 | `src/pages/**`、`functions/**` | 暴露頁面與 JSON API、列舉靜態路徑；只做路由決策，不拼接 Markdown |
| 表現層 | `src/components`、`src/layouts`、`src/styles` | 消費登錄檔條目渲染詞條、導航與關聯作品；不直接讀檔案系統 |
| 業務層 | `src/lib`、`src/data`、`src/generated`、`src/scripts`、`src/i18n` | 掃描、校驗、路由、邊聚合、搜尋文本摺疊與繁簡轉換；Node 副作用集中於此 |
| 資料層 | `src/content`、`src/data` | 正文、frontmatter、受控資料與重定向表；遵循目錄與穩定 ID 約定 |

### 內容契約三角

| 模組 | 核心職責 | 關鍵匯出 |
|---|---|---|
| `src/lib/entityContract.mjs` | 瀏覽器安全的公開契約 | 實體型別、實體集合、可維護關係鍵、穩定 ID 正則 |
| `src/lib/entityModel.mjs` | 路由與邊模型，並轉出契約常量 | `entityRoute(data)`、`entityEdges(data)` |
| `src/lib/entitySchema.mjs` | 唯一受維護的 Schema v2 工廠 | `createEntitySchema(z)`：以實體型別為判別鍵的聯合，末尾掛 `superRefine` |
| `src/lib/entityRegistryCore.mjs` | 登錄檔裝配器 | `createEntityRegistry(entries, redirects)` |
| `src/lib/entityRegistry.mjs` | 構建期入口與快取 | `getEntityRegistry()`、`entityBody(entry)`、語言列舉 |
| `src/lib/classificationRules.mjs`、`src/lib/entityNavigation.mjs` | 導航分類與成員分組 | 導航分類、主分類解析、成員分組解析、分類實體列表 |

契約支援 11 種實體型別（人物與虛擬形象、團體、軟體聲庫、曲目、唱片、企劃、組織、現場活動、設定概念、編輯文章）與九個集合；穩定 ID 要求全小寫字母數字並以連字元分層，ID 描述實體而非路徑。

### 登錄檔公開介面

| 成員 | 簽名 | 行為 |
|---|---|---|
| `entities` | ID 與語言兩級對映 | 頂層索引，供除錯與深度訪問 |
| `legacyRoutes` | 路徑到 ID 的對映 | 由重定向表、歷史入口路徑與別名合併 |
| `resolveEntity` | `(id, locale = 'zh')` | 返回展開條目，附來源語言、請求語言、回退標記與地址 |
| `resolveEntityUrl` / `list` | `(id 或 locale)` | 地址查詢；遍歷全部 ID 並按語言歸一化 |
| `morphs` | `(id, locale = 'zh')` | 返回同形態分組的實體，按順序值再按 ID 排序 |
| 出入邊查詢、`getRelations` | `(id)` | 前者返回原始邊；後者合併雙向邊，入邊翻轉為反向並對映為反向關係鍵 |

邊界條件：

1. 裝配時只保留版本號為 2 的條目；同一 ID 與語言出現兩次即拋重複實體錯誤。
2. 查詢順序為指定語言、中文、該實體組首項；仍不存在時回退歷史文章資料，包裝為只讀編輯文章，地址為 `/{locale}/articles/read/{id}/`。
3. 請求繁體且命中中文源時由繁簡轉換器生成資料，此時不算回退，不展示來源語言提示。
4. 邊只在每組的中文條目（缺失取首項）上計算一次，再寫入出邊與入邊索引。
5. 入口函式遞迴遍歷內容目錄，只保留「第一級目錄屬於實體集合」且檔名匹配中文、日文、英文的 Markdown；frontmatter 解析容忍 BOM，缺失即拋錯；路徑按正斜槓切分。
6. 生產模式複用快取，開發模式以「路徑 + 修改時間 + 體積」簽名判斷重建並去重併發請求。

### 路由與邊生成

| 條件 | 生成路由 |
|---|---|
| 編輯文章 | `/articles/{articleCategory}/{id}/` |
| 命中成員分組 | `/database/artists/groups/{group}/members/{id}/` |
| 其他實體 | `/database/{category.path}/{id}/`；找不到導航分類時立即拋錯 |

| 資料欄位 | 邊型別 | 附加資訊 |
|---|---|---|
| `relations[]` | 關係自身型別 | 起止日期 |
| `performers[].entity`、`credits[].entity` | `performed-by`、`credited-to` | 角色 |
| `affiliations[].organization` | `affiliated-with` | 整個隸屬物件 |
| `tracks[].songId`、`setlist[].songId` | `includes-track`、`performed-track` | 碟號與序號 |
| `headliners[]`、`guestPerformers[]`、`relatedEntities[]` | `headlined-by`、`guest-performer`、`discusses` | 無 |
| `primaryArtist`、`label`、`parentOrg`、`organizer`、`belongToUniverse` | 同名欄位 | 無 |

### Schema v2 校驗要點

基礎欄位覆蓋版本、ID、語言、名稱與羅馬字、注音、摘要、別名、關係、來源、展示配置（含主題與形態切換）、官方連結、SEO、許可、狀態、研究匯入標記、分類與標籤；各分支以嚴格模式定義，未知欄位直接失敗。`superRefine` 追加跨欄位規則：

| 規則 | 失敗含義 |
|---|---|
| 已釋出必填 | 唱片需發行日期，企劃需狀態，現場活動需日期區間，編輯文章需作者與發表日期；草稿跳過 |
| 主分類合法 | 必須存在於導航分類且與實體型別相容；成員分組分支額外要求人物或虛擬形象並宣告分組 |
| 附加分類合法 | 必須是受控分類樹節點，或符合分組字首命名規則 |
| 成員分組 | 僅限人物與虛擬形象，主分類必須為分組，且必須存在指向該分組的顯式成員關係 |
| 實體身份與語音來源 | 至少提供名稱或標題；軟體聲庫必須宣告語音來源關係 |

該工廠同時被內容集合配置與內容校驗指令碼匯入，保證編輯器、站點與校驗器共用同一份契約。

### 繁簡轉換與生成內容

`src/lib/traditionalChinese.mjs` 基於 OpenCC 按需初始化轉換器：中文視為由正體轉簡體，`zh-tw` 轉檯灣正體，`zh-hk` 轉香港繁體，並保護佔位符、日文注音與簡繁變體短程式碼。繁體生成指令碼以中文為源寫出繁體檔案並加自動生成標記，這些檔案被版本控制忽略；`src/lib/contentSource.mjs` 對已標記為生成自中文的條目不再二次轉換。

### 邊緣函式與共享處理器

| 路由 | 職責 | 關鍵行為 |
|---|---|---|
| `functions/[locale]/articles/read/index.js` 與 `[id].js` | 文章列表與詳情 | 交由 `functions/_shared/articlePage.mjs` 渲染 |
| `functions/[locale]/community/activities/[id].js` 與 `series/[id].js` | 社群活動與系列詳情 | 交由 `functions/_shared/communityPage.mjs` 渲染 |
| `functions/pagefind/[locale]/fragment/[name].js` | 檢索分片 | 校驗分片名與語言，從按語言與雜湊字首分組的打包檔案取 base64 片段並解碼；僅 GET 與 HEAD；長期不可變快取 |
| `functions/articles-dynamic-sitemap.xml.js` 與 `community-dynamic-sitemap.xml.js` | 動態站點地圖 | 由文章與社群資料生成，供主 sitemap 索引引用 |

共享文章處理器按函式環境變數、文章介面變數、畫廊介面變數的順序解析介面基址，最後回退統一介面域名；規範地址固定為生產域名下的文章閱讀路徑；錯誤頁按語言給出文案並附帶不收錄與不快取響應頭。

## 主幹資料流

### 詞條到靜態頁面

1. `getEntityRegistry()` 掃描九個實體集合下的中文、日文、英文 Markdown，解析 frontmatter 與正文。
2. `createEntityRegistry(entries, redirects)` 過濾版本號、建立「ID → 語言 → 條目」對映，計算邊與路由，並把重定向表、歷史入口路徑與別名併入路由對映。
3. 頁面路由（如 `src/pages/[locale]/database/[...path].astro`）用 `list(locale)` 列舉靜態路徑並拼入實體路由。
4. `src/components/EntityArticle.astro` 以 ID 與語言呼叫 `resolveEntity`，再用關係查詢、形態查詢與正文轉換取得關聯、形態切換與轉換後正文。
5. 正文經 `src/lib/contentSource.mjs` 讀取後交給 `src/lib/markdown.mjs` 的 `renderMarkdownDocument` 渲染為 HTML 並寫入產物目錄。
6. 登錄檔不存在的 ID 由歷史文章資料兜底為只讀文章條目。

```text
src/content 词条 -> getEntityRegistry 扫描与解析 -> createEntityRegistry 建索引与边 -> Pages 枚举静态路径 -> EntityArticle 解析并渲染 -> dist 静态页面
```

### 構建到釋出

1. `pnpm build` 先觸發預構建鉤子鏈，完成版本、同步、元件、編輯器、內容與畫廊清單檢查。
2. `astro build` 渲染頁面，三個整合與四個 Vite 外掛產出縮圖、搜尋索引、全文索引與字型策略。
3. 搜尋索引整合 16 路併發讀取產物 HTML 抽取規範地址，過濾不收錄、跳轉、缺規範地址或非同源頁面，每 5000 條寫一個 sitemap 分片並彙總主索引。
4. 全文檢索整合按語言建索引（每批 32 條），寫出索引目錄與身份索引並裁剪未用資產；分片打包指令碼再壓縮為 base64 JSON。
5. `pnpm release:build` 經 `scripts/release-build.mjs` 校驗 Node 版本與釋出基線後，序列執行繁簡生成、測試、圖示檢查與 `scripts/build-online.mjs`；後者固化生產域名與介面基址後構建並立即線上審計。
6. `pnpm pages:assets:audit` 統計產物檔案數與單檔案大小，超限即非零退出碼。

```text
prebuild 校验链 -> astro build 渲染与集成 -> 搜索索引与 Pagefind 后处理 -> build-online 固化环境 -> 在线审计与资源审计 -> Cloudflare Pages
```

## 構建流水線與外掛體系

### 階段劃分

| 階段 | 觸發 | 關鍵指令碼 | 產物 | 失敗含義 |
|---|---|---|---|---|
| 預構建 | 構建前置鉤子 | 版本檢查、支援目錄與二維碼同步、繁體定義、站點元件、遊戲介面、編輯器、內容校驗、繁體生成、畫廊三項檢查 | 同步資料、元件與編輯器產物、校驗報告 | 任一失敗即中止構建 |
| 靜態生成 | `astro build` | 主配置的整合與外掛 | 頁面與靜態資源 | 頁面、元件或型別錯誤 |
| 構建後集成 | 構建結束鉤子 | 搜尋索引、全文檢索、分片打包 | sitemap、搜尋索引、全文索引與分片包 | 檢索或 sitemap 缺失 |
| 線上構建與審計 | `pnpm build:online` | `build-online`、`audit-online-build` | 固化生產域與介面基址的產物、門禁結論 | 本地配置洩漏即阻止釋出 |
| 資源審計 | `pnpm pages:assets:audit` | `audit-pages-assets` | 檔案數與最大資源報告 | 持續整合失敗 |
| 釋出入口 | `pnpm release:build` | `release-build`、`release-baseline` | Cloudflare 生產構建 | 非主分支跳過基線檢查 |

預構建順序固定：Node 版本、支援目錄與二維碼、繁體定義、站點元件、遊戲介面、編輯器、內容校驗、繁體生成、畫廊實體與兩項清單檢查。開發前鉤子只做前三項；型別檢查與測試前鉤子只保證繁體定義與轉換表最新。

### 外掛與整合

| 名稱 | 型別 | 掛載點 | 作用 |
|---|---|---|---|
| 縮圖整合與生成指令碼 | Astro 整合 | 配置準備與開發伺服器啟動 | 生成 96、192、480、960 四檔 WebP 變體；目錄變更防抖 350 毫秒後全量過載；維護本地與持久兩份清單，配方串含影像庫版本，按內容雜湊去重並原子寫入 |
| `scripts/search-index-integration.mjs` | Astro 整合 | 配置完成與構建完成 | 解析站點來源、遍歷產物抽取規範地址、生成搜尋索引與分片 sitemap |
| `scripts/pagefind-integration.mjs` | Astro 整合 | 構建完成後 | 五種語言分別建索引、聚合跨語言名稱、寫出身份索引、裁剪未用資產 |
| `scripts/local-pagefind-plugin.mjs` | Vite 外掛 | 開發與預覽伺服器 | 本地提供分片路由，優先讀產物檔案，缺失時回退打包分片；拒絕含上級目錄片段的路徑並返回 400；響應不快取 |
| `scripts/workspace-boundary.mjs` | Vite 外掛 | 開發伺服器 | 僅在隔離開關開啟時啟用：注入內容安全策略與隔離響應頭，並提供海報預覽與驗收控制路由 |
| `scripts/visual-explorer-proxy.mjs` | Vite 代理 | 開發伺服器 | 僅代理本機迴環來源的視覺探索路徑 |
| 字型顯示策略與樣式引擎外掛 | Vite 外掛 | 原始碼轉換、打包與構建 | 把可變字型樣式的字型顯示策略由 `swap` 改寫為 `fallback`；完成 Tailwind v4 樣式構建 |

擴充套件點分三類：Astro 整合在構建生命週期產生產物；Vite 外掛負責原始碼轉換、請求攔截與環境變數；Markdown 外掛追加到 remark 或 rehype 列表。通用約束：生產構建不引入副作用、開發期中介軟體只在本地生效、敏感欄位不進入瀏覽器環境變數、批次讀寫必須分批。

### Markdown 管線

`src/lib/markdown.mjs` 的站點選項關閉內建高亮，remark 側啟用數學與站點自有外掛，rehype 側依次裝配站點外掛、響應式圖片、公式渲染、程式碼高亮（`github-dark` 主題）與外部連結處理。`renderMarkdownDocument(markdown, options)` 先判斷原始碼是否含程式碼圍欄、數學標記或顯式數學類名：命中走完整管線，否則只保留站點外掛與響應式圖片，避免為無公式與程式碼的詞條載入重型引擎；空原始碼直接返回空結果。

### 審計門禁

| 指令碼 | 檢查範圍 | 判定 |
|---|---|---|
| `scripts/audit-online-build.mjs` | 逐語言檢查貢獻編輯器頁的啟用標記、本地模式開關與介面地址；檢查投稿頁與畫廊、媒體、賬號、編年史、社群頁介面地址；禁止本機或環回地址；首頁不得載入編輯器程式碼而編輯器頁必須載入工作臺指令碼；產物檔案數不超過 20000 | 任一斷言失敗即終止 |
| `scripts/audit-pages-assets.mjs` | 遞迴統計檔案數與單檔案位元組數，按頂層目錄分組，記錄最大檔案與超限列表 | 預設上限 20000 個檔案與 25 MiB 單資源，檔案上限可用 `PAGES_MAX_FILES` 覆蓋；超限設非零退出碼 |

## 遷移與歷史

V3 階段把舊版內容遷移到基於內容集合的前臺資料模型，目標是讓內容從「歷史可用」升級為「可審計、可校驗、可重建」。

| 維度 | 舊版表現 | V3 實現 |
|---|---|---|
| 內容位置 | 正文與欄位分散在遺留結構中 | 全部進入內容目錄，由內容集合按語言讀取 |
| 後設資料形式 | 含圖片、主題、徽章碼、分類排序、狀態標籤等展示欄位 | 使用 Schema v2，保留的舊欄位移入歷史欄位快照 |
| 標識策略 | 部分條目缺穩定 ID，依賴翻譯鍵 | 生成或沿用穩定 ID，歷史路徑寫入歷史入口路徑 |
| 關聯方式 | 扁平的藝人編號、精選條目、專輯欄位 | 轉為關係、演出者、製作人員、曲目標識等結構化關聯 |
| 展示與連結 | 展示欄位直接參與資料模型；連結靠產物與人工處理 | 由展示配置、語言、實體型別與生命週期決定；由連結檢查與重定向表集中審計 |

| 指令碼 | 作用 | 寫入行為 |
|---|---|---|
| `scripts/v3/migrate.mjs` | 把舊版模型歸一化為 Schema v2，生成穩定 ID 與歷史快照 | 預設只預覽；`--write` 才寫原始檔與遷移報告 |
| `scripts/v3/organize-content.mjs` | 按 ID 與語言計算目標路徑並移動 Markdown | 預設只輸出計劃；`--apply` 才移動檔案、寫移動清單並清理空目錄 |
| `scripts/v3/io.mjs` | 統一讀寫 | 文件解析、正文雜湊、統一 frontmatter 寫出與條目過濾 |
| `scripts/v3/check-links.mjs` | 抽取站內連結，與實體路由和靜態根比對 | 只讀，適合納入持續整合 |
| `scripts/v3/propose-redirects.mjs` | 匹配現有實體並生成重定向記錄 | 僅 `--write` 時寫入重定向表 |
| `scripts/v3/enrich-features.mjs` 與增補資料集 | 補充分類體裁、文章關聯閱讀區塊、把時間軸事件轉為現場活動實體 | 追加寫入 |
| `scripts/v3/check-built-links.mjs` | 校驗構建產物中的內部連結 | 持續整合步驟 |

欄位遷移的典型對映：圖片、主題、徽章碼與排序歸入展示配置；分類標題、排序、狀態標籤、停用標記、藝人編號、作曲者、專輯等歸入歷史欄位快照；藝人編號陣列轉為演出者引用；官方連結地址更名；標題缺失時以羅馬字標題後備；專輯型別對映為發行型別；無法解析的曲目標識保留為歷史曲目編號。

審計與回滾注意事項：

1. 審計目錄儲存機器生成的快照（遷移報告、內容佈局清單、校驗結果），不應手工改寫；內容校驗指令碼讀取佈局清單還原路徑並比對遷移報告中的正文雜湊。
2. 寫入前必須建立可回滾的版本點；刪除佈局清單不能撤銷已發生的檔案移動，自動建立的機構資料需手工刪除。
3. 斷鏈應先修原始檔或實體 ID，而不是用重定向掩蓋；重定向寫入前先審查差異。

## 開發者速查

### 環境變數

| 變數 | 作用範圍 | 預設或回退 | 說明 |
|---|---|---|---|
| `PUBLIC_SITE_URL` | 構建期與瀏覽器 | 回退生產來源常量 | 站點根地址，決定絕對連結與 sitemap 來源 |
| `PUBLIC_ARTICLE_API_URL`、`PUBLIC_COMMUNITY_API_URL` | 瀏覽器 | 回退畫廊介面基址 | 文章與社群活動介面基址 |
| `PUBLIC_GALLERY_API_URL` | 瀏覽器 | 回退統一介面域名 | 畫廊與媒體介面基址 |
| `PUBLIC_AI_OBSERVER_API_BASE`、`PUBLIC_SUPPORT_API_BASE`、`PUBLIC_COLLABORATORS_API_BASE` | 瀏覽器 | 統一介面域名；貢獻者介面依次回退前兩者 | 觀測端、支援與貢獻者名單介面 |
| `PUBLIC_EVENTS_API_BASE` | 瀏覽器 | 事件服務預設地址 | 直播與活動日曆介面 |
| `PUBLIC_EDITOR_ENABLED`、`PUBLIC_EDITOR_LOCAL`、`PUBLIC_EDITOR_API_BASE` | 瀏覽器 | 由開發或釋出指令碼注入 | 編輯器入口、本地模式與介面 |
| `PUBLIC_GALLERY_IMAGE_ORIGIN`、`PUBLIC_GALLERY_R2_URL` | 瀏覽器與構建期 | 圖片預設域名；後者無預設 | 畫廊圖片來源與公開基址，缺失時內容校驗告警 |
| `PUBLIC_COMPANION_SITE_URL`、`PUBLIC_ADMIN_UI_ORIGIN`、`PUBLIC_SITE_OWNER_GITHUB` | 瀏覽器 | 各自庫內回退值 | 終端站點、管理後臺與貢獻者歸屬標識 |
| `WORKSPACE_ISOLATED`、`PUBLIC_WORKSPACE_ISOLATED` 與三個來源變數 | 構建期與瀏覽器 | 未啟用 | 隔離開發工作區開關與各服務來源 |
| `WIKI_ASTRO_CACHE_DIR`、`VITE_CACHE_DIR`、`ONLINE_INTEGRATION`、`VISUAL_EXPLORER_LOCAL_ORIGIN` | 構建期 | 內建快取目錄；關閉；無 | Astro 與 Vite 快取、固定開發埠、視覺探索代理迴環來源 |
| `PAGES_MAX_FILES`、`CF_PAGES_BRANCH`、`CONTRIBUTOR_SYNC_TOKEN` | 構建期 | 20000；無；無 | 資源審計檔案上限、生產基線判定、貢獻者同步憑據 |

### 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm install --frozen-lockfile` | 按鎖定檔案安裝依賴 |
| `pnpm dev` / `dev:online` / `dev:editor` / `dev:tunnel` / `dev:https` / `dev:sync` / `dev:novel` | 開發、線上整合、編輯器預覽、隧道、HTTPS、預同步與原型編輯器 |
| `pnpm build` / `pnpm build:online` / `pnpm preview` | 生產構建、線上構建與產物預覽 |
| `pnpm check` / `pnpm test` / `pnpm validate:content` / `pnpm docs:check` | 型別檢查、測試、內容校驗與文件檢查 |
| `pnpm i18n:generate` / `ui:tokens:*` / `icons:generate` / `check:ui-icons` | 繁體生成、UI 變數與圖示資產的同步、生成與校驗 |
| `pnpm gallery:entities:*` / `gallery:imports:*` / `gallery:publication:*` | 畫廊實體、匯入清單與釋出清單的構建與檢查 |
| `pnpm images:generate` / `eval:search` / `pages:assets:audit` | 縮圖生成、檢索評估與資源審計 |
| `pnpm check:tiptap` / `check:mature-components` / `node:check` | 編輯器相容性、成熟元件與執行時自檢 |
| `pnpm lyrics:*` / `migrate:v3` / `contributors:sync` / `release:build` | 歌詞處理、遷移、貢獻者同步與釋出構建 |

### 版本約束

| 專案 | 約束 |
|---|---|
| Node.js 與包管理器 | 引擎範圍 `>=24.22.1 <25`，版本檔案與檢查指令碼做精確匹配；包管理器固定 `pnpm@11.1.1`；原生構建僅允許 `esbuild` 與 `sharp` |
| 同族版本 | 編輯器核心核心、起始套件、Markdown、圖片與表格擴充套件必須同為 `3.31.4`；日曆核心與三個檢視子包必須同為 `6.1.21` |
| 構建期依賴 | 樣式引擎、程式碼高亮介面卡、影像處理庫與打包器屬構建期依賴，瀏覽器側不得假定其存在 |
| 浮動版本 | 站點框架、型別系統與型別檢查器宣告為 `latest`，生產環境應通過鎖檔案固定 |

### 常見故障

| 現象 | 可能原因 | 處理 |
|---|---|---|
| 構建直接報 Node 版本錯誤 | 本機版本與版本檔案不一致 | 切換鎖定執行時，或先跑 `pnpm node:check` |
| 登錄檔拋重複實體 | 同一 ID 與語言出現兩條記錄 | 檢查 frontmatter 的 ID 與語言，衝突時改用不同 ID 並用關係或別名表達關聯 |
| 內容校驗報缺中文源或分類不一致 | 非中文條目缺中文源，或分類與中文源不同 | 補齊中文源並讓各語言分類一致 |
| 關係目標缺失 | 邊的目標 ID 在登錄檔中不存在 | 核對關係目標是否為有效穩定 ID |
| 搜尋無結果或 sitemap 缺條目 | 頁面缺規範地址、被標記不收錄或是跳轉頁 | 檢查生成規則，並用 `pnpm eval:search` 評估產物 |
| 產物超限或線上出現本機地址 | 字型、圖片、檢索資產過大；釋出構建未覆蓋介面基址 | 跑資源審計；改用線上構建或釋出入口 |

### 本分冊其他章節

- [內容模型與實體登錄檔](/zh-tw/docs/repowiki/content-model-and-registry/)
- [分類體系與編年史資料](/zh-tw/docs/repowiki/taxonomy-and-chronicle-data/)
- [閱讀器與多語言管線](/zh-tw/docs/repowiki/reader-and-i18n-pipeline/)
- [搜尋索引與分片檢索](/zh-tw/docs/repowiki/search-and-index-shards/)
- [編輯器與投稿流程](/zh-tw/docs/repowiki/editor-and-submission-workflow/)
- [視覺檔案畫廊](/zh-tw/docs/repowiki/visual-archive-gallery/)
- [社群活動與附近服務](/zh-tw/docs/repowiki/community-events-and-nearby/)
- [邊緣函式與介面](/zh-tw/docs/repowiki/edge-functions-and-apis/)
- [構建與質量工具鏈](/zh-tw/docs/repowiki/build-and-quality-toolchain/)
