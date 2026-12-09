# 附近的用户（Nearby · Beta）开发说明

本文是「附近的用户」功能的实现与运维说明，面向维护者与部署者，不进入站内文档中心路由（站内 `/docs/` 只由 `docs/manuals/` 构建）。读者手册入口在 LABs；日常维护章节见[功能维护](../manuals/develop/features/zh.md)。

功能入口为 `/{locale}/nearby/`，在 `src/lib/siteFeatures.mjs` 的 `labs` 组以 Beta 展示。访客默认浏览公开的地区同好群与活动。登录用户可以切换到附近观测者，使用四档范围筛选、最近用户、在线状态及位置共享。本文第 1 至 14 节介绍附近观测者，第 15 节说明公开地图与群投稿。

- 状态：Beta，默认不宣传；功能失败不得影响站点其他页面。
- 依赖：Cloudflare Pages Functions + D1；地图 SDK 由浏览器从服务商加载。
- 身份：复用站点账号；本机演示身份与生产账号通路严格分离（见第 10 节）。
- 原则：**精确坐标不离开浏览器内存**。服务端只接受 geohash 单元 id。

## 1. 功能范围

页面提供：

- 分享自己的**模糊位置**（geohash 7 单元，约 153m×153m 级），并可随时停止共享。
- 浏览当前范围（100m / 500m / 1km / 10km，默认 1km）内也在共享位置的用户，可切换“仅看在线”。
- 查询**最近用户**（不受当前范围限制）；最近用户在范围外时只提示，不自动修改筛选。
- 在浏览器不允许定位、定位超时或用户拒绝时，可**手动在地图上选点**；手动位置同样先量化为单元再上传。
- 首次使用展示授权说明；可查看用户卡片、更新时间与距离估算。

不做：

- 不展示、不存储、不传输原始经纬度；不提供轨迹、历史位置或精确距离。
- 不公开邮箱、账号内部 id 等非公开账号信息；列表只显示显示名与头像快照。其他用户的列表/最近结果 id 是服务端派生的不透明句柄 `n_...`（可选 `NEARBY_HANDLE_SECRET` 加盐），不是账号 userId。
- 不实现 MapKit JS（理由见第 2 节），不并行加载两套地图 SDK。
- 不把“在线”解释为正在浏览附近页面；在线状态是站点级会话心跳（见第 6 节）。

相关源码（以实际文件为准）：

| 范围 | 路径 |
| --- | --- |
| 页面 | `src/pages/[locale]/nearby.astro` |
| 页面脚本与文案 | `src/lib/nearbyCopy.mjs`、页面内联脚本 |
| 坐标与隐私 | `src/lib/nearby/geohash.mjs`、`src/lib/nearby/privacy.mjs` |
| 业务与数据 | `src/lib/nearby/service.mjs`、`src/lib/nearby/db.mjs` |
| 地图适配层 | `src/lib/nearby/map/**` |
| 后端接口 | `functions/api/nearby/[[path]].js` |
| 本地开发服务 | `scripts/nearby-dev-server.mjs` |
| 样式 | `src/styles/nearby.css` |

## 2. 地图服务选择

**海外默认 Google Maps，中国大陆默认高德 AMap；失败自动回退，不实现 MapKit。**

- **地区选择依据**：`GET /api/nearby/me` 返回 `region.country`，来自 Cloudflare 边缘请求的 `request.cf.country`（服务端网络判断），**不使用浏览器语言或时区推断**。`CN` 时高德优先，其余地区 Google 优先；地区只是选择提示，最终仍结合 SDK 加载结果、超时与错误状态决定回退。
- **高德 AMap JS API 2.0（中国大陆默认）**：浏览器使用配置了域名白名单的 JS API key，同源 `/_AMapService` 代理在转发时附加服务端安全密钥。**高德底图为 GCJ-02**，适配层只在展示投影时把服务端下发的 WGS84 单元中心转换为 GCJ-02；隐私、数据库、距离计算与请求仍全部使用 WGS84。
- **Google Maps JS API（海外默认，也是高德失败时的回退）**：直接使用 WGS84；需要 key、HTTP referrer 与 API 限制。Google 未假定在中国大陆网络可用，因此不作为 CN 首选。
- **天地图（可选第三回退）**：保留已有适配层；仅配置 `PUBLIC_TIANDITU_KEY` 时参与回退，未配置则不加载、不展示。
- **MapKit JS（不实现）**：需要 Apple Developer 账号与 MapKit JS Token；本期只调研，不实现、不展示（见[地图服务调研](map-provider-research.md)）。
- **不并行加载**：每个 provider 只在实际需要时加载；任一时刻只有一个活动地图。默认顺序 CN = 高德 → Google → 天地图；其他地区 = Google → 高德 → 天地图。

地图署名必须保留：高德保留 SDK logo/版权并显示 `© 高德地图`，Google 由 SDK 自带署名，天地图保留 `© 天地图`；界面不得遮挡。

## 3. 自动回退与状态保留

1. 先按地区顺序尝试已配置 key 的首选 provider；超时（默认 8 秒）或加载失败后记录当日失败标记并切换到下一个已配置 provider。
2. 失败标记写入 `sessionStorage`，key 形如 `nearby-map-provider-failed:<provider>:<YYYY-MM-DD>`；**当天不再反复重试同一 provider**，跨天后自动重新尝试。
3. 切换时由地图 controller 统一保存并在新 provider 上恢复视野（中心/缩放）、主题、标记、选中用户与面板状态；高德与 Google 之间的 GCJ-02/WGS84 转换在 provider 内完成，不改变页面状态。
4. 用户手动选择的偏移、筛选、仅看在线等页面状态不因地图切换丢失。
5. 全部已配置 provider 都失败（无 key、网络失败或 SDK 异常）时，地图区域显示不可用状态，**列表与最近用户仍可降级使用**，并提供重试入口；不得把失败伪装成加载中。
6. 无任何地图 key 时按“地图未配置”处理，不请求第三方 SDK。

自动切换只解决“底图不可达”，不改变隐私与坐标规则：标记位置始终是单元中心。

## 4. 坐标基准与 100m 级模糊化

- 统一使用 **WGS84 经纬度** 作为服务端、数据库、距离计算与请求的唯一坐标基准。浏览器 Geolocation 返回 WGS84；Google 与天地图直接使用 WGS84；高德底图为 **GCJ-02**，仅在高德适配层做 WGS84→GCJ-02 展示转换（手动选点反向转回 WGS84），**不把 GCJ-02 写回页面状态、请求或存储**。
- 客户端把坐标量化为 **geohash 7**：
  - 赤道处单元约 **152.9m × 152.2m**（约 153m 级）；北纬 31° 附近东西向约 130m。文档统一称“约 153m×153m 单元”。
  - 服务端只取该单元的**固定中心**（geohash 解码中心），**不做随机抖动**。同一位置永远得到同一单元和同一中心，因此界面稳定，但中心与用户真实位置的最大距离约为单元对角线的一半（赤道约 **108m**，中纬度略小）。
  - 距离与“约 100 米级”的文案不得暗示比单元更高的精度：小于 150m 只显示“约 100 米级”，1km 内按 10m 取整，1km 以上保留 0.1km。
- 上传共享位置时只允许以下字段：
  ```json
  {
    "cell": "wtw3sjq",
    "accuracyM": 120,
    "source": "device",
    "consentVersion": "v1",
    "profile": {"displayName": "Kaf", "avatarUrl": "https://..."}
  }
  ```
  `accuracyM` 由设备精度取整到 10m、上限 100000；`displayName` 最多 40 字符并过滤控制字符；`avatarUrl` 只接受 `https://` 或 `/` 开头的站内路径（≤500 字符）。服务端**显式拒绝** `lat`、`lng`、`latitude`、`longitude`、`coords` 等原始坐标字段（返回 `raw_coordinates_rejected`），未知字段同样拒绝，避免客户端 bug 变成存储泄漏。

## 5. 隐私边界

- **原始坐标只存在于浏览器内存**：页面在获得定位后立即量化为单元，之后不再保留原始坐标；不写 `localStorage`/`sessionStorage`、不写 IndexedDB、不放进 URL、不上报分析、不打印日志。浏览器存储里只有同意标记、全站在线心跳的随机会话 id、地图失败标记等非位置状态。
- **网络请求只含单元 id 与快照**：请求体、查询参数、服务端日志都不含精确坐标；数据库表没有原始经纬度列（只有单元 id 与单元中心）。全站在线心跳只发送随机 session id，不读取也不发送位置。
- **身份最小化**：服务端只把账号 id 用于会话与去重；列表返回显示名、头像快照与不透明展示 id（`n_...`），查看者只拿到自己的账号 id 以排除自己；不向其他用户返回账号 userId。
- **第三方地图**：底图由高德/Google（可选天地图）加载，服务商可见请求的近似位置（单元中心）、IP 与常规浏览器信息；页面的 `Referrer-Policy` 与 CSP 由站点统一控制。切换 provider 不会额外发送精确坐标。高德只接收 GCJ-02 展示坐标，服务端与浏览器共享状态仍为 WGS84。
- **撤回与删除**：停止共享会删除服务端的共享位置；登出会立即结束当前在线会话但保留模糊位置（标记为离线）；账号删除流程调用 `DELETE /api/nearby/account` 清理该账号的共享、同意与在线会话记录（限流计数只含匿名化的 bucket 与时间窗，按过期清理，不含账号资料）。
- **页面必须提示**：首次授权对话框说明分享的是什么（模糊位置，不是精确坐标）、谁会看到、如何停止；定位被拒绝时提供手动设置，而不是反复请求权限。

## 6. 在线状态与人数口径

在线状态由**站点账号**决定，与当前页面无关：全站由 `NearbyPresence` 组件（`src/scripts/nearbyPresence.js`）为已登录账号发送心跳，服务端按 `last_seen_at` 与超时阈值判断在线。进入附近页面时页面本身只读取在线人数，不需要停留在附近页面。

心跳间隔与超时阈值：

- 默认每 **30 秒**发送心跳，**90 秒**无心跳后视为离线。`NEARBY_HEARTBEAT_SECONDS` 和 `NEARBY_PRESENCE_TIMEOUT_SECONDS` 可在处理请求的 Pages Function 或独立 Worker 中覆盖，本机服务也读取这两个变量。
- 两个值使用正整数秒。超时至少为间隔的两倍，最长为 7 天。单项空值取该项默认值，组合无效时两项一并回退为 30/90。客户端与服务端共享默认值。客户端读取 `/me` 的 `config`，之后以每次成功心跳返回的 `intervalSeconds` 和 `timeoutSeconds` 更新调度。
- 页面回到前台时立即补发一次心跳；后台标签页的定时器受浏览器节流，超时阈值留有余量。
- 网络失败显示同步失败状态并在恢复后重试，不把失败当成已停止共享。

两种人数口径，界面必须分开显示：

| 口径 | 含义 |
| --- | --- |
| `globalOnline` 全站在线 | 全站**按账号去重**的在线人数，包含没有共享位置的用户。 |
| `onlineCount` / `nearbyOnline` 当前范围在线 | 当前筛选半径内**在线且共享位置**的用户数，**不含自己**。 |

其他状态转换：

- **登出 / 切换账号 / 关闭页面**：全站心跳组件调用结束会话接口，当前在线会话结束；共享位置保留但显示为离线。他人列表可继续看到该用户（若其位置仍有效），但不算在线。
- **停止共享**：删除服务端共享位置，立即从他人结果中消失；同意记录默认保留，再次共享只需重新定位/选择位置（`?revokeConsent=1` 时同时撤回同意）。
- **撤销授权（consent）**：服务端记录未授权状态（`POST /api/nearby/consent`，`consentVersion=v1`），不再接受该账号的位置更新。
- **账号删除**：账号删除流程调用清理接口 `DELETE /api/nearby/account`，删除该账号的共享、同意与在线会话记录；限流计数只含匿名化 bucket，按过期清理。清理接口需要有效账号会话，不属于公开 API。

## 7. 页面行为

- **首次授权**：`[data-consent-dialog]` 展示授权要点（用途、只上传模糊区域、精度误差、登出后保留离线标记、可随时停止并清除），同意后才会请求浏览器定位。拒绝/稍后仍可浏览列表。
- **定位流程**：请求 Geolocation → 量化单元 → `POST` 更新共享 → 刷新列表；超时/拒绝/不支持分别给出可操作提示；任何失败都可改用手动设置。
- **四档筛选**：100m / 500m / 1km / 10km，默认 1km；筛选与“仅看在线”写入 URL（`radius`、`online`），刷新/分享链接可恢复；筛选变化会请求列表并更新范围人数，不改变用户共享的单元。
- **最近用户**：单独请求最近用户，不受当前范围限制；在范围外时显示“范围外”并允许查看该用户位置，**不自动修改筛选**。
- **仅看在线**：切换 `onlineOnly` 后只保留在线且共享的用户；关闭后恢复。
- **手动设置**：浏览器拒绝/不支持定位时，在地图上手动选点；客户端先量化再上传，手动来源标记为 `manual`，界面注明手动位置的误差更大。
- **地图失败降级**：地图不可用时列表、筛选与共享管理仍可用；状态栏区分“加载中/已降级/未配置/全部失败”，并提供重试；当日失败 provider 不重复重试。
- **用户卡片 / 共享管理**：卡片显示显示名、头像、在线状态、更新时间与距离估算；共享管理可更新或停止共享，说明停止后数据如何删除。
- **移动端**：≥960px 为地图 + 360px 侧栏；<960px 为地图主区域 + 底部可折叠面板，保证地图控件不被遮挡；尊重 `prefers-reduced-motion`，键盘焦点可见，对话框可 Esc 关闭并恢复焦点。
- **未登录**：显示登录提示，不请求定位、不发送共享；账号 API 不可用时显示“账号服务不可用”，不降级为匿名共享。

## 8. D1 表结构与迁移

后端使用 Cloudflare D1，Functions 通过绑定名 **`NEARBY_DB`** 访问。表结构以迁移文件为准：`nearby-service/migrations/0001_nearby.sql`（仓库内同时保留的迁移目录；生产以 Cloudflare 上已应用的迁移为准）。

迁移创建以下表：

| 表 | 用途 | 关键列 |
| --- | --- | --- |
| `nearby_shares` | 每人一条模糊位置 | `user_id`(PK)、`cell`、`prefix4/5/6`（半径查询用 geohash 前缀）、`center_lat/center_lng`、`accuracy_m`、`source`、`consent_version`、显示名/头像快照、`created_at/updated_at`。**没有原始坐标列。** |
| `nearby_consents` | 同意版本 | `user_id`(PK)、`version`、`granted`、`updated_at` |
| `nearby_presence` | 在线会话 | `session_id`(PK)、`user_id`、`started_at`、`last_seen_at`、`ended_at` |
| `nearby_rate_limits` | 写入限流 | `bucket`(PK)、`window_start`、`count` |

索引：`prefix4/5/6`、`updated_at`、`user_id`、`last_seen_at`。在线判定使用 `last_seen_at` 与超时阈值；全站人数按 `user_id` 去重。

迁移前先准备 Wrangler 配置。仓库**不提交真实的** `nearby-service/wrangler.toml`，只保留示例 `nearby-service/wrangler.example.toml`：示例包含 `[[d1_databases]]` 占位（绑定名 `NEARBY_DB`）并把 `migrations_dir` 指向 `nearby-service/migrations`。

```sh
# 在仓库根目录：复制示例并填入真实的 database_name / database_id（该文件不要提交）
cp nearby-service/wrangler.example.toml nearby-service/wrangler.toml

# 远端（生产/预览库）：把迁移应用到 Cloudflare D1
npx wrangler d1 migrations apply NEARBY_DB --remote --config nearby-service/wrangler.toml

# 本地模拟（Wrangler 本地 D1，不触碰生产库）
npx wrangler d1 migrations apply NEARBY_DB --local --config nearby-service/wrangler.toml
```

注意：

- 首次创建 D1 数据库：`npx wrangler d1 create kamitsubaki-wiki-nearby`（示例名，可换成团队实际名称），把返回的 `database_id` 填入 `nearby-service/wrangler.toml` 的 `database_id`。
- 示例配置中 `binding = "NEARBY_DB"`、`database_name = "kamitsubaki-wiki-nearby"`、`migrations_dir = "migrations"`（相对 `nearby-service/`）。命令里的 `NEARBY_DB` 是按绑定名定位；如果当前 Wrangler 版本要求数据库名，改用 `database_name`（示例为 `kamitsubaki-wiki-nearby`）或 `wrangler d1 list` 显示的实际名称。
- 生产 Pages 项目在 Dashboard 配置 D1 绑定（Settings → Functions → D1 database bindings），变量名必须是 `NEARBY_DB`，Functions 通过 `env.NEARBY_DB` 读取；不要把数据库 id、token 写进任何 `PUBLIC_` 变量或提交到仓库。
- 迁移是幂等建表（`CREATE TABLE IF NOT EXISTS`），但生产变更仍应先备份/在预览库验证。
- **账号删除清理**：账号删除流程调用 `DELETE /api/nearby/account`，删除该账号的 `nearby_shares`、`nearby_consents`、`nearby_presence` 记录；限流计数（`nearby_rate_limits`）只含匿名化 bucket 与时间窗，按过期清理。清理失败要记录并重试，不能只删账号主体而留下位置行。

## 9. Cloudflare Pages 环境变量与账号 API 边界

| 变量 | 作用域 | 说明 |
| --- | --- | --- |
| `PUBLIC_NEARBY_API_BASE` | 构建期（浏览器可见） | 同源 API 基地址；留空 = 使用 `/api/nearby`。只填基地址，不带末尾 `/`，不含 `/api/nearby`。 |
| `PUBLIC_GOOGLE_MAPS_KEY` | 构建期（浏览器可见） | Google Maps JS API 浏览器端 key（海外默认）；必须配置 HTTP referrer 与 API 限制。 |
| `PUBLIC_AMAP_KEY` | 构建期（浏览器可见） | 高德 JS API 2.0 浏览器端 key（中国大陆默认）；必须绑定域名白名单。 |
| `AMAP_JS_KEY` | 服务端运行时 | 对应环境的高德 JS API key，必须和构建使用的 `PUBLIC_AMAP_KEY` 一致。 |
| `AMAP_SECURITY_CODE` | 服务端秘密 | 由 `/_AMapService` 追加到发往高德的请求。Pages 的预览与生产分别配置。 |
| `PUBLIC_TIANDITU_KEY` | 构建期（浏览器可见，可选） | 天地图浏览器端 `tk`，仅作第三回退；必须配置域名白名单。 |
| `NEARBY_ACCOUNT_API_BASE` | 服务端运行时 | 账号校验 API 基地址，默认 `https://api.kamitsubaki.wiki`；Function 用它请求 `/api/account-auth/me`。 |
| `NEARBY_HEARTBEAT_SECONDS` | 服务端运行时 | 心跳间隔，默认 30 秒。 |
| `NEARBY_PRESENCE_TIMEOUT_SECONDS` | 服务端运行时 | 在线超时，默认 90 秒。 |
| `NEARBY_DEV_AUTH` | 本地开发（服务端） | 仅在本机开发服务下启用演示身份；**生产必须为 `false` 或不设置**。 |
| `NEARBY_DB` | D1 绑定 | Pages/Workers 运行时注入的绑定名，不是连接串，也不是普通 env 字符串。 |
| `NEARBY_ALLOWED_ORIGIN` | 服务端运行时（可选） | 跨域部署时的 CORS 允许来源；同源部署（默认 `/api/nearby`）无需设置。多个来源的写法以 Functions 实现为准。 |
| `NEARBY_UPSTREAM_URL` | 服务端运行时（可选） | 让 Pages Function 以同源代理方式把 `/api/nearby/*` 转发到独立 Worker；转发浏览器 Cookie。设置后不再要求 Pages 侧 `NEARBY_DB`。 |
| `NEARBY_HANDLE_SECRET` | 服务端秘密（可选） | 为其他用户生成公开展示 id（`n_...`）的加盐哈希盐；未配置时使用代码内置固定盐。**不得放进 `PUBLIC_` 变量或提交真实值。** |

服务端路由（`functions/api/nearby/[[path]].js`，本地服务复用同一 router）：

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/nearby/me` | 经认证的本人 `viewer: {id, displayName, avatarUrl}`、自己的共享、同意状态、在线状态、地区提示（`region.country`）、服务端配置。显示名和头像可为 `null`。 |
| `POST /api/nearby/consent` | 记录同意/撤回（`granted`、`consentVersion=v1`） |
| `PUT`/`POST /api/nearby/share` | 写入或更新模糊位置（只接受单元 id） |
| `DELETE /api/nearby/share` | 停止共享；`?revokeConsent=1` 同时撤回同意 |
| `DELETE /api/nearby/account` | 账号删除清理（共享、同意、在线会话） |
| `GET /api/nearby/list?radius=&onlineOnly=` | 当前范围内的共享用户 |
| `GET /api/nearby/nearest?radius=&onlineOnly=` | 最近用户（不受范围限制） |
| `GET /api/nearby/presence/summary` | 全站/范围在线人数 |
| `POST /api/nearby/presence/heartbeat` | 会话心跳，返回生效的 `intervalSeconds` 和 `timeoutSeconds` |
| `POST /api/nearby/presence/end` | 结束当前在线会话（登出） |

所有接口都要求有效的站点账号会话；未登录返回 `401 unauthorized`，数据库/账号 API 未配置或不可用返回 `503`，请求体超过 16KB 或非 JSON 会被拒绝。

账号 API 边界：

- Pages Function 收到浏览器请求后，把浏览器 Cookie（以及必要的 Origin/Referer 校验）转发到 `NEARBY_ACCOUNT_API_BASE` 的账号校验接口，只取账号 id 与显示资料（显示名、头像）。
- 共享/在线数据属于本站 D1；账号资料不落库（只保存共享时的显示名/头像快照）。
- 账号 API 不可用、返回未登录或结构异常时：未登录返回 `401 unauthorized`；上游不可用返回 `503`（`not_configured`/`service_unavailable`），页面显示账号服务不可用，不降级为匿名。
- **未验证（生产身份桥）**：页面在 `kamitsubaki.wiki`、账号 API 在 `api.kamitsubaki.wiki`。如果账号服务的会话 Cookie 是 **host-only（仅 `api.kamitsubaki.wiki` 可读）**，Pages Function 收到的浏览器请求里就不会带这个 Cookie，身份校验会失败。上线前必须确认账号服务 `Set-Cookie` 的 `Domain`/`SameSite`，或者把 `/api/nearby/*` 挂到账号 API 同域、或提供同域代理。不能因为本地 DEV 身份通过就认为生产可用。
- **可选的同域后端入口**：`nearby-service/worker.mjs` 与 `nearby-service/wrangler.worker.example.toml` 复用同一套 handler，可把 `/api/nearby/*` 部署到账号 API 同域（或独立 hostname，再把 `PUBLIC_NEARBY_API_BASE` 指向它）。这只是后端入口，不新建站点；路由拆分前必须确认账号 Worker 的 custom domain/route 允许该路径。
- **已部署的独立 Worker（本机账号，2026-11-15）**：Worker `kamitsubaki-nearby-api`，地址 `https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev`；D1 `kamitsubaki-wiki-nearby`，已应用 `nearby-service/migrations/0001_nearby.sql`（4 张表）；已设置 `NEARBY_ACCOUNT_API_BASE`、`NEARBY_ALLOWED_ORIGINS` 与 `NEARBY_HANDLE_SECRET`。CORS 预检和 401 身份保护已实测。
  - **限制**：workers.dev 与 `kamitsubaki.wiki` 跨站，浏览器不会把 `api.kamitsubaki.wiki` 的账号 Cookie 发给该 Worker，因此直接跨域调用会返回 401。要使用它，站点账号应通过 **Pages Function 同源代理**（设置 `NEARBY_UPSTREAM_URL=https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev`，仓库的 `functions/api/nearby/[[path]].js` 已支持转发 Cookie），或在账号 API 同域添加 Worker route。
  - 当前账号还可作为**预览站**：同一 Worker 已绑定 `ASSETS` 并部署 `dist`，URL 为 `https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev`；静态页面可用，但 `workers.dev` 与账号 API 跨站/CORS 不兼容，附近登录与共享会返回 401。生产域名仍需站点账号的 Pages 项目或同域代理。
  - 独立 Worker 的部署只完成了后端/预览；当前账号没有站点 Pages 项目和 `kamitsubaki.wiki` Zone，无法代替站点账号设置构建变量或重新部署静态站。站点账号应设置 `NEARBY_UPSTREAM_URL`（同源代理，推荐）或把 Worker 挂到账号 API 同域；直接设置 `PUBLIC_NEARBY_API_BASE` 跨域调用会因 Cookie 不可用而返回 401。设置后需要重新构建/部署静态站。

## 10. 地图 Key 申请与配置

**不要提交任何真实 key。** 三个 key 都是浏览器可见配置，安全性依赖服务商侧的域名/API 限制，而不是保密。

高德 AMap（中国大陆默认）：

1. 在高德开放平台创建 Web 端（JS API）应用，key 填入 `PUBLIC_AMAP_KEY`。
2. 在提供静态页面的同一站点配置 `AMAP_JS_KEY` 和秘密绑定 `AMAP_SECURITY_CODE`。从部署配置与本地 `.env*` 移除旧变量 `PUBLIC_AMAP_SECURITY_CODE`，已经公开过的安全密钥应在高德控制台轮换。
3. 绑定**域名白名单**：生产 `kamitsubaki.wiki`；本地开发可加 `127.0.0.1`/`localhost`（如平台支持）。
4. 高德底图使用 GCJ-02；适配层负责 WGS84→GCJ-02 展示转换，保留高德 logo/版权。

Pages 通过 `public/_routes.json` 将 `/_AMapService/*` 交给同源 Function，独立 Worker 在托管静态页面时也可接收该路径。代理仅处理高德底图所需的指定 GET 路径，检查同源及对应的浏览器 key，请求高德时只附带站点来源及密钥。缺少绑定或者 key 不匹配时，页面按地区顺序降级到其他已配置的地图。接入方式参见[高德安全密钥文档](https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode)。

Google Maps（海外默认 / 高德失败回退）：

1. 在 Google Cloud 项目启用 **Maps JavaScript API**（只需该 API），创建 API key。
2. Application restrictions 选 **HTTP referrers**，至少包含 `https://kamitsubaki.wiki/*` 与本地 `http://127.0.0.1:*`；不要使用“无限制”。
3. API restrictions 只允许 Maps JavaScript API；按需设置配额/预算告警。Google Maps 需要绑定计费账号。
4. key 填入 `PUBLIC_GOOGLE_MAPS_KEY`；不配置时 CN 只用高德，海外页面显示地图未配置降级。

天地图（可选第三回退）：仅在配置 `PUBLIC_TIANDITU_KEY` 时参与；控制台创建“浏览器端”应用、绑定域名；使用 CGCS2000，与 WGS84 城市尺度差异可忽略，不做 GCJ-02 偏移。

生产部署：key 放在 Cloudflare Pages 的构建环境变量中，按环境（预览/生产）使用不同 key 与域名白名单；不要写进 `.env.example` 或提交任何真实值。本次接入的真实 key 只存在于本机 `.env.local` 或部署环境，未提交到仓库。

## 11. 本地开发与演示数据

本地开发有两条互不混用的通路：

| 通路 | 组成 | 用途 |
| --- | --- | --- |
| 本地演示 | `scripts/nearby-dev-server.mjs`（`node:sqlite`）+ Astro dev | 本机调试页面与接口，演示数据、DEV 身份 |
| 生产 | Cloudflare Pages Functions + D1 + 账号 API | 真实部署，浏览器 Cookie 校验 |

启动（两个终端）：

```sh
# 终端 1：本地 nearby 接口 + SQLite（默认 127.0.0.1:8788）
pnpm nearby:dev
# 等价：node scripts/nearby-dev-server.mjs
# 端口被占用时：NEARBY_DEV_PORT=8789 node scripts/nearby-dev-server.mjs

# 首次需要演示数据时（写入 dev-self、dev-a…dev-f 共 7 个演示用户）
pnpm nearby:dev:seed
# 重建演示库：node scripts/nearby-dev-server.mjs --reset --seed

# 终端 2：Astro 开发服务器（经 dev proxy 访问本地接口）
NEARBY_DEV_SERVER=1 pnpm dev --host 127.0.0.1 --port 4321
# 本地接口不在默认端口时，同时设置 NEARBY_DEV_API 指向实际地址
# NEARBY_DEV_SERVER=1 NEARBY_DEV_API=http://127.0.0.1:8789 pnpm dev --host 127.0.0.1 --port 4321
```

Windows PowerShell 用 `$env:NEARBY_DEV_SERVER='1'; pnpm dev --host 127.0.0.1 --port 4321`。浏览器打开 `http://127.0.0.1:4321/zh/nearby/`。本地开发服务默认把地区提示设为 `CN`（`NEARBY_DEV_REGION` 可改为 `US` 等），用于在无 Cloudflare 边缘信息时验证高德/Google 顺序；生产地区来自 `request.cf.country`。

- `NEARBY_DEV_SERVER=1` 让 Astro dev 把 `/api/nearby/*` 和 `/_AMapService/*` 代理到本地接口（默认 `http://127.0.0.1:8788`，`NEARBY_DEV_API` 可覆盖）。本地测试高德时，在启动 `nearby:dev` 的进程中提供 `AMAP_JS_KEY` 与 `AMAP_SECURITY_CODE`。Astro 构建只需要浏览器端 `PUBLIC_AMAP_KEY`。
- 本地开发服务使用 Node 内置 `node:sqlite`（需要 Node 22+），默认数据库为 `.local/nearby-dev.sqlite`（`NEARBY_DEV_DATABASE` 可覆盖），服务默认监听 `127.0.0.1:8788`（`NEARBY_DEV_HOST`/`NEARBY_DEV_PORT` 可覆盖）；接口响应带 `development: true`，页面显示 **DEV** 徽标。
- 演示数据：`--seed` 写入 `dev-self`、`dev-a`…`dev-f` 共 7 个带 `dev-` 前缀的演示用户（默认围绕上海坐标 31.2304,121.4737，可用 `NEARBY_SEED_LAT`/`NEARBY_SEED_LNG` 覆盖），覆盖在线/离线、同单元聚合、范围外等场景；只用于本机验收，**不能作为生产数据来源**，也不要把本地 SQLite 文件或种子数据提交到仓库。
- 本地演示身份：dev server 启动时设置 `NEARBY_DEV_AUTH=true` 与 `NEARBY_DEV_ORIGINS`（4321/4322 回环地址），默认身份为 `dev-self`，可用 `NEARBY_DEV_USER` 或 `nearby_dev_user` cookie 切换演示账号（仅回环地址生效）；生产环境必须不设置 `NEARBY_DEV_AUTH`，生产代码路径不 seed、不返回演示数据。
- 生产通路要求真实浏览器 Cookie 与 Cloudflare D1 绑定；本地演示的“登录成功”不代表生产账号校验可用（见第 9 节的 host-only Cookie 待验证项）。

> 端口、SQLite 文件位置与演示数据细节以 `scripts/nearby-dev-server.mjs` 和 `astro.config.mjs` 的最终实现为准；脚本变化时同步更新本节。

## 12. 验证清单

按影响面从小到大执行（Node 版本见第 13 节）：

```sh
# 本文档自身的入口 / 环境变量 / 链接检查
node --test tests/nearby-docs.test.mjs

# 地图与样式测试（由对应实现方提供）
node --test tests/nearby-map-provider.test.mjs tests/nearby-map-markers.test.mjs tests/nearby-ui.test.mjs

# 文档链接（含本目录内的相对链接）
pnpm docs:check
```

人工验收：

- [ ] 页面在 `/zh/`、`/zh-tw/`、`/zh-hk/`、`/ja/`、`/en/` 都从 LABs 进入 `/nearby/`。
- [ ] 公开地图可供访客浏览。访客切到附近观测者时显示登录提示。本地 DEV 身份显示 DEV 标记，生产不得出现 DEV 通路。
- [ ] 首次授权前不请求定位；同意后成功共享；拒绝后可用手动设置。
- [ ] DevTools Network 中所有请求只出现 `cell`，没有任何 `lat/lng`；Application 的 localStorage/sessionStorage 无坐标；URL 无坐标。
- [ ] 同一个位置重复分享得到同一个 `cell` 和固定中心，没有随机抖动。
- [ ] 四档筛选、最近用户、仅看在线行为符合第 6、7 节；最近用户在范围外时不自动改筛选。
- [ ] CN 高德 / 非 CN Google 首选失败时（断网/错误 key）自动切另一家；刷新同一天不反复重试失败 provider；切换后视野/筛选/选中保持。
- [ ] 全部已配置 provider 不可用时列表仍可用，重试可恢复。
- [ ] 心跳默认 30s、超时默认 90s（均可配置）；停止心跳超过超时阈值后他人界面显示离线；全站在线数与范围在线数口径正确。
- [ ] 停止共享后他人列表移除；登出后保留模糊位置但离线；账号删除清理对应行。
- [ ] 移动端 320px 宽可用，面板不遮挡地图关键控件；键盘可操作对话框与按钮。
- [ ] `.env.example` 无真实 key；页面无 MapKit 引用。

已执行/未执行的真实结果记录在 `docs/nearby/VERIFICATION.md`（由 qa 维护）。

## 13. 未验证项与已知限制

以下内容**尚未在真实环境验证**，发布前必须复核：

- **中国大陆 / 海外真实网络**：本机测试经代理（127.0.0.1:7897），不是中国大陆或海外真实网络；高德/Google/天地图的实际可达性、加载耗时、SDK 版本行为以真实网络为准。高德底图 GCJ-02 与 WGS84 的展示转换已做单元测试，但未用真实底图/已知地标复核。
- **生产账号 Cookie 作用域（身份桥）**：页面在 `kamitsubaki.wiki`、账号 API 在 `api.kamitsubaki.wiki`。若账号服务的会话 Cookie 为 host-only（仅 `api.kamitsubaki.wiki` 可读），Pages Function 无法从浏览器请求里读到该 Cookie，身份校验会失败。上线前必须确认账号服务 `Set-Cookie` 的 `Domain`/`SameSite`，或把 `/api/nearby/*` 挂到账号 API 同域、或提供同域代理；不能因本地 DEV 身份通过就认为生产可用。
- **地图 Key**：本机 Chrome 已试载真实高德底图，正式域名的高德白名单、配额与超限表现，Google 的 referrer/API 限制与计费告警，以及天地图的域名白名单仍待生产核对。
- **D1 部署**：预览与生产的 `NEARBY_DB` 绑定、账号删除清理接线及真实账号数据仍待生产联调。
- **浏览器/设备**：Geolocation 授权流程、iOS/Android 真机、深色模式与地图底图适配、第三方 Script 被 CSP 拦截等需真机验收。
- **地图服务资料**：`docs/nearby/map-provider-research.md` 中的官网结论有抓取日期；服务商文档可能变化，key 申请流程以官方为准。

## 14. English summary

"Nearby users" is a LABs beta feature at `/{locale}/nearby/`. After consent, the browser turns a WGS84 position into a geohash-7 cell (about 153 m × 153 m) and uploads only the cell id; the server decodes the fixed cell centre, so raw coordinates never reach requests, the database, logs, URLs or storage. Distances are shown as approximate buckets, and the same cell always maps to the same centre (no jitter).

The map provider follows the Cloudflare edge country hint: mainland China (`request.cf.country === 'CN'`) prefers AMap, everywhere else prefers Google Maps. AMap display coordinates are converted from the site's WGS84 centre to GCJ-02 inside the adapter only; requests, storage, distance math and page state stay WGS84. If the preferred provider fails or times out (8 s), the page automatically falls back to the other configured provider (Tianditu remains an optional third fallback); map view, zoom, filters, selection and panel state are preserved, and a failed provider is not retried again on the same day. All providers failing downgrades to a usable list. Apple MapKit JS is intentionally not implemented.

Presence is account-based: a site-wide heartbeat every 30 s (configurable) keeps the session alive, and a session counts as offline after the 90 s timeout (default, configurable). `globalOnline` is the site-wide deduplicated count, while `onlineCount` is the number of online sharing users within the selected radius. Logging out (or closing the page) ends the current presence session but keeps the blurred share; withdrawing deletes the share; account deletion cleans the nearby rows.

Deployment uses Cloudflare Pages Functions with the D1 binding `NEARBY_DB` and the migration in `nearby-service/migrations/0001_nearby.sql`; copy `nearby-service/wrangler.example.toml`, fill the real database details locally, then apply with Wrangler (see section 8). Local development runs `scripts/nearby-dev-server.mjs` (Node `node:sqlite`) plus `NEARBY_DEV_SERVER=1 pnpm dev`, with a dev-only identity and demo seeds kept strictly separate from the production account-Cookie path. All real-network, production-Cookie, map-key and D1 deployment behaviour is unverified; see section 13.

## 15. 地区同好群地图与审核

- `?mode=groups` 加载站内矢量分区和公开群目录。港澳台可在「中国」地图上选择，侧栏按所选地区筛选活动。线下活动与地点目录直接从站点活动中心 API 同步。
- 线下活动由地图页从 `PUBLIC_COMMUNITY_API_URL`（缺省 `https://api.kamitsubaki.wiki`）的 `/api/activity-center` 拉取，本地开发与线上读取同一真实数据源。时间窗口为当天起 180 天，排除已取消与已结束条目。活动区接口失败时，地图与群目录照常渲染。
- 同人企划按 `source=community` 逐国拉取并缓存。缺少一级行政区代码时，地图按活动所属国家匹配地点文字，或用内置城市映射和地点目录反查。无法确定行政区的活动仍可在国家级侧栏查看。
- 官方活动按 `source=official` 全局拉取一次。纯线上、广播及无法唯一匹配省份的地点会跳过。已定位的同名同地活动按场馆时区的自然日合并，日程间隔不超过 7 天时可跨越休馆日。跨日合并结果在地图与侧栏计为一场。
- Pages Functions 使用 `COMMUNITY_GROUPS_DB`，也可以复用已有的 `NEARBY_DB`。在该绑定指向的 D1 应用 `nearby-service/migrations/0002_community_groups.sql`。当两个功能共用 D1 时，可用第 8 节的 Wrangler 命令应用待执行的迁移。该迁移创建同好群表并发布首个真实群「神椿观测站wiki交流群」，重复执行会保留已有群及其审核更新或归档状态。
- `src/lib/communityGroups/schema.sql` 定义同好群表结构。本地 `pnpm dev` 和 `scripts/nearby-dev-server.mjs` 建表后自动写入同一个真实群。`--seed` 另为附近观测者添加演示账号。
- `PUBLIC_COMMUNITY_GROUPS_API_BASE` 留空走同源。Pages 可用 `COMMUNITY_GROUPS_UPSTREAM_URL` 代理到 HTTPS Worker，缺省时尝试 `NEARBY_UPSTREAM_URL`。上游须部署同好群入口并在 `NEARBY_ALLOWED_ORIGINS` 配置站点来源。若登录 Cookie 只发送给账号 API 域名，可将前端 API 基地址指向该域名上的同好群 Worker，由浏览器直接携带 Cookie。
- 跨 Cloudflare zone 代理会替换来访 IP。用同一 `COMMUNITY_GROUPS_PROXY_SECRET` 分别配置 Pages 与上游，将短时签名的 IP 哈希传给举报接口，保留按来访 IP 的限流。直连 D1 或同 zone 代理可使用边缘提供的 IP。
- 在 Pages 的 `COMMUNITY_GROUPS_REVIEWERS` 设置允许审核的站点账号 ID，以逗号分隔。投稿人在 `/{locale}/community/groups/apply/` 保存或提交。在 `/{locale}/contribute/review/?kind=groups` 讨论和追踪版本。审核员从同一入口查看待审核队列、核验依据并作出决定。
- 群目录和活动跳转使用完整 ISO 地区码。现有活动 API 与地点目录使用短码时，前端在调用边界转换。群投稿沿用站点 Cookie 身份桥，联系方式和身份凭据只显示给审核员。
- 中国大陆及附图矢量根据[天地图行政区划数据的分发版本](https://github.com/JayMuShui/chinese-global-compliant-geodata/tree/main/src/geojson/countries/as/chn/global)简化。日本矢量源自[地球地図日本，经 Data of Japan 转换](https://github.com/dataofjapan/land)。中国地图同时链接带审图号的标准地图参考件。
