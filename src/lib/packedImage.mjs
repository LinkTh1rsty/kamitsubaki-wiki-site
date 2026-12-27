/**
 * Generated thumbnails share one name pattern, so a responsive image packs into
 * [hash, width, height, ...variantWidths]. Anything else stays a plain object.
 */
const thumbnail = /^\/thumbnails\/([0-9a-f]+)-(\d+)\.webp$/;

export function unpackImage(packed, sizes) {
  if (!Array.isArray(packed)) return packed;
  const [hash, width, height, ...widths] = packed;
  const source = (size) => `/thumbnails/${hash}-${size}.webp`;
  return {
    src: source(widths[0]),
    srcset: widths.map((size) => `${source(size)} ${size}w`).join(', '),
    sizes,
    width,
    height,
    decoding: 'async',
  };
}

export function packImage(attributes, sizes) {
  const variants = String(attributes.srcset || '').split(', ').map((entry) => entry.split(' ')[0].match(thumbnail));
  if (!variants.every(Boolean)) return attributes;
  const packed = [variants[0][1], attributes.width, attributes.height, ...variants.map((match) => Number(match[2]))];
  const restored = unpackImage(packed, sizes);
  const keys = new Set([...Object.keys(restored), ...Object.keys(attributes)]);
  return [...keys].every((key) => restored[key] === attributes[key]) ? packed : attributes;
}
