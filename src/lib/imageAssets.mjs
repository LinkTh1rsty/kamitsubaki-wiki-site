import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { selectImageAttributes } from './imageAttributes.mjs';
import { galleryPreviewAttributes } from './galleryPreviewImage.mjs';

const DEFAULT_PUBLIC_API_ORIGIN = (
  process.env.PUBLIC_GALLERY_API_URL ||
  process.env.PUBLIC_AI_OBSERVER_API_BASE ||
  'https://api.kamitsubaki.wiki'
).replace(/\/+$/, '');
const DEFAULT_GALLERY_IMAGE_ORIGIN = (
  process.env.PUBLIC_GALLERY_IMAGE_ORIGIN ||
  'https://images.kamitsubaki.wiki'
).replace(/\/+$/, '');

const manifestPath = resolve('.cache/image-thumbnails/manifest.json');
let stamp, images = {};
export function readImageManifest() {
  try {
    const next = statSync(manifestPath).mtimeMs;
    if (next !== stamp) { images = JSON.parse(readFileSync(manifestPath, 'utf8')).images; stamp = next; }
  } catch { /* Unknown sources retain their original URL. */ }
  return images;
}

export function imageAttributes(src, options) {
  let path;
  try { path = decodeURI(String(src).split(/[?#]/)[0]); } catch { /* Invalid URL. */ }
  if (path?.startsWith('/images/')) {
    return selectImageAttributes(src, readImageManifest()[path], options);
  }
  if (typeof src === 'string' && src.startsWith(`${DEFAULT_GALLERY_IMAGE_ORIGIN}/`)) {
    const requestedWidths = options?.widths?.length ? options.widths : [192, 480, 960];
    const mappedWidths = [...new Set(
      requestedWidths.map((w) => (w <= 192 ? 192 : w <= 480 ? 480 : w <= 960 ? 960 : 1440)),
    )];
    const remote = galleryPreviewAttributes(src, {
      api: DEFAULT_PUBLIC_API_ORIGIN,
      imageOrigin: DEFAULT_GALLERY_IMAGE_ORIGIN,
      widths: mappedWidths,
      sizes: options?.sizes || '(max-width: 640px) 100vw, 400px',
      preserveGif: true,
    });
    if (remote.srcset) return { ...remote, decoding: 'async' };
  }
  return selectImageAttributes(src, undefined, options);
}

export function thumbnailUrl(src, width = 192) {
  return imageAttributes(src, { widths: [width], sizes: `${width}px` }).src;
}

export function thumbnailCatalog(catalog, size = 48) {
  for (const items of Object.values(catalog)) for (const item of items) {
    if (!item.image) continue;
    // The viewport backdrop is a display derivative too; keep original URLs
    // for explicit enlargement/download rather than loading them on hover.
    item.backgroundImage = thumbnailUrl(item.image, 960);
    const attrs = imageAttributes(item.image, { widths: [192], sizes: `${size}px` });
    item.image = attrs.src;
    item.imageSrcset = attrs.srcset;
    item.imageSizes = attrs.sizes;
  }
  return catalog;
}
