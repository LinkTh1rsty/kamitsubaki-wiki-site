<div align="center">

<br />

<a href="https://kamitsubaki.wiki/en/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/kamitsubakiwiki-long-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/kamitsubakiwiki-long-light.svg" />
    <img alt="Kamitsubaki Observatory Wiki" src="./public/brand/kamitsubakiwiki-long-light.svg" width="440" />
  </picture>
</a>

<h3>Kamitsubaki Observatory Wiki · Unofficial Multilingual Fan Encyclopedia</h3>

<p>
  An unofficial fan encyclopedia maintained by <strong>Kamitsubaki Observatory</strong>—documenting virtual singers, creators, discography, live concerts, and worldbuilding lore with sharded search, Observer Studio, public profiles, and collaborative editing.
</p>

<p>
  <a href="https://kamitsubaki.wiki/en/"><img alt="Live Site" src="https://img.shields.io/badge/LIVE-kamitsubaki.wiki-111111?style=flat-square" /></a>
  <a href="https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/LinkTh1rsty/kamitsubaki-wiki-site/ci.yml?branch=main&style=flat-square&label=CI" /></a>
  <a href="https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/actions/workflows/sync-contributors.yml"><img alt="Sync Contributors" src="https://img.shields.io/github/actions/workflow/status/LinkTh1rsty/kamitsubaki-wiki-site/sync-contributors.yml?branch=main&style=flat-square&label=Contributors%20Sync" /></a>
  <img alt="Astro 6" src="https://img.shields.io/badge/Astro-6-111111?style=flat-square&logo=astro&logoColor=white" />
  <img alt="Node 24.22.1" src="https://img.shields.io/badge/Node-24.22.1-1f2937?style=flat-square&logo=node.js&logoColor=white" />
  <a href="https://kamitsubaki.wiki/en/license/"><img alt="License CC BY-NC-SA 4.0" src="https://img.shields.io/badge/Content-CC%20BY--NC--SA%204.0-374151?style=flat-square" /></a>
</p>

<p>
  <a href="https://kamitsubaki.wiki/en/"><strong>Visit Live Site</strong></a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/en/observer/">Observer Studio</a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/en/database/">Encyclopedia</a>
  &nbsp;·&nbsp;
  <a href="https://kamitsubaki.wiki/en/contribute/">Contribute</a>
  &nbsp;·&nbsp;
  <a href="./README.md">简体中文</a>
  &nbsp;·&nbsp;
  <a href="./README.ja.md">日本語</a>
</p>

</div>

---

## Highlights

- **1,890+ Structured Entries**: 1,564 songs, 163 releases, 47 artists & creators, 31 live concerts, 24 lore records, 13 projects, 12 organizations, 10 units, and 5 Musical Isotopes.
- **5 Locales (`zh` / `zh-tw` / `zh-hk` / `ja` / `en`)**: 9,500+ statically indexed pages powered by Astro 6, Tailwind CSS v4, Pagefind, and Cloudflare Pages.
- **Rich Interactive Experiences**: Full-screen Observer AI Studio with live citations, 4-era Chronicle timeline, reference image galleries, public Observer profiles with 3D vinyl shelves, synced lyrics practice, and installable **Desktop PWA** support.
- **Unified Contribution Loop**: Built-in visual & Markdown editor (`prototypes/novel-editor`) connected directly to review queues, GitHub PR automation, and the Observatory contributor honor wall.

---

## Quick Start

Use the exact Node.js version pinned in [`.node-version`](./.node-version) (`24.22.1`) and the pnpm version locked in [`package.json`](./package.json) (`11.1.1`).

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Common commands: `pnpm test`, `pnpm check`, `pnpm docs:check`, `pnpm validate:content`, and `pnpm build`. Production deployments run on `main` via `node scripts/release-build.mjs` (see [README.md](README.md) for the full command table and isolated multi-service workspace notes).

---

## Documentation

| Readers & Contributors | Developers & Maintainers |
| :--- | :--- |
| • [Reader guide](docs/manuals/site/start/en.md) | • [Environment and startup](docs/manuals/develop/start/en.md) |
| • [Contribution guide](docs/manuals/contribute/start/en.md) | • [Architecture](docs/manuals/develop/architecture/en.md) |
| • [Content directory guide](src/content/README.md) | • [Feature maintenance](docs/manuals/develop/features/en.md) |
| • [Chinese main README](README.md) | • [Checks and release](docs/manuals/develop/operations/en.md) · [Troubleshooting](docs/manuals/develop/troubleshooting/en.md) |

---

## License & Disclaimer

This is an unofficial encyclopedia (**Kamitsubaki Observatory Wiki**) maintained by the fan circle **Kamitsubaki Observatory**, and is not affiliated with **KAMITSUBAKI STUDIO**. All trademarks, artworks, music, and character rights belong to their respective owners. Original wiki prose licensed by this project is made available under **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)** — see the full [License & Open Source Inventory](https://kamitsubaki.wiki/en/license/).
