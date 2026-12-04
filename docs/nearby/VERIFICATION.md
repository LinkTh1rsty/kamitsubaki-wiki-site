# 「附近的用户」独立验收报告（VERIFICATION）

- 验收角色：独立 QA/验收（不修改任何产品源码）
- 验收时间：2026-11-15（Asia/Hong_Kong）
- 仓库：`kamitsubaki-wiki-site`（worktree `main`，附近功能为未提交变更）

## 2026-12-05 补测：心跳和账号返回契约

- 默认值定为 30 秒间隔、90 秒超时。实际处理请求的服务可分别设置 `NEARBY_HEARTBEAT_SECONDS` 与 `NEARBY_PRESENCE_TIMEOUT_SECONDS`。`/me` 和心跳返回同一配置，全站组件据此调整定时器。
- Node 22.23.4 下真实共享路由和内存 SQLite 验证了 45/120 覆盖、119 秒仍在线、120 秒离线、无效组合回退。浏览器脚本回归覆盖定时器收到较新配置时重设，以及请求体只传会话 ID。
- `/me` 经认证后返回本人 `viewer: {id, displayName, avatarUrl}`，后两项可为 `null`。HTTP 测试对三项键和值作了精确断言。

### 本机 Chrome 回归

- `NEARBY_DEV_SERVER=1` 和 `pnpm nearby:dev:seed` 启动同源代理与内存 SQLite，使用 7 个演示用户。五种语言 × 明暗主题 × 320/1440px 共 20 组通过。逐组验证了同意弹窗里的 `#cursor[popover]`、同意前无定位请求、自动定位只提交模糊单元、拖拽后手动选点、四档范围、最近用户在范围外时保留筛选、地图不可用时列表仍可查询、以及全站心跳。矩阵中的地图 SDK 和浏览器定位使用可重复的测试输入。
- 单独用 Chrome 1440px 深色模式打开真实高德底图。站内就绪探针返回 204，真实初始化请求返回 200。地图接受拖拽和手动选点，分享对话框保留原生焦点及 Esc 关闭，语言下拉选项在自定义光标下可正常命中。真实本机 SQLite 接收到两次按 4/12 测试配置发出的心跳。
- 当日生产版本标记为 `9d8330bd6`，Nearby 页面与 `/api/nearby/me` 均返回 404。正式账号、生产 D1 和硬件网络场景依下列清单验证。[生产版本标记](https://kamitsubaki.wiki/.well-known/wiki-release.json)

### 运维上线核对清单

- [ ] 在预览和生产各检查一次 `/_routes.json`。请求 `/api/nearby/me` 时，匿名应返回 401，已登录测试账号应返回自身资料。检查 `GET /api/nearby/me` 到账号服务的 Cookie 作用域及实际转发，记录状态码即可。
- [ ] 选择 Pages 直连 `NEARBY_DB` 或由 `NEARBY_UPSTREAM_URL` 转发到独立 Worker。代理只能转发浏览器已发给站点的 Cookie。若会话 Cookie 仅限 `api.kamitsubaki.wiki`，需先在账号域挂载 `/api/nearby/*`，或由账号维护者调整会话范围。
- [ ] 在对应环境绑定 `NEARBY_DB`、应用建表迁移并确认预览／生产隔离。使用测试账号确认同意、共享、撤回和离线。账号删除流程应在会话仍有效时调用 `DELETE /api/nearby/account`，验证共享、同意和会话均被清理，并检查失败重试。
- [ ] 在构建环境绑定公开地图 key。发布环境为高德设置 `AMAP_JS_KEY` 和秘密绑定 `AMAP_SECURITY_CODE`，轮换旧值并移除 `PUBLIC_AMAP_SECURITY_CODE`。在正式域名核对高德、Google 和天地图各自的域名与 API 限制。
- [ ] 在中国大陆及海外网络用真机验证 HTTPS Geolocation 授权、拒绝、定位超时、地图优先顺序和服务商故障回退。确认 Nearby 页面最终响应的 Permissions-Policy 允许本站定位。

## 2026-12-04 补测：Pages 路由与高德安全密钥

- Pages 的静态路由表已包含 `/api/nearby/*` 和 `/_AMapService/*`。Wrangler 编译成功，产出的 Worker 在本机 workerd 中接收了两条路径。高德就绪探针在绑定匹配时返回 204，不带同源上下文的请求返回 403。未绑定 D1 的 Nearby 接口返回 503 `not_configured`。
- 高德安全密钥通过 `AMAP_SECURITY_CODE` 服务端绑定传给高德。使用本机 Chrome 和开发代理加载了真实的高德 SDK，底图触发 `complete`，观测到 `/_AMapService/v3/log/init` 返回 200，响应中没有出现用于该次请求的安全密钥。
- 产物检查还发现账号模块曾把整份公开环境对象嵌入浏览器脚本。改用逐个读取所需的工作区变量后，回归测试保留了隔离工作区的账号来源验证。Vite 在准备客户端环境时也会移除旧高德变量，已用真实开发服务器的模块转换验证。
- 测试覆盖 key 不匹配、跨源请求、无绑定和非底图路径，以及高德不可用时回退 Google。生产域名、供应商白名单、旧密钥轮换与生产账号联调仍待发布环境确认。

## 2026-12-04 补测：撤回同意和写入一致性

- 两个撤回入口 `POST /consent`（`granted: false`）和 `DELETE /share?revokeConsent=1` 在一个事务中更新同意并删除共享位置。写入共享位置时由同一条 SQL 核对当前授权，账号清理也在一个事务中删除共享、同意与在线会话。授权与位置更新的限流额度用尽后，仍可停止共享或撤回同意。
- 并发回归使用 `node:sqlite` 验证位置更新和撤回同意同时进行后，账号状态为未同意且不存在共享行。用本机 workerd 与临时 D1 通过实际 Worker 入口验证了共享、两个撤回入口、撤回后拒绝更新和账号清理。认证使用本地演示身份。
- 浏览器测试模拟开始定位后退出登录。迟到的定位结果被丢弃，页面继续显示登录提示，未发出共享位置的请求。
- 当前生产站版本标记为 `9d8330bd6`。`/zh/nearby/` 与 `/api/nearby/me` 实测均返回 404。生产账号、Cookie 与生产 D1 的联调仍待验证。

## 2026-11-15 追加：Worker 预览部署（nearby-api）

- 按用户要求，把当前 `dist` 静态站与 nearby API 一起部署到 Worker `kamitsubaki-nearby-api`：`https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev`，版本 `3abc8fd2-8e1a-4011-bccb-aa813eb04930`。
- 实测：`/`、`/zh/nearby/`、`/en/nearby/` 返回 200；`/api/nearby/me` 返回 401（身份保护）；页面 HTML 含 Google/高德/天地图公开配置；`_headers` 对 nearby 路径为 `geolocation=(self)`，全局不再包含冲突的 `geolocation=()`；D1 表与 Worker Secret 保留。
- 为适配 Workers Static Assets，部署时移除了 `dist/_redirects`（其中是 Pages 自定义域绝对跳转，Worker 会拒绝）；这会让预览站缺少语言子域跳转，但 `kamitsubaki.wiki` 的生产 Pages 入口不受影响。
- **重要限制**：预览站在 `workers.dev`，账号 API 的 CORS 不包含该 Origin，且 `api.kamitsubaki.wiki` 的会话 Cookie 不会发给 `workers.dev`；因此预览站只能以游客状态浏览静态页面，登录/在线/附近共享会返回 401。生产可用仍需账号服务同域 Cookie 或站点域名代理。
- `kamitsubaki-wiki-site` Worker 未被覆盖（其部署仍为原 hello-world）；本次没有修改 `kamitsubaki.wiki` 生产站点。

## 2026-11-15 追加：Cloudflare 后端部署（当前账号）

- 使用本机 Cloudflare OAuth 账号（`Renkohakurei@163.com`，`c8a193f28b361d3250f4e6cf88db0fbc`）创建 D1 `kamitsubaki-wiki-nearby` 并应用 `nearby-service/migrations/0001_nearby.sql`，确认 4 张 nearby 表存在。
- 部署 Worker `kamitsubaki-nearby-api`：`https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev`；绑定 `NEARBY_DB`，设置 `NEARBY_ACCOUNT_API_BASE`、`NEARBY_ALLOWED_ORIGINS` 与 `NEARBY_HANDLE_SECRET`。
- 实测：无 Cookie 的 `GET /api/nearby/me` 返回 401；带 `Origin: https://kamitsubaki.wiki` 返回 401 且 CORS 允许来源/凭据；`OPTIONS` 预检返回 204；D1 迁移成功。
- **该账号没有站点 Pages 项目和 `kamitsubaki.wiki` Zone**，因此没有上传/重新部署静态站点，也没有设置站点构建变量。Worker 与 `kamitsubaki.wiki` 跨站时无法收到 `api.kamitsubaki.wiki` Cookie，直接调用会 401；仓库的 Pages Function 已增加 `NEARBY_UPSTREAM_URL` 同源代理模式（转发 Cookie）供站点账号部署。
- **仍未验证**：站点账号的 Pages 构建变量、同源代理部署、生产账号 Cookie 作用域、生产 D1 绑定（若不用 Worker）、真实域名白名单和跨地区网络。

## 2026-11-15 追加：真实浏览器地图验证（本机）

- 使用上游同步后的构建产物 + `dist` 静态服务（`127.0.0.1:8099`）+ 本地 nearby API（`--seed`，`NEARBY_DEV_REGION=CN`），Chrome 157 headless 打开 `/zh/nearby/`。
- 中国区路径实际加载 **高德 AMap JS API 2.0**：`data-map-provider="amap"`、暗色底图瓦片与中文道路名可见、地图状态“地图已加载”、地图署名含 `© 2026 AutoNavi`；页面显示附近列表、距离与离线标记。
- 另在同一浏览器页面单独注入 Google Maps JS API：`window.google.maps` 可用、可创建 `Map` 实例（`map_ok`），说明提供的 Google key 在本机浏览器可加载；未验证生产域名 referrer 限制。
- 高德与 Google 的真实 key 只存在于本机 `.env.local` / 构建产物（不提交）；截图仅保存在 `.local`，未提交。
- 本机身份用 dev 账号 mock 了账号状态；**生产账号 Cookie 身份桥仍未验证**。中国大陆/海外真实网络、域名白名单、配额与真实地图内容准确性仍未验证。

## 2026-11-15 追加：地图提供商调整（上游同步后）

- 远端同步（`upstream/main` 合并）后，地图提供商改为：**海外默认 Google Maps，中国大陆（`request.cf.country === 'CN'`）默认高德 AMap**；天地图保留为可选第三回退。
- 高德适配层新增 GCJ-02 展示转换（WGS84 仅用于请求/存储/距离），并由 `tests/nearby-map-amap.test.mjs` 覆盖坐标往返、安全密钥加载、暗色样式与手动选点。
- 本机 `.env.local` 配置了 Google/高德/天地图真实 key（不提交）；已用代理验证三个 SDK URL 返回 200，但**真实浏览器底图、域名白名单、配额、中国大陆/海外网络仍未验证**。本报告中早先“天地图默认”的描述由本节取代。

- 验收对象：页面 `src/pages/[locale]/nearby.astro`、`src/scripts/nearbyPage.js`、全站心跳 `src/scripts/nearbyPresence.js` + `src/components/NearbyPresence.astro`、Pages Function `functions/api/nearby/[[path]].js`、核心库 `src/lib/nearby/**`、D1 迁移 `nearby-service/migrations/0001_nearby.sql`、本地服务器 `scripts/nearby-dev-server.mjs`、样式 `src/styles/nearby.css`、多语言 `src/lib/nearbyCopy.mjs`、地图适配 `src/lib/nearby/map/**`。
- 本报告只记录**实际执行**过的命令与结果；未能验证的内容在「未验证项」中单列，不把环境限制或委托验证写成通过。

## 0. 结论摘要

| 验收项 | 结论 | 关键证据 |
| --- | --- | --- |
| 隐私：无 consent 不会上传位置 | 通过 | 客户端 consent gate 静态 + jsdom 流程测试；服务端 `PUT /share` 无 consent 返回 409 `consent_required`（真实 HTTP） |
| 隐私：原始坐标不进入请求/DB/日志/存储/URL | 通过（有边界） | 真实 HTTP 全响应扫描、DB 二进制扫描、`nearby_shares` 无坐标列、请求体仅 `cell/accuracyM/source/profile`；浏览器端由 jsdom 测试覆盖本地存储无坐标；未在真实浏览器 DevTools 复核 |
| 同 cell 幂等 / 无随机抖动 | 通过 | 20s 节流窗口内重复同 cell：`throttled:true`、`updatedAt` 不变、单行、中心不变；服务/HTTP 双层测试 |
| 四档筛选 + 排序 + onlineOnly | 通过 | 真实 HTTP 与服务测试；100/500/1km/10km 单调、距离升序、onlineOnly 只返回在线 |
| 最近用户 outsideRadius 提示且不改筛选 | 通过 | 真实 HTTP（dev-f 视角 20.9km 外，`outsideRadius:true`、`radius` 保持请求值）+ jsdom（提示 outside、aria-pressed 仍为 1km）+ 静态（renderNearest 无 setRadius） |
| 退出登录保留位置且离线 | 通过 | 服务/HTTP：`presence/end` 后 `me.share` 仍在、他人列表 online=false；页面账号状态监听静态审查 |
| 多标签/多设备去重 | 通过（同账号多会话） | 服务/HTTP：两个 session 同一账号 `globalOnline` 仍计 1；多标签各自 session 由客户端 sessionStorage 隔离（静态） |
| 断网/超时/失败分支 | 部分通过 | 服务端点位：心跳超时 90s 实测（回拨 `last_seen_at`）、429/Retry-After、503 重试（jsdom 模拟）；页面真实断网/离线事件未用真实浏览器验证 |
| 撤回后 list/nearest 不再返回 | 通过 | 真实 HTTP：`DELETE /share?revokeConsent=1` 后 list 无该用户、nearest 不再选中、再 share 需重新 consent（409） |
| 地图资源失败时列表可用 | 通过（无真实地图 key/浏览器） | 无 key 时 jsdom 实际渲染：地图显示 unavailable，列表/筛选/最近用户仍工作；有 key 的自动回退由既有 map 测试覆盖，真实 SDK 网络行为未验证 |
| 移动端面板/暗色/键盘/aria | 静态通过，真机未验证 | CSS 35vh/75vh、`prefers-reduced-motion`、focus-visible、dialog aria；jsdom 面板 toggle/aria 测试；未在 320px 真机/屏幕阅读器验证 |
| 多语言键缺失 | 通过 | 5 locale 全量键覆盖测试（页面 + 脚本引用的 131 个 key 无缺失，格式化占位符齐全；zh-tw/zh-hk 由 `resolveLocaleCopy` 转繁体） |
| `_headers` 只对 nearby 放开 geolocation | 静态通过；合并语义已实测 | 解析 `public/_headers`：仅 5 locale × 2 条 nearby 规则为 `geolocation=(self)`，全局规则不再包含 geolocation，避免多个 Permissions-Policy 头取交集后禁用定位；Workers Assets 预览实测曾同时返回两个头，现已修正 |
| 全站心跳覆盖与未登录行为 | 通过（有边界） | `BaseLayout` 唯一挂载点，`WorkspaceLayout`/`DocsLayout` 都包 `BaseLayout`；jsdom：已登录每页 1 次 `/me` + 1 次心跳、匿名每页 1 次 `/me` 且 0 心跳；未登录仍会发 1 次 `/me` 探测（设计使然，见 §5） |
| 构建产物 | 通过（只读+静态预览） | Lead 构建完成（12m23s）；5 locale `dist/*/nearby/index.html`、CSS/JS 引用与 `dist/_headers` 检查 77/77；`astro preview` 真实 HTTP 5 locale 均 200 |

本次共发现 2 个产品缺陷：**BUG-1（已修复并复测通过）**、**BUG-2（跨 ±180° 经线低危边缘缺陷，已修复并复测通过）**。另有 2 项契约偏差/待定项与若干环境限制，见 §6、§7。

## 1. 环境与限制

| 项 | 值 / 说明 |
| --- | --- |
| OS | Windows（本机） |
| Node | v24.12.0 |
| pnpm | 11.1.1 |
| `.node-version` | 22.23.4 |
| 测试框架 | Node 内置 `node:test` + `node:sqlite`（ExperimentalWarning 属正常） |
| DOM 测试 | jsdom 30.1.1（仓库已有依赖） |
| 浏览器 | 无真实浏览器/无 Playwright；Geolocation 权限、真机、屏幕阅读器、真实地图 SDK 均未验证 |
| 网络 | 本机直连/经本机代理，非中国大陆或海外真实网络 |
| 地图 key | 仓库与 `.env*` 无真实 key；验收在**无 key**条件下进行，天地图/Google 真实加载未验证 |
| 账号 | 本地 `NEARBY_DEV_AUTH=true` 演示身份（仅回环地址）；生产 Cookie 身份桥未验证 |
| 数据库 | 本地 `node:sqlite`；生产 D1 未连接 |
| 构建 | 本机 Windows 构建由 Lead 统一执行；本报告只读检查产物，不并发写 `dist` |

## 2. 实际执行的命令与结果

### 2.1 版本检查（环境限制，如实记录失败）

```sh
pnpm node:check
# 实际结果：exit 1
# Error: Node.js 22.23.4 is required by .node-version; running 24.12.0.
# at assertNodeVersion (scripts/check-node-version.mjs:9:11)
```

`pnpm build` 的 `prebuild` 会先执行 `node scripts/check-node-version.mjs`，因此**本机 Node 24 下 `pnpm build` 的 prebuild 预期失败**。为不伪造通过，本次验收没有把 `pnpm build` 记作通过；完整构建由 Lead 在统一环境执行（另见 §4 构建产物检查）。这不属于附近功能的失败。

### 2.2 依赖与文档检查

```sh
pnpm docs:check
# 实际结果：exit 0
# Checked 201 Markdown documents; local links resolve.
```

### 2.3 全部 nearby 测试（含本次新增 QA 测试）

```sh
node --test "tests/nearby-*.test.mjs"
# 见 §2.6 汇总（含 QA 新增文件）
```

### 2.4 全量测试

```sh
WIKI_TEST_CONCURRENCY=4 pnpm test
# 结果见 §2.6 汇总
```

限制并发是为了避免与本机 Lead 的构建争用内存；运行的是完整文件集合（`scripts/run-tests.mjs`）。

### 2.5 本地真实 HTTP 端到端（独立端口 8790，避免与 Lead 的 8788 冲突）

启动：

```sh
$env:NEARBY_DEV_PORT='8790'; $env:NEARBY_DEV_DATABASE='.local/nearby-qa.sqlite'
node scripts/nearby-dev-server.mjs --reset --seed
# [nearby-dev] seeded 7 demo users around 31.2304, 121.4737 (development only)
# [nearby-dev] http://127.0.0.1:8790/api/nearby/ (database: .local/nearby-qa.sqlite)
```

用 `curl.exe` 与 Node 原生 `fetch` 对**真实监听端口**发起请求；`curl` 覆盖：

- `GET /me`：200，返回 `viewer/consent/presence/config/development`；未登录（非回环 Host、无 Cookie）401。
- `GET /list`：默认 radius=1000，`total/onlineCount/globalOnline/scope/items` 齐全；100/500/1000/10000 四档；`onlineOnly=0|1|true`；无效 radius 400。
- `GET /nearest`：`radius=100` 时 `outsideRadius:false`；以远处 dev-f 为视角时 `outsideRadius:true` 且 `radius` 仍为 100。
- `POST /consent`：granted true/false 均 200；无效 JSON 400、错误 content-type 415、>16KB 413。
- `PUT /share`：无 consent 409 `consent_required`；含 `lat/lng` 400 `raw_coordinates_rejected`；未知字段 400 `invalid_request`；非法 geohash 400；非法 source 400；consent 版本不符 400；成功 200 且只返回 cell/中心/accuracy/source/profile 快照。
- 同 cell 20s 内重复：200 + `throttled:true`，`updatedAt/center/accuracy/source` 均不变，DB 仅 1 行。
- 不同 cell 20s 内：429 `rate_limited` + `retryAfterSeconds:20` + `Retry-After: 20`。
- `POST /presence/heartbeat`：两个 session 同账号 `globalOnline` 计 1；session 属于其他账号 403 `invalid_session`；第 9 次/分钟 429 + retryAfter。
- `POST /presence/end`：本人 session 结束；其他账号的 session 结束请求 200 但不生效；位置保留且他人列表 `online:false`。
- 90s 超时：直接回拨 SQLite `last_seen_at` 120s 后列表离线；再次心跳恢复在线。
- `DELETE /share?revokeConsent=1`：list/nearest 不再返回；`me.share=null`、`consent.granted=false`；重新 share 409，重新 consent 后可 share。
- `DELETE /account`：share/consent/presence 全部清理。
- CORS：允许来源返回 ACAO/credentials/vary；非允许来源 403 `origin_not_allowed`；无 Origin 无 CORS 头；预检 204。
- 响应头：`cache-control: no-store, max-age=0`、`x-content-type-options: nosniff`、`referrer-policy: no-referrer`。
- 未知路由 404；错误方法 404；额外 query 参数（如 `lat=`）被忽略且不进入数据库。

汇总：**53/53 探针通过**（`node .local/nearby-qa-probes.mjs`，exit 0）。完整探针输出保存在 `.local/nearby-qa-probes.mjs`（QA 本地脚本，非产品源码）。

### 2.6 测试汇总

| 命令 | 结果 |
| --- | --- |
| `node --test "tests/nearby-*.test.mjs"` | **128/128 通过**，exit 0，约 11.0s（含 QA 新增 contract 13、presence 7、static 14；Lead 的 client-flow 5 亦在其中） |
| `WIKI_TEST_CONCURRENCY=4 pnpm test` | exit 1；**1029 tests / 1022 pass / 7 fail**；7 个失败均与 nearby 无关（见 §2.7），nearby 相关测试全通过 |
| `pnpm exec astro check` | **exit 0**；Result (846 files)：0 errors、0 warnings、129 hints |
| `pnpm docs:check` | exit 0，**202 篇** Markdown 文档本地链接通过 |
| `pnpm node:check` | exit 1（Node 版本环境限制，预期） |

### 2.7 测试结果（最终）

- **nearby 测试**：`node --test "tests/nearby-*.test.mjs"` → **128/128 通过，exit 0**（约 10.96s），覆盖既有 87 项 + QA 新增 contract 13 + presence 7 + static 14 + Lead 新增 client-flow 5（及后续随产品变化新增的用例）。其中 contract/presence/static 三个 QA 文件均独立 exit 0。
- **全量 `pnpm test`**：`WIKI_TEST_CONCURRENCY=4 pnpm test` → **exit 1**：`tests 1029 / pass 1022 / fail 7 / cancelled 0`。7 个失败全部与 nearby 无关，且可在本机单独复现：
  1. `tests/account-benefits.test.mjs` 3 项：`SyntaxError: Cannot use import statement outside a module`（在隔离运行该文件时同样失败；失败脚本与 nearby 无关）。
  2. `tests/contributor-roster.test.mjs` 2 项：依赖 `scripts/sync-contributors.mjs`，被 `check-node-version.mjs` 以 Node 24 ≠ 22.23.4 拒绝（环境限制）。
  3. `tests/editor-entity-mention.test.mjs` 1 项：既有内容 YAML 解析错误（`Unexpected scalar at node end`，与本功能无关）。
  4. `tests/node-version.test.mjs` 1 项：Node 版本检查环境限制（期望 Node 22.23.4，实际 24.12.0）。
  这些失败均不由本次附近功能改动引入；本次 nearby 相关文件在完整套件中全部通过。

## 3. 独立新增的 QA 测试

只新增测试文件，未修改产品源码：

| 文件 | 覆盖点 |
| --- | --- |
| `tests/nearby-qa-contract.test.mjs` | HTTP 全响应原始坐标泄漏扫描（含 cell 中心一致性）、9 类原始坐标字段拒绝且不落库、same-cell 幂等单行、含中心不变、节流 429、四档筛选/onlineOnly/onlineCount/globalOnline、nearest outsideRadius 不改 radius、多会话去重、退出保留位置、超时离线、跨账号 session、撤回后 list/nearest 消失并需重新 consent、CORS/415/413/400/404/响应头、opaque handle（`^n_[0-9a-f]+$`、稳定、≠账号 id、`me.viewer.id` 仍为本人 id） |
| `tests/nearby-qa-presence.test.mjs` | 全站心跳 jsdom 真实执行：已登录每页 1 次 `/me` + 1 次心跳（body 仅 sessionId）、pagehide 结束、匿名 0 心跳、**BUG-1 回归**（401 首屏后在页登录 → 心跳启动）、503 首次探测 60s 重试恢复、**心跳阶段 503 60s 重试恢复**、pagehide 清除 retry、可见性恢复补发心跳且不重复 session |
| `tests/nearby-qa-static.test.mjs` | 5 locale copy key 全量覆盖与占位符、`_headers` geolocation 只放开 5×2 条 nearby、`BaseLayout` 唯一心跳挂载 + 两个布局都继承、心跳脚本不读位置/每页只 boot 一次、心跳间隔 < 超时且留 ≥2 个窗口、consent 先于 geolocation、quantize 后才上传、无坐标持久化/日志、手动选点需 consent、地图失败不阻塞列表、nearest outsideRadius 不改筛选、筛选只写 radius/online 到 URL、页面脚本引用的 DOM hook 全部存在于页面、脚本重复执行保护、VERIFICATION 存在 |

另：Lead 新增的 `tests/nearby-client-flow.test.mjs`（5/5，jsdom + esbuild 真实打包页面脚本）覆盖 consent 前不定位、同意后才定位、PUT 只含 cell/accuracy/source/consent/profile、列表距离文案、nearest outsideRadius 不改筛选、登出清空、无 key 地图降级；本次验收也实际运行并通过（计入 nearby 测试汇总）。

## 4. 构建产物检查

构建由 Lead 统一执行（清理 `dist` 后运行 `pnpm exec astro build`；本机 Windows 曾出现与本功能无关的 `.prerender/chunks` 缺失/超时，最终本次构建完成：`[build] 9745 page(s) built in 13m 30s` + `[build] Complete!`）。QA 未并发写 `dist`，只做**只读**检查与本地静态预览 HTTP 验证：

- 5 个 locale 页面均存在：`dist/{zh,zh-tw,zh-hk,ja,en}/nearby/index.html`。
- 每个页面均含：`class="nearby-page"` + `data-nearby` 根节点、一个 `<div data-nearby-presence>`（全站心跳挂载点）、consent/user-card/share-manager 三个 `<dialog>`、`data-map-container`/`data-list`/`data-map-unavailable`/`data-panel-toggle` 等 DOM 契约节点、`data-copy` JSON 文案。
- 页面引用 5 个 CSS、9 个 JS 资源，全部存在且本地预览请求返回 200；`nearby.*.css` 已包含 `.nearby-page` 样式。
- `data-tianditu-key`/`data-google-maps-key`/`data-api-base` 均为空属性（无真实 key/地址泄漏）；页面无 MapKit 引用。
- 构建产物 `dist/_headers` 与 `public/_headers` 一致（5 locale × 2 条 nearby `geolocation=(self)`）。
- `<meta name="robots" content="noindex, follow">` 生效（页面要求 noindex）。
- 用 `astro preview`（127.0.0.1:8792）对构建产物做真实 HTTP 验证：`/zh/nearby/` 返回 **200 text/html（约 125KB）**，5 个 locale 页面均 200；页面引用的 CSS/JS 资源均 200。说明产物结构、静态资源与页面可服务性通过。
- **未验证**：Cloudflare Pages 的 `_headers` 实际合并/覆盖行为（Astro preview 不应用 `_headers`，需 Pages Preview 环境）。

检查脚本结果：**77/77 项通过**（`node .local/artifact-check.cjs`，exit 0）。

## 5. 重点验收项明细

### 5.1 定位时序与 consent（隐私）

- **页面层**：`requestLocation()` 在调用 `navigator.geolocation.getCurrentPosition` 前检查 `state.consent?.granted`，未授权则只打开 consent dialog（jsdom 实测：加载后 geolocation 调用 0 次；点击同意后才 1 次，且 `enableHighAccuracy:false`）。`startManualPick()` 同样先检查 consent，服务端 `updateShare` 再次校验 `nearby_consents.granted=1`。
- **服务端**：无 consent 的 `PUT /share` 返回 409 `consent_required`（真实 HTTP + 测试）。因此即使客户端有 bug，也不会在无 consent 时落库位置。
- **上传内容**：`saveShare` 只发送 `cell/accuracyM/source/consentVersion/profile`；`cell` 由 `quantizeToCell` 从浏览器内存坐标生成，原始 `latitude/longitude` 只在该回调作用域内使用。真实 HTTP 抓到的请求体不包含原始坐标。
- **本地存储**：客户端只存 consent 决策字符串与心跳随机 sessionId（`kamitsubaki-nearby-consent-v1`、`kamitsubaki-nearby-presence-session-v1`），不含坐标；jsdom 测试检查 localStorage 无坐标文本。
- **日志**：开发服务器只打印启动/seed/错误名；共享 handler 仅 `console.error('nearby_api_error:<name>')`，不含请求体或坐标；实测日志无坐标。
- **DB**：`nearby_shares` 无 `lat/lng/latitude/longitude` 列，只有 `cell` 与 `center_lat/center_lng`（cell 中心）；二进制扫描未出现原始坐标字符串；每个 `center` 与 `decodeGeohashCenter(cell)` 一致。

### 5.2 幂等 / 节流 / 排序 / 筛选

- 同 cell 在 `shareMinIntervalMs=20s` 内重复：`throttled:true`、不更新 `updated_at`、不新增行、中心固定（无随机抖动），实测单行。
- 不同 cell 在 20s 内：429 + `retryAfterSeconds` / `Retry-After`。
- list 按 `distanceM` 升序、同距离按 opaque handle 排序；四档范围与 `onlineOnly` 行为符合契约；`onlineCount` 只计范围内在线共享用户（不含自己），`globalOnline` 按账号去重且包含未共享用户。
- 最近用户不受 radius 限制；`outsideRadius` 只影响提示与“查看位置”，不会自动改筛选（静态 + jsdom）。
- 同 cell 用户显示距离 0，界面使用“约 100 米级”文案，未暗示精确距离。

### 5.3 在线状态

- 心跳周期：客户端常量 `HEARTBEAT_MS=30000`；服务端 `heartbeatSeconds=30`、`presenceTimeoutSeconds=90`；实测 90s 无心跳转离线，恢复心跳转在线。
- 同一账号多 session 去重：`COUNT(DISTINCT user_id)`，两 session 只计一次；跨账号 session id 冲突返回 403。
- 退出登录：`presence/end` 只结束当前 session；共享位置保留、他人列表显示离线；`me.share` 保留。
- 撤回共享：删除 share（可选撤回 consent），list/nearest 立即不再返回；再次共享需重新 consent。

### 5.4 地图降级 / 移动端 / 暗色 / 键盘 / aria

- 无地图 key：jsdom 真实渲染页面脚本，地图区域显示 unavailable（`data-map-status[data-state=unavailable]`），列表、筛选、最近用户、共享管理入口仍可用；`initMap` 错误被捕获，`refreshList` 不依赖 `mapReady`。
- 有 key 的 provider 超时/失败/回退/当天不重试：由 `tests/nearby-map-*.test.mjs` 覆盖（本次一并运行通过）；真实天地图/Google SDK 未加载。
- 移动端：CSS `<960px` 为地图 + 35vh 折叠面板（展开 75vh），地图容器底部预留折叠高度；工具栏 44px 目标；`prefers-reduced-motion` 关闭过渡/动画；focus-visible 使用站点 token；面板 toggle `aria-expanded/aria-controls` 由脚本同步（jsdom 可操作）。
- 暗色：地图 controller 监听 `data-theme` MutationObserver 并调用 `setTheme`；天地图仅对底图容器做 CSS filter（既有 map 测试覆盖）。
- 对话框：原生 `<dialog>` + `showModal`，Esc 关闭由浏览器提供；关闭按钮有 aria-label；打开/关闭的对焦返回依赖浏览器原生行为（jsdom 不实现 `showModal`，未验证真实焦点环）。

### 5.5 多语言

- 页面与脚本引用的 131 个 copy key 在 zh / zh-tw / zh-hk / ja / en 全部存在；`{count}/{radius}/{name}/{distance}/{seconds}` 占位符齐全。
- zh-tw / zh-hk 由 `resolveLocaleCopy` 在运行时转换为繁体，不存在缺键回退成内部 key 名。
- `data-copy` 以 JSON 内嵌全部文案，页面内无硬编码中文（除 `NEARBY / PRIVACY` eyebrow 与 icon 字符）。

### 5.6 全站心跳

- `BaseLayout.astro` 只在 body 末尾挂载一次 `<NearbyPresence />`；`WorkspaceLayout`、`DocsLayout` 均继承 `BaseLayout`（主站页面覆盖）。全站 56 个 `.astro` 页面中有 4 个自带 `<html>` 且不经 `BaseLayout`：根 `index.astro`、`support.astro`、`zh/contribute/demo.astro` 都是立即跳转页；`support/profile.astro` 是 noindex 的一次性赞助资料表单页，没有心跳。因此“全站心跳”覆盖全部主内容页面，但 `support/profile` 不属于覆盖范围（低优先级说明，非本次功能回归）。
- 已登录：每页 1 次 `GET /api/nearby/me` 判定身份 → 1 次心跳，随后 30s interval；`pagehide` 调 `presence/end`，`visibilitychange` 回前台补一次；多标签各自 sessionStorage session id。
- 未登录：每页仍会发 1 次 `/me` 探测（返回 401），**不发心跳**；这是“先判定身份”的实现方式，不是泄露位置请求（请求不含位置）。实测匿名 0 心跳。
- 后台服务 503：初次探测 60s 重试；心跳阶段 503 也 60s 重试（BUG-1 修复后复测通过）；404 视为未部署永久禁用。

## 6. 发现的问题与状态

### BUG-1（已修复，复测通过）

- 文件：`src/scripts/nearbyPresence.js`
- 原问题：匿名 401 首屏后在同一页登录，`disabled=true` 未复位，心跳永不启动；503 也被当作永久禁用。
- 修复：401/403 不再设 disabled；404 才永久禁用；503 60s 重试；`onAccountState` 收到 viewer 时复位 disabled；pagehide 清除 retry。
- 复测：`tests/nearby-qa-presence.test.mjs` 7/7 通过；真实场景“匿名 → 账号状态变为登录 → 心跳启动”“503/心跳阶段 503 → 60s 重试恢复”均通过。
- 残留观察（已在修复中处理）：心跳阶段 503 也已调用 `scheduleRetry()`，复测通过。

### BUG-2（低危边缘，已修复并复测通过）

- 文件：`src/lib/nearby/service.mjs` `nearbyCandidates`（约 228–238 行）
- 问题：跨 ±180° 经线时经度区间先回绕为 `min≈179.998`、`max≈-179.998`，SQL `center_lng BETWEEN ? AND ?` 恒空，导致 list/summary 不返回跨经线的近邻。
- 复现：lat=0、lng=179.9999 与 lat=0、lng=-179.9999（实际约 60m），radius=1000 的 list 返回空；nearest 不受影响。
- 修复：Lead 已把经度包围盒改为跨回绕时的两段条件 `(center_lng BETWEEN ? AND 180 OR center_lng BETWEEN -180 AND ?)`，并在 `tests/nearby-service.test.mjs` 增加跨经线用例。
- 复测：QA 用相同 `node:sqlite` 内存库复现脚本 `.local/antimeridian-probe.mjs` 重跑，`listNearby` 现在返回 `other`（total=1，cell 中心量化后距离约 153m）；修复通过。影响面仅反经线附近，中国大陆不受影响。

### 历史契约偏差与处理状态

1. 原契约与实现的 `me.viewer` 字段差异已在 2026-12-05 修正，并增加实际 HTTP 响应断言。
2. 原 45/120 提案由 30/90 默认值与运行时覆盖取代。45/120 已作为覆盖配置验证。
3. 当前心跳限流默认 30 次/分钟/账号。同一账号多标签页在真实设备上触发限流后的体验仍待核对。

## 7. 未验证项（必须保留）

以下内容**没有**在真实环境验证，不能视为通过：

- **真实浏览器/设备**：Geolocation 授权/拒绝/超时弹窗、HTTPS 安全上下文、iOS/Android 真机、320px 真机布局、触摸、屏幕阅读器、原生 `<dialog>` 焦点管理。
- **地图 Key 与服务商**：无真实天地图 `tk` 或 Google key；未验证 SDK 实际加载、域名白名单、配额/超限、CSP、真实底图、暗色地图、自动回退的真实网络路径。
- **真实网络**：本机非中国大陆/海外真实网络；天地图/Google 的可达性与加载耗时未验证。
- **生产账号身份桥**：生产页面在 `kamitsubaki.wiki`、账号 API 在 `api.kamitsubaki.wiki`；账号 Cookie 若为 host-only（仅 `api.kamitsubaki.wiki` 可读），Pages Function 收不到 Cookie，身份会失败。必须在上线前确认 `Set-Cookie` 的 Domain/SameSite，或改为同域代理；本地 DEV 身份通过不代表生产可用。
- **D1 生产部署**：迁移未在真实 Cloudflare 账号执行；`NEARBY_DB` 绑定、预览环境隔离、账号删除清理接线未验证。
- **`_headers` 合并语义**：已删除全局 `geolocation=()`，仅 nearby 规则声明 `geolocation=(self)`；Workers Assets 预览曾证明多个 Permissions-Policy 头会同时返回，浏览器会取交集，因此不能依赖“更具体规则覆盖全局”。生产 Pages 仍需在真实域名复核。
- **`pagehide`/MPA 导航**：整页跳转会结束当前会话，下一页面重新建立；真实 SPA 内跳转不存在，站点为 MPA，已按设计接受；未在 bfcache 真机验证。

## 8. 隐私证据（原始坐标不落盘）

1. **HTTP 响应**：对 `/me`、`/list`、`/nearest`、`/presence/summary` 全 JSON 递归扫描，坐标键只允许出现在 `center.lat/lng`，且每个 center 等于 `decodeGeohashCenter(cell)`（误差 < 0.01m）；响应文本不含测试坐标的完整十进制字符串。
2. **请求**：`PUT /share` 只含 `cell/accuracyM/source/consentVersion/profile`；含 `lat/lng` 等 9 类字段一律 400 `raw_coordinates_rejected`，且数据库行 `updated_at` 不变；额外 query 参数被忽略。
3. **DB**：`nearby_shares` 列无原始坐标；对所有行验证 `center_lat/lng` 与 geohash 单元中心一致；SQLite 文件二进制不含原始坐标文本。
4. **日志**：本地服务日志无请求体/坐标；共享 handler 只记录错误名。
5. **浏览器存储**：jsdom 实测 localStorage 只有 consent 决策与随机 session id，不含坐标；URL 只写 `radius`/`online`。

## 9. 复现方式（供 Lead 复核）

```sh
# 1) 全部 nearby 测试（含本 QA 新增）
node --test "tests/nearby-*.test.mjs"

# 2) 版本检查（预期失败，环境限制）
pnpm node:check

# 3) 文档检查
pnpm docs:check

# 4) 本地真实 HTTP 端到端（独立端口/独立 SQLite）
$env:NEARBY_DEV_PORT='8790'
$env:NEARBY_DEV_DATABASE='.local/nearby-qa.sqlite'
node scripts/nearby-dev-server.mjs --reset --seed
# 另开终端：
node .local/nearby-qa-probes.mjs   # QA 本地探针脚本（非产品文件，可复建）

# 5) 全量测试（低并发避免与本机构建争用）
$env:WIKI_TEST_CONCURRENCY='4'
pnpm test
```

> 说明：`.local/nearby-qa-probes.mjs` 与 `.local/*.log` 是本次验收的本地证据文件，不属于仓库交付源码，未提交；本报告中的数字来自这些命令的实际输出。
