import assert from 'node:assert/strict';
import test from 'node:test';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import {
  inspectJpegExifGps,
  stripJpegGpsBytes,
  formatMediaBytes,
} from '../src/lib/mediaPreprocess.mjs';
import {
  buildMediaRightsPreset,
  missingMediaRefFields,
  isMediaRefComplete,
} from '../src/lib/mediaRightsPresets.mjs';
import { createMediaUploadQueue, uploadImageWithProgress } from '../src/lib/mediaUploadXhr.mjs';
import {
  blockMarkdown,
  exportMarkdown,
  importMarkdown,
  newBlock,
  newDraft,
} from '../src/lib/visualEditor.mjs';
import { renderMarkdownDocument } from '../src/lib/markdown.mjs';
import responsiveMarkdownImages from '../src/lib/responsiveMarkdownImages.mjs';

function buildSyntheticJpegWithGps() {
  // Minimal valid JPEG with APP1 Exif (Little-Endian TIFF, IFD0 containing Orientation 0x0112 + GPSInfo 0x8825 + GPS IFD) + SOS + EOI
  const tiff = new Uint8Array(64);
  const view = new DataView(tiff.buffer);
  // "II" (little-endian), magic 42, IFD0 offset = 8
  tiff[0] = 0x49;
  tiff[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  // IFD0 at offset 8: 2 entries
  view.setUint16(8, 2, true);
  // Entry 0: Orientation (0x0112), SHORT (3), count 1, value 6
  view.setUint16(10, 0x0112, true);
  view.setUint16(12, 3, true);
  view.setUint32(14, 1, true);
  view.setUint16(18, 6, true);
  // Entry 1: GPSInfoIFDPointer (0x8825), LONG (4), count 1, offset = 40
  view.setUint16(22, 0x8825, true);
  view.setUint16(24, 4, true);
  view.setUint32(26, 1, true);
  view.setUint32(30, 40, true);
  // Next IFD = 0
  view.setUint32(34, 0, true);
  // GPS IFD at offset 40: 1 entry (GPSLatitudeRef 'N')
  view.setUint16(40, 1, true);
  view.setUint16(42, 0x0001, true);
  view.setUint16(44, 2, true);
  view.setUint32(46, 2, true);
  tiff[50] = 0x4e; // 'N'

  const exifHeader = new TextEncoder().encode('Exif\0\0');
  const app1PayloadLen = 2 + exifHeader.length + tiff.length;
  const scanData = Uint8Array.from([0xff, 0xda, 0x00, 0x04, 0xaa, 0xbb, 0xff, 0xd9]);
  const out = new Uint8Array(2 + 2 + app1PayloadLen + scanData.length);
  out[0] = 0xff;
  out[1] = 0xd8;
  out[2] = 0xff;
  out[3] = 0xe1;
  out[4] = (app1PayloadLen >> 8) & 0xff;
  out[5] = app1PayloadLen & 0xff;
  out.set(exifHeader, 6);
  out.set(tiff, 6 + exifHeader.length);
  out.set(scanData, 6 + exifHeader.length + tiff.length);
  return { jpeg: out, scanData };
}

test('lossless binary JPEG GPS stripper removes GPS IFD while keeping scan bytes and orientation intact', () => {
  const { jpeg, scanData } = buildSyntheticJpegWithGps();
  const before = inspectJpegExifGps(jpeg);
  assert.equal(before.isJpeg, true);
  assert.equal(before.hasGps, true);

  const { bytes, strippedGps } = stripJpegGpsBytes(jpeg);
  assert.equal(strippedGps, true);
  assert.equal(inspectJpegExifGps(bytes).hasGps, false);
  // Original scan bytes preserved untouched (no pixel re-encoding)
  assert.deepEqual(bytes.subarray(bytes.length - scanData.length), scanData);
  // Orientation tag (0x0112) still preserved inside APP1
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint16(12 + 10, true), 0x0112);
  assert.equal(formatMediaBytes(2 * 1024 * 1024), '2.00 MB');
});

test('media rights presets & completeness checks distinguish gallery reuse vs new staged images', () => {
  const preset = buildMediaRightsPreset('originalPhoto', { locale: 'zh', authorName: 'Link' });
  assert.equal(preset.author, 'Link');
  assert.equal(preset.rightsBasis, 'original');

  // Reused public gallery asset only requires alt
  assert.equal(isMediaRefComplete({ galleryId: 'item-1', src: 'https://images.example/a.png', alt: 'Cover' }), true);
  assert.deepEqual(missingMediaRefFields({ galleryId: 'item-1', src: 'https://images.example/a.png', alt: '' }), ['alt']);

  // New staged official image requires sourceUrl
  assert.deepEqual(
    missingMediaRefFields({ assetId: 'a'.repeat(64), alt: 'MV', author: 'Studio', sourceTitle: 'MV', rightsBasis: 'official', sourceUrl: '' }),
    ['sourceUrl'],
  );
  // New staged authorized image requires rightsEvidence
  assert.deepEqual(
    missingMediaRefFields({ assetId: 'a'.repeat(64), alt: 'Art', author: 'Artist', sourceTitle: 'X', rightsBasis: 'authorized', rightsEvidence: '' }),
    ['rightsEvidence'],
  );
});

test('media upload queue bounds concurrency and raw binary upload sends X-Media-Metadata header', async () => {
  const queue = createMediaUploadQueue({ concurrency: 2 });
  let running = 0;
  let peak = 0;
  await Promise.all(
    [1, 2, 3, 4].map(() =>
      queue.enqueue(async () => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 15));
        running -= 1;
      }),
    ),
  );
  assert.equal(peak, 2);

  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    return Response.json({ asset: { id: 'a'.repeat(64), reference: '/_private/entry-assets/' + 'a'.repeat(64) } });
  };
  try {
    let lastProgress = 0;
    const res = await uploadImageWithProgress({
      url: 'https://api.example/api/editor/media',
      file: new File([Uint8Array.from([137, 80, 78, 71])], 'sample.png', { type: 'image/png' }),
      metadata: { width: 1200, height: 800 },
      rawBinary: true,
      onProgress: (p) => { lastProgress = p; },
    });
    assert.equal(lastProgress, 100);
    assert.equal(captured.init.headers['Content-Type'], 'image/png');
    assert.ok(captured.init.headers['X-Media-Metadata'].startsWith('base64:'));
    assert.equal(res.asset.id, 'a'.repeat(64));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('structured single-image layout, credit badge and {{image-grid}} roundtrip cleanly through Markdown and sanitizer', async () => {
  const draft = newDraft('articles', 'zh');
  draft.blocks = [
    {
      ...newBlock('image'),
      url: 'https://images.kamitsubaki.wiki/gallery/entry-assets/abc.png',
      text: 'Live stage',
      caption: '开场舞台灯光',
      size: 'wide',
      credit: 'KAMITSUBAKI STUDIO',
      creditUrl: 'https://kamitsubaki.jp/',
    },
    {
      ...newBlock('image-grid'),
      cols: 3,
      caption: '历代衣装对比',
      items: [
        { url: 'https://images.kamitsubaki.wiki/gallery/a.png', text: '形态一', caption: '第一形态' },
        { url: 'https://images.kamitsubaki.wiki/gallery/b.png', text: '形态二', caption: '第二形态' },
        { url: 'https://images.kamitsubaki.wiki/gallery/c.png', text: '形态三', caption: '' },
      ],
    },
  ];

  const md = exportMarkdown(draft);
  assert.match(md, /<!-- wiki-editor:image \{.*"size":"wide".*"credit":"KAMITSUBAKI STUDIO".*\} -->/);
  assert.match(md, /\{\{image-grid::3::历代衣装对比\}\}/);
  const reimported = importMarkdown(md, 'articles');
  assert.deepEqual(reimported.blocks.map((b) => b.type), ['image', 'image-grid']);
  assert.equal(reimported.blocks[0].size, 'wide');
  assert.equal(reimported.blocks[0].credit, 'KAMITSUBAKI STUDIO');
  assert.equal(reimported.blocks[0].caption, '开场舞台灯光');
  assert.equal(reimported.blocks[1].cols, 3);
  assert.equal(reimported.blocks[1].items.length, 3);
  assert.equal(exportMarkdown(reimported), md);

  const rendered = await renderMarkdownDocument(
    draft.blocks.map((b) => blockMarkdown(b, 'zh')).join('\n\n'),
  );
  assert.match(rendered.html, /class="wiki-figure wiki-figure--wide"/);
  assert.match(rendered.html, /class="wiki-figure__credit"/);
  assert.match(rendered.html, /class="wiki-image-grid wiki-image-grid--cols-3"/);
  assert.match(rendered.html, /历代衣装对比/);
});

test('responsiveMarkdownImages emits Cloudflare Images srcset (480/960/1440) for R2 art and preserves animated GIFs', async () => {
  const mdIn =
    '![Hero](https://images.kamitsubaki.wiki/gallery/entry-assets/hero.png)\n\n' +
    '![Loop](https://images.kamitsubaki.wiki/gallery/article-assets/loop.gif)';
  const out = String(
    await unified()
      .use(remarkParse)
      .use(remarkRehype)
      .use(responsiveMarkdownImages, { resolveImage: () => ({ decoding: 'async' }) })
      .use(rehypeStringify)
      .process(mdIn),
  );
  assert.match(out, /\/api\/gallery\/thumbnails\/480\/gallery\/entry-assets\/hero\.png 480w/);
  assert.match(out, /\/api\/gallery\/thumbnails\/1440\/gallery\/entry-assets\/hero\.png 1440w/);
  assert.match(out, /data-original="https:\/\/images\.kamitsubaki\.wiki\/gallery\/entry-assets\/hero\.png"/);
  // GIF keeps original src without static thumbnail srcset, while still lazy-loading
  assert.match(out, /<img src="https:\/\/images\.kamitsubaki\.wiki\/gallery\/article-assets\/loop\.gif" alt="Loop" loading="lazy" decoding="async">/);
});
