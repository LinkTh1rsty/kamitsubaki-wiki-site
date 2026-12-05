# 2026-12-05 文档站上游同步复验

GitHub 的 PR #113 仍以 `d29886af1` 为 head，查询结果为无法合并。以 `9d8330bd6` 模拟合并重现 10 处冲突，涉及两个文档路由和四章的八份繁体派生文件。本地 `codex/docs-site-20261113` 的合并提交 `33bb86e76` 包含该上游提交。解决时保留使用 `DocsLayout` 的两个路由，基于合并后的简中源稿重跑繁体生成，并纳入其它派生文件的源稿指纹刷新。远端 PR 仍指向原提交。[PR #113](https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/pull/113)

| 验证 | 实际结果 |
| --- | --- |
| `node --test tests/docs-site.test.mjs tests/docs-i18n.test.mjs`（Node 22.23.4） | 主线及本地 PR 分支各通过 8 项。覆盖五语言章节与全文索引、代码检索、键盘操作、加载重试和原归档完整性 |
| `node scripts/check-docs.mjs` | 本地 PR 分支 199 份 Markdown 通过。主线另有 Nearby 与署名复核说明，共 203 份通过 |
| 本机 Chrome，主线合入 #116/#117 后的完整静态产物 | 105 条章节网址与 5 份语言索引可访问，20 组语言、主题与宽度检查通过。确认索引按需加载、正文代码可检索、键盘焦点恢复和窄屏布局 |
| `docs/migration-map.json` | 58 份归档逐条匹配内容摘要哈希和迁移目标 |

## 与 V3.4.0 的交汇

以 `0a8719257` 模拟合入 PR #118，`git merge-tree` 返回 0 处文本冲突。该 PR 仍会改动 `BaseLayout.astro`、`src/styles/docsCenter.css` 和 `public/ui-tokens.css`。`DocsLayout.astro` 与其直接导入的 `src/styles/docs.css` 保留现有内容。文档仍会使用新版本的全站字体、浅深主题、导航与焦点样式，合并时需复验 320px、目录折叠、全文搜索对话框和键盘焦点。#118 移除了自定义光标，因此这次基于 #116/#117 的光标验收只适用于当前版本。[PR #118](https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/pull/118)

`0a8719257` 将 `.node-version` 更新为 `24.22.1`。本次验收使用 `22.23.4`，以上 #118 记录来自 Git 差异和合并模拟。尚未合并、运行或发布 #118。
