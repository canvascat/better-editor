// 纯 TypeScript 零依赖 QR Code 编码器（ISO/IEC 18004 Byte 模式，Version 1–15）
// 及 1-bit 调色板 PNG 生成器（无需 Canvas，输出微信可直接粘贴的 data:image/png;base64,...）

export type QrEccLevel = "L" | "M" | "Q" | "H";

export interface QrMatrix {
  version: number;
  size: number;
  modules: Uint8Array;
}

export interface QrPngOptions {
  /** 目标显示尺寸（CSS 像素），内部按 2x Retina 像素倍率放大 */
  size?: number;
  /** 前景色（#rgb / #rrggbb），默认 #111827 */
  color?: string;
  /** 背景色（#rgb / #rrggbb），默认 #ffffff */
  bg?: string;
  /** 纠错等级，默认 M */
  ecc?: QrEccLevel;
  /** 静区模块宽度，默认 4 */
  margin?: number;
}

const MIN_VERSION = 1;
const MAX_VERSION = 15;

// ISO/IEC 18004 Table E.1：对齐图形中心坐标（下标 = version）
const ALIGNMENT_POSITIONS: readonly (readonly number[])[] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
];

// ISO/IEC 18004 Table 9：每块纠错码字数（下标 = version）
const ECC_CODEWORDS_PER_BLOCK: Record<QrEccLevel, readonly number[]> = {
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24],
  Q: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30],
  H: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24],
};

// ISO/IEC 18004 Table 9：纠错块总数（下标 = version）
const NUM_ERROR_CORRECTION_BLOCKS: Record<QrEccLevel, readonly number[]> = {
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10],
  Q: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12],
  H: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18],
};

const ECC_FORMAT_BITS: Record<QrEccLevel, number> = {
  L: 1,
  M: 0,
  Q: 3,
  H: 2,
};

const textEncoder = new TextEncoder();

// GF(2^8) 乘法（不可约多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11D）
function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsComputeRemainder(data: Uint8Array, generator: Uint8Array): Uint8Array {
  const deg = generator.length;
  const rem = new Uint8Array(deg);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[deg - 1] = 0;
    for (let j = 0; j < deg; j++) {
      rem[j] ^= gfMul(generator[j], factor);
    }
  }
  return rem;
}

// 标记保留功能图形位置并绘制非数据/格式位，返回总可用数据模块数
function buildFunctionMask(version: number): {
  size: number;
  isFunction: Uint8Array;
  base: Uint8Array;
} {
  const size = version * 4 + 17;
  const isFunction = new Uint8Array(size * size);
  const base = new Uint8Array(size * size);

  const setFn = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = y * size + x;
    isFunction[idx] = 1;
    base[idx] = dark ? 1 : 0;
  };

  // 三个 7×7 寻像图形 + 1 模块分隔白边
  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // 定时图形（仅绘制寻像图形分隔边之间的区间，不覆盖寻像图形）
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // 对齐图形（跳过与三个寻像图形重叠的位置）
  const align = ALIGNMENT_POSITIONS[version];
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === align.length - 1) ||
        (i === align.length - 1 && j === 0)
      ) {
        continue;
      }
      const cx = align[i];
      const cy = align[j];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  // 预留格式信息区域（15 bit 双份）+ 固定暗模块 (8, 4*version + 9)
  for (let i = 0; i <= 5; i++) setFn(8, i, false);
  setFn(8, 7, false);
  setFn(8, 8, false);
  setFn(7, 8, false);
  for (let i = 9; i < 15; i++) setFn(14 - i, 8, false);
  for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, false);
  for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, false);
  setFn(8, size - 8, true);

  // Version >= 7：写入 18-bit 版本信息（BCH(18, 6)，多项式 0x1F25）
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }

  return { size, isFunction, base };
}

function getNumDataCodewords(version: number, ecc: QrEccLevel, totalRawModules: number): number {
  const totalCodewords = Math.floor(totalRawModules / 8);
  const ecPerBlock = ECC_CODEWORDS_PER_BLOCK[ecc][version];
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[ecc][version];
  return totalCodewords - ecPerBlock * numBlocks;
}

function countRawDataModules(isFunction: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < isFunction.length; i++) {
    if (!isFunction[i]) count++;
  }
  return count;
}

class BitBuffer {
  private bits: number[] = [];

  append(val: number, len: number): void {
    for (let i = len - 1; i >= 0; i--) {
      this.bits.push((val >>> i) & 1);
    }
  }

  get length(): number {
    return this.bits.length;
  }

  toBytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    for (let i = 0; i < this.bits.length; i++) {
      out[i >>> 3] |= this.bits[i] << (7 - (i & 7));
    }
    return out;
  }
}

function addEccAndInterleave(
  data: Uint8Array,
  version: number,
  ecc: QrEccLevel,
  totalCodewords: number,
): Uint8Array {
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[ecc][version];
  const ecLen = ECC_CODEWORDS_PER_BLOCK[ecc][version];
  const numShortBlocks = numBlocks - (totalCodewords % numBlocks);
  const shortBlockTotalLen = Math.floor(totalCodewords / numBlocks);
  const shortDataLen = shortBlockTotalLen - ecLen;

  const rsDiv = rsGeneratorPoly(ecLen);
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < numBlocks; i++) {
    const blockDataLen = shortDataLen + (i < numShortBlocks ? 0 : 1);
    const block = data.slice(offset, offset + blockDataLen);
    offset += blockDataLen;
    dataBlocks.push(block);
    eccBlocks.push(rsComputeRemainder(block, rsDiv));
  }

  const result = new Uint8Array(totalCodewords);
  let pos = 0;
  const maxDataLen = shortDataLen + 1;
  for (let i = 0; i < maxDataLen; i++) {
    for (let j = 0; j < numBlocks; j++) {
      if (i < dataBlocks[j].length) result[pos++] = dataBlocks[j][i];
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (let j = 0; j < numBlocks; j++) {
      result[pos++] = eccBlocks[j][i];
    }
  }
  return result;
}

function drawCodewords(
  modules: Uint8Array,
  isFunction: Uint8Array,
  size: number,
  codewords: Uint8Array,
): void {
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        const idx = y * size + x;
        if (!isFunction[idx] && bitIdx < totalBits) {
          modules[idx] = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
      }
    }
  }
}

function applyMask(modules: Uint8Array, isFunction: Uint8Array, size: number, mask: number): void {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isFunction[idx]) continue;
      let invert = false;
      switch (mask) {
        case 0:
          invert = (x + y) % 2 === 0;
          break;
        case 1:
          invert = y % 2 === 0;
          break;
        case 2:
          invert = x % 3 === 0;
          break;
        case 3:
          invert = (x + y) % 3 === 0;
          break;
        case 4:
          invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
          break;
        case 5:
          invert = ((x * y) % 2) + ((x * y) % 3) === 0;
          break;
        case 6:
          invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
          break;
        case 7:
          invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
          break;
      }
      if (invert) modules[idx] ^= 1;
    }
  }
}

function drawFormatBits(modules: Uint8Array, size: number, ecc: QrEccLevel, mask: number): void {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;

  const set = (x: number, y: number, bitIndex: number) => {
    modules[y * size + x] = (bits >>> bitIndex) & 1;
  };

  for (let i = 0; i <= 5; i++) set(8, i, i);
  set(8, 7, 6);
  set(8, 8, 7);
  set(7, 8, 8);
  for (let i = 9; i < 15; i++) set(14 - i, 8, i);

  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, i);
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, i);
}

// ISO/IEC 18004 掩码评估惩罚分（N1–N4）
function computePenalty(modules: Uint8Array, size: number): number {
  let penalty = 0;

  const countFinderPattern = (history: number[]) => {
    const n = history[1];
    const core =
      n > 0 && history[2] === n && history[3] === n * 3 && history[4] === n && history[5] === n;
    let total = 0;
    if (core && history[0] >= n * 4 && history[6] >= n) total++;
    if (core && history[6] >= n * 4 && history[0] >= n) total++;
    return total;
  };

  const addHistory = (history: number[], val: number) => {
    if (history[0] === 0) val += size;
    history.pop();
    history.unshift(val);
  };

  const scanLine = (isRow: boolean) => {
    for (let i = 0; i < size; i++) {
      let runColor = 0;
      let runX = 0;
      const runHistory = [0, 0, 0, 0, 0, 0, 0];
      for (let j = 0; j < size; j++) {
        const val = isRow ? modules[i * size + j] : modules[j * size + i];
        if (val === runColor) {
          runX++;
          if (runX === 5) penalty += 3;
          else if (runX > 5) penalty++;
        } else {
          addHistory(runHistory, runX);
          if (!runColor) penalty += countFinderPattern(runHistory) * 40;
          runColor = val;
          runX = 1;
        }
      }
      addHistory(runHistory, runX);
      if (runColor) {
        addHistory(runHistory, 0);
      }
      penalty += countFinderPattern(runHistory) * 40;
    }
  };
  scanLine(true);
  scanLine(false);

  // N2：2×2 同色块
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y * size + x];
      if (
        c === modules[y * size + x + 1] &&
        c === modules[(y + 1) * size + x] &&
        c === modules[(y + 1) * size + x + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // N4：暗模块比例偏离 50%
  let darkCount = 0;
  for (let i = 0; i < modules.length; i++) darkCount += modules[i];
  const total = modules.length;
  const k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
  penalty += Math.max(0, k) * 10;

  return penalty;
}

/** 编码文本为 QR 矩阵；内容为空或超过 Version 15 容量时返回 null */
export function encodeQrMatrix(text: string, ecc: QrEccLevel = "M"): QrMatrix | null {
  if (!text) return null;
  const payload = textEncoder.encode(text);

  let chosenVersion = 0;
  let chosenMask = buildFunctionMask(MIN_VERSION);
  let chosenRawModules = countRawDataModules(chosenMask.isFunction);
  let chosenDataCodewords = 0;

  for (let v = MIN_VERSION; v <= MAX_VERSION; v++) {
    const fn = v === MIN_VERSION ? chosenMask : buildFunctionMask(v);
    const rawModules = v === MIN_VERSION ? chosenRawModules : countRawDataModules(fn.isFunction);
    const dataCodewords = getNumDataCodewords(v, ecc, rawModules);
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + payload.length * 8;
    if (neededBits <= dataCodewords * 8) {
      chosenVersion = v;
      chosenMask = fn;
      chosenRawModules = rawModules;
      chosenDataCodewords = dataCodewords;
      break;
    }
  }

  if (!chosenVersion) return null;

  const bb = new BitBuffer();
  bb.append(0b0100, 4); // Byte 模式
  bb.append(payload.length, chosenVersion <= 9 ? 8 : 16);
  for (let i = 0; i < payload.length; i++) bb.append(payload[i], 8);

  const capacityBits = chosenDataCodewords * 8;
  bb.append(0, Math.min(4, capacityBits - bb.length));
  bb.append(0, (8 - (bb.length % 8)) % 8);

  let padToggle = true;
  while (bb.length < capacityBits) {
    bb.append(padToggle ? 0xec : 0x11, 8);
    padToggle = !padToggle;
  }

  const totalCodewords = Math.floor(chosenRawModules / 8);
  const codewords = addEccAndInterleave(bb.toBytes(), chosenVersion, ecc, totalCodewords);

  const { size, isFunction, base } = chosenMask;
  const unmasked = base.slice();
  drawCodewords(unmasked, isFunction, size, codewords);

  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = unmasked;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = unmasked.slice();
    applyMask(candidate, isFunction, size, mask);
    drawFormatBits(candidate, size, ecc, mask);
    const p = computePenalty(candidate, size);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  if (bestMask === -1) return null;
  return { version: chosenVersion, size, modules: bestModules };
}

// ---------- 零依赖 1-bit 调色板 PNG 编码器 ----------

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

function zlibStore(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const out = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let pos = 2;
  let offset = 0;
  for (let i = 0; i < blockCount; i++) {
    const len = Math.min(maxBlock, raw.length - offset);
    const isFinal = i === blockCount - 1 ? 1 : 0;
    out[pos++] = isFinal;
    out[pos++] = len & 0xff;
    out[pos++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(offset, offset + len), pos);
    pos += len;
    offset += len;
  }
  writeU32BE(out, pos, adler32(raw));
  return out;
}

function parseHexRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const trimmed = hex.trim();
  const short = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(trimmed);
  if (short) {
    return [
      parseInt(short[1] + short[1], 16),
      parseInt(short[2] + short[2], 16),
      parseInt(short[3] + short[3], 16),
    ];
  }
  const full = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(trimmed);
  if (full) {
    return [parseInt(full[1], 16), parseInt(full[2], 16), parseInt(full[3], 16)];
  }
  return fallback;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/** 将 QR 矩阵编码为锐利的 1-bit 调色板 PNG 字节流 */
export function qrMatrixToPngBytes(
  matrix: QrMatrix,
  opts: { targetSize?: number; color?: string; bg?: string; margin?: number } = {},
): Uint8Array {
  const margin = Math.max(0, Math.floor(opts.margin ?? 4));
  const totalModules = matrix.size + margin * 2;
  const targetSize = Math.max(48, Math.floor(opts.targetSize ?? 132));
  const scale = Math.max(2, Math.floor((targetSize * 2) / totalModules));
  const widthPx = totalModules * scale;
  const heightPx = widthPx;
  const rowBytes = Math.ceil(widthPx / 8);

  const raw = new Uint8Array((rowBytes + 1) * heightPx);
  for (let my = 0; my < matrix.size; my++) {
    for (let mx = 0; mx < matrix.size; mx++) {
      if (!matrix.modules[my * matrix.size + mx]) continue;
      const pyStart = (my + margin) * scale;
      const pxStart = (mx + margin) * scale;
      for (let sy = 0; sy < scale; sy++) {
        const rowOffset = (pyStart + sy) * (rowBytes + 1) + 1;
        for (let sx = 0; sx < scale; sx++) {
          const px = pxStart + sx;
          raw[rowOffset + (px >>> 3)] |= 1 << (7 - (px & 7));
        }
      }
    }
  }

  const bgRgb = parseHexRgb(opts.bg ?? "#ffffff", [255, 255, 255]);
  const fgRgb = parseHexRgb(opts.color ?? "#111827", [17, 24, 39]);

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, widthPx);
  writeU32BE(ihdr, 4, heightPx);
  ihdr[8] = 1; // bitDepth = 1
  ihdr[9] = 3; // colorType = 3 (indexed palette)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const plte = new Uint8Array([bgRgb[0], bgRgb[1], bgRgb[2], fgRgb[0], fgRgb[1], fgRgb[2]]);
  const idat = zlibStore(raw);
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  return concatBytes([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("PLTE", plte),
    makePngChunk("IDAT", idat),
    makePngChunk("IEND", new Uint8Array(0)),
  ]);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const PNG_CACHE_LIMIT = 64;
const pngCache = new Map<string, Uint8Array>();
const dataUrlCache = new Map<string, string>();

function cacheKey(text: string, opts: QrPngOptions): string {
  return `${opts.ecc ?? "M"}|${opts.size ?? 132}|${opts.margin ?? 4}|${opts.color ?? "#111827"}|${opts.bg ?? "#ffffff"}|${text}`;
}

function setLru<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > PNG_CACHE_LIMIT) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

/** 编码文本为 PNG 字节流；超长或为空时返回 null */
export function encodeQrPng(text: string, opts: QrPngOptions = {}): Uint8Array | null {
  const key = cacheKey(text, opts);
  const cached = pngCache.get(key);
  if (cached) {
    setLru(pngCache, key, cached);
    return cached;
  }
  const matrix = encodeQrMatrix(text, opts.ecc ?? "M");
  if (!matrix) return null;
  const bytes = qrMatrixToPngBytes(matrix, {
    targetSize: opts.size ?? 132,
    color: opts.color,
    bg: opts.bg,
    margin: opts.margin,
  });
  setLru(pngCache, key, bytes);
  return bytes;
}

/** 编码文本为 data:image/png;base64,...；超长或为空时返回 null */
export function encodeQrDataUrl(text: string, opts: QrPngOptions = {}): string | null {
  const key = cacheKey(text, opts);
  const cached = dataUrlCache.get(key);
  if (cached) {
    setLru(dataUrlCache, key, cached);
    return cached;
  }
  const bytes = encodeQrPng(text, opts);
  if (!bytes) return null;
  const url = `data:image/png;base64,${bytesToBase64(bytes)}`;
  setLru(dataUrlCache, key, url);
  return url;
}
