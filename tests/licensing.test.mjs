import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import yaml from 'yaml';

const locales = ['zh', 'ja', 'en'];
const entriesUsingDefaultLicense = [
  'artists/isotopes/coko',
  'artists/isotopes/haru',
  'artists/isotopes/kafu',
  'artists/isotopes/rime',
  'artists/isotopes/sekai',
  'artists/vwp/harusaruhi',
  'artists/vwp/isekaijoucho',
  'artists/vwp/kaf',
  'artists/vwp/koko',
  'artists/vwp/rim',
  'projects/labels/kamitsubaki-studio',
];

async function readProjectFile(path) {
  return readFile(new URL(`../${path}`, import.meta.url), 'utf8');
}

async function readFrontmatter(path) {
  const source = await readProjectFile(path);
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(match, `Expected YAML frontmatter in ${path}`);
  return yaml.parse(match[1]);
}

test('localized footers expose the layered default text license', async () => {
  for (const locale of locales) {
    const site = JSON.parse(await readProjectFile(`src/content/site/${locale}.json`));

    assert.equal(site.footer.license.detailsHref, `/${locale}/license`);
    assert.equal(site.footer.license.deedHref, 'https://creativecommons.org/licenses/by-nc-sa/4.0/');
    assert.match(site.footer.license.deedLabel, /CC BY-NC-SA 4\.0/);
    assert.doesNotMatch(site.footer.copyright, /All Rights Reserved/i);
  }
});

test('footer and entry notices expose machine-readable license links and media exclusions', async () => {
  const [footer, notice] = await Promise.all([
    readProjectFile('src/components/SiteFooter.astro'),
    readProjectFile('src/components/ContentLicenseNotice.astro'),
  ]);

  assert.match(footer, /rel="license"/);
  assert.match(notice, /data-license-code=\{resolvedLicense\.code\}/);
  assert.match(notice, /creativecommons\.org\/licenses\/by-nc-sa\/4\.0\//);
  assert.match(notice, /creativecommons\.org\/licenses\/by-nc-sa\/3\.0\/cn\//);
  assert.match(notice, /Images, cover art, lyrics, audio, video/);
});

test('content schema accepts only the four supported license markers', async () => {
  const config = await readProjectFile('src/content.config.ts');

  for (const code of [
    'CC-BY-NC-SA-4.0',
    'CC-BY-NC-SA-3.0-CN',
    'rights-reserved',
    'authorized-use',
  ]) {
    assert.match(config, new RegExp(`['"]${code.replaceAll('.', '\\.') }['"]`));
  }

  assert.match(config, /\['attribution', 'sourceTitle', 'sourceUrl', 'modifications'\]/);
  assert.match(config, /\$\{field\} is required for CC-BY-NC-SA-3\.0-CN material/);
});

test('localized copyright page documents reuse, attribution, exclusions, and mixed licenses', async () => {
  const page = await readProjectFile('src/pages/[locale]/license.astro');

  assert.match(page, /CC BY-NC-SA 4\.0/);
  assert.match(page, /CC BY-NC-SA 3\.0/);
  const licenseLinks = [...page.matchAll(/<a\b[^>]*href="https:\/\/creativecommons\.org\/licenses\/[^>]*>/g)];
  assert.equal(licenseLinks.length, 2);
  for (const [link] of licenseLinks) {
    assert.deepEqual([...link.matchAll(/\brel="([^"]*)"/g)].map(([, value]) => value), ['license noopener noreferrer']);
  }
  assert.match(page, /Text adapted from Moegirlpedia/);
  assert.match(page, /\{content\.moegirlAttribution\}/);
  assert.match(page, /Recommended attribution/);
  assert.match(page, /Excluded from the default 4\.0 license/);
  assert.match(page, /does not currently obtain a blanket CC license/);
});

test('Orihime credits the same original page and license in all five languages', async () => {
  const original = 'https://mzh.moegirl.org.cn/御莉姬';
  const history = 'https://mzh.moegirl.org.cn/index.php?title=%E5%BE%A1%E8%8E%89%E5%A7%AC&action=history';
  const directory = 'src/content/people/groups/sinseiki/members/orihime';
  for (const locale of [...locales, 'zh-tw', 'zh-hk']) {
    const file = `${directory}/${locale}.md`;
    const source = await readProjectFile(file);
    const {license} = await readFrontmatter(file);
    assert.equal(license.code, 'CC-BY-NC-SA-4.0');
    assert.equal(license.sourceTitle, '御莉姬');
    assert.equal(license.sourceUrl, original);
    assert.ok(license.attribution && license.modifications);
    const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
    assert.ok(body.includes(`](${original})`) && body.includes(`](${history})`));
    assert.doesNotMatch(body, /\]\(\/(?:zh|zh-tw|zh-hk|ja|en)\/(?:artists|projects|songs)\//);
  }
});
