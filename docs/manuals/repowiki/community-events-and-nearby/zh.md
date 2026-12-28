---
book: repowiki
chapter: community-events-and-nearby
locale: zh
order: 8
title: "社区活动、官方日历与邻里地图"
summary: "从直播数据、状态推导与缓存追踪到日历和社区活动路由，并说明个人分支中的地图适配器、群组目录和地理隐私设计。"
---

> 官方活动来自 `/v1/events`。社区活动使用独立后端并提供动态详情及 sitemap。邻里地图、同源地图代理与群组后台属于个人仓库的扩展。

## 活动与事件数据链

### 模块职责

| 模块 | 职责 | 接口与依赖 |
| --- | --- | --- |
| `src/lib/liveEventsClient.js` | 载荷清洗、东京日期键、状态推导与缓存 | `Intl`、`URL`、调用方传入的 storage |
| `src/lib/calendarMonth.js` | UTC 日期工具，挂载月视图和议程 | `@fullcalendar/core`、`daygrid`、`list` |
| `src/lib/activityCenterState.mjs` | 解析 URL 状态、求日期区间、过滤往期 | `readActivityState`、`activityRange`、`transitionActivity`、`pastActivities` |
| `src/lib/activityClient.js` | 获取活动、缓存、卡片、曝光与 ICS | `getActivities`、`cachedActivities`、`activityCard`、`nextDeadline`、`trackActivity`、`observeActivities` |
| `src/scripts/liveEvents.js` | 直播组件轮询，按访客和东京时间显示最多 4 条 | `liveEventsClient.js`、`loadingStatus.mjs` |
| `src/scripts/eventsCalendar.js` 与 `src/scripts/communityCalendar.js` | 加载官方事件和社区日历数据，联动网格及列表 | `CalendarMonth.astro`、`calendarMonth.css`、`calendarMonthRange` |
| `src/scripts/activityCenter.js` | 独立活动中心，管理来源、月份、视图、选中日、筛选和请求状态 | `initActivityCenter`、FullCalendar、`activityClient.js` |
| `functions/_shared/communityPage.mjs` | 详情 SSR、降级模板、Markdown、安全链接、SEO 与 sitemap | `micromark`、`gfm()`、`activityPresentation.mjs`、`traditionalChinese.mjs` |

### 事件结构与时间状态

`normalizeEventsPayload(payload)` 接受数组或 `{events: [...]}`。其他结构抛出 `TypeError`，单条非法记录被丢弃，有效记录按 `Date.parse(startAt)` 升序返回。

| 输入 | 规范化规则 |
| --- | --- |
| `id`、`title` | ID 转字符串，缺省以开始时间和索引组合。标题去除首尾空白，空标题丢弃该条 |
| `artist`、`location` | 字符串去除首尾空白，其他值转为空字符串 |
| `startAt`、`endAt` | `startAt` 不可解析时丢弃该条，`endAt` 不可解析时改为 `undefined` |
| `allDay`、`status` | 仅布尔 `true` 表示全天。状态保留 `live`、`upcoming`、`ended`、`cancelled`，其他取 `upcoming` |
| `url` | `isSafeHttpUrl()` 接受 `http:`、`https:`，非法值清空 |

`resolveEventStatus(event, now)` 首先保留 `cancelled`，无效开始时间返回 `upcoming`。全天事件以 `getJapanDateKey` 比东京当天，未来、当天、过去对应 `upcoming`、`live`、`ended`。定时事件在开始前为 `upcoming`，在 `[startAt, liveUntil)` 为 `live`，此后为 `ended`。`liveUntil` 取有效的 `endAt` 或开始后 `LIVE_STATUS_DEFAULT_DURATION_MS`（六小时）。活动卡片使用独立的 `ongoing`、`ended`、`cancelled`、`postponed` 徽章。日程 `kind` 为 `timed`、`allDay` 或 `undated`，影响日期展示与日历订阅。

### 时间工具与缓存

`LIVE_EVENTS_TIME_ZONE` 为 `Asia/Tokyo`。`getJapanDateKey` 用 `Intl.DateTimeFormat('en-CA')` 的日期分量组装 `YYYY-MM-DD`，`getEventDateKey` 对 `startAt` 应用该规则。`formatEventTime` 输出东京 `HH:mm`，全天显示 `allDayLabel`。`formatEventDateTime` 可指定时区并带月日。`getVisitorTimeZone` 缺省回退 `UTC`，`formatUtcOffset` 输出 `GMT±HH:MM`。`buildEventsUrl` 去除基地址末尾的斜杠并追加 `/v1/events`，仅传非空查询值。

| 维度 | 直播缓存 | 活动中心缓存 |
| --- | --- | --- |
| 键 | `kamitsubaki-live-events:v1` 加编码后的 `apiBase`、`locale`、`date`，尾斜杠不影响命中 | `activity-center:v1:*` |
| 写入 | `writeLiveEventsCache` 存 `{version: 1, savedAt, events}`，异常返回 `false` | `getActivities` 成功后存快照，最多 24 条，最长 24 小时 |
| 读取和降级 | `readLiveEventsCache` 校验版本、时间及事件行。损坏、缺失或不可访问返回 `null` | 非 `AbortError` 时尝试旧快照，缓存命中带 `{stale: true, available: true, fetchedAt}` |

1. 小组件先读缓存再请求 API。成功后规范化并刷新；请求失败时复用快照，未命中则清空列表并显示错误。
2. 在 `finally` 恢复 `LIVE_EVENTS_POLL_INTERVAL`（30 秒）的调度。页面隐藏时暂停。

### 日历渲染

日期运算以 UTC 正午 `T12:00:00Z` 为锚点。`addCalendarDays` 按 86400000 毫秒增减并取 ISO 日期。`shiftCalendarMonth` 对月首使用 `setUTCMonth`。`calendarMonthRange` 默认覆盖当月，`includeOutside` 为真时按 `weekStartsOn` 补齐，返回起始日到第 42 天的闭区间 `{from,to}`。

1. `CalendarMonth.astro` 为官方视图输出 `[data-events-calendar-grid]`，为社区日历输出 `[data-calendar-grid]`。活动中心自己的 `[data-activity-native]` 由 `activityCenter.js` 挂载。
2. `eventsCalendar.js` 请求 `from/to` 数据，清洗后将事件映射为 `{id, startDate, endDate}`，日期取东京日期键。网格与列表共享选中日期。
3. `renderCalendarMonth` 懒加载 core 和 daygrid，并在 `generation` 已变化或容器离开 DOM 时退出。每个日期按 `groupId` 或 `id` 去重，绘制带 `aria-pressed` 和 `aria-label` 的按钮、最多两条预览以及 `+N` 余量。
4. 月视图用 `timeZone:'UTC'` 和 `initialView:'dayGridMonth'`，关闭工具栏、内置星期表头、导航和编辑，保持六周。再次渲染走 `batchRendering`、`setOption`、`gotoDate`。销毁时递增 `generation`、断开 `IntersectionObserver`、销毁 Calendar 并清除 WeakMap 条目。
5. `renderCalendarAgenda` 使用独立的 `agendaInstances`，按是否存在 `selected` 选择 `listDay` 或 `listMonth`，同日同组聚合为全天事件，`extendedProps` 传入 `{group, day}` 供 `renderEntry` 绘制。

### 活动中心状态与查询范围

| 字段 | 约束 |
| --- | --- |
| `source`、`month` | `official` 或 `community`，取选项默认值。月份必须匹配有效的 `YYYY-MM`，否则取今天所在月 |
| `view`、`range` | `calendar` 或 `agenda`，移动端默认议程。范围接受 `next`、`deadline`、`past`，默认 `month` |
| `date`、`deadlines`、`pastOffsetDays` | `date` 只接受 `YYYY-MM-DD` 形式，`deadlines=0` 关闭截止日期。偏移在 0 至 36500 之间取安全整数，再向下对齐到 365 的倍数 |

| 模式 | 查询日期范围 |
| --- | --- |
| `past` | `today-365-pastOffsetDays` 到 `today-pastOffsetDays-(pastOffsetDays?1:0)`。逐次回看走相邻窗口 |
| `month` 有关键词 | `today-270` 到 `today+90`，查询交给后端过滤 |
| `next`、`deadline` | `today` 到 `today+29` |
| 默认 `month` | 月首前补到周一，结束为 `from+41` |

`transitionActivity` 返回状态副本。`calendar` 恢复月视图，`agenda` 保留选中日，`today` 选中今天，`prev` 和 `next-month` 平移月份，`older` 将往期偏移加 365 并封顶。切换至其他范围时恢复议程并清零偏移。`pastActivities` 排除无日期、已取消和延期项。全天按截止日、定时按 `endAt` 和当地日期判断是否结束。按 ID 去重后检查结束日是否落在区间，按结束日和结束时刻降序、ID 升序。

### 社区详情与动态 sitemap

`functions/[locale]/community/activities/[id].js` 将 `apply` 和 `read` 交给 `env.ASSETS.fetch`，其余交给 `renderCommunityPage(context, 'activity')`。系列入口 `series/[id].js` 仅将 `read` 视为静态资源。

| 环节 | 规则 |
| --- | --- |
| 参数和 API | 五语白名单，ID 限小写 ASCII 字母、数字和短横线，最长 100。基址依次取 `COMMUNITY_API_URL`、`PUBLIC_COMMUNITY_API_URL`、`https://api.kamitsubaki.wiki` |
| 获取和降级 | 以 `Accept: application/json` 请求活动或系列，超时 10 秒，校验 `kind`、`title`。404 提供返回目录，503 另外提供重试链接 |
| 正文与元数据 | `micromark`、`gfm()`、`gfmHtml()`，禁用危险 HTML 和协议。外链加 `noopener noreferrer`，链接走 `safeActivityUrl`。繁中用 `convertChineseValue`。模板更新 `data-community-document`、`data-community-content`、canonical、OG、Twitter、hreflang、`WebPage` JSON-LD |
| 日程点和链接 | 系列日程点把定时 `startAt` 写入 `data-community-local-time`。整合 `doc.links`、`doc.sourceUrl`、`doc.organizerUrl` 和可用的系列链接。活动须有 `data.points` 且日程类型非 `undated` 才生成单项 ICS |

`articleSitemap` 请求 `/api/articles/sitemap`，最多 100 页。文章 ID 最长 120，源语言限 `zh`、`ja`、`en`，忽略非法行。中文条目展开为三种中文。`communitySitemap` 请求 `/api/community-activities/sitemap`，最多 200 页，校验 100 字符以内的 ID 和 `activity` 或 `series` 类型，逐条展开到五种语言。两者以 `offset` 分页，`nextOffset === null` 结束，其他游标必须是严格递增的整数。合法更新日期用于 `lastmod`。失败返回 503 并禁用缓存，社区成功结果为 XML，并缓存 30 秒。

### 活动 API 与排查

| 端点 | 契约 |
| --- | --- |
| `/v1/events` | GET，`from`、`to`、`date`、`locale`。返回数组或 `{events: [...]}` |
| `/api/activity-center` 与 `/api/activity-center/metrics` | GET 返回 `{items, points, undated, cache}`，按范围、关键词、地点等筛选。曝光和点击用 POST、`credentials:'omit'`、`keepalive:true` |
| `/api/community-activities/items/{id}` 与 `/api/community-activities/series/{id}` | GET，活动或系列详情 |
| `/api/activity-center/official/items/{id}/calendar.ics`、`/api/community-activities/items/{id}/calendar.ics`、`/api/community-activities/calendar.ics` | GET，按语言或筛选条件生成官方单项、社区单项或批量订阅 |

月格无内容时检查日期区间和 `entries`。切月仍显示旧日期时检查 `gotoDate` 与 `generation`。直播状态异常时核对时区和 `endAt`；活动 API 故障时核对状态码、`COMMUNITY_API_URL`、缓存 `fetchedAt` 和 sitemap 游标。直播组件轮询，SSE 解析由 `src/lib/aiStream.mjs` 与观察者侧栏负责，详见[边缘函数与 API](/zh/docs/repowiki/edge-functions-and-apis/)。

## 地点选择器与邻里地图

### 地点目录

`src/lib/communityLocationPicker.js` 封装 Tom Select，导出 `createCommunityLocationPicker`。调用 `/api/community-activities/locations` 获取国家、分区、城市和时区信息，返回 `ready`、`set`、`read`、`destroy`。选国家后变更下级目录，城市可按关键词查找并记录如 `city:64500` 的 ID。请求使用最多 64 条的缓存、15 秒超时和搜索节流；`generation` 与 `cityGeneration` 拦截旧请求返回。失败保留输入并提供重试。提交字段按 `locationPrecision` 区分 `catalog`、`manual`、`pending`。社区群组编辑器在个人分支复用该组件。

### 邻里地图的坐标与隐私（个人分支）

客户端以 WGS84 维护视图和标记，高德适配器在 SDK 边界转换 GCJ-02。`coords.mjs` 使用 Krasovsky 1940 公式计算偏移，逆向转换最多迭代四次，范围外作恒等映射，并检查经纬度的有效范围。附近分享传 geohash 单元格（`CELL_PRECISION=7`，约 153 米），服务端记录单元格、中心、精度、时间与来源。公开摘要含 `cell`、`center`、`distanceM`、`accuracyM`、`updatedAt`、`approximate` 和 `online`。界面按量化精度显示距离，设备的原始坐标留在客户端。

`encodeGeohash` 和 `decodeGeohashCenter` 负责网格编码和中心解码，`geohashNeighbors` 取 3×3 邻域，`candidatePrefixes` 按半径选择 4、5 或 6 位前缀。`nearby_shares` 的前缀和时间索引缩小候选范围，再以 `haversineMeters` 计算距离。`/api/nearby/*` 的读取按半径筛选，分享写入在该 API 提交单元格。

### 地图适配器与同源代理（个人分支）

`src/lib/nearby/map/index.mjs` 的 `createMapController(options)` 按 `PROVIDER_MODULES`（`amap`、`tianditu`、`google`）加载地图，自动模式依配置顺序尝试。基本选项有 `container`、`theme`、`view`、`providers`、`timeoutMs`（默认 8000）、`storage`、`labels`、回调、`language` 和 `region`。加载失败通过 `MapControllerError` 回传 `code`、`provider`、`reason`、`cause`、`providersTried`、`skippedProviders`，运行期故障触发另一适配器接管。

| 接口 | 行为 |
| --- | --- |
| `getView`、`setView`、`fitBounds` | 读写 WGS84 中心和缩放。单点适配固定中心并限制缩放 |
| `setTheme`、`renderMarkers`、`setActiveCell` | 同步页面主题，按标记或聚合差异更新投影，高亮单元格 |
| `setManualPickMode`、`switchProvider`、`destroy` | 手动选点返回 WGS84。切换时更新就绪态和署名。销毁时取消动画、观察器和 SDK 监听 |
| `amap.mjs` | V2 SDK 从 `webapi.amap.com` 加载。用 `lngLatToContainer` 投影，`setMapStyle` 换肤，统一通知移动、缩放、拖拽和尺寸变化 |
| `google.mjs`、`tianditu.mjs` | Google 走 `loading=async`，使用 `OverlayView` 投影并将 `gm_authFailure` 通知控制器。天地图适配器使用瓦片层 |

高德在共享 `inflightLoad` 中先向 `AMAP_READY_PATH` 检查是否就绪。204 后设置 `window._AMapSecurityConfig.serviceHost`，再加载 SDK。Pages 入口 `functions/_AMapService/[[path]].js` 委托给 `src/lib/nearby/amapService.mjs` 的 `handleAmapService`。代理接受同源 GET、路径白名单以及唯一匹配 `AMAP_JS_KEY` 的参数。服务端使用 `AMAP_SECURITY_CODE` 填充 `jscode`，手动处理重定向，使用 8 秒超时，移除响应 Cookie，并返回 `no-store`。健康检查只验证就绪。浏览器用 `PUBLIC_AMAP_KEY`，遗留 `PUBLIC_AMAP_SECURITY_CODE` 在构建时由 `excludeLegacyMapSecret` 移除。

### 群组目录与审批（个人分支）

`src/lib/communityGroups/` 的 `client.mjs` 生成 `/api/community-groups` 基址，`http.mjs` 管 CORS、路径、身份、错误与数据库可用性，`service.mjs` 集中 SQL。 `list` 负责状态、NFKC 搜索、总量和游标，`facets` 按国家、行政区和城市聚合，`getItem` 取公开记录。编辑操作走 `save`，评审用 `reviewList`、`reviewDetail`、`decide`、`reply`，写入带版本守卫和操作去重。

`community_groups` 表按 `status`、`source_locale`、`translations_json`、平台/邀请标识、加入方式、地点层级、标签、关联实体和验证时间组织记录。状态包括 `published`、`stale`、`archived`。列表以 `facets` 的国家 → 分区 → 城市为导航。行政区数据位于 `public/maps/community-groups/cn.json` 与 `jp.json`。修订、评审版本、事件、消息及上报记录各用支撑表存储。上报代理使用短时 HMAC 标识，服务端去重和限流后更新 `stale_reports_count`。领域错误包括 `version_conflict`、`duplicate_group`、`rate_limited`、`origin_not_allowed` 与 `unauthorized`。

### 运行配置与排查（个人分支）

`nearby-service/worker.mjs` 使用 D1，地图代理走 `handleAmapService`，群组使用 `COMMUNITY_GROUPS_DB` 并回退 `NEARBY_DB`。`scripts/nearby-dev-server.mjs` 复用 HTTP 处理器与数据适配层，使用 `node:sqlite`，默认监听 `127.0.0.1:8788` 并用 `.local/nearby-dev.sqlite`。启动读入 `NEARBY_DEV_HOST`、`NEARBY_DEV_PORT`、`NEARBY_DEV_DATABASE`，应用 `nearby-service/migrations/0001_nearby.sql` 并初始化群组 schema。`pnpm nearby:dev` 启动服务，`pnpm nearby:dev:seed` 加载演示数据。Astro 在 `NEARBY_DEV_SERVER=1` 时代理地图请求。

| 症状 | 排查 |
| --- | --- |
| 代理返回 403/503 | 检查基址、站点来源、`AMAP_JS_KEY` 与服务端 `AMAP_SECURITY_CODE` 配置。正常就绪返回 204 |
| 地图空白或坐标偏移 | 检查容器尺寸、`providersTried`、SDK 授权和回退。核对坐标转换只在适配器边界执行 |
| 群组为空或启动失败 | 核对地点目录、已发布修订、SQLite 迁移、D1 数据库 ID 和绑定名。跨域配置查 `NEARBY_ALLOWED_ORIGINS` |

线上与本地环境的构建差异见[构建与质量工具链](/zh/docs/repowiki/build-and-quality-toolchain/)。
