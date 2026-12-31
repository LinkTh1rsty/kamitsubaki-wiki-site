import { imageAttributes } from './imageAssets.mjs';
import { galleryPreviewAttributes } from './galleryPreviewImage.mjs';

const DEFAULT_API_ORIGIN = 'https://api.kamitsubaki.wiki';
const DEFAULT_IMAGE_ORIGIN = 'https://images.kamitsubaki.wiki';

// Runs after sanitization, on the server only. The browser receives each image's
// candidates, never the full asset manifest. Unknown/animated sources stay intact.
export default function responsiveMarkdownImages({
  resolveImage = imageAttributes,
  apiOrigin = DEFAULT_API_ORIGIN,
  imageOrigin = DEFAULT_IMAGE_ORIGIN,
} = {}) {
  return tree => {
    const visit = (node, inPicture = false) => {
      if (node.type === 'element' && node.tagName === 'img') {
        const props = node.properties || (node.properties = {});
        const source = props.src;
        if (typeof source === 'string' && !inPicture) {
          const sizes = '(max-width: 767px) calc(100vw - 32px), (max-width: 1279px) 65vw, 760px';
          const attrs = resolveImage(source, { widths: [192, 480, 960], sizes });
          if (attrs.srcset) {
            Object.assign(props, attrs, {
              dataOriginal: source,
              dataOriginalWidth: attrs.width,
              dataOriginalHeight: attrs.height,
            });
            props.loading ||= 'lazy';
            props.decoding = 'async';
          } else {
            // R2 public artwork gets Cloudflare Images responsive WebP derivatives
            // while keeping the lossless original in data-original for PhotoSwipe.
            // Animated GIFs skip static derivative transformation to preserve motion.
            const remote = galleryPreviewAttributes(source, {
              api: apiOrigin,
              imageOrigin,
              widths: [480, 960, 1440],
              sizes,
              preserveGif: true,
            });
            if (remote.srcset) {
              Object.assign(props, remote, { dataOriginal: source });
              props.loading ||= 'lazy';
              props.decoding = 'async';
            } else if (/^(?:\/|https?:\/\/)/i.test(source)) {
              props.loading ||= 'lazy';
              props.decoding = 'async';
            }
          }
        }
      }
      for (const child of node.children || []) visit(child, inPicture || node.tagName === 'picture');
    };
    visit(tree);
  };
}
