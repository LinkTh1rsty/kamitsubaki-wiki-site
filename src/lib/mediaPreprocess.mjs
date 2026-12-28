// Client-side image preprocessing preserving originals by default:
// 1. Lossless binary JPEG EXIF GPS detection & stripping (no pixel re-encoding)
// 2. Real image dimensions inspection (width/height for zero-CLS rendering)
// 3. Compatible format fallback for HEIC/AVIF/BMP/TIFF
// 4. Interactive oversize (> 20 MiB) WebP compression candidate

export const MEDIA_MAX_BYTES = 20 * 1024 * 1024;
export const ALLOWED_MEDIA_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export function formatMediaBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export async function sha256File(blob) {
  const buffer = blob instanceof ArrayBuffer ? blob : await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function readUint16(view, offset, littleEndian) {
  if (offset < 0 || offset + 2 > view.byteLength) return null;
  return view.getUint16(offset, littleEndian);
}

function readUint32(view, offset, littleEndian) {
  if (offset < 0 || offset + 4 > view.byteLength) return null;
  return view.getUint32(offset, littleEndian);
}

// Inspect a JPEG EXIF APP1 segment for GPSInfo IFD pointer tag (0x8825) or GPS
// IFD entries without re-encoding image pixels.
function exifSegmentHasGps(bytes, segmentStart, segmentLength) {
  // EXIF header: "Exif\0\0" (6 bytes) + TIFF header (8 bytes)
  if (segmentLength < 16) return false;
  const header = String.fromCharCode(
    bytes[segmentStart],
    bytes[segmentStart + 1],
    bytes[segmentStart + 2],
    bytes[segmentStart + 3],
    bytes[segmentStart + 4],
    bytes[segmentStart + 5],
  );
  if (header !== 'Exif\0\0') return false;
  const tiffStart = segmentStart + 6;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endianTag = String.fromCharCode(bytes[tiffStart], bytes[tiffStart + 1]);
  const littleEndian = endianTag === 'II';
  if (!littleEndian && endianTag !== 'MM') return false;
  if (readUint16(view, tiffStart + 2, littleEndian) !== 42) return false;
  const ifd0Offset = readUint32(view, tiffStart + 4, littleEndian);
  if (ifd0Offset === null) return false;
  const ifdStart = tiffStart + ifd0Offset;
  const entryCount = readUint16(view, ifdStart, littleEndian);
  if (entryCount === null || entryCount > 256) return false;
  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = ifdStart + 2 + i * 12;
    if (entryOffset + 12 > segmentStart + segmentLength) break;
    const tag = readUint16(view, entryOffset, littleEndian);
    if (tag === 0x8825) return true; // GPSInfoIFDPointer
  }
  return false;
}

/**
 * Inspect raw JPEG bytes for EXIF APP1 segments containing GPS location tags.
 * Pure binary parser: works in both Browser and Node.js.
 */
export function inspectJpegExifGps(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { isJpeg: false, hasGps: false, gpsSegments: [] };
  }
  let offset = 2;
  const gpsSegments = [];
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    let marker = bytes[offset + 1];
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1];
    }
    // Start of Scan (0xDA) or End of Image (0xD9) ends header metadata segments
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const len = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (len < 2 || offset + 2 + len > bytes.length) break;
    if (marker === 0xe1 && exifSegmentHasGps(bytes, offset + 4, len - 2)) {
      gpsSegments.push({ start: offset, end: offset + 2 + len });
    }
    offset += 2 + len;
  }
  return { isJpeg: true, hasGps: gpsSegments.length > 0, gpsSegments };
}

/**
 * Remove EXIF APP1 segments that contain GPS tags from a JPEG without re-encoding pixels.
 * Preserves orientation by zeroing only the GPS IFD pointer inside the APP1 segment when possible,
 * or stripping the GPS-bearing APP1 segment cleanly.
 */
export function stripJpegGpsBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const info = inspectJpegExifGps(bytes);
  if (!info.isJpeg || !info.hasGps) return { bytes, strippedGps: false };

  // Prefer in-place surgical wipe of the GPS IFD and pointer inside APP1 so Orientation tag stays intact!
  const copy = new Uint8Array(bytes);
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  let surgicallyCleaned = true;

  for (const seg of info.gpsSegments) {
    const segStart = seg.start + 4;
    const segEnd = seg.end;
    const tiffStart = segStart + 6;
    const littleEndian = copy[tiffStart] === 0x49 && copy[tiffStart + 1] === 0x49;
    const ifd0Offset = readUint32(view, tiffStart + 4, littleEndian);
    if (ifd0Offset === null) {
      surgicallyCleaned = false;
      break;
    }
    const ifdStart = tiffStart + ifd0Offset;
    const entryCount = readUint16(view, ifdStart, littleEndian);
    if (entryCount === null) {
      surgicallyCleaned = false;
      break;
    }
    for (let i = 0; i < entryCount; i += 1) {
      const entryOffset = ifdStart + 2 + i * 12;
      if (entryOffset + 12 > segEnd) break;
      const tag = readUint16(view, entryOffset, littleEndian);
      if (tag === 0x8825) {
        const gpsIfdOffset = readUint32(view, entryOffset + 8, littleEndian);
        if (gpsIfdOffset !== null) {
          const gpsStart = tiffStart + gpsIfdOffset;
          const gpsCount = readUint16(view, gpsStart, littleEndian);
          if (gpsCount !== null && gpsCount <= 64) {
            for (let g = 0; g < gpsCount; g += 1) {
              const gEntry = gpsStart + 2 + g * 12;
              if (gEntry + 12 > segEnd) break;
              const type = readUint16(view, gEntry + 2, littleEndian);
              const count = readUint32(view, gEntry + 4, littleEndian) || 0;
              const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
              const totalSize = (typeSizes[type] || 1) * count;
              if (totalSize > 4) {
                const valOffset = readUint32(view, gEntry + 8, littleEndian);
                if (valOffset !== null) {
                  const dataStart = tiffStart + valOffset;
                  const dataEnd = Math.min(segEnd, dataStart + totalSize);
                  if (dataStart >= tiffStart && dataEnd > dataStart) {
                    copy.fill(0, dataStart, dataEnd);
                  }
                }
              }
              copy.fill(0, gEntry, gEntry + 12);
            }
            if (gpsStart + 2 <= segEnd) copy.fill(0, gpsStart, Math.min(segEnd, gpsStart + 2));
          }
        }
        // Replace tag 0x8825 with benign unknown tag 0x0000 and zero value
        copy.fill(0, entryOffset, entryOffset + 12);
      }
    }
  }

  if (surgicallyCleaned && !inspectJpegExifGps(copy).hasGps) {
    return { bytes: copy, strippedGps: true };
  }

  // Fallback: remove GPS APP1 segments completely (still zero pixel re-encoding)
  const removeLen = info.gpsSegments.reduce((acc, s) => acc + (s.end - s.start), 0);
  const out = new Uint8Array(bytes.length - removeLen);
  let srcCursor = 0;
  let dstCursor = 0;
  for (const seg of info.gpsSegments) {
    const chunk = bytes.subarray(srcCursor, seg.start);
    out.set(chunk, dstCursor);
    dstCursor += chunk.length;
    srcCursor = seg.end;
  }
  out.set(bytes.subarray(srcCursor), dstCursor);
  return { bytes: out, strippedGps: true };
}

export async function stripJpegExifGps(file) {
  if (!file || file.type !== 'image/jpeg') {
    return { file, strippedGps: false };
  }
  const buffer = await file.arrayBuffer();
  const { bytes, strippedGps } = stripJpegGpsBytes(new Uint8Array(buffer));
  if (!strippedGps) return { file, strippedGps: false };
  const cleaned = new File([bytes], file.name, {
    type: 'image/jpeg',
    lastModified: file.lastModified || Date.now(),
  });
  return { file: cleaned, strippedGps: true };
}

export async function readImageDimensions(file) {
  if (!file || typeof globalThis.createImageBitmap !== 'function') {
    return { width: null, height: null };
  }
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
    return { width: bitmap.width || null, height: bitmap.height || null };
  } catch {
    return { width: null, height: null };
  } finally {
    bitmap?.close?.();
  }
}

export function needsFormatConversion(file) {
  if (!file) return false;
  if (ALLOWED_MEDIA_MIMES.has(file.type)) return false;
  return (
    /^image\/(?:heic|heif|avif|bmp|tiff|x-ms-bmp)$/i.test(file.type || '') ||
    /\.(?:heic|heif|avif|bmp|tiff?)$/i.test(file.name || '')
  );
}

export async function convertToCompatibleImage(file, { preferredMime = 'image/webp', quality = 0.92 } = {}) {
  if (typeof globalThis.document === 'undefined' || typeof globalThis.createImageBitmap !== 'function') {
    throw new Error('当前浏览器不支持自动转换该图片格式，请先导出为 PNG / JPEG / WebP。');
  }
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器画布不可用');
    ctx.drawImage(bitmap, 0, 0);
    const targetMime = preferredMime === 'image/png' ? 'image/png' : 'image/webp';
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, targetMime, quality));
    if (!blob || !ALLOWED_MEDIA_MIMES.has(blob.type)) {
      const fallback = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      if (!fallback) throw new Error('格式转换失败，请手动另存为 JPEG/PNG 后重试。');
      const nextName = (file.name || 'image').replace(/\.[^.]+$/, '') + '.jpg';
      return new File([fallback], nextName, { type: 'image/jpeg' });
    }
    const ext = blob.type === 'image/png' ? '.png' : '.webp';
    const nextName = (file.name || 'image').replace(/\.[^.]+$/, '') + ext;
    return new File([blob], nextName, { type: blob.type });
  } catch (error) {
    if (error instanceof Error && /格式|画布|转换/.test(error.message)) throw error;
    throw new Error(`当前浏览器无法直接解码 ${file.name || '此图片'}（如 HEIC），请先转换为 JPEG/PNG/WebP 后上传。`);
  } finally {
    bitmap?.close?.();
  }
}

export async function compressOversizedImage(
  file,
  { maxBytes = MEDIA_MAX_BYTES, targetFormat = 'image/webp' } = {},
) {
  if (!file || file.size <= maxBytes) {
    return { file, compressed: false, originalSize: file?.size || 0 };
  }
  if (typeof globalThis.document === 'undefined' || typeof globalThis.createImageBitmap !== 'function') {
    throw new Error(`图片超过 ${formatMediaBytes(maxBytes)} 上限，当前环境无法自动压缩。`);
  }
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化图像压缩画布');
    const maxDim = Math.max(bitmap.width, bitmap.height);
    const edges = [...new Set([maxDim, 4096, 3200, 2600, 2048].filter((edge) => edge <= maxDim))];
    const qualities = targetFormat === 'image/png' ? [1] : [0.92, 0.86, 0.78, 0.68];
    for (const edge of edges) {
      const scale = Math.min(1, edge / maxDim);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of qualities) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, targetFormat, quality));
        if (blob && blob.size <= maxBytes && ALLOWED_MEDIA_MIMES.has(blob.type)) {
          const ext = blob.type === 'image/webp' ? '.webp' : blob.type === 'image/jpeg' ? '.jpg' : '.png';
          const name = (file.name || 'image').replace(/\.[^.]+$/, '') + `-optimized${ext}`;
          return {
            file: new File([blob], name, { type: blob.type }),
            compressed: true,
            originalSize: file.size,
            width: canvas.width,
            height: canvas.height,
          };
        }
      }
    }
    throw new Error(`无法在 ${formatMediaBytes(maxBytes)} 内保持清晰度，请先在本地适当裁剪或降采样。`);
  } finally {
    bitmap?.close?.();
  }
}

/**
 * Full preprocessing pipeline honoring "preserve original bytes by default":
 * - Losslessly strips JPEG GPS EXIF when autoStripGps is enabled
 * - Converts unsupported formats (HEIC/AVIF/BMP) to WebP/JPEG
 * - Extracts real dimensions & SHA-256
 * - Flags oversized files (> maxBytes) so UI can prompt user for one-click compression
 */
export async function preprocessImageFile(
  inputFile,
  { autoStripGps = true, autoConvertFormat = true, maxBytes = MEDIA_MAX_BYTES } = {},
) {
  let file = inputFile;
  let strippedGps = false;
  let convertedFrom = null;

  if (autoConvertFormat && needsFormatConversion(file)) {
    const origType = file.type || file.name.split('.').pop();
    file = await convertToCompatibleImage(file);
    convertedFrom = origType;
  }

  if (!ALLOWED_MEDIA_MIMES.has(file.type)) {
    throw new Error('支持 PNG、JPEG、WebP 或 GIF 图片。');
  }

  if (autoStripGps && file.type === 'image/jpeg') {
    const res = await stripJpegExifGps(file);
    file = res.file;
    strippedGps = res.strippedGps;
  }

  const [{ width, height }, sha256] = await Promise.all([readImageDimensions(file), sha256File(file)]);
  return {
    file,
    sha256,
    width,
    height,
    size: file.size,
    mime: file.type,
    strippedGps,
    convertedFrom,
    oversized: file.size > maxBytes,
  };
}
