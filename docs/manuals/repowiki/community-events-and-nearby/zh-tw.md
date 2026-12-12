---
book: "repowiki"
chapter: "community-events-and-nearby"
locale: "zh-tw"
order: 8
title: "社群活動、官方日曆與鄰里地圖"
summary: "從直播資料、狀態推導與快取追蹤到日曆和社群活動路由，並說明個人分支中的地圖介面卡、群組目錄和地理隱私設計。"
generatedFromHash: "e29afdbf6bcb4f951d88"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 官方活動來自 `/v1/events`。社群活動使用獨立後端並提供動態詳情及 sitemap。鄰里地圖、同源地圖代理與群組後臺屬於個人倉庫的擴充套件。

## 活動與事件資料鏈

### 模組職責

| 模組 | 職責 | 介面與依賴 |
| --- | --- | --- |
| `src/lib/liveEventsClient.js` | 載荷清洗、東京日期鍵、狀態推導與快取 | `Intl`、`URL`、呼叫方傳入的 storage |
| `src/lib/calendarMonth.js` | UTC 日期工具，掛載月檢視和議程 | `@fullcalendar/core`、`daygrid`、`list` |
| `src/lib/activityCenterState.mjs` | 解析 URL 狀態、求日期區間、過濾往期 | `readActivityState`、`activityRange`、`transitionActivity`、`pastActivities` |
| `src/lib/activityClient.js` | 獲取活動、快取、卡片、曝光與 ICS | `getActivities`、`cachedActivities`、`activityCard`、`nextDeadline`、`trackActivity`、`observeActivities` |
| `src/scripts/liveEvents.js` | 直播元件輪詢，按訪客和東京時間顯示最多 4 條 | `liveEventsClient.js`、`loadingStatus.mjs` |
| `src/scripts/eventsCalendar.js` 與 `src/scripts/communityCalendar.js` | 載入官方事件和社群日曆資料，聯動網格及列表 | `CalendarMonth.astro`、`calendarMonth.css`、`calendarMonthRange` |
| `src/scripts/activityCenter.js` | 獨立活動中心，管理來源、月份、檢視、選中日、篩選和請求狀態 | `initActivityCenter`、FullCalendar、`activityClient.js` |
| `functions/_shared/communityPage.mjs` | 詳情 SSR、降級模板、Markdown、安全連結、SEO 與 sitemap | `micromark`、`gfm()`、`activityPresentation.mjs`、`traditionalChinese.mjs` |

### 事件結構與時間狀態

`normalizeEventsPayload(payload)` 接受陣列或 `{events: [...]}`。其他結構丟擲 `TypeError`，單條非法記錄被丟棄，有效記錄按 `Date.parse(startAt)` 升序返回。

| 輸入 | 規範化規則 |
| --- | --- |
| `id`、`title` | ID 轉字串，預設以開始時間和索引組合。標題去除首尾空白，空標題丟棄該條 |
| `artist`、`location` | 字串去除首尾空白，其他值轉為空字串 |
| `startAt`、`endAt` | `startAt` 不可解析時丟棄該條，`endAt` 不可解析時改為 `undefined` |
| `allDay`、`status` | 僅布林 `true` 表示全天。狀態保留 `live`、`upcoming`、`ended`、`cancelled`，其他取 `upcoming` |
| `url` | `isSafeHttpUrl()` 接受 `http:`、`https:`，非法值清空 |

`resolveEventStatus(event, now)` 首先保留 `cancelled`，無效開始時間返回 `upcoming`。全天事件以 `getJapanDateKey` 比東京當天，未來、當天、過去對應 `upcoming`、`live`、`ended`。定時事件在開始前為 `upcoming`，在 `[startAt, liveUntil)` 為 `live`，此後為 `ended`。`liveUntil` 取有效的 `endAt` 或開始後 `LIVE_STATUS_DEFAULT_DURATION_MS`（六小時）。活動卡片使用獨立的 `ongoing`、`ended`、`cancelled`、`postponed` 徽章。日程 `kind` 為 `timed`、`allDay` 或 `undated`，影響日期展示與日曆訂閱。

### 時間工具與快取

`LIVE_EVENTS_TIME_ZONE` 為 `Asia/Tokyo`。`getJapanDateKey` 用 `Intl.DateTimeFormat('en-CA')` 的日期分量組裝 `YYYY-MM-DD`，`getEventDateKey` 對 `startAt` 應用該規則。`formatEventTime` 輸出東京 `HH:mm`，全天顯示 `allDayLabel`。`formatEventDateTime` 可指定時區並帶月日。`getVisitorTimeZone` 預設回退 `UTC`，`formatUtcOffset` 輸出 `GMT±HH:MM`。`buildEventsUrl` 去除基地址末尾的斜槓並追加 `/v1/events`，僅傳非空查詢值。

| 維度 | 直播快取 | 活動中心快取 |
| --- | --- | --- |
| 鍵 | `kamitsubaki-live-events:v1` 加編碼後的 `apiBase`、`locale`、`date`，尾斜槓不影響命中 | `activity-center:v1:*` |
| 寫入 | `writeLiveEventsCache` 存 `{version: 1, savedAt, events}`，異常返回 `false` | `getActivities` 成功後存快照，最多 24 條，最長 24 小時 |
| 讀取和降級 | `readLiveEventsCache` 校驗版本、時間及事件行。損壞、缺失或不可訪問返回 `null` | 非 `AbortError` 時嘗試舊快照，快取命中帶 `{stale: true, available: true, fetchedAt}` |

1. 小元件先讀快取再請求 API。成功後規範化並重新整理；請求失敗時複用快照，未命中則清空列表並顯示錯誤。
2. 在 `finally` 恢復 `LIVE_EVENTS_POLL_INTERVAL`（30 秒）的排程。頁面隱藏時暫停。

### 日曆渲染

日期運算以 UTC 正午 `T12:00:00Z` 為錨點。`addCalendarDays` 按 86400000 毫秒增減並取 ISO 日期。`shiftCalendarMonth` 對月首使用 `setUTCMonth`。`calendarMonthRange` 預設覆蓋當月，`includeOutside` 為真時按 `weekStartsOn` 補齊，返回起始日到第 42 天的閉區間 `{from,to}`。

1. `CalendarMonth.astro` 為官方檢視輸出 `[data-events-calendar-grid]`，為社群日曆輸出 `[data-calendar-grid]`。活動中心自己的 `[data-activity-native]` 由 `activityCenter.js` 掛載。
2. `eventsCalendar.js` 請求 `from/to` 資料，清洗後將事件對映為 `{id, startDate, endDate}`，日期取東京日期鍵。網格與列表共享選中日期。
3. `renderCalendarMonth` 懶載入 core 和 daygrid，並在 `generation` 已變化或容器離開 DOM 時退出。每個日期按 `groupId` 或 `id` 去重，繪製帶 `aria-pressed` 和 `aria-label` 的按鈕、最多兩條預覽以及 `+N` 餘量。
4. 月檢視用 `timeZone:'UTC'` 和 `initialView:'dayGridMonth'`，關閉工具欄、內建星期表頭、導航和編輯，保持六週。再次渲染走 `batchRendering`、`setOption`、`gotoDate`。銷燬時遞增 `generation`、斷開 `IntersectionObserver`、銷燬 Calendar 並清除 WeakMap 條目。
5. `renderCalendarAgenda` 使用獨立的 `agendaInstances`，按是否存在 `selected` 選擇 `listDay` 或 `listMonth`，同日同組聚合為全天事件，`extendedProps` 傳入 `{group, day}` 供 `renderEntry` 繪製。

### 活動中心狀態與查詢範圍

| 欄位 | 約束 |
| --- | --- |
| `source`、`month` | `official` 或 `community`，取選項預設值。月份必須匹配有效的 `YYYY-MM`，否則取今天所在月 |
| `view`、`range` | `calendar` 或 `agenda`，移動端預設議程。範圍接受 `next`、`deadline`、`past`，預設 `month` |
| `date`、`deadlines`、`pastOffsetDays` | `date` 只接受 `YYYY-MM-DD` 形式，`deadlines=0` 關閉截止日期。偏移在 0 至 36500 之間取安全整數，再向下對齊到 365 的倍數 |

| 模式 | 查詢日期範圍 |
| --- | --- |
| `past` | `today-365-pastOffsetDays` 到 `today-pastOffsetDays-(pastOffsetDays?1:0)`。逐次回看走相鄰視窗 |
| `month` 有關鍵詞 | `today-270` 到 `today+90`，查詢交給後端過濾 |
| `next`、`deadline` | `today` 到 `today+29` |
| 預設 `month` | 月首前補到週一，結束為 `from+41` |

`transitionActivity` 返回狀態副本。`calendar` 恢復月檢視，`agenda` 保留選中日，`today` 選中今天，`prev` 和 `next-month` 平移月份，`older` 將往期偏移加 365 並封頂。切換至其他範圍時恢復議程並清零偏移。`pastActivities` 排除無日期、已取消和延期項。全天按截止日、定時按 `endAt` 和當地日期判斷是否結束。按 ID 去重後檢查結束日是否落在區間，按結束日和結束時刻降序、ID 升序。

### 社群詳情與動態 sitemap

`functions/[locale]/community/activities/[id].js` 將 `apply` 和 `read` 交給 `env.ASSETS.fetch`，其餘交給 `renderCommunityPage(context, 'activity')`。系列入口 `series/[id].js` 僅將 `read` 視為靜態資源。

| 環節 | 規則 |
| --- | --- |
| 引數和 API | 五語白名單，ID 限小寫 ASCII 字母、數字和短橫線，最長 100。基址依次取 `COMMUNITY_API_URL`、`PUBLIC_COMMUNITY_API_URL`、`https://api.kamitsubaki.wiki` |
| 獲取和降級 | 以 `Accept: application/json` 請求活動或系列，超時 10 秒，校驗 `kind`、`title`。404 提供返回目錄，503 另外提供重試連結 |
| 正文與後設資料 | `micromark`、`gfm()`、`gfmHtml()`，停用危險 HTML 和協議。外鏈加 `noopener noreferrer`，連結走 `safeActivityUrl`。繁中用 `convertChineseValue`。模板更新 `data-community-document`、`data-community-content`、canonical、OG、Twitter、hreflang、`WebPage` JSON-LD |
| 日程點和連結 | 系列日程點把定時 `startAt` 寫入 `data-community-local-time`。整合 `doc.links`、`doc.sourceUrl`、`doc.organizerUrl` 和可用的系列連結。活動須有 `data.points` 且日程型別非 `undated` 才生成單項 ICS |

`articleSitemap` 請求 `/api/articles/sitemap`，最多 100 頁。文章 ID 最長 120，源語言限 `zh`、`ja`、`en`，忽略非法行。中文條目展開為三種中文。`communitySitemap` 請求 `/api/community-activities/sitemap`，最多 200 頁，校驗 100 字元以內的 ID 和 `activity` 或 `series` 型別，逐條展開到五種語言。兩者以 `offset` 分頁，`nextOffset === null` 結束，其他游標必須是嚴格遞增的整數。合法更新日期用於 `lastmod`。失敗返回 503 並停用快取，社群成功結果為 XML，並快取 30 秒。

### 活動 API 與排查

| 端點 | 契約 |
| --- | --- |
| `/v1/events` | GET，`from`、`to`、`date`、`locale`。返回陣列或 `{events: [...]}` |
| `/api/activity-center` 與 `/api/activity-center/metrics` | GET 返回 `{items, points, undated, cache}`，按範圍、關鍵詞、地點等篩選。曝光和點選用 POST、`credentials:'omit'`、`keepalive:true` |
| `/api/community-activities/items/{id}` 與 `/api/community-activities/series/{id}` | GET，活動或系列詳情 |
| `/api/activity-center/official/items/{id}/calendar.ics`、`/api/community-activities/items/{id}/calendar.ics`、`/api/community-activities/calendar.ics` | GET，按語言或篩選條件生成官方單項、社群單項或批次訂閱 |

月格無內容時檢查日期區間和 `entries`。切月仍顯示舊日期時檢查 `gotoDate` 與 `generation`。直播狀態異常時核對時區和 `endAt`；活動 API 故障時核對狀態碼、`COMMUNITY_API_URL`、快取 `fetchedAt` 和 sitemap 游標。直播元件輪詢，SSE 解析由 `src/lib/aiStream.mjs` 與觀察者側欄負責，詳見[邊緣函式與 API](/zh-tw/docs/repowiki/edge-functions-and-apis/)。

## 地點選擇器與鄰里地圖

### 地點目錄

`src/lib/communityLocationPicker.js` 封裝 Tom Select，匯出 `createCommunityLocationPicker`。呼叫 `/api/community-activities/locations` 獲取國家、分割槽、城市和時區資訊，返回 `ready`、`set`、`read`、`destroy`。選國家後變更下級目錄，城市可按關鍵詞查詢並記錄如 `city:64500` 的 ID。請求使用最多 64 條的快取、15 秒超時和搜尋節流；`generation` 與 `cityGeneration` 攔截舊請求返回。失敗保留輸入並提供重試。提交欄位按 `locationPrecision` 區分 `catalog`、`manual`、`pending`。社群群組編輯器在個人分支複用該元件。

### 鄰里地圖的座標與隱私（個人分支）

客戶端以 WGS84 維護檢視和標記，高德介面卡在 SDK 邊界轉換 GCJ-02。`coords.mjs` 使用 Krasovsky 1940 公式計算偏移，逆向轉換最多迭代四次，範圍外作恆等對映，並檢查經緯度的有效範圍。附近分享傳 geohash 單元格（`CELL_PRECISION=7`，約 153 米），服務端記錄單元格、中心、精度、時間與來源。公開摘要含 `cell`、`center`、`distanceM`、`accuracyM`、`updatedAt`、`approximate` 和 `online`。介面按量化精度顯示距離，裝置的原始座標留在客戶端。

`encodeGeohash` 和 `decodeGeohashCenter` 負責網格編碼和中心解碼，`geohashNeighbors` 取 3×3 鄰域，`candidatePrefixes` 按半徑選擇 4、5 或 6 位字首。`nearby_shares` 的字首和時間索引縮小候選範圍，再以 `haversineMeters` 計算距離。`/api/nearby/*` 的讀取按半徑篩選，分享寫入在該 API 提交單元格。

### 地圖介面卡與同源代理（個人分支）

`src/lib/nearby/map/index.mjs` 的 `createMapController(options)` 按 `PROVIDER_MODULES`（`amap`、`tianditu`、`google`）載入地圖，自動模式依配置順序嘗試。基本選項有 `container`、`theme`、`view`、`providers`、`timeoutMs`（預設 8000）、`storage`、`labels`、回撥、`language` 和 `region`。載入失敗通過 `MapControllerError` 回傳 `code`、`provider`、`reason`、`cause`、`providersTried`、`skippedProviders`，執行期故障觸發另一介面卡接管。

| 介面 | 行為 |
| --- | --- |
| `getView`、`setView`、`fitBounds` | 讀寫 WGS84 中心和縮放。單點適配固定中心並限制縮放 |
| `setTheme`、`renderMarkers`、`setActiveCell` | 同步頁面主題，按標記或聚合差異更新投影，高亮單元格 |
| `setManualPickMode`、`switchProvider`、`destroy` | 手動選點返回 WGS84。切換時更新就緒態和署名。銷燬時取消動畫、觀察器和 SDK 監聽 |
| `amap.mjs` | V2 SDK 從 `webapi.amap.com` 載入。用 `lngLatToContainer` 投影，`setMapStyle` 換膚，統一通知移動、縮放、拖拽和尺寸變化 |
| `google.mjs`、`tianditu.mjs` | Google 走 `loading=async`，使用 `OverlayView` 投影並將 `gm_authFailure` 通知控制器。天地圖介面卡使用瓦片層 |

高德在共享 `inflightLoad` 中先向 `AMAP_READY_PATH` 檢查是否就緒。204 後設置 `window._AMapSecurityConfig.serviceHost`，再載入 SDK。Pages 入口 `functions/_AMapService/[[path]].js` 委託給 `src/lib/nearby/amapService.mjs` 的 `handleAmapService`。代理接受同源 GET、路徑白名單以及唯一匹配 `AMAP_JS_KEY` 的引數。服務端使用 `AMAP_SECURITY_CODE` 填充 `jscode`，手動處理重定向，使用 8 秒超時，移除響應 Cookie，並返回 `no-store`。健康檢查只驗證就緒。瀏覽器用 `PUBLIC_AMAP_KEY`，遺留 `PUBLIC_AMAP_SECURITY_CODE` 在構建時由 `excludeLegacyMapSecret` 移除。

### 群組目錄與審批（個人分支）

`src/lib/communityGroups/` 的 `client.mjs` 生成 `/api/community-groups` 基址，`http.mjs` 管 CORS、路徑、身份、錯誤與資料庫可用性，`service.mjs` 集中 SQL。 `list` 負責狀態、NFKC 搜尋、總量和游標，`facets` 按國家、行政區和城市聚合，`getItem` 取公開記錄。編輯操作走 `save`，評審用 `reviewList`、`reviewDetail`、`decide`、`reply`，寫入帶版本守衛和操作去重。

`community_groups` 表按 `status`、`source_locale`、`translations_json`、平臺/邀請標識、加入方式、地點層級、標籤、關聯實體和驗證時間組織記錄。狀態包括 `published`、`stale`、`archived`。列表以 `facets` 的國家 → 分割槽 → 城市為導航。行政區資料位於 `public/maps/community-groups/cn.json` 與 `jp.json`。修訂、評審版本、事件、訊息及上報記錄各用支撐表儲存。上報代理使用短時 HMAC 標識，服務端去重和限流後更新 `stale_reports_count`。領域錯誤包括 `version_conflict`、`duplicate_group`、`rate_limited`、`origin_not_allowed` 與 `unauthorized`。

### 執行配置與排查（個人分支）

`nearby-service/worker.mjs` 使用 D1，地圖代理走 `handleAmapService`，群組使用 `COMMUNITY_GROUPS_DB` 並回退 `NEARBY_DB`。`scripts/nearby-dev-server.mjs` 複用 HTTP 處理器與資料適配層，使用 `node:sqlite`，預設監聽 `127.0.0.1:8788` 並用 `.local/nearby-dev.sqlite`。啟動讀入 `NEARBY_DEV_HOST`、`NEARBY_DEV_PORT`、`NEARBY_DEV_DATABASE`，應用 `nearby-service/migrations/0001_nearby.sql` 並初始化群組 schema。`pnpm nearby:dev` 啟動服務，`pnpm nearby:dev:seed` 載入演示資料。Astro 在 `NEARBY_DEV_SERVER=1` 時代理地圖請求。

| 症狀 | 排查 |
| --- | --- |
| 代理返回 403/503 | 檢查基址、站點來源、`AMAP_JS_KEY` 與服務端 `AMAP_SECURITY_CODE` 配置。正常就緒返回 204 |
| 地圖空白或座標偏移 | 檢查容器尺寸、`providersTried`、SDK 授權和回退。核對座標轉換隻在介面卡邊界執行 |
| 群組為空或啟動失敗 | 核對地點目錄、已釋出修訂、SQLite 遷移、D1 資料庫 ID 和繫結名。跨域配置查 `NEARBY_ALLOWED_ORIGINS` |

線上與本地環境的構建差異見[構建與質量工具鏈](/zh-tw/docs/repowiki/build-and-quality-toolchain/)。
