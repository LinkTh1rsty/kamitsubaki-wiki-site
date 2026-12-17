---
book: repowiki
chapter: architecture-overview
locale: zh
order: 1
title: "总体架构概览"
summary: "解析站点整体架构：以 astro.config.mjs 为装配中心的 Astro 静态构建、Content Collection 与 Schema v2 内容契约、实体注册表运行时分层、边缘函数边界、构建流水线与插件体系，以及 V3 迁移脉络与开发者速查入口。"
---

> 本章从仓库物理结构出发，说明站点如何以 `astro.config.mjs` 为装配中心，把 `src/content` 的多语言词条经内容集合与 Schema v2 校验、由实体注册表建立索引与关系边后渲染为静态页面，再由 Cloudflare Pages 函数补齐动态能力；随后给出构建流水线、插件体系、迁移脉络与开发者速查表。

## 仓库定位与能力矩阵

本仓库是 KAMITSUBAKI Wiki 的前端资源、百科内容集合与投稿入口载体，把多语言词条、曲目与专辑元数据、活动记录、文章专栏与图库资料编译为静态页面，是「Astro 静态产出 + 边缘函数 + 构建期内容校验与发布脚本」的复合工程。

| 能力 | 承载位置 | 说明 |
|---|---|---|
| 站点页面 | `src/pages`、`src/components`、`src/layouts`、`src/styles` | 按 `[locale]` 生成文章、数据库、搜索、时间轴、画廊、社群页面 |
| 百科内容 | `src/content` | 人物、组合、声库、曲目、唱片、企划、组织、活动、设定等词条与站点配置 |
| 内容契约与索引 | `src/lib/entityContract.mjs`、`entitySchema.mjs`、`entityRegistry.mjs`、`src/content.config.ts` | 实体类型、集合名、关系键、稳定 ID、Zod 校验与注册表装配 |
| 边缘函数 | `functions` | 文章读取、社区活动与系列、检索分片、动态站点地图 |
| 构建与审计 | `scripts`、`scripts/v3` | 60 余个脚本：内容校验、缩略图、搜索索引、UI 资产、迁移、发布与审计 |
| 测试、编辑器与文档 | `tests`、`prototypes/novel-editor`、`docs`、`maintenance`、`licenses` | 测试由 `scripts/run-tests.mjs` 汇总；编辑器独立构建后由 `public/_editor` 提供；文档含架构说明、手册与运维流程 |

`output: 'static'` 需按构建期与运行期分开理解：产物是可直接部署的静态文件，页面 HTML 在构建期生成；分类树、注册表、内容校验、搜索与全文索引都在打包之前完成；边缘函数由托管平台按需执行，只承担动态补充。因此代码改动必须重新构建，纯文本改动先跑测试、类型检查、文档检查与内容校验；跳转依赖稳定实体 ID 而非物理路径。

## 顶层目录与关键配置

### 目录职责

| 路径 | 职责 | 关键产物或边界 |
|---|---|---|
| `src/pages` | 文件路由 | `[locale]` 多级路由与预渲染 JSON API，另有 `ai-index`、`chronicle`、`support` 等非 locale 路由 |
| `src/components`、`src/layouts`、`src/styles` | 表现层 | 实体展示、阅读器、编辑器宿主、工作区壳层与样式 |
| `src/lib` | 业务运行时库 | 实体契约与注册表、Markdown 渲染、搜索、繁简转换、编辑器、画廊、社区 |
| `src/data` | 常量与受控数据 | 重定向表、历史文章数据、导航分类与受控词表 |
| `src/content` | 内容集合数据源 | 九个实体集合、公告、日志、编辑指南与站点配置 |
| `src/i18n`、`src/generated`、`src/scripts` | 国际化数据、生成产物与页面脚本 | 繁体定义等由脚本生成 |
| `functions` | Cloudflare Pages 函数 | 文章、社区、检索分片、动态 sitemap；`_shared` 存共享处理器 |
| `scripts`、`scripts/v3` | 构建、同步、校验、迁移与审计脚本 | 通过 `package.json` 暴露为命令 |
| `tests`、`public` | 测试与静态资源 | 后端未检出时跳过跨仓库用例；资源构建时整体复制 |
| `docs`、`docs/v3/reports` | 文档与审计快照 | 迁移报告、内容布局、校验结果 |
| `promo*`、`prototypes`、`archive-service`、`maintenance`、`licenses` | 相邻工程、原型与运维资产 | 不进入主站类型检查与构建 |

### 关键配置文件

| 文件 | 关键项 | 行为 |
|---|---|---|
| `astro.config.mjs` | `site` | 取进程环境与 `loadEnv` 读到的站点地址变量，否则回退 `src/lib/searchMetadata.mjs` 的生产来源常量 |
|  | `output` / `cacheDir` | 固定静态输出；缓存目录由 `WIKI_ASTRO_CACHE_DIR` 覆盖 |
|  | `integrations` | 缩略图、搜索索引、全文检索三个集成 |
|  | `vite` | 缓存由 `VITE_CACHE_DIR` 覆盖；线上集成开关为真时固定端口；受信主机含开发子域；仅回环来源转发视觉探索路径；插件为工作区边界、本地分片、字体策略与样式引擎 |
|  | `markdown` | 关闭内置高亮，处理器为 `unified(siteMarkdownOptions)` |
| `astro.editor.config.mjs` | 继承后局部覆盖 | 缓存改为 `./.local/astro-editor`；关闭开发工具栏；Vite 缓存指向临时目录；把 `/api/editor` 与 `/__local` 代理到 `http://127.0.0.1:8798`；展开主配置 Vite 选项以保留服务器设置 |
| `src/content.config.ts` | 集合与公共校验器 | 见下表；公共校验器覆盖语言、状态、日期与时长格式、地址、SEO、许可与主题 |
| `tsconfig.json`、`src/env.d.ts` | 编译范围与类型 | 继承 Astro 严格模板，以仓库根为基准，排除构建产物、原型与宣传工程；三斜线引用 `.astro/types.d.ts` |
| `pnpm-workspace.yaml`、`.npmrc` | 安装约束 | 仅允许 `esbuild` 与 `sharp` 原生构建；关闭模块清理的交互确认 |
| `.node-version`、`.gitignore` | 运行时与忽略项 | 锁定 `24.22.1` 并由 `scripts/check-node-version.mjs` 精确比较；忽略产物、缓存、本地环境与生成的繁体内容 |

### 内容集合

| 集合 | 数据来源 | Schema 要点 |
|---|---|---|
| `site` | `src/content/site/*.json` | locale、导航项、Hero、区块文案、页脚、社交联系、直播事件 |
| 九个实体集合 | `src/content/<集合>/**/{zh,zh-tw,zh-hk,ja,en}.md` | 复用 `createEntitySchema(z)`，由元数据加载器读取 |
| `logs` | `src/content/logs` | 标题、摘要、日期、可选事件日期与来源、事件类型、排序、许可与 SEO |
| `announcements` | `src/content/announcements` | 标题、摘要、置顶、草稿、自动打开、提醒版本、许可；无正文 |
| `editGuide` | `src/content/contribute/edit-guide` | 任务、地图、课程、检查清单与常见问题 |

公共校验器的关键约束：语言限定为五种站点语言；内容状态为草稿或已发布且默认已发布；日期接受年、年月、年月日三种形式，时长接受分秒或时分秒；地址必须是站内绝对路径或 http/https；许可共四种码，其中中国版知识共享许可通过 `superRefine` 强制要求署名、来源标题、来源地址与改动说明。

## 运行时分层与模块职责

### 四层抽象

| 层 | 代表路径 | 职责与边界 |
|---|---|---|
| 路由层 | `src/pages/**`、`functions/**` | 暴露页面与 JSON API、枚举静态路径；只做路由决策，不拼接 Markdown |
| 表现层 | `src/components`、`src/layouts`、`src/styles` | 消费注册表条目渲染词条、导航与关联作品；不直接读文件系统 |
| 业务层 | `src/lib`、`src/data`、`src/generated`、`src/scripts`、`src/i18n` | 扫描、校验、路由、边聚合、搜索文本折叠与繁简转换；Node 副作用集中于此 |
| 数据层 | `src/content`、`src/data` | 正文、frontmatter、受控数据与重定向表；遵循目录与稳定 ID 约定 |

### 内容契约三角

| 模块 | 核心职责 | 关键导出 |
|---|---|---|
| `src/lib/entityContract.mjs` | 浏览器安全的公开契约 | 实体类型、实体集合、可维护关系键、稳定 ID 正则 |
| `src/lib/entityModel.mjs` | 路由与边模型，并转出契约常量 | `entityRoute(data)`、`entityEdges(data)` |
| `src/lib/entitySchema.mjs` | 唯一受维护的 Schema v2 工厂 | `createEntitySchema(z)`：以实体类型为判别键的联合，末尾挂 `superRefine` |
| `src/lib/entityRegistryCore.mjs` | 注册表装配器 | `createEntityRegistry(entries, redirects)` |
| `src/lib/entityRegistry.mjs` | 构建期入口与缓存 | `getEntityRegistry()`、`entityBody(entry)`、语言枚举 |
| `src/lib/classificationRules.mjs`、`src/lib/entityNavigation.mjs` | 导航分类与成员分组 | 导航分类、主分类解析、成员分组解析、分类实体列表 |

契约支持 11 种实体类型（人物与虚拟形象、团体、软件声库、曲目、唱片、企划、组织、现场活动、设定概念、编辑文章）与九个集合；稳定 ID 要求全小写字母数字并以连字符分层，ID 描述实体而非路径。

### 注册表公开接口

| 成员 | 签名 | 行为 |
|---|---|---|
| `entities` | ID 与语言两级映射 | 顶层索引，供调试与深度访问 |
| `legacyRoutes` | 路径到 ID 的映射 | 由重定向表、历史入口路径与别名合并 |
| `resolveEntity` | `(id, locale = 'zh')` | 返回展开条目，附来源语言、请求语言、回退标记与地址 |
| `resolveEntityUrl` / `list` | `(id 或 locale)` | 地址查询；遍历全部 ID 并按语言归一化 |
| `morphs` | `(id, locale = 'zh')` | 返回同形态分组的实体，按顺序值再按 ID 排序 |
| 出入边查询、`getRelations` | `(id)` | 前者返回原始边；后者合并双向边，入边翻转为反向并映射为反向关系键 |

边界条件：

1. 装配时只保留版本号为 2 的条目；同一 ID 与语言出现两次即抛重复实体错误。
2. 查找顺序为指定语言、中文、该实体组首项；仍不存在时回退历史文章数据，包装为只读编辑文章，地址为 `/{locale}/articles/read/{id}/`。
3. 请求繁体且命中中文源时由繁简转换器生成数据，此时不算回退，不展示来源语言提示。
4. 边只在每组的中文条目（缺失取首项）上计算一次，再写入出边与入边索引。
5. 入口函数递归遍历内容目录，只保留「第一级目录属于实体集合」且文件名匹配中文、日文、英文的 Markdown；frontmatter 解析容忍 BOM，缺失即抛错；路径按正斜杠切分。
6. 生产模式复用缓存，开发模式以「路径 + 修改时间 + 体积」签名判断重建并去重并发请求。

### 路由与边生成

| 条件 | 生成路由 |
|---|---|
| 编辑文章 | `/articles/{articleCategory}/{id}/` |
| 命中成员分组 | `/database/artists/groups/{group}/members/{id}/` |
| 其他实体 | `/database/{category.path}/{id}/`；找不到导航分类时立即抛错 |

| 数据字段 | 边类型 | 附加信息 |
|---|---|---|
| `relations[]` | 关系自身类型 | 起止日期 |
| `performers[].entity`、`credits[].entity` | `performed-by`、`credited-to` | 角色 |
| `affiliations[].organization` | `affiliated-with` | 整个隶属对象 |
| `tracks[].songId`、`setlist[].songId` | `includes-track`、`performed-track` | 碟号与序号 |
| `headliners[]`、`guestPerformers[]`、`relatedEntities[]` | `headlined-by`、`guest-performer`、`discusses` | 无 |
| `primaryArtist`、`label`、`parentOrg`、`organizer`、`belongToUniverse` | 同名字段 | 无 |

### Schema v2 校验要点

基础字段覆盖版本、ID、语言、名称与罗马字、注音、摘要、别名、关系、来源、展示配置（含主题与形态切换）、官方链接、SEO、许可、状态、研究导入标记、分类与标签；各分支以严格模式定义，未知字段直接失败。`superRefine` 追加跨字段规则：

| 规则 | 失败含义 |
|---|---|
| 已发布必填 | 唱片需发行日期，企划需状态，现场活动需日期区间，编辑文章需作者与发表日期；草稿跳过 |
| 主分类合法 | 必须存在于导航分类且与实体类型兼容；成员分组分支额外要求人物或虚拟形象并声明分组 |
| 附加分类合法 | 必须是受控分类树节点，或符合分组前缀命名规则 |
| 成员分组 | 仅限人物与虚拟形象，主分类必须为分组，且必须存在指向该分组的显式成员关系 |
| 实体身份与语音来源 | 至少提供名称或标题；软件声库必须声明语音来源关系 |

该工厂同时被内容集合配置与内容校验脚本导入，保证编辑器、站点与校验器共用同一份契约。

### 繁简转换与生成内容

`src/lib/traditionalChinese.mjs` 基于 OpenCC 按需初始化转换器：中文视为由正体转简体，`zh-tw` 转台湾正体，`zh-hk` 转香港繁体，并保护占位符、日文注音与简繁变体短代码。繁体生成脚本以中文为源写出繁体文件并加自动生成标记，这些文件被版本控制忽略；`src/lib/contentSource.mjs` 对已标记为生成自中文的条目不再二次转换。

### 边缘函数与共享处理器

| 路由 | 职责 | 关键行为 |
|---|---|---|
| `functions/[locale]/articles/read/index.js` 与 `[id].js` | 文章列表与详情 | 交由 `functions/_shared/articlePage.mjs` 渲染 |
| `functions/[locale]/community/activities/[id].js` 与 `series/[id].js` | 社区活动与系列详情 | 交由 `functions/_shared/communityPage.mjs` 渲染 |
| `functions/pagefind/[locale]/fragment/[name].js` | 检索分片 | 校验分片名与语言，从按语言与哈希前缀分组的打包文件取 base64 片段并解码；仅 GET 与 HEAD；长期不可变缓存 |
| `functions/articles-dynamic-sitemap.xml.js` 与 `community-dynamic-sitemap.xml.js` | 动态站点地图 | 由文章与社区数据生成，供主 sitemap 索引引用 |

共享文章处理器按函数环境变量、文章接口变量、画廊接口变量的顺序解析接口基址，最后回退统一接口域名；规范地址固定为生产域名下的文章阅读路径；错误页按语言给出文案并附带不收录与不缓存响应头。

## 主干数据流

### 词条到静态页面

1. `getEntityRegistry()` 扫描九个实体集合下的中文、日文、英文 Markdown，解析 frontmatter 与正文。
2. `createEntityRegistry(entries, redirects)` 过滤版本号、建立「ID → 语言 → 条目」映射，计算边与路由，并把重定向表、历史入口路径与别名并入路由映射。
3. 页面路由（如 `src/pages/[locale]/database/[...path].astro`）用 `list(locale)` 枚举静态路径并拼入实体路由。
4. `src/components/EntityArticle.astro` 以 ID 与语言调用 `resolveEntity`，再用关系查询、形态查询与正文转换取得关联、形态切换与转换后正文。
5. 正文经 `src/lib/contentSource.mjs` 读取后交给 `src/lib/markdown.mjs` 的 `renderMarkdownDocument` 渲染为 HTML 并写入产物目录。
6. 注册表不存在的 ID 由历史文章数据兜底为只读文章条目。

```text
src/content 词条 -> getEntityRegistry 扫描与解析 -> createEntityRegistry 建索引与边 -> Pages 枚举静态路径 -> EntityArticle 解析并渲染 -> dist 静态页面
```

### 构建到发布

1. `pnpm build` 先触发预构建钩子链，完成版本、同步、组件、编辑器、内容与画廊清单检查。
2. `astro build` 渲染页面，三个集成与四个 Vite 插件产出缩略图、搜索索引、全文索引与字体策略。
3. 搜索索引集成 16 路并发读取产物 HTML 抽取规范地址，过滤不收录、跳转、缺规范地址或非同源页面，每 5000 条写一个 sitemap 分片并汇总主索引。
4. 全文检索集成按语言建索引（每批 32 条），写出索引目录与身份索引并裁剪未用资产；分片打包脚本再压缩为 base64 JSON。
5. `pnpm release:build` 经 `scripts/release-build.mjs` 校验 Node 版本与发布基线后，串行执行繁简生成、测试、图标检查与 `scripts/build-online.mjs`；后者固化生产域名与接口基址后构建并立即在线审计。
6. `pnpm pages:assets:audit` 统计产物文件数与单文件大小，超限即非零退出码。

```text
prebuild 校验链 -> astro build 渲染与集成 -> 搜索索引与 Pagefind 后处理 -> build-online 固化环境 -> 在线审计与资源审计 -> Cloudflare Pages
```

## 构建流水线与插件体系

### 阶段划分

| 阶段 | 触发 | 关键脚本 | 产物 | 失败含义 |
|---|---|---|---|---|
| 预构建 | 构建前置钩子 | 版本检查、支持目录与二维码同步、繁体定义、站点组件、游戏界面、编辑器、内容校验、繁体生成、画廊三项检查 | 同步数据、组件与编辑器产物、校验报告 | 任一失败即中止构建 |
| 静态生成 | `astro build` | 主配置的集成与插件 | 页面与静态资源 | 页面、组件或类型错误 |
| 构建后集成 | 构建结束钩子 | 搜索索引、全文检索、分片打包 | sitemap、搜索索引、全文索引与分片包 | 检索或 sitemap 缺失 |
| 在线构建与审计 | `pnpm build:online` | `build-online`、`audit-online-build` | 固化生产域与接口基址的产物、门禁结论 | 本地配置泄漏即阻止发布 |
| 资源审计 | `pnpm pages:assets:audit` | `audit-pages-assets` | 文件数与最大资源报告 | 持续集成失败 |
| 发布入口 | `pnpm release:build` | `release-build`、`release-baseline` | Cloudflare 生产构建 | 非主分支跳过基线检查 |

预构建顺序固定：Node 版本、支持目录与二维码、繁体定义、站点组件、游戏界面、编辑器、内容校验、繁体生成、画廊实体与两项清单检查。开发前钩子只做前三项；类型检查与测试前钩子只保证繁体定义与转换表最新。

### 插件与集成

| 名称 | 类型 | 挂载点 | 作用 |
|---|---|---|---|
| 缩略图集成与生成脚本 | Astro 集成 | 配置准备与开发服务器启动 | 生成 96、192、480、960 四档 WebP 变体；目录变更防抖 350 毫秒后全量重载；维护本地与持久两份清单，配方串含图像库版本，按内容哈希去重并原子写入 |
| `scripts/search-index-integration.mjs` | Astro 集成 | 配置完成与构建完成 | 解析站点来源、遍历产物抽取规范地址、生成搜索索引与分片 sitemap |
| `scripts/pagefind-integration.mjs` | Astro 集成 | 构建完成后 | 五种语言分别建索引、聚合跨语言名称、写出身份索引、裁剪未用资产 |
| `scripts/local-pagefind-plugin.mjs` | Vite 插件 | 开发与预览服务器 | 本地提供分片路由，优先读产物文件，缺失时回退打包分片；拒绝含上级目录片段的路径并返回 400；响应不缓存 |
| `scripts/workspace-boundary.mjs` | Vite 插件 | 开发服务器 | 仅在隔离开关开启时启用：注入内容安全策略与隔离响应头，并提供海报预览与验收控制路由 |
| `scripts/visual-explorer-proxy.mjs` | Vite 代理 | 开发服务器 | 仅代理本机回环来源的视觉探索路径 |
| 字体显示策略与样式引擎插件 | Vite 插件 | 源码转换、打包与构建 | 把可变字体样式的字体显示策略由 `swap` 改写为 `fallback`；完成 Tailwind v4 样式构建 |

扩展点分三类：Astro 集成在构建生命周期产生产物；Vite 插件负责源码转换、请求拦截与环境变量；Markdown 插件追加到 remark 或 rehype 列表。通用约束：生产构建不引入副作用、开发期中间件只在本地生效、敏感字段不进入浏览器环境变量、批量读写必须分批。

### Markdown 管线

`src/lib/markdown.mjs` 的站点选项关闭内置高亮，remark 侧启用数学与站点自有插件，rehype 侧依次装配站点插件、响应式图片、公式渲染、代码高亮（`github-dark` 主题）与外部链接处理。`renderMarkdownDocument(markdown, options)` 先判断源码是否含代码围栏、数学标记或显式数学类名：命中走完整管线，否则只保留站点插件与响应式图片，避免为无公式与代码的词条加载重型引擎；空源码直接返回空结果。

### 审计门禁

| 脚本 | 检查范围 | 判定 |
|---|---|---|
| `scripts/audit-online-build.mjs` | 逐语言检查贡献编辑器页的启用标记、本地模式开关与接口地址；检查投稿页与画廊、媒体、账号、编年史、社区页接口地址；禁止本机或环回地址；首页不得加载编辑器代码而编辑器页必须加载工作台脚本；产物文件数不超过 20000 | 任一断言失败即终止 |
| `scripts/audit-pages-assets.mjs` | 递归统计文件数与单文件字节数，按顶层目录分组，记录最大文件与超限列表 | 默认上限 20000 个文件与 25 MiB 单资源，文件上限可用 `PAGES_MAX_FILES` 覆盖；超限设非零退出码 |

## 迁移与历史

V3 阶段把旧版内容迁移到基于内容集合的前台数据模型，目标是让内容从「历史可用」升级为「可审计、可校验、可重建」。

| 维度 | 旧版表现 | V3 实现 |
|---|---|---|
| 内容位置 | 正文与字段分散在遗留结构中 | 全部进入内容目录，由内容集合按语言读取 |
| 元数据形式 | 含图片、主题、徽章码、分类排序、状态标签等展示字段 | 使用 Schema v2，保留的旧字段移入历史字段快照 |
| 标识策略 | 部分条目缺稳定 ID，依赖翻译键 | 生成或沿用稳定 ID，历史路径写入历史入口路径 |
| 关联方式 | 扁平的艺人编号、精选条目、专辑字段 | 转为关系、演出者、制作人员、曲目标识等结构化关联 |
| 展示与链接 | 展示字段直接参与数据模型；链接靠产物与人工处理 | 由展示配置、语言、实体类型与生命周期决定；由链接检查与重定向表集中审计 |

| 脚本 | 作用 | 写入行为 |
|---|---|---|
| `scripts/v3/migrate.mjs` | 把旧版模型归一化为 Schema v2，生成稳定 ID 与历史快照 | 默认只预览；`--write` 才写源文件与迁移报告 |
| `scripts/v3/organize-content.mjs` | 按 ID 与语言计算目标路径并移动 Markdown | 默认只输出计划；`--apply` 才移动文件、写移动清单并清理空目录 |
| `scripts/v3/io.mjs` | 统一读写 | 文档解析、正文哈希、统一 frontmatter 写出与条目过滤 |
| `scripts/v3/check-links.mjs` | 抽取站内链接，与实体路由和静态根比对 | 只读，适合纳入持续集成 |
| `scripts/v3/propose-redirects.mjs` | 匹配现有实体并生成重定向记录 | 仅 `--write` 时写入重定向表 |
| `scripts/v3/enrich-features.mjs` 与增补数据集 | 补充分类体裁、文章关联阅读区块、把时间轴事件转为现场活动实体 | 追加写入 |
| `scripts/v3/check-built-links.mjs` | 校验构建产物中的内部链接 | 持续集成步骤 |

字段迁移的典型映射：图片、主题、徽章码与排序归入展示配置；分类标题、排序、状态标签、停用标记、艺人编号、作曲者、专辑等归入历史字段快照；艺人编号数组转为演出者引用；官方链接地址更名；标题缺失时以罗马字标题后备；专辑类型映射为发行类型；无法解析的曲目标识保留为历史曲目编号。

审计与回滚注意事项：

1. 审计目录保存机器生成的快照（迁移报告、内容布局清单、校验结果），不应手工改写；内容校验脚本读取布局清单还原路径并比对迁移报告中的正文哈希。
2. 写入前必须建立可回滚的版本点；删除布局清单不能撤销已发生的文件移动，自动创建的机构资料需手工删除。
3. 断链应先修源文件或实体 ID，而不是用重定向掩盖；重定向写入前先审查差异。

## 开发者速查

### 环境变量

| 变量 | 作用范围 | 默认或回退 | 说明 |
|---|---|---|---|
| `PUBLIC_SITE_URL` | 构建期与浏览器 | 回退生产来源常量 | 站点根地址，决定绝对链接与 sitemap 来源 |
| `PUBLIC_ARTICLE_API_URL`、`PUBLIC_COMMUNITY_API_URL` | 浏览器 | 回退画廊接口基址 | 文章与社群活动接口基址 |
| `PUBLIC_GALLERY_API_URL` | 浏览器 | 回退统一接口域名 | 画廊与媒体接口基址 |
| `PUBLIC_AI_OBSERVER_API_BASE`、`PUBLIC_SUPPORT_API_BASE`、`PUBLIC_COLLABORATORS_API_BASE` | 浏览器 | 统一接口域名；贡献者接口依次回退前两者 | 观测端、支持与贡献者名单接口 |
| `PUBLIC_EVENTS_API_BASE` | 浏览器 | 事件服务默认地址 | 直播与活动日历接口 |
| `PUBLIC_EDITOR_ENABLED`、`PUBLIC_EDITOR_LOCAL`、`PUBLIC_EDITOR_API_BASE` | 浏览器 | 由开发或发布脚本注入 | 编辑器入口、本地模式与接口 |
| `PUBLIC_GALLERY_IMAGE_ORIGIN`、`PUBLIC_GALLERY_R2_URL` | 浏览器与构建期 | 图片默认域名；后者无默认 | 画廊图片来源与公开基址，缺失时内容校验告警 |
| `PUBLIC_COMPANION_SITE_URL`、`PUBLIC_ADMIN_UI_ORIGIN`、`PUBLIC_SITE_OWNER_GITHUB` | 浏览器 | 各自库内回退值 | 终端站点、管理后台与贡献者归属标识 |
| `WORKSPACE_ISOLATED`、`PUBLIC_WORKSPACE_ISOLATED` 与三个来源变量 | 构建期与浏览器 | 未启用 | 隔离开发工作区开关与各服务来源 |
| `WIKI_ASTRO_CACHE_DIR`、`VITE_CACHE_DIR`、`ONLINE_INTEGRATION`、`VISUAL_EXPLORER_LOCAL_ORIGIN` | 构建期 | 内置缓存目录；关闭；无 | Astro 与 Vite 缓存、固定开发端口、视觉探索代理回环来源 |
| `PAGES_MAX_FILES`、`CF_PAGES_BRANCH`、`CONTRIBUTOR_SYNC_TOKEN` | 构建期 | 20000；无；无 | 资源审计文件上限、生产基线判定、贡献者同步凭据 |

### 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm install --frozen-lockfile` | 按锁定文件安装依赖 |
| `pnpm dev` / `dev:online` / `dev:editor` / `dev:tunnel` / `dev:https` / `dev:sync` / `dev:novel` | 开发、线上集成、编辑器预览、隧道、HTTPS、预同步与原型编辑器 |
| `pnpm build` / `pnpm build:online` / `pnpm preview` | 生产构建、线上构建与产物预览 |
| `pnpm check` / `pnpm test` / `pnpm validate:content` / `pnpm docs:check` | 类型检查、测试、内容校验与文档检查 |
| `pnpm i18n:generate` / `ui:tokens:*` / `icons:generate` / `check:ui-icons` | 繁体生成、UI 变量与图标资产的同步、生成与校验 |
| `pnpm gallery:entities:*` / `gallery:imports:*` / `gallery:publication:*` | 画廊实体、导入清单与发布清单的构建与检查 |
| `pnpm images:generate` / `eval:search` / `pages:assets:audit` | 缩略图生成、检索评估与资源审计 |
| `pnpm check:tiptap` / `check:mature-components` / `node:check` | 编辑器兼容性、成熟组件与运行时自检 |
| `pnpm lyrics:*` / `migrate:v3` / `contributors:sync` / `release:build` | 歌词处理、迁移、贡献者同步与发布构建 |

### 版本约束

| 项目 | 约束 |
|---|---|
| Node.js 与包管理器 | 引擎范围 `>=24.22.1 <25`，版本文件与检查脚本做精确匹配；包管理器固定 `pnpm@11.1.1`；原生构建仅允许 `esbuild` 与 `sharp` |
| 同族版本 | 编辑器内核核心、起始套件、Markdown、图片与表格扩展必须同为 `3.31.4`；日历核心与三个视图子包必须同为 `6.1.21` |
| 构建期依赖 | 样式引擎、代码高亮适配器、图像处理库与打包器属构建期依赖，浏览器侧不得假定其存在 |
| 浮动版本 | 站点框架、类型系统与类型检查器声明为 `latest`，生产环境应通过锁文件固定 |

### 常见故障

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 构建直接报 Node 版本错误 | 本机版本与版本文件不一致 | 切换锁定运行时，或先跑 `pnpm node:check` |
| 注册表抛重复实体 | 同一 ID 与语言出现两条记录 | 检查 frontmatter 的 ID 与语言，冲突时改用不同 ID 并用关系或别名表达关联 |
| 内容校验报缺中文源或分类不一致 | 非中文条目缺中文源，或分类与中文源不同 | 补齐中文源并让各语言分类一致 |
| 关系目标缺失 | 边的目标 ID 在注册表中不存在 | 核对关系目标是否为有效稳定 ID |
| 搜索无结果或 sitemap 缺条目 | 页面缺规范地址、被标记不收录或是跳转页 | 检查生成规则，并用 `pnpm eval:search` 评估产物 |
| 产物超限或线上出现本机地址 | 字体、图片、检索资产过大；发布构建未覆盖接口基址 | 跑资源审计；改用线上构建或发布入口 |

### 本分册其他章节

- [内容模型与实体注册表](/zh/docs/repowiki/content-model-and-registry/)
- [分类体系与编年史数据](/zh/docs/repowiki/taxonomy-and-chronicle-data/)
- [阅读器与多语言管线](/zh/docs/repowiki/reader-and-i18n-pipeline/)
- [搜索索引与分片检索](/zh/docs/repowiki/search-and-index-shards/)
- [编辑器与投稿流程](/zh/docs/repowiki/editor-and-submission-workflow/)
- [视觉档案画廊](/zh/docs/repowiki/visual-archive-gallery/)
- [社区活动与附近服务](/zh/docs/repowiki/community-events-and-nearby/)
- [边缘函数与接口](/zh/docs/repowiki/edge-functions-and-apis/)
- [构建与质量工具链](/zh/docs/repowiki/build-and-quality-toolchain/)
