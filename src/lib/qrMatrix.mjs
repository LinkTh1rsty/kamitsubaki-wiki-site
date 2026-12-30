// Pure zero-dependency ISO/IEC 18004 QR Code (Byte Mode, ECC Level M, Versions 1..10)
// Designed for instant, Vite-safe browser Canvas rendering with zero Node/CJS polyfills.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// ISO/IEC 18004 Table 9 for Error Correction Level M (Versions 1..10)
// [version, totalDataBytes, ecBytesPerBlock, [[blockCount, dataBytesPerBlock], ...], alignmentPositions]
const VERSION_M_SPECS = [
  null,
  [1, 16, 10, [[1, 16]], []],
  [2, 28, 16, [[1, 28]], [6, 18]],
  [3, 44, 26, [[1, 44]], [6, 22]],
  [4, 64, 18, [[2, 32]], [6, 26]],
  [5, 86, 24, [[2, 43]], [6, 30]],
  [6, 108, 16, [[4, 27]], [6, 34]],
  [7, 124, 18, [[4, 31]], [6, 22, 38]],
  [8, 154, 22, [[2, 38], [2, 39]], [6, 24, 42]],
  [9, 182, 22, [[3, 36], [2, 37]], [6, 26, 46]],
  [10, 216, 26, [[4, 43], [1, 44]], [6, 28, 50]],
];

// BCH(15, 5) format info strings for ECC Level M (00) across mask patterns 0..7, XORed with 0x5412
const FORMAT_INFO_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

// BCH(18, 6) version info strings for Versions 7..10
const VERSION_INFO = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

function encodeBytePayload(bytes) {
  let spec = null;
  for (let v = 1; v < VERSION_M_SPECS.length; v++) {
    const candidate = VERSION_M_SPECS[v];
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + bytes.length * 8;
    if (Math.ceil(neededBits / 8) <= candidate[1]) {
      spec = candidate;
      break;
    }
  }
  if (!spec) throw new Error('QR payload exceeds supported Version 10 capacity');

  const [version, totalDataBytes, ecBytesPerBlock, blockGroups] = spec;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Byte mode indicator (0100) + character count + raw UTF-8 bytes
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = totalDataBytes * 8;
  const termLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(totalDataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b];
    dataBytes[i] = byte;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < totalDataBytes; i++, p++) {
    dataBytes[i] = padBytes[p & 1];
  }

  // Split into RS blocks & interleave data + EC codewords
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of blockGroups) {
    for (let c = 0; c < count; c++) {
      const slice = dataBytes.subarray(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, ecBytesPerBlock));
    }
  }

  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  const codewords = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) codewords.push(blk[i]);
  }
  for (let i = 0; i < ecBytesPerBlock; i++) {
    for (const blk of ecBlocks) codewords.push(blk[i]);
  }
  return { spec, codewords };
}

function buildFunctionLayer(size, version, alignCoords) {
  const isFunc = new Uint8Array(size * size);
  const modules = new Uint8Array(size * size);
  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    isFunc[r * size + c] = 1;
    modules[r * size + c] = dark ? 1 : 0;
  };

  // Finder patterns + 1-module separators
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inBorder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inBorder &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  for (const ar of alignCoords) {
    for (const ac of alignCoords) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(ar + dr, ac + dc, dist === 2 || dist === 0);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Reserve format info areas & dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = size - 8; i < size; i++) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info (Versions 7..10)
  const vInfo = VERSION_INFO[version];
  if (vInfo) {
    for (let i = 0; i < 18; i++) {
      const bit = ((vInfo >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  return { isFunc, modules };
}

function writeFormatInfo(modules, size, maskId) {
  const bits = FORMAT_INFO_M[maskId];
  const getBit = (i) => ((bits >>> i) & 1);
  // Around top-left finder
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = coords1[i];
    modules[r * size + c] = getBit(14 - i);
  }
  // Split between bottom-left and top-right finders
  for (let i = 0; i < 7; i++) {
    modules[(size - 1 - i) * size + 8] = getBit(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    modules[8 * size + (size - 8 + i)] = getBit(7 - i);
  }
}

function maskBit(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function evaluatePenalty(modules, size) {
  let score = 0;
  // Rule 1: 5+ same-color runs in rows & cols
  for (let r = 0; r < size; r++) {
    let runVal = -1;
    let runLen = 0;
    for (let c = 0; c < size; c++) {
      const v = modules[r * size + c];
      if (v === runVal) runLen++;
      else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runVal = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runVal = -1;
    let runLen = 0;
    for (let r = 0; r < size; r++) {
      const v = modules[r * size + c];
      if (v === runVal) runLen++;
      else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runVal = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 same-color blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (v === modules[r * size + c + 1] && v === modules[(r + 1) * size + c] && v === modules[(r + 1) * size + c + 1]) {
        score += 3;
      }
    }
  }
  // Rule 4: dark/light balance
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const pct = (dark * 100) / modules.length;
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

/**
 * Encodes a UTF-8 string into an ISO/IEC 18004 QR Code (ECC Level M) boolean module matrix.
 */
export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const { spec, codewords } = encodeBytePayload(bytes);
  const [version, , , , alignCoords] = spec;
  const size = version * 4 + 17;
  const { isFunc, modules: base } = buildFunctionLayer(size, version, alignCoords);

  // Place data bits in upward/downward 2-column zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r * size + c]) continue;
        let dark = 0;
        if (bitIdx < totalBits) {
          dark = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        base[r * size + c] = dark;
      }
    }
  }

  // Pick optimal mask 0..7
  let bestModules = null;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const candidate = new Uint8Array(base);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && maskBit(m, r, c)) {
          candidate[r * size + c] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, size, m);
    const sc = evaluatePenalty(candidate, size);
    if (sc < bestScore) {
      bestScore = sc;
      bestModules = candidate;
    }
  }

  return { size, version, modules: bestModules };
}

/**
 * Renders a crisp, high-DPI scannable QR Code directly onto an HTMLCanvasElement.
 */
export function renderQrToCanvas(
  canvas,
  text,
  { sizePx = 220, quietZone = 0, darkColor = 'rgba(255, 255, 255, 0.90)', lightColor = 'transparent' } = {},
) {
  const { size, modules } = generateQrMatrix(text);
  const totalCells = size + quietZone * 2;
  const cellPx = Math.max(2, Math.floor(sizePx / totalCells));
  const actualPx = totalCells * cellPx;
  canvas.width = actualPx;
  canvas.height = actualPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.clearRect(0, 0, actualPx, actualPx);
  if (lightColor && lightColor !== 'transparent') {
    ctx.fillStyle = lightColor;
    ctx.fillRect(0, 0, actualPx, actualPx);
  }
  ctx.fillStyle = darkColor;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c]) {
        ctx.fillRect((c + quietZone) * cellPx, (r + quietZone) * cellPx, cellPx, cellPx);
      }
    }
  }
  return canvas;
}
