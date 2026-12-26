// 图床通用工具：RFC3986 编码、Web Crypto 哈希/HMAC、对象路径生成与连通性探测图

const BASE64_CHUNK = 0x8000;
const encoder = new TextEncoder();

// 1×1 透明 PNG（67 字节），用于「测试上传」验证真实写权限与 CORS
export const TEST_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

export function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function encodePathSegments(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeRfc3986(seg))
    .join("/");
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  }
  return btoa(binary);
}

export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function toArrayBuffer(data: Uint8Array | string): ArrayBuffer {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle?.digest) {
    throw new Error("当前浏览器环境不支持 Web Crypto（需 HTTPS 或 localhost）");
  }
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(data));
  return toHex(new Uint8Array(digest));
}

export async function hmacSha256(
  key: Uint8Array | string,
  data: Uint8Array | string,
): Promise<Uint8Array> {
  if (typeof crypto === "undefined" || !crypto.subtle?.importKey) {
    throw new Error("当前浏览器环境不支持 Web Crypto（需 HTTPS 或 localhost）");
  }
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, toArrayBuffer(data));
  return new Uint8Array(sig);
}

export function normalizePrefix(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned) return "";
  const parts = cleaned.split("/");
  for (const seg of parts) {
    // oxlint-disable-next-line no-control-regex
    if (!seg || seg === "." || seg === ".." || /[\x00-\x1f\x7f]/.test(seg)) {
      throw new Error("路径前缀不能包含 ..、空段或控制字符");
    }
  }
  return parts.join("/");
}

function extFromFileOrMime(fileName: string, mime: string): string {
  const base = fileName.trim();
  const dot = base.lastIndexOf(".");
  if (dot >= 0 && dot < base.length - 1) {
    const ext = base
      .slice(dot + 1)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if (ext) return ext;
  }
  switch (mime.toLowerCase()) {
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/svg+xml":
      return "svg";
    case "image/avif":
      return "avif";
    case "image/bmp":
      return "bmp";
    default:
      return "png";
  }
}

export async function buildObjectKey(
  pathPrefix: string,
  fileName: string,
  mime: string,
  bytes: Uint8Array,
  now: Date = new Date(),
): Promise<string> {
  const cleanPrefix = normalizePrefix(pathPrefix);
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const hash8 = (await sha256Hex(bytes)).slice(0, 8);
  const ext = extFromFileOrMime(fileName, mime);
  const name = `${now.getTime()}-${hash8}.${ext}`;
  return [cleanPrefix, year, month, name].filter(Boolean).join("/");
}

export function validatePublicImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error("生成的图片外链必须以 http:// 或 https:// 开头");
  }
  return trimmed;
}
