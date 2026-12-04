# 地图服务调研（高德 AMap JS API 2.0 / Google Maps JS API / 天地图 JS API 4.0 / MapKit JS）

本文保留 2026-11-15 的调研记录。当前高德接入已改用同源代理，请按 [Nearby 部署说明](README.md#10-地图-key-申请与配置) 配置服务端安全密钥。

- 首次抓取：**2026-11-15 19:31–19:45**（Asia/Hong_Kong）；高德补充调研：**2026-11-15 20:54–21:10**。
- 调研者：map-provider（共享任务 task-1；高德扩展为后续需求）。
- 本文只记录**实际抓取到的官方文档内容**与**实际执行过的网络探测**；推断或团队决策会明确标注。
- 对应的实现：`src/lib/nearby/map/**`（契约见 `.local/nearby-team/CONTRACT.md` §5），测试：`tests/nearby-map-*.test.mjs`。

## 0. 测试环境与边界（重要）

- 本机：Windows，Node **v24.12.0**，工作目录 `F:\kamitsubaki-wiki-site`。
- **所有网络探测都经过本机 HTTP 代理 `http://127.0.0.1:7897`**（`HTTPS_PROXY` / `HTTP_PROXY`），另做了少数"显式清除代理"的对照。不是中国大陆真实网络，也不是海外真实网络。
- 代理是开发用本地代理，可能命中缓存或走不同出口；因此下面的状态码/耗时**只能证明"本机经该代理时该 URL 可达"**，不能证明任何地区的真实用户可达性。
- 未做真实浏览器渲染（无有效天地图 tk / Google key / 高德 key+安全密钥），SDK 的"能加载出瓦片、能鉴权成功、暗色观感"均**未验证**。
- 未写入任何真实 key；探测用的 `tk=TEST` / `key=TEST` 是占位值。高德 `key=TEST` 的脚本响应体只有一句 `window.console.log("<AMap JSAPI> Error key!")`（即占位 key 无法真正加载 SDK）。
- **真实 key 已由 Lead 通过页面环境变量提供**（`PUBLIC_GOOGLE_MAPS_KEY` / `PUBLIC_AMAP_KEY` / `PUBLIC_AMAP_SECURITY_CODE` / `PUBLIC_TIANDITU_KEY`，本地 `.env.local` 不提交）；**本文档不记录任何真实 key**。本调研阶段的文档抓取与 fake SDK 测试**没有使用真实 key**；后续 Lead 已用真实 key 在本机 Chrome 中加载高德底图并单独创建 Google Map（见 `docs/nearby/VERIFICATION.md` 的浏览器验证节），但真实生产域名白名单、配额、中国大陆/海外网络与真实内容准确性**仍未验证**。
- 天地图文档站有 WAF：无浏览器 UA 的 `curl` 请求 `http://lbs.tianditu.gov.cn/api/js4.0/guide.html` 返回 **HTTP 418「访问被拦截」**；加浏览器 UA 后返回 200。下文结论均来自加 UA 抓取到的页面。
- 高德文档已迁移到新域名 `mapsplatform.opnavi.com`（`https://lbs.amap.com/sitemap.xml` 的 `<loc>` 指向它），旧域名 `lbs.amap.com/api/javascript-api-v2/**` 仍可访问；两边内容一致时下文只列其一。部分高德文档页经代理时偶发 TLS 握手失败（curl 35），重试后成功，记为环境问题。

## 1. 结论摘要（三段严格分开）

| 服务 | 地图数据覆盖 | SDK 能力（官方文档可见） | 本机经 127.0.0.1:7897 代理的实际可达性 | 未验证 |
| --- | --- | --- | --- | --- |
| 高德 AMap JS API 2.0 | 面向中国大陆的地图与导航服务（官方定位）；**海外覆盖清单本次未抓到，未验证** | 有 Map / Marker / MarkerClusterer / Bounds；`_AMapSecurityConfig` 安全密钥；`amap://styles/dark` 等内置样式；`setZoomAndCenter`/`setBounds`/`lngLatToContainer`/`containerToLngLat`；`map.destroy()` | `webapi.amap.com/maps?v=2.0&key=TEST` **200**（经代理 0.14s；本机直连也 200 0.18s）；文档 200 | 真实 key + 安全密钥下鉴权/瓦片/GCJ 精度/暗色观感/大陆与海外真实网络 |
| Google Maps JS API | 官方 Map coverage details 页存在 `CN China` 行，部分能力为"近似/有限"（表结构与列名未能从页面文本完整还原）；大陆实际可用性与合规性**未验证** | 有 AdvancedMarkerElement（需 map ID）、官方 `colorScheme` 深色模式、独立 `@googlemaps/markerclusterer` 包；legacy `Marker` 自 v3.56 起 deprecated | `maps.googleapis.com` SDK 脚本 **200**（10.24s，经代理）；直连（不走代理）**20s 超时**（curl 28） | 真实 key/限制下鉴权、真实浏览器行为、中国大陆真实网络 |
| 天地图（Tianditu）JS API 4.0 | 官方定位为"国家地理信息公共服务平台"，境内覆盖是最明确的单一服务；境外/海域覆盖与精度**未验证** | 有 Map / Marker / Icon / MarkerClusterer / CoordinatePickup / Control.Copyright；无官方暗色底图（见 §2.6） | `api.tianditu.gov.cn` SDK 脚本 **200**（0.49s）；文档站 200（需浏览器 UA） | 真实 tk 下瓦片加载、暗色滤镜观感、境内/境外真实网络 |
| MapKit JS（仅调研，不实现） | Apple 地图数据覆盖按地区；中国大陆数据来源/可用性**未验证** | 需要 Apple Developer 账号的 Maps token；官方推荐 `cdn.apple-mapkit.com/mk/x/mapkit.core.js` + `data-token` 加载 | CDN `cdn.apple-mapkit.com/mk/5.0.0/mapkit.js` **200**（经代理）；未测试 token 初始化 | 无 token、无浏览器验证；不实现 |

**产品策略（用户明确要求，不是供应商覆盖结论）**：
- **海外默认 Google Maps**，**中国大陆（`region.country === 'CN'`，页面来自 `/api/nearby/me` 的 `region.country`）默认高德 AMap**；加载失败/超时自动回退另一家（页面按地区传入 `providers` 顺序，控制器按序尝试）。
- **天地图作为可选的第三回退**（配置了 `PUBLIC_TIANDITU_KEY` 时才出现在候选里；`MAP_PROVIDERS` 目录顺序 `['amap','google','tianditu']`，实际优先级仍由页面传入数组决定）。
- 任意时刻只加载一套 SDK；失败 provider 当日不再重试（`sessionStorage`）；全部失败或无可用 key 时页面降级到列表 + 重试入口。

## 2. 天地图 JavaScript API 4.0

### 2.1 官方文档抓取记录

| 文档 | URL | 抓取日期 | 结果 | 关键内容 |
| --- | --- | --- | --- | --- |
| 入门指导 | `https://lbs.tianditu.gov.cn/api/js4.0/guide.html` | 2026-11-15 | 200（浏览器 UA） | "天地图 JavaScript API 4.0 … 支持 HTTP 和 HTTPS，免费对外开放，可直接使用。使用 API 之前，需要申请应用 Key。" |
| 代码示例（引入 SDK） | `https://lbs.tianditu.gov.cn/api/js4.0/codeDemo/code4.html` | 2026-11-15 | 200 | `<script src="http://api.tianditu.gov.cn/api?v=4.0&tk=您的密钥" type="text/javascript"></script>` |
| 初始化示例 | `…/codeDemo/code5.html` ~ `code7.html` | 2026-11-15 | 200 | `var map=new T.Map('mapDiv');`、`new T.LngLat(116.40969,39.89945)`（**经度在前**）、`map.centerAndZoom(lnglat,12)` |
| 类参考·Map | `https://lbs.tianditu.gov.cn/api/js4.0/pages-class/Map.html` | 2026-11-15 | 200 | 见 §2.2 / §2.3 / §2.7 |
| 类参考·MapOptions | `…/pages-class/MapOptions.html` | 2026-11-15 | 200 | `projection` 默认 `"EPSG:900913"`（墨卡托），支持 `"EPSG:4326"`（大地平面） |
| 类参考·MarkerClusterer | `…/pages-class/MarkerClusterer.html` | 2026-11-15 | 200 | 原生聚合组件（见 §2.5） |
| 类参考·CoordinatePickup | `…/pages-class/CoordinatePickup.html` | 2026-11-15 | 200 | 原生鼠标取点组件 `addEvent()/removeEvent()` |
| 类参考·Control.Copyright | `…/pages-class/Control.Copyright.html` | 2026-11-15 | 200 | 版权控件 `addCopyright(copyright)`（见 §2.4） |

> 类参考页是每类一页的 iframe，目录数据来自 `https://lbs.tianditu.gov.cn/js/initTree.js`（2026-11-15 抓取），其中确认 4.0 存在 `MarkerClusterer`、`CoordinatePickup`、`CloudMarkerCollection`、`GridlineLayer` 等组件类。

### 2.2 加载与鉴权

- 加载方式：一个 `<script>`，URL 为 `https://api.tianditu.gov.cn/api?v=4.0&tk=<KEY>`（官方示例写的是 `http://`，指导页明确"支持 HTTP 和 HTTPS"，本项目统一用 **https**，避免混合内容）。
- 鉴权：URL 上的 `tk` 即应用 Key，需先申请；未见其它签名/token 机制。
- 类参考 `Map` 构造：`Map(container:String|HTMLElement[, opts:MapOptions])`；必须先 `centerAndZoom` 才能做其它操作。本项目传入 DOM 元素。
- 依赖的类参考方法（已抓取）：`getCenter/getZoom/getBounds/getSize`、`centerAndZoom/panTo/setZoom/setViewport/getViewport`、`lngLatToContainerPoint/containerPointToLngLat`、`addOverlay/removeOverlay`、`addControl/removeControl`、`getPanes`；事件 `click/dblclick/contextmenu/mousemove/moveend/zoomend/load/resize/...`（事件参数含 `{type,target,lnglat,containerPoint}`）。

### 2.3 坐标系

- 文档使用 `T.LngLat(lng, lat)`（**经度在前**），默认投影 `EPSG:900913`（Web Mercator），可选 `EPSG:4326`；文档**未提及 GCJ-02 偏移**。
- 契约决定：统一 WGS84 经纬度直传，不做 GCJ-02 偏移；天地图公开服务采用 CGCS2000，与 WGS84 在城市尺度差异可忽略（**此句是团队决策/领域假设，官方页面本次未能抓到明确文字，列为待验证项**）。
- 实现：`tianditu.mjs` 中 `new sdk.LngLat(lng, lat)`，投影保留 SDK 默认。

### 2.4 署名（必须保留）

- 官方类参考有 `Control.Copyright`（可添加自定义版权信息，含 id/content/bounds），说明版权控件是公开 API。
- **实测取到的 4.0 SDK 会默认自动注入版权控件**：从 `https://api.tianditu.gov.cn/api?v=4.0&tk=TEST`（2026-11-15 抓取）的脚本中可见默认版权控件 `T.Control.fI`，位置 `bottom-left`，内容为天地图 `logo.png` + 文本 **`GS (2026) 4921号 - 甲测资字11110974`**，并由 `T.Map.n({cE:!0})` 默认添加。
- 本项目处理：**不删除、不遮挡** SDK 自带版权控件；页面在地图下方另有一行署名 `© 天地图`（`attribution` 返回值），满足"署名可见"。
- 注意：上述 `GS (2026) 4921号` 是运行时脚本注入的审图号，天地图可能随底图更新变化；这是"取 SDK 当时的值"，不是我们写死的结论。生产上线前建议由运营侧核对当期审图号。

### 2.5 聚合能力

- 4.0 **原生提供** `T.MarkerClusterer`（类参考 2026-11-15）：
  - 构造 `MarkerClusterer(map:Map, opts:MarkerClustererOptions)`；
  - 方法 `addMarker/addMarkers/removeMarker/removeMarkers/clearMarkers/getMarkers/getClustersCount/getGridSize/setGridSize/getMaxZoom/setMaxZoom/getStyles/setStyles/getMinClusterSize`；
  - 选项：`markers`、`styles`（图标/文字/`range`）、`girdSize` 默认 **60**（单位：像素）、`maxZoom`。
- 本项目**没有**用原生 `MarkerClusterer`：契约要求跨 provider 统一的"头像圆标 + 离线灰阶 + 人气单元聚合"，因此聚合数据来自服务端 geohash 单元（`clusters: {cell, center, count, onlineCount, ids}`），由控制器统一渲染 DOM 标记。原生组件作为**后续可选优化**记录在此（需 key 实测）。

### 2.6 暗色支持（结论：无可靠官方暗色底图）

- 类参考 `Map.setStyle(style:String)` 的说明写"分别为 black，indigo"，看起来像官方暗色样式。
- 但**实际交付的 4.0 脚本**（2026-11-15 抓取）中检索不到 `indigo` 的任何实现（仅有 `T.w.a` 一类远程样式 URL 的通用机制），故不能依赖该文档描述。
- 本项目实现：给**底图瓦片层** `map.getPanes().tilePane` 加 CSS `filter: invert(1) hue-rotate(180deg) brightness(.92) contrast(.9) saturate(.85)`；`getPanes().tilePane` 是文档 `Map.getPanes()` 的公开返回，SDK 内部 `Control.DataSources` 也用它。
- 关键点：标记层是 SDK 容器的**兄弟节点**（`index.mjs` 的 `nearby-map-overlay`），因此滤镜只影响底图瓦片，**不影响头像、离线徽标、自己标记、聚合数字**，也不影响版权/缩放控件（它们在另一个 pane）。
- 未验证：滤镜后的观感（无 key、无真实浏览器）。若后续拿到 key，建议在亮/暗两主题下人工核对一次。

### 2.7 本项目对天地图的实现映射

| 契约能力 | 天地图实现 |
| --- | --- |
| 加载/超时 | 动态插入 `<script src="https://api.tianditu.gov.cn/api?v=4.0&tk=...">`，`onload` 检查 `T.Map`，超时默认 8s（`DEFAULT_TIMEOUT_MS`），失败抛 `map_unavailable` 并清理 script |
| view | `centerAndZoom` / `panTo` / `setZoom` / `getCenter` + `getZoom` |
| fitBounds | `setViewport(LngLat[])`；单点用 `centerAndZoom(point, min(maxZoom,18))`；4.0 无 padding 参数，用 `setZoom(maxZoom)` 夹紧近似 |
| 标记投影 | `map.lngLatToContainerPoint(LngLat)` → DOM 绝对定位 |
| 手动选点 | `map.on('click', e => e.lnglat)` → `onPick({lat,lng})`（客户端） |
| 主题 | `getPanes().tilePane` CSS filter（底图），标记层不受影响 |
| 署名 | 保留 SDK 版权控件；`attribution='© 天地图'` |
| 销毁 | 解绑全部事件；4.0 无文档化 dispose，尝试 `destroy()/remove()` 兜底 |

## 3. 高德地图 AMap JavaScript API 2.0

### 3.1 官方文档抓取记录

| 内容 | URL | 抓取日期 | 结果 | 关键内容 |
| --- | --- | --- | --- | --- |
| 加载 JS API 2.0 / 安全密钥 | `https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/abc/load` | 2026-11-15 | 200 | 先 `window._AMapSecurityConfig = { securityJsCode: '...' }`，再 `<script src="https://webapi.amap.com/maps?v=2.0&key=..."></script>`；也给出 `&callback=onLoad` 变体与动态创建 script 的写法 |
| 安全密钥使用（旧站同主题） | `https://lbs.amap.com/api/javascript-api-v2/guide/abc/prepare` | 2026-11-15 | 200 | "2021年12月02日以后申请的 key 需要配合安全密钥一起使用"；推荐代理服务器转发安全密钥，明文方式仅便于开发 |
| 地图状态方法 | `https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/map/state` | 2026-11-15 | 200 | `setCenter()`/`getCenter().toJSON()`、`setZoom(13)`（**缩放范围 [2,20]**）/`getZoom()`、`setZoomAndCenter(zoom, center)`、事件 `moveend`/`zoomend` |
| 经纬度与 Bounds | `https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/abc/basetype` | 2026-11-15 | 200 | `new AMap.LngLat(110,20)`；`new AMap.Bounds(southWest, northEast)`；`map.setBounds(bounds)` |
| 容器坐标 ↔ 经纬度 | `https://lbs.amap.com/api/javascript-api-v2/guide/transform/convert` | 2026-11-15 | 200 | `map.containerToLngLat(pixel)`、`map.lngLatToContainer(lnglat)`（鼠标点击取点常用） |
| 地图样式 | `https://lbs.amap.com/api/javascript-api-v2/guide/map/map-style` | 2026-11-15 | 200 | 初始化 `mapStyle` 或 `map.setMapStyle()`；内置样式表：`normal`、**`dark`（幻影黑）**、`light`（月光银）、`whitesmoke`、`fresh`、`grey`、`graffiti`、`macaron`、`blue`、`darkblue`、`wine` |
| 生命周期 / 销毁 | `https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/map/lifecycle` | 2026-11-15 | 200 | `map.on(...)`、`map.off(...)`、**`map.destroy()`**（销毁地图并清空容器） |
| 地图事件（点击经纬度） | `https://lbs.amap.com/api/javascript-api-v2/guide/map/map` | 2026-11-15 | 200 | `map.on("click", handler)`，`e.lnglat.getLng()/getLat()`；`map.off('click', handler)` |
| MarkerClusterer 参考 | `https://mapsplatform.opnavi.com/api/maps-javascript-api/reference/amap-marker/markercluster` | 2026-11-15 | 200 | 高德有原生聚合组件；本项目仍用服务端 geohash 单元 + 统一 DOM 标记（同天地图理由） |
| 获取 key / 应用管理 | `https://lbs.amap.com/api/webservice/guide/create-project/get-key` | 2026-11-15 | 200 | 页面主体含登录/动态渲染内容；正文未出现"域名白名单"明文（见 §3.2） |
| 坐标体系 FAQ | `https://lbs.amap.com/faq/search?s=坐标转换` | 2026-11-15 | 200 | "国家测绘局规定，中国互联网地图必须使用至少加密一次的 **GCJ-02** 坐标"；"高德地图返回高德坐标系（GCJ-02 坐标系）"；Web 服务坐标转换的 `coordsys` 可选 `gps;mapbar;baidu;autonavi` |

### 3.2 加载、安全密钥与 key 校验

- 官方顺序：**先**设置 `window._AMapSecurityConfig = { securityJsCode }`，**再**加载 `https://webapi.amap.com/maps?v=2.0&key=<KEY>`；2021-12-02 之后申请的 key 必须配合安全密钥。官方推荐"代理服务器转发安全密钥"（更安全），本项目按需求先在 Web 端明文注入（页面从 `PUBLIC_AMAP_KEY` / `PUBLIC_AMAP_SECURITY_CODE` 传入，源码/测试/文档均不写真实值），代理方案列为后续安全加固项。
- 本项目实现：`providers` 增加 `{id:'amap', key, securityCode}`；`isConfigured` 只要求 key（页面据此决定是否出现 AMap 候选），`load()` 内再校验 `securityCode`，缺失时抛结构化 `map_unavailable`（`reason:'missing_security_code'`），由控制器记为 provider 失败并回退下一家，而不是用无效 key 假装加载。
- 加载 URL 支持 `callback`（官方示例 `&callback=onLoad`），本项目用唯一 callback 名 + `script.onload` 双保险；8s 默认超时（`DEFAULT_TIMEOUT_MS`），超时/失败移除 `<script>` 并清理全局 callback。占位 `key=TEST` 实测只返回 `console.log("<AMap JSAPI> Error key!")`，真实鉴权**未验证**。
- 高德控制台的 **Web 端 key 域名白名单**：本次抓取到的官方文档页未给出独立条款明文（`https://lbs.amap.com/api/webservice/guide/create-project/get-key` 2026-11-15 返回 200，但页面主体需登录/动态渲染；`https://lbs.amap.com/faq/search?s=域名白名单` 2026-11-15 返回 200，FAQ 结果为前端渲染，未取到正文）。域名白名单属于控制台 key 配置项，上线前必须登录控制台为本站域名（`kamitsubaki.wiki` 及预览域名）配置白名单；**具体规则与是否强制未验证**。
- 页面侧（Lead 已接入）只在 `amapKey && amapSecurityCode` 同时存在时才把 AMap 放进 `providers`（`src/scripts/nearbyPage.js`）；控制器仍保留"缺安全密钥 → provider 失败 → 回退"的校验路径，供其它调用方使用。

### 3.3 坐标系（重点：AMap=GCJ-02，站点=WGS84）

- 官方 FAQ 明确高德使用 **GCJ-02**，并说明国家测绘局要求中国互联网地图至少加密一次；高德**不提供** GCJ-02 → GPS 的反向官方接口。因此本项目自行实现标准公开算法（`src/lib/nearby/map/coords.mjs`，无第三方依赖）。
- 边界规则：**WGS84 只存在于适配层之外**。AMap adapter 内部做 `WGS84 → GCJ-02` 传入 SDK，SDK 返回的 `getCenter()`/`click.lnglat` 做 `GCJ-02 → WGS84` 后再交给控制器/页面；**GCJ-02 不会写入页面状态、`/api/nearby/*` 请求、sessionStorage/localStorage 或事件 detail**。Google / 天地图仍全程 WGS84。
- 转换算法：标准 eviltransform 公式（Krasovsky 1940 椭球 + GCJ-02 偏移）；`gcj02ToWgs84` 用 4 次迭代反解（往返误差 < 1e-7 度，约厘米级，测试覆盖）。中国境外（bbox 外）两向转换恒等，保证海外用户走 AMap 兜底时不会偏移。
- 各接口的转换点：

| 契约能力 | AMap 实现（内部转换） |
| --- | --- |
| `project(point)` | WGS84 → GCJ-02 → `map.lngLatToContainer(new AMap.LngLat(lng,lat))` |
| `setView(view)` | WGS84 → GCJ-02 → `map.setZoomAndCenter(zoom, lngLat, !animate, 0)` |
| `getView()` | `map.getCenter()`（GCJ-02）→ WGS84；`map.getZoom()` |
| `fitBounds(points)` | 所有点 WGS84 → GCJ-02 后取 min/max，`new AMap.Bounds(SW, NE)` + `map.setBounds()`，再按 `maxZoom` 夹紧 |
| 手动选点 | `map.on('click', e)` 的 `e.lnglat`（GCJ-02）→ WGS84 后回调 `onPick({lat,lng})` |
| 标记渲染 | 控制器只传 WGS84；adapter 投影时转换，故 DOM 标记无需感知 GCJ-02 |

### 3.4 主题（官方内置暗色）

- 官方内置样式含 `amap://styles/dark`（幻影黑）与 `amap://styles/normal`；初始化用 `mapStyle`，之后用 `map.setMapStyle()`。
- 本项目：`setTheme('dark')` → `map.setMapStyle('amap://styles/dark')`；`light` → `amap://styles/normal`。**不需要重建地图实例**（与 Google 的初始化专属 `colorScheme` 不同）。
- 标记层仍是 SDK 容器的兄弟节点，不受底图样式影响；无需额外 CSS 滤镜。

### 3.5 署名 / logo

- 高德 JS API 地图会自带高德 logo/版权信息；本项目**不遮挡、不删除**，`attribution` 返回 `© 高德地图` 由页面显示在地图旁。
- 本次未抓到"必须展示 logo/版权"的具体条款页面（官方使用规范条款待核对，列为未验证项）。

### 3.6 覆盖

- 高德是面向中国大陆的地图/导航服务商；官方文档本次未给出海外覆盖清单，**海外覆盖与精度未验证**。
- 这与产品策略一致：**大陆默认 AMap，海外默认 Google**；但"某地区一定能/不能访问/一定有数据"的结论本次都**未验证**（本调研未使用真实 key、无真实地区网络）。

### 3.7 本项目对高德的实现映射

| 契约能力 | AMap 实现 |
| --- | --- |
| 加载/超时 | 先设 `_AMapSecurityConfig`，再插 `<script src="https://webapi.amap.com/maps?v=2.0&key=...&callback=...">`，callback + onload 双保险，8s 超时后清理 script/callback，失败抛 `map_unavailable` |
| 主题 | `setMapStyle('amap://styles/dark' \| 'amap://styles/normal')`（支持运行时切换） |
| 标记投影 | `map.lngLatToContainer`（WGS84→GCJ-02 内部转换） |
| fitBounds | `AMap.Bounds` + `setBounds`，再夹紧 `maxZoom`（`setBounds` 无 padding 参数，文档限制） |
| 手动选点 | `click` 事件 `e.lnglat` → GCJ-02→WGS84 后回调 |
| 事件 | `moveend` / `zoomend` / `resize` → 标记层重新投影 |
| 销毁 | `map.off(...)` 全部事件 + `map.destroy()` + 移除点击监听 |
| 署名 | SDK 自带 logo/版权保留；`attribution='© 高德地图'` |

## 4. Google Maps JavaScript API

### 4.1 官方文档抓取记录

| 文档 | URL | 抓取日期 | 页面自身 "Last updated" | 关键内容 |
| --- | --- | --- | --- | --- |
| Load the Maps JS API | `https://developers.google.com/maps/documentation/javascript/load-maps-js-api?hl=en` | 2026-11-15 | 2026-11-09 UTC | 直接 script 加载示例：`https://maps.googleapis.com/maps/api/js?key=YOUR_API_KEY&loading=async&callback=initMap`；另有动态 import 与 `@googlemaps/js-api-loader` |
| Map color scheme | `.../javascript/mapcolorscheme?hl=en` | 2026-11-15 | 2026-11-09 UTC | `google.maps.colorScheme` 支持 `LIGHT/DARK/FOLLOW_SYSTEM`；**只能在初始化时设置**，实例化后再设置无效；Map ID 自定义样式只兼容浅色 |
| Advanced markers | `.../javascript/advanced-markers/overview?hl=en` | 2026-11-15 | 2026-11-09 UTC | `AdvancedMarkerElement` 需 **map ID**（可用 `DEMO_MAP_ID`），raster/vector 均支持 |
| HTML markers | `.../javascript/advanced-markers/html-markers?hl=en` | 2026-11-15 | — | AdvancedMarker 可用自定义 HTML/CSS 内容、可点击、可无障碍 |
| Marker clustering | `.../javascript/marker-clustering?hl=en` | 2026-11-15 | — | 聚合使用独立包 `@googlemaps/markerclusterer`（NPM 或 unpkg CDN），配合 `AdvancedMarkerElement` |
| Error handling | `.../javascript/error-handling?hl=en` | 2026-11-15 | — | 错误类 `MapsNetworkError/MapsRequestError/MapsServerError`（core 库）；文档明确"API key/quota 等错误不在这三类里" |
| Error messages | `.../javascript/error-messages?hl=en` | 2026-11-15 | — | 鉴权/Key 错误名：`InvalidKeyMapError`、`MissingKeyMapError`、`RefererNotAllowedMapError`、`RefererDeniedMapError` 等 |
| Markers (legacy) | `.../javascript/markers?hl=en` | 2026-11-15 | — | **自 2024-02-21（v3.56）`google.maps.Marker` deprecated**，建议迁移 `AdvancedMarkerElement` |
| API security best practices | `https://developers.google.com/maps/api-security-best-practices?hl=en` | 2026-11-15 | — | 必须限制 API key（应用限制/API 限制），否则被滥用需自行承担费用 |
| Map coverage details | `https://developers.google.com/maps/coverage?hl=en` | 2026-11-15 | — | 国家/地区覆盖表，含 `CN China` 行；图例有"可用/近似"两档 |

### 4.2 加载与鉴权 / Key 限制

- 官方加载 URL（直接 script 加载）：`https://maps.googleapis.com/maps/api/js?key=...&loading=async&callback=...`；本项目额外带 `v=weekly`（周版本，官方默认渠道之一）和可选 `language`（页面 locale）。
- Key 必须做**应用限制（HTTP referrer）**与 **API 限制**，并注意计费/配额；文档明确不收费用滥用由项目承担（`api-security-best-practices`）。
- 本项目不写死 key：页面通过 `data-map-google-key`（Astro 环境变量 `PUBLIC_GOOGLE_MAPS_KEY`）传入；未配置时 Google provider 不出现在候选列表。
- 本地开发/测试没有真实 key：`key=TEST` 的脚本请求返回 200（脚本本身可下发），但**鉴权是否通过、是否显示水印/报错未验证**。

### 4.3 AdvancedMarkerElement / MarkerClusterer 与本项目取舍

- `AdvancedMarkerElement` 需要 **map ID**；官方示例用 `DEMO_MAP_ID`，生产应创建自己的 map ID。
- 官方聚合是**额外依赖** `@googlemaps/markerclusterer`（NPM 或 unpkg CDN），不是 JS API 内置库。
- 本项目的标记是**跨 provider 统一的 DOM 头像按钮**（灰度离线、文字徽标、"你"标记、cell 聚合计数），所以：
  - 不引入 `AdvancedMarkerElement`（避免 map ID 与额外库体积）；
  - 不引入 `@googlemaps/markerclusterer`（聚合来自服务端 geohash 单元，服务端已给 `count/onlineCount/ids`）；
  - 投影用 `google.maps.OverlayView.getProjection().fromLatLngToContainerPixel()`（core，无需额外库）。
  - 这样也避开了 legacy `Marker`（已 deprecated）。
- 若未来改用 AdvancedMarker：必须同时引入 map ID，并注意官方深色 `colorScheme` 与 Map ID 自定义样式的兼容限制（见 §4.4）。

### 4.4 深色样式

- 官方深色使用 `colorScheme: google.maps.ColorScheme.DARK`（`LIGHT/DARK/FOLLOW_SYSTEM`）。
- **限制**：`colorScheme` 只能在构造 `Map` 时设置，实例化后再设置无效；Map ID 自定义样式只兼容浅色。
- 本项目实现：`google.mjs` 在创建地图时按主题传 `colorScheme`；`setTheme()` 时**重建地图实例**（控制器保留 view/markers/selected 状态并在新实例上恢复）。若 SDK 构建没有 `ColorScheme`，退化为对 SDK 容器加 CSS 滤镜并在代码注释说明（仅兜底，不是官方做法）。
- 未验证：真实 key 下 `colorScheme:'DARK'` 的底图观感、与 Map ID 同时使用时的行为。

### 4.5 错误事件

- 官方 Error handling 页只覆盖 `MapsNetworkError/MapsRequestError/MapsServerError` 等**服务调用错误类**，并明确指出 API key/quota 类错误不在这三类中；Error messages 页列出 `InvalidKeyMapError`、`RefererNotAllowedMapError` 等错误名，但没有给出统一的"地图实例 error 事件"文档。
- 因此本项目对 Google 的运行时鉴权失败采用**防御性**处理：挂 `window.gm_authFailure`（业界常用但**未在当前官方页面找到文档**），失败时抛结构化 `map_unavailable`（`reason:'auth_failure'`）并尝试切换 provider。`gm_authFailure` 未被调用时无副作用，销毁时恢复原全局函数。
- 加载失败/超时由 script `onerror` + 8s 超时兜底。
- 未验证：`gm_authFailure` 在真实受限 key 下是否触发。

### 4.6 数据覆盖

- 官方 `Map coverage details`（2026-11-15 抓取）存在 `CN China` 行，行内符号包含 `—`（不可用）与 `◯`（图例：能力存在但数据质量/可用性有限）；表格列名在纯文本抽取中未能完整还原，**具体哪项能力受限未验证**。
- Google Maps 在中国大陆的实际可用性、合规性、坐标偏移（GCJ-02）问题：**本次未验证，不下结论**。
- 本机经代理可加载 Google SDK 脚本；直连超时（见 §6），这**不代表**中国大陆用户或海外用户的真实情况。

## 5. MapKit JS（仅调研，不实现）

官方文档（2026-11-15 抓取）：

- 概览：`https://developer.apple.com/documentation/mapkitjs`（页面为 JS 渲染；文档数据接口 `https://developer.apple.com/tutorials/data/documentation/mapkitjs.json` 返回 200，正文可读）。
- 创建 Maps token：`https://developer.apple.com/documentation/mapkitjs/creating-a-maps-token`（数据接口 `.../creating-a-maps-token.json` 200）。
  - 需要 **Apple Developer 账号**；在 Certificates, Identifiers & Profiles → Services → Maps 中配置 token；token 类型可选 MapKit JS；可限制域名（Domain）与有效期（30/90/180 天、Other）。MapKit JS 初始化"requires authorization through a Maps token"。
- 加载最新版本：`https://developer.apple.com/documentation/mapkitjs/loading-the-latest-version-of-mapkit-js`（数据接口 200）。官方示例：
  ```html
  <script src="https://cdn.apple-mapkit.com/mk/x/mapkit.core.js"
          crossorigin async
          data-callback="initMapKit"
          data-libraries="services,full-map,geojson"
          data-token="Your MapKit JS token"></script>
  ```
  即：可以用 autoupdate 的 `x` 版本 URL，通过 `data-token` 传 token，`data-libraries` 选择所需库以减小体积。
- 本项目按契约**不实现、不展示** MapKit JS；原因：需要 Apple Developer 账号与 token 签发服务、与现有"本地/账号 API"体系不同，且中国大陆数据可用性未验证。
- 未验证：CDN 可加载（仅 5.0.0 返回 200，见 §6），token 初始化、地图数据覆盖、中国大陆可用性均未验证。

## 6. 本机网络探测原始记录

命令形态（PowerShell，经本地代理；均为 2026-11-15 执行）：

```powershell
$env:HTTPS_PROXY='http://127.0.0.1:7897'; $env:HTTP_PROXY='http://127.0.0.1:7897'
curl.exe -sS -L -A "<Chrome UA>" -o NUL -w "%{http_code} %{time_total}" --max-time 30 <URL>
```

### 6.1 经代理（`127.0.0.1:7897`）

| URL | 状态 | 耗时 | 备注 |
| --- | --- | --- | --- |
| `https://webapi.amap.com/maps?v=2.0&key=TEST` | 200 | 0.14s | 响应体只有 `<AMap JSAPI> Error key!` 日志；真实 key+安全密钥未验证 |
| `https://maps.googleapis.com/maps/api/js?key=TEST&libraries=marker` | 200 | 10.24s | SDK 脚本可下发；鉴权后果未验证 |
| `https://api.tianditu.gov.cn/api?v=4.0&tk=TEST` | 200 | 0.49s | SDK 脚本可下发；真实 tk 未验证 |
| `https://cdn.apple-mapkit.com/mk/5.0.0/mapkit.js` | 200 | — | 仅证明 CDN 静态文件可拿 |
| `https://cdn.apple-mapkit.com/mk/5.79.0/mapkit.js` | 404 | — | 该具体版本号不存在（版本号规则未逐一验证） |
| `https://mapsplatform.opnavi.com/api/maps-javascript-api/**`（多页） | 200 | — | 高德新文档可抓取；个别页偶发 TLS 握手失败（curl 35），重试后成功 |
| `https://lbs.amap.com/api/javascript-api-v2/**`、`https://lbs.amap.com/faq/search?...` | 200 | — | 旧文档/FAQ 可抓取 |
| `https://developers.google.com/maps/documentation/javascript/*`（多页） | 200 | ~2s | 官方文档可抓取 |
| `https://lbs.tianditu.gov.cn/api/js4.0/guide.html`（无浏览器 UA） | **418** | 0.45s | WAF 拦截："您的请求疑似攻击行为" |
| `https://lbs.tianditu.gov.cn/api/js4.0/guide.html`（Chrome UA） | 200 | — | 加 UA 后可抓取 |

### 6.2 直连（显式清除代理）

| URL | 状态 | 备注 |
| --- | --- | --- |
| `https://webapi.amap.com/maps?v=2.0&key=TEST` | 200（0.18s） | 本机到高德有直连路由；**不能**代表中国大陆其它网络 |
| `https://api.tianditu.gov.cn/api?v=4.0&tk=TEST` | 200 | 本机到天地图有直连路由；**不能**代表中国大陆其它网络 |
| `https://maps.googleapis.com/maps/api/js?key=TEST` | 000（curl 28 超时，20s） | 本机不挂代理时不可达；**不能**代表海外/大陆用户网络 |
| MapKit CDN | 未测直连 | — |

> 再次强调：以上结果是"本机 + 本地开发代理"的结果，不是中国大陆或海外真实终端的结果。任何"某地区一定能/不能访问"的结论都**未经验证**。

## 7. 未验证项 / 风险清单

1. 本机 Chrome 已用真实 key 加载高德暗色底图并显示标记/列表，真实 SDK 鉴权在本机浏览器成立；但生产域名白名单、配额、GCJ-02 真实地标精度、真实网络覆盖与内容准确性、Google key 的生产 referrer 限制仍未验证。代码按官方文档 API 实现，坐标算法有离线单元测试。
2. 本次调研**未使用**有效天地图 tk：真实瓦片加载、`getPanes().tilePane` 在真实 DOM 中的结构、暗色滤镜实际观感、版权控件真实外观 —— 未验证（代码按文档 API + 抓取到的 SDK 源码实现，并用 fake SDK 测试）。
3. 本次调研**未使用**有效 Google key：真实 key 限制（HTTP referrer）、`gm_authFailure` 是否触发、`colorScheme:'DARK'` 实际效果、`OverlayView` 投影在真实地图上的精度 —— 未验证。
4. 中国大陆 / 海外真实网络可达性：完全未验证（见 §0、§6）。高德/天地图/Google 在各地的真实可用性不能由本机代理探测推断。
5. 天地图 CGCS2000 与 WGS84 的具体差异说明：官方页面本次未抓到明确文字；契约按"城市尺度可忽略、不做 GCJ-02"执行。
6. 天地图审图号 `GS (2026) 4921号 - 甲测资字11110974` 来自 2026-11-15 抓取到的运行时 SDK；天地图更新底图后可能变化，页面显示以 SDK 自带控件为准。
7. CSP（`public/_headers`，属 Lead 写范围）：接入真实 SDK 后需要放行脚本/瓦片/图片域名（高德 `webapi.amap.com` 与瓦片域名（如 `webst.amap.com`/`vdata.amap.com` 等，未验证）、天地图 `api.tianditu.gov.cn` 与 `t0..t7.tianditu.gov.cn`，Google `maps.googleapis.com`、`maps.gstatic.com`，头像远程 https 图片）。具体请求域名需在真实 key 的浏览器会话里用 DevTools 确认，**本次未验证**。
8. 真实浏览器端到端：未运行（需 key + 页面联调，属验证阶段）。
9. 高德安全密钥的"代理服务器转发"方案（官方推荐）本次未实现，当前为页面明文注入；这是安全加固待办，不是功能缺失。

## 8. 与实现/测试的对应关系

- 选择顺序、按需加载、8s 超时、失败当日不重试、全部失败抛 `map_unavailable`、无 key 抛 `not_configured`：`src/lib/nearby/map/index.mjs` + `tests/nearby-map-provider.test.mjs`。
- 高德：加载 URL/安全密钥/callback/超时清理、GCJ-02 转换与往返误差、区域顺序（大陆 AMap 优先 / 海外 Google 优先）、暗色 `setMapStyle`、手动选点 WGS84、destroy、缺失安全密钥回退：`tests/nearby-map-amap.test.mjs` + `src/lib/nearby/map/coords.mjs`。
- 标记数据（头像/离线灰阶+文字徽标/自己标记/同 cell 聚合）、主题（天地图 tile pane 滤镜、Google `colorScheme` 重建）、手动选点、`setActiveCell`、`destroy`、运行时切换后状态保留：`tests/nearby-map-markers.test.mjs`。
- 测试命令（本机 Node 24，2026-11-15 实际执行）：
  - `node --test tests/nearby-map-provider.test.mjs` → 14/14 通过
  - `node --test tests/nearby-map-markers.test.mjs` → 10/10 通过
  - `node --test tests/nearby-map-amap.test.mjs` → 6/6 通过
  - `node --test "tests/nearby-map-*.test.mjs"` → 30/30 通过
- 测试使用 fake SDK（AMap/Google/天地图）+ jsdom，不联网；不覆盖真实 SDK 行为（见 §7）。

### 8.1 页面集成约定（与 `src/scripts/nearbyPage.js` 对齐）

- 事件：`container` 上冒泡 `nearby-map-user-select`（detail `{id, cell, self}`）与 `nearby-map-cluster-select`（detail `{cell, ids, count, center}`）。自己标记的 `detail.id` 统一归一化为页面传入的 `selfId`（通常是 `'self'`），即使点数据里带的是账号 id。
- `providers` 由页面按地区组装（Lead 已接入）：`region.country` 来自 `/api/nearby/me` 响应的 `me.region.country`；大陆 `[{id:'amap',key:PUBLIC_AMAP_KEY,securityCode:PUBLIC_AMAP_SECURITY_CODE}, {id:'google',key:PUBLIC_GOOGLE_MAPS_KEY}, {id:'tianditu',key:PUBLIC_TIANDITU_KEY}]`，海外以 `google` 优先；AMap 仅当 key 与 securityCode 同时存在时才进入候选。控制器按数组顺序尝试，失败自动切下一家并保留状态；未配置 key 的项不会出现，高德缺安全密钥时控制器仍会校验并回退，**不会假装成功**。
- `onMapError` 语义：只有**终态**（无法再切换、页面应降级）才会给出 `code:'map_unavailable'`；单个 provider 失败但还有回退候选时给 `code:'provider_failed'`（页面当前只对 `map_unavailable` 做降级展示，可忽略 `provider_failed`）。`createMapController` 在全部失败时**抛出** `map_unavailable`，同时 `error.providersTried / skippedProviders / cause` 可用。
- `onProviderChange` 的 `reason`：初始化时因首选 provider 失败/跳过而用其它 provider 时为 `fallback`；运行中因鉴权失败等切换时为 `runtime_error`。
- 失败记录：`sessionStorage` 的 `nearby-map-provider-failed:<id>:<本地 YYYY-MM-DD>`（本地日期，不用 UTC），页面重试时可清除这些 key。
- 标记 DOM 钩子（可选样式用，不依赖 CSS 也能用）：`[data-map-marker]`、`[data-marker-kind="user"|"cluster"]`、`[data-nearby-user-id]`、`[data-online="true"|"false"]`、`[data-offline-label]`、`[data-self-label]`、`[data-cluster-cell]`；标记是真实 `<button>`，可 Tab 聚焦。地图容器上另有 `data-map-provider`、`data-map-attribution`、`data-map-theme`、`data-map-picking`。
- 标记内联样式使用 `--nearby-marker-*` / `--nearby-cluster-*` CSS 变量并提供回退色，UI 样式表可以覆盖；离线徽标（`#4b5563` 底 + 白字，约 **7.56:1**）和自己徽标（`#7c3aed` 底 + 白字，约 **5.70:1**）均为不透明背景，深色主题下仍满足 WCAG AA 小字号对比度，且标记层不经过底图滤镜。
- 聚合标记的 `aria-label` 由 `labels.cluster(count, onlineCount)` 提供；页面当前未传该键，默认是纯数字（语言中立）。建议后续在 `nearbyCopy` 增加聚合文案（如「N 位用户」/「N users」）后由页面传入。
