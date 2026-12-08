# Wiki 网站与百科内容

Astro 网站、百科内容、投稿入口和编辑器。使用 `.node-version` 指定的 Node.js 和 `package.json` 锁定的 pnpm 版本。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

pnpm 11 会根据 `package.json` 中的 `devEngines.runtime` 自动下载并使用与 `.node-version` 一致的 Node.js，首次安装需要联网。开发服务器会跳过本机快照、依赖仓库和构建产物的文件监听，避免 Windows 下扫描这些目录时触发 SSR 模块加载超时。

常用命令：`pnpm test`、`pnpm check`、`pnpm docs:check`、`pnpm build`。其余命令见 package.json，CI 配置见 .github/workflows。

`prototypes/novel-editor` 是正式编辑器源码，主站的 build:editor 会安装并构建它。`prototypes/chronoframe-explore` 是独立影像馆服务源码，两者仍由现有入口使用。

发布使用 `node scripts/release-build.mjs`，Cloudflare Git 集成执行此入口。相关配置和来源检查保留在脚本中。

- [读者手册](docs/manuals/site/start/zh.md)
- [投稿手册](docs/manuals/contribute/start/zh.md)
- [内容目录说明](src/content/README.md)
- [环境与启动](docs/manuals/develop/start/zh.md) · [架构与集成](docs/manuals/develop/architecture/zh.md)
- [功能维护](docs/manuals/develop/features/zh.md) · [检查与发布](docs/manuals/develop/operations/zh.md) · [故障排查](docs/manuals/develop/troubleshooting/zh.md)
- [文档来源与历史归档](docs/README.md)

本地跨服务隔离模式使用 WORKSPACE_ISOLATED=true、PUBLIC_WORKSPACE_ISOLATED=true，以及 PUBLIC_WORKSPACE_API_ORIGIN、PUBLIC_WORKSPACE_WIKI_ORIGIN、PUBLIC_WORKSPACE_COMPANION_ORIGIN 三个不同端口的回环地址。普通单站开发无需启用该模式。
