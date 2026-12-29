<div align="center">

<br />

<a href="https://kamitsubaki.wiki/zh/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/kamitsubakiwiki-long-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/kamitsubakiwiki-long-light.svg" />
    <img alt="神椿观测站 Wiki" src="./public/brand/kamitsubakiwiki-long-light.svg" width="440" />
  </picture>
</a>

<h3>神椿观测站 Wiki · KAMITSUBAKI STUDIO 非官方多语言粉丝百科</h3>

<p>
  由粉丝社团<strong>「神椿观测站」</strong>维护的非官方百科站点，收录虚拟歌手、创作者、音乐作品、现场公演与世界观档案，集成全站分片检索、AI 观测台、观测者公开主页与站内协同编辑工作流。
</p>

<p>
  <a href="https://kamitsubaki.wiki/zh/"><img alt="Live Site" src="https://img.shields.io/badge/LIVE-kamitsubaki.wiki-111111?style=flat-square" /></a>
  <a href="https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/LinkTh1rsty/kamitsubaki-wiki-site/ci.yml?branch=main&style=flat-square&label=CI" /></a>
  <a href="https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/actions/workflows/sync-contributors.yml"><img alt="Sync Contributors" src="https://img.shields.io/github/actions/workflow/status/LinkTh1rsty/kamitsubaki-wiki-site/sync-contributors.yml?branch=main&style=flat-square&label=Contributors%20Sync" /></a>
  <img alt="Astro 6" src="https://img.shields.io/badge/Astro-6-111111?style=flat-square&logo=astro&logoColor=white" />
  <img alt="Node 24.22.1" src="https://img.shields.io/badge/Node-24.22.1-1f2937?style=flat-square&logo=node.js&logoColor=white" />
  <a href="https://kamitsubaki.wiki/zh/license/"><img alt="License CC BY-NC-SA 4.0" src="https://img.shields.io/badge/Content-CC%20BY--NC--SA%204.0-374151?style=flat-square" /></a>
</p>

<p>
  <a href="https://kamitsubaki.wiki/zh/"><strong>访问线上主站</strong></a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/zh/observer/">AI 观测台</a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/zh/database/">百科资料库</a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/zh/contribute/">参与共建</a>
  &nbsp;·&nbsp;
  <a href="./README.en.md">English</a>
  &nbsp;·&nbsp;
  <a href="./README.ja.md">日本語</a>
</p>

</div>

---

## 档案规模与覆盖

| 维度 | 规模与特性 |
| :--- | :--- |
| **结构化百科条目** | **1,890+** 份原创与整理档案（含 **1,564** 首歌曲、**163** 张专辑发行、**47** 位艺人/创作者、**31** 场 Live、**24** 篇世界观设定、**13** 个企划、**12** 个组织、**10** 支组合、**5** 位音乐的同位体） |
| **五语国际化** | 简体中文 (`zh`)、臺灣繁體 (`zh-tw`)、香港繁體 (`zh-hk`)、日本語 (`ja`)、English (`en`)，构建产出 **9,500+** 静态索引页 |
| **检索与引证** | 基于 Pagefind 的客户端分片全文检索 + 面向 AI 观测台的 `ai-index` 结构化引证切片 |
| **桌面应用 (PWA)** | 原生支持 Chrome / Edge / Safari 一键安装为独立桌面窗口，支持明暗标题栏同步与程序坞/任务栏右键直达 |

---

## 核心功能

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>百科资料库与音乐档案</h4>
      <ul>
        <li>艺人、组合、音乐的同位体与创作者关联网络</li>
        <li>专辑曲目表、音乐图谱与 LRC 同步歌词跟唱练习</li>
        <li>条目完善度评分、资料来源考据与多形态切换</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>AI 观测台与互动探索</h4>
      <ul>
        <li>全屏三栏档案研究台与带站内出处的对话检索</li>
        <li>四个纪元编年史时间轴、高清设定图库与地区同好群地图</li>
        <li>神椿观测护照、每日挑战与像素互动体验《记忆回廊》</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>观测者主页与社区共建</h4>
      <ul>
        <li>6 位观测号公开主页、所见即所得展台装修与 3D 唱片书架</li>
        <li>主页点赞、Emoji 互动回应、公开歌单与共建贡献荣誉墙</li>
        <li>全站统计热力图，统一汇总站内投稿与 GitHub 开源提交</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>统一编辑器与审核闭环</h4>
      <ul>
        <li>内置富文本（Tiptap / Novel）与 Markdown 源码双模式编辑器</li>
        <li>站内提交词条、文章、图库与时间轴，直连后台审核与 PR 合并</li>
        <li>支持多语自动繁简转换（OpenCC）与内容 Schema 自动化校验</li>
      </ul>
    </td>
  </tr>
</table>

---

## 仓库结构与技术栈

主站基于 **Astro 6**、**Tailwind CSS v4**、**Pagefind**、**Three.js** 与 **Cloudflare Pages** 构建，与独立后端 Workers API（`api.kamitsubaki.wiki`）、独立管理后台（`admin.kamitsubaki.wiki`）及角色对话终端（`chat.kamitsubaki.wiki`）协同运行。

```text
kamitsubaki-wiki-site/
├── src/
│   ├── content/                # 多语言结构化百科内容（歌曲、专辑、艺人、世界观、公告等）
│   ├── pages/[locale]/         # 五语静态与动态混合路由（百科、观测台、主页、贡献、文档等）
│   ├── components/             # 页面与交互组件（含统一编辑器接入与 PWA 引导）
│   ├── lib/                    # 实体注册表、搜索索引、国际化与内容校验核心库
│   └── scripts/                # 客户端交互运行时（检索、主题同步、观测者主页、3D 展台等）
├── prototypes/
│   ├── novel-editor/           # 正式站内编辑器源码（由 pnpm build:editor 同步构建）
│   └── chronoframe-explore/    # 独立影像馆服务源码
├── functions/                  # Cloudflare Pages Functions（动态文章、公开主页、代理等）
├── public/                     # 品牌视觉、多语言 PWA Manifest、图标、Service Worker 与静态资源
├── docs/manuals/               # 站内与仓库同源的读者手册、投稿手册与开发文档
├── scripts/                    # 内容校验、繁简生成、图库同步、构建与发布脚本
└── tests/                      # 1,260+ 项自动化回归与契约测试
```

> [!NOTE]
> `prototypes/novel-editor` 是主站与管理后台共用的**正式编辑器源码**，执行 `pnpm build:editor` 时会自动安装并构建；`prototypes/chronoframe-explore` 为独立影像馆服务源码，两者均由现有入口正式使用。

---

## 本地开发

> [!IMPORTANT]
> 安装依赖前，请务必切换到 [`.node-version`](./.node-version) 锁定的 Node.js 版本（`24.22.1`），并使用 [`package.json`](./package.json) 指定的 pnpm 版本（`11.1.1`）。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

开发服务器会自动跳过本机快照、依赖仓库和构建产物目录的文件监听，避免 Windows 环境下扫描大量文件导致 SSR 模块加载超时。

### 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 启动本地 Astro 开发服务器 |
| `pnpm dev:sync` | 同步站点组件、统一编辑器产物并生成繁体中文内容 |
| `pnpm test` | 运行全站自动化测试套件（1,260+ 项用例） |
| `pnpm check` | 执行繁简同步检查与 `astro check` 类型诊断 |
| `pnpm docs:check` | 校验全站与仓库文档目录结构及本地链接完整性 |
| `pnpm validate:content` | 校验所有百科内容 Frontmatter 与实体关联契约 |
| `pnpm build` | 执行完整生产构建（含编辑器构建、内容校验、9,500+ 页静态生成与 Pagefind 索引） |
| `node scripts/release-build.mjs` | 生产发布构建入口（Cloudflare Pages Git 集成默认执行此脚本） |

其余细分脚本见 [`package.json`](./package.json)，自动化流水线见 [`.github/workflows`](./.github/workflows)。

<details>
<summary><strong>高级配置：本地跨服务隔离开发模式（可选）</strong></summary>

普通单站开发无需启用该模式。仅在需要同时联调本地主站、后端 API 与伴侣对话站时，配置以下环境变量并绑定到三个不同端口的回环地址：

```bash
WORKSPACE_ISOLATED=true
PUBLIC_WORKSPACE_ISOLATED=true
PUBLIC_WORKSPACE_API_ORIGIN=http://127.0.0.1:8787
PUBLIC_WORKSPACE_WIKI_ORIGIN=http://127.0.0.1:4321
PUBLIC_WORKSPACE_COMPANION_ORIGIN=http://127.0.0.1:4322
```

</details>

---

## 文档导航

| 面向读者与共建者 | 面向开发者与维护者 |
| :--- | :--- |
| • [读者手册](docs/manuals/site/start/zh.md) | • [环境与启动](docs/manuals/develop/start/zh.md) |
| • [投稿手册](docs/manuals/contribute/start/zh.md) | • [架构与集成](docs/manuals/develop/architecture/zh.md) |
| • [内容目录说明](src/content/README.md) | • [功能维护](docs/manuals/develop/features/zh.md) |
| • [文档来源与历史归档](docs/README.md) | • [检查与发布](docs/manuals/develop/operations/zh.md) · [故障排查](docs/manuals/develop/troubleshooting/zh.md) |

---

## 参与共建

欢迎任何热爱神椿文化的观测者参与完善档案，无论你是否熟悉代码：

1. **站内直接投稿（推荐）**：访问 [参与共建](https://kamitsubaki.wiki/zh/contribute/) 或在任意词条页点击「编辑词条」，使用可视化编辑器补充资料、翻译或歌词，提交审核通过后将自动合入主库并记入全站贡献荣誉墙。
2. **GitHub Pull Request**：Fork 本仓库，阅读 [投稿手册](docs/manuals/contribute/start/zh.md) 与 [内容目录说明](src/content/README.md)，修改后运行 `pnpm validate:content && pnpm test` 并提交 PR。
3. **问题反馈与勘误**：直接在 [Issues](https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/issues) 提交错误报告、资料补充线索或功能建议。

---

## 授权与免责声明

- **非官方声明**：本项目为粉丝社团**「神椿观测站」**自发维护的非官方百科站点（**神椿观测站 Wiki**），与 **KAMITSUBAKI STUDIO** 及相关权利方无官方隶属关系。条目中涉及的角色、艺人、音乐、商标与视觉素材版权均归原权利方所有。
- **内容许可**：除条目或段落另有注明外，本站有权许可的原创文字内容采用 **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)**（署名—非商业性使用—相同方式共享 4.0 国际）协议。完整第三方开源组件与授权声明请参阅 [著作权与开源软件清单](https://kamitsubaki.wiki/zh/license/)。
