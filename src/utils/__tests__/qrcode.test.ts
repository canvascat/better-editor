import { describe, expect, it } from "vite-plus/test";
import {
  adler32,
  crc32,
  encodeQrDataUrl,
  encodeQrMatrix,
  encodeQrPng,
  qrMatrixToPngBytes,
  type QrEccLevel,
} from "../qrcode";

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function getModule(modules: Uint8Array, size: number, x: number, y: number): number {
  return modules[y * size + x];
}

function verifyFinderPattern(modules: Uint8Array, size: number, startX: number, startY: number) {
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      const border = x === 0 || x === 6 || y === 0 || y === 6;
      const center = x >= 2 && x <= 4 && y >= 2 && y <= 4;
      const expected = border || center ? 1 : 0;
      expect(
        getModule(modules, size, startX + x, startY + y),
        `(${startX + x},${startY + y})`,
      ).toBe(expected);
    }
  }
}

describe("零依赖 QR Code 编码器与 1-bit PNG 生成器", () => {
  it("符合 ISO/IEC 18004 寻像图形、定时图形与固定暗模块不变量", () => {
    for (const [text, ecc] of [
      ["https://github.com/canvascat/better-editor", "M"],
      ["A".repeat(12), "L"],
      ["你好，世界！微信公众号二维码测试", "Q"],
      ["https://example.com/" + "path/".repeat(28), "H"],
    ] as Array<[string, QrEccLevel]>) {
      const matrix = encodeQrMatrix(text, ecc);
      expect(matrix).not.toBeNull();
      const { version, size, modules } = matrix!;
      expect(size).toBe(version * 4 + 17);
      expect(modules.length).toBe(size * size);

      // 三角 7×7 寻像图形
      verifyFinderPattern(modules, size, 0, 0);
      verifyFinderPattern(modules, size, size - 7, 0);
      verifyFinderPattern(modules, size, 0, size - 7);

      // 定时图形
      for (let i = 8; i < size - 8; i++) {
        const expected = i % 2 === 0 ? 1 : 0;
        expect(getModule(modules, size, i, 6)).toBe(expected);
        expect(getModule(modules, size, 6, i)).toBe(expected);
      }

      // 固定暗模块 (8, 4v + 9)
      expect(getModule(modules, size, 8, version * 4 + 9)).toBe(1);
    }
  });

  it("Version >= 7 正确写入 ISO 标准 18-bit 版本信息（Version 7 = 0x07C94）", () => {
    // 100 字节在 H 纠错级别下正好需要 Version 7（v6-H 容量 58B，v7-H 容量 64B? 用 120B 测 v>=7）
    const matrix = encodeQrMatrix("x".repeat(120), "M");
    expect(matrix).not.toBeNull();
    expect(matrix!.version).toBeGreaterThanOrEqual(7);

    // 针对正好触发 Version 7 的输入校验 0x07C94
    const v7 = encodeQrMatrix("x".repeat(112), "M");
    expect(v7?.version).toBe(7);
    if (v7) {
      let decoded = 0;
      for (let i = 0; i < 18; i++) {
        const x = v7.size - 11 + (i % 3);
        const y = Math.floor(i / 3);
        decoded |= getModule(v7.modules, v7.size, x, y) << i;
      }
      expect(decoded).toBe(0x07c94);
    }
  });

  it("支持多字节 UTF-8 中文并按容量升级至 Version 15，超长或空内容返回 null", () => {
    expect(encodeQrMatrix("")).toBeNull();
    const shortZh = encodeQrMatrix("微信");
    expect(shortZh).not.toBeNull();
    expect(shortZh!.version).toBe(1);

    const longUrl = "https://example.com/?q=" + "a".repeat(380);
    const vLong = encodeQrMatrix(longUrl, "M");
    expect(vLong).not.toBeNull();
    expect(vLong!.version).toBeGreaterThanOrEqual(12);
    expect(vLong!.version).toBeLessThanOrEqual(15);

    expect(encodeQrMatrix("a".repeat(600), "M")).toBeNull();
  });

  it("生成合法的 1-bit 调色板 PNG（含签名、IHDR、PLTE、CRC-32 与 Adler-32 校验）", () => {
    const matrix = encodeQrMatrix("https://github.com/canvascat/better-editor", "M")!;
    const png = qrMatrixToPngBytes(matrix, { targetSize: 132, color: "#111827", bg: "#ffffff" });

    // PNG 签名
    expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    // 逐 chunk 校验长度与 IEEE CRC-32
    let offset = 8;
    const seen: string[] = [];
    let ihdrData: Uint8Array | null = null;
    let idatData: Uint8Array | null = null;

    while (offset < png.length) {
      const len = readU32BE(png, offset);
      const type = String.fromCharCode(...png.slice(offset + 4, offset + 8));
      const data = png.slice(offset + 8, offset + 8 + len);
      const storedCrc = readU32BE(png, offset + 8 + len);
      const computedCrc = crc32(png.slice(offset + 4, offset + 8 + len));
      expect(storedCrc, `chunk ${type} crc`).toBe(computedCrc);
      seen.push(type);
      if (type === "IHDR") ihdrData = data;
      if (type === "IDAT") idatData = data;
      offset += 12 + len;
    }

    expect(offset).toBe(png.length);
    expect(seen).toEqual(["IHDR", "PLTE", "IDAT", "IEND"]);
    expect(ihdrData![8]).toBe(1); // bitDepth = 1
    expect(ihdrData![9]).toBe(3); // colorType = 3 (palette)
    expect(readU32BE(ihdrData!, 0)).toBe(readU32BE(ihdrData!, 4));

    // 校验 zlib stored block 头与 Adler-32
    expect(idatData![0]).toBe(0x78);
    expect(idatData![1]).toBe(0x01);
    const widthPx = readU32BE(ihdrData!, 0);
    const rowBytes = Math.ceil(widthPx / 8);
    const expectedRawLen = (rowBytes + 1) * widthPx;
    const raw = new Uint8Array(expectedRawLen);
    let pos = 2;
    let rawPos = 0;
    while (pos < idatData!.length - 4) {
      const isFinal = idatData![pos++];
      const blockLen = idatData![pos] | (idatData![pos + 1] << 8);
      pos += 4;
      raw.set(idatData!.subarray(pos, pos + blockLen), rawPos);
      pos += blockLen;
      rawPos += blockLen;
      if (isFinal) break;
    }
    expect(rawPos).toBe(expectedRawLen);
    expect(readU32BE(idatData!, idatData!.length - 4)).toBe(adler32(raw));

    // data URL 与缓存一致性
    const dataUrl = encodeQrDataUrl("https://github.com/canvascat/better-editor", { size: 132 });
    expect(dataUrl?.startsWith("data:image/png;base64,")).toBe(true);
    expect(encodeQrPng("https://github.com/canvascat/better-editor", { size: 132 })).toEqual(png);
    expect(encodeQrDataUrl("a".repeat(600))).toBeNull();
  });
});
