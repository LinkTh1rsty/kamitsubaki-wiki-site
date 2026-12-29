<div align="center">

<br />

<a href="https://kamitsubaki.wiki/ja/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/kamitsubakiwiki-long-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/kamitsubakiwiki-long-light.svg" />
    <img alt="神椿観測所 Wiki" src="./public/brand/kamitsubakiwiki-long-light.svg" width="440" />
  </picture>
</a>

<h3>神椿観測所 Wiki · KAMITSUBAKI STUDIO 非公式多言語ファン百科</h3>

<p>
  ファンサークル<strong>「神椿観測所」</strong>が運営する非公式百科サイト。バーチャルシンガー・クリエイター・楽曲・ライブ公演・世界観アーカイブを構造化して収録し、分割全文検索、AI 観測スタジオ、観測者プロフィール、サイト内共同編集ワークフローを備えています。
</p>

<p>
  <a href="https://kamitsubaki.wiki/ja/"><img alt="Live Site" src="https://img.shields.io/badge/LIVE-kamitsubaki.wiki-111111?style=flat-square" /></a>
  <a href="https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/LinkTh1rsty/kamitsubaki-wiki-site/ci.yml?branch=main&style=flat-square&label=CI" /></a>
  <a href="https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/actions/workflows/sync-contributors.yml"><img alt="Sync Contributors" src="https://img.shields.io/github/actions/workflow/status/LinkTh1rsty/kamitsubaki-wiki-site/sync-contributors.yml?branch=main&style=flat-square&label=Contributors%20Sync" /></a>
  <img alt="Astro 6" src="https://img.shields.io/badge/Astro-6-111111?style=flat-square&logo=astro&logoColor=white" />
  <img alt="Node 24.22.1" src="https://img.shields.io/badge/Node-24.22.1-1f2937?style=flat-square&logo=node.js&logoColor=white" />
  <a href="https://kamitsubaki.wiki/ja/license/"><img alt="License CC BY-NC-SA 4.0" src="https://img.shields.io/badge/Content-CC%20BY--NC--SA%204.0-374151?style=flat-square" /></a>
</p>

<p>
  <a href="https://kamitsubaki.wiki/ja/"><strong>サイトを開く</strong></a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/ja/observer/">AI 観測スタジオ</a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/ja/database/">百科データベース</a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/ja/contribute/">編集に参加</a>
  &nbsp;·&nbsp;
  <a href="./README.md">简体中文</a>
  &nbsp;·&nbsp;
  <a href="./README.en.md">English</a>
</p>

</div>

---

## 主な特徴

- **1,890 件以上の構造化アーカイブ**：楽曲 1,564 曲、リリース 163 作品、アーティスト・クリエイター 47 名、ライブ 31 公演、世界観解説 24 件、企画 13 件、組織 12 件、ユニット 10 組、音楽的同位体 5 名を収録。
- **5 言語対応（`zh` / `zh-tw` / `zh-hk` / `ja` / `en`）**：Astro 6・Tailwind CSS v4・Pagefind・Cloudflare Pages により 9,500 ページ超の静的アーカイブを生成。
- **充実した観測・体験機能**：出典付きの全画面 AI 観測スタジオ、四つの時代を辿る年代記、設定画ギャラリー、3D レコード棚を備えた観測者公開プロフィール、歌詞同期練習、**PWA デスクトップアプリ**に対応。
- **サイト内編集と審査の統合**：リッチテキスト＋Markdown 対応の統一エディター（`prototypes/novel-editor`）から投稿し、審査と GitHub PR 連携まで一貫して運用できます。

---

## ローカル起動

[`.node-version`](./.node-version) で固定した Node.js（`24.22.1`）と [`package.json`](./package.json) 指定の pnpm（`11.1.1`）を使用してください。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

主な検証コマンド：`pnpm test`・`pnpm check`・`pnpm docs:check`・`pnpm validate:content`・`pnpm build`。本番ビルドは `main` ブランチから `node scripts/release-build.mjs` を実行します（詳細な開発・保守手順は [README.md](README.md) を参照してください）。

---

## ドキュメント

| 閲覧・投稿ガイド | 開発・保守マニュアル |
| :--- | :--- |
| • [閲覧ガイド](docs/manuals/site/start/ja.md) | • [環境と起動](docs/manuals/develop/start/ja.md) |
| • [投稿ガイド](docs/manuals/contribute/start/ja.md) | • [アーキテクチャ](docs/manuals/develop/architecture/ja.md) |
| • [コンテンツ構成説明](src/content/README.md) | • [機能の保守](docs/manuals/develop/features/ja.md) |
| • [中国語メイン README](README.md) | • [検証と公開](docs/manuals/develop/operations/ja.md) · [トラブルシューティング](docs/manuals/develop/troubleshooting/ja.md) |

---

## ライセンスと免責事項

本サイト（**神椿観測所 Wiki**）はファンサークル**「神椿観測所」**による非公式百科プロジェクトであり、**KAMITSUBAKI STUDIO** および関係各社とは一切関係ありません。掲載作品・人物・楽曲・ビジュアル素材等の権利はすべて各権利者に帰属します。本サイトが許諾権限を有するオリジナル本文は **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ja)** のもとで公開されています。詳細は [著作権とオープンソース一覧](https://kamitsubaki.wiki/ja/license/) をご確認ください。
