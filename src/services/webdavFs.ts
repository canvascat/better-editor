// WebDAV 云端工作区提供者（RFC 4918，纯 fetch + DOMParser，零第三方依赖）

import { DOC_EXTS } from "../utils/docExt";
import { isPathInside } from "../ui/paths";
import { isLargeDocument, MAX_FILE_BYTES, outputBytes } from "../ui/largeFile";
import * as storage from "./pwaStorage";
import { computeFingerprint, decodeBytes } from "./webFs";
import type {
  ActiveWorkspaceMeta,
  ProviderDirEntryItem,
  ProviderExternalChangeEvent,
  ProviderListDirResp,
  ProviderReadFileResp,
  ProviderSaveMode,
  ProviderSearchHit,
  ProviderWriteFileResp,
  WebDavWorkspaceConfig,
  WorkspaceProvider,
} from "./workspaceProvider";

const IGNORED_DIRS = new Set(["node_modules", "target", "dist", ".git", ".hg", ".svn"]);
const WATCH_THROTTLE_MS = 30_000;
const BASE64_CHUNK = 0x8000;

export interface WebDavEntryMeta {
  name: string;
  rel: string;
  isDir: boolean;
  etag?: string;
  lastModified?: string;
  size?: number;
}

interface ActiveWebDavWorkspace {
  id: string;
  name: string;
  rootPath: string;
  subtitle: string;
  readOnly: boolean;
  config: WebDavWorkspaceConfig;
  baseUrl: string;
  lastCheckAt: number;
}

let activeWs: ActiveWebDavWorkspace | null = null;
let pendingWs: ActiveWebDavWorkspace | null = null;

const knownEntries = new Map<string, WebDavEntryMeta>();
const contentCache = new Map<string, { fingerprint: string; content: string }>();
const etagCache = new Map<string, string>();
const blobUrlCache = new Map<string, string>();
const blobUrlPending = new Map<string, Promise<string>>();
const watchedFiles = new Map<
  string,
  { path: string; rel: string; etag: string; lastModified: string; missing: boolean }
>();
const externalListeners = new Set<(ev: ProviderExternalChangeEvent) => void>();
let checkInFlight = false;

function sanitizeRootName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/]+/g, "_")
    .replace(/\0/g, "");
  return cleaned || "webdav-notes";
}

function makeRootPath(name: string): string {
  return `/${sanitizeRootName(name)}`;
}

function normalizeVirtualPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

function encodeRelPath(rel: string): string {
  return rel
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function hasExt(name: string, exts: readonly string[]): boolean {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return false;
  return exts.includes(name.slice(dot + 1).toLowerCase());
}

function mimeFromName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  switch (ext) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "svg":
      return "image/svg+xml";
    case "bmp":
      return "image/bmp";
    case "ico":
      return "image/x-icon";
    case "avif":
      return "image/avif";
    default:
      return "application/octet-stream";
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + BASE64_CHUNK, bytes.length));
    let chunk = "";
    for (let j = 0; j < slice.length; j += 1) {
      chunk += String.fromCharCode(slice[j]);
    }
    binary += chunk;
  }
  return btoa(binary);
}

function encodeTextBytes(content: string, eol: "LF" | "CRLF"): Uint8Array {
  const normalized = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const text = eol === "CRLF" ? normalized.replace(/\n/g, "\r\n") : normalized;
  return new TextEncoder().encode(text);
}

function validateSharedAssetDirName(raw?: string): string {
  const name = (raw || "assets").trim();
  // oxlint-disable-next-line no-control-regex
  if (!name || /[\\/:<>"|?*\x00-\x1f\x7f-\x9f]|\.\./.test(name) || name.endsWith(".")) {
    return "assets";
  }
  return name;
}

function sanitizeAssetFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-");
  return cleaned || "img.png";
}

function validateEntryName(raw: string): string {
  const name = raw.trim();
  if (!name || name === "." || name === "..") {
    throw new Error("名称不合法");
  }
  // oxlint-disable-next-line no-control-regex
  if (/[/\\:*?"<>|\x00-\x1f]/.test(name)) {
    throw new Error('名称不能包含 / \\ : * ? " < > | 等字符');
  }
  return name;
}

export function normalizeWebDavUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("请输入 WebDAV 服务地址");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("WebDAV 服务地址格式不正确（需以 http:// 或 https:// 开头）");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("WebDAV 服务地址必须以 http:// 或 https:// 开头");
  }
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/+$/, "");
}

function makeWorkspaceId(normalizedUrl: string): string {
  return `webdav:${normalizedUrl.toLowerCase()}`;
}

export function makeWebDavDisplayName(
  config: Pick<WebDavWorkspaceConfig, "url" | "label">,
): string {
  const custom = config.label?.trim();
  if (custom) return custom;
  try {
    const u = new URL(config.url);
    const p = u.pathname.replace(/\/+$/, "");
    return p ? `${u.host}${p}` : u.host;
  } catch {
    return config.url;
  }
}

function makeSubtitle(config: Pick<WebDavWorkspaceConfig, "url" | "username">): string {
  try {
    const u = new URL(config.url);
    return config.username.trim() ? `${config.username.trim()}@${u.host}` : u.host;
  } catch {
    return config.url;
  }
}

function requireWorkspace(): ActiveWebDavWorkspace {
  if (!activeWs) {
    throw new Error("[MISSING] 尚未连接 WebDAV 工作区");
  }
  return activeWs;
}

function requireWritable(ws: ActiveWebDavWorkspace): void {
  if (ws.readOnly) {
    throw new Error("当前 WebDAV 工作区处于只读模式，无法保存修改");
  }
}

function getRelInWorkspace(ws: ActiveWebDavWorkspace, targetPath: string): string {
  const normTarget = normalizeVirtualPath(targetPath);
  const normRoot = normalizeVirtualPath(ws.rootPath);
  if (!normTarget || normTarget.includes("\0") || !isPathInside(normTarget, normRoot)) {
    throw new Error("[MISSING] 路径不在当前 WebDAV 工作区内");
  }
  if (normTarget === normRoot) return "";
  const rel = normTarget.slice(normRoot.length + 1);
  const parts = rel.split("/").filter(Boolean);
  for (const part of parts) {
    if (part === "." || part === "..") {
      throw new Error("[MISSING] 路径不能包含越界目录引用");
    }
  }
  return parts.join("/");
}

function toVirtualPath(ws: ActiveWebDavWorkspace, rel: string): string {
  const root = normalizeVirtualPath(ws.rootPath);
  const cleanRel = rel.replace(/^\/+|\/+$/g, "");
  return cleanRel ? `${root}/${cleanRel}` : root;
}

function toRemoteUrl(ws: ActiveWebDavWorkspace, rel: string, isDir = false): string {
  const encoded = encodeRelPath(rel);
  const full = encoded ? `${ws.baseUrl}/${encoded}` : ws.baseUrl;
  return isDir ? `${full}/` : full;
}

function docHistoryKey(ws: ActiveWebDavWorkspace, path: string): string {
  return `${ws.id}:${getRelInWorkspace(ws, path)}`;
}

function revokeWorkspaceImages(): void {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    for (const url of blobUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
  }
  blobUrlCache.clear();
  blobUrlPending.clear();
}

function emitExternal(ev: ProviderExternalChangeEvent): void {
  for (const cb of externalListeners) {
    try {
      cb(ev);
    } catch {
      // 忽略单个监听异常
    }
  }
}

function formatWebDavError(status: number): string {
  if (status === 401) return "WebDAV 账号或密码错误，请检查后重试";
  if (status === 403) return "没有权限访问该 WebDAV 目录或执行此操作";
  if (status === 404) return "[MISSING] 未找到指定的 WebDAV 文件或目录";
  if (status === 405) return "[CONFLICT] 目标已存在或服务端不支持该操作";
  if (status === 412) return "[CONFLICT] 云端文件已被修改，请先核对后再保存";
  return `WebDAV 请求失败（${status}）`;
}

const KNOWN_NO_CORS_WEBDAV_HOSTS = new Set([
  "dav.jianguoyun.com",
  "app.koofr.net",
  "webdav.yandex.com",
  "webdav.yandex.ru",
  "webdav.pcloud.com",
  "ewebdav.pcloud.com",
]);

const KNOWN_NO_CORS_WEBDAV_SUFFIXES = [".teracloud.jp", ".infini-cloud.net"];

function isKnownNoCorsWebDavHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      KNOWN_NO_CORS_WEBDAV_HOSTS.has(host) ||
      KNOWN_NO_CORS_WEBDAV_SUFFIXES.some((suffix) => host.endsWith(suffix))
    );
  } catch {
    return false;
  }
}

async function davRequest(
  config: Pick<WebDavWorkspaceConfig, "username" | "password">,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const user = config.username || "";
  const pass = config.password || "";
  if (user || pass) {
    const authBytes = new TextEncoder().encode(`${user}:${pass}`);
    headers.set("Authorization", `Basic ${bytesToBase64(authBytes)}`);
  }
  try {
    return await fetch(url, { ...init, headers });
  } catch (err) {
    if (err instanceof TypeError) {
      if (isKnownNoCorsWebDavHost(url)) {
        throw new Error(
          "该公有网盘官方 WebDAV 未开放浏览器跨域（CORS），无法从网页直接连接。请改用自建反代地址（如 Cloudflare Workers / AList / Nginx），或通过桌面客户端同步到本地后「打开本地文件夹」。",
        );
      }
      throw new Error(
        "无法连接该 WebDAV 地址：服务端可能未开启浏览器跨域（CORS），或地址与网络不可达。若连接坚果云等公有网盘，需先配置反向代理转发，或改用 GitHub / Gitee 与本地文件夹。",
      );
    }
    throw err;
  }
}

function getFirstNsText(parent: Element, localName: string): string {
  const el = parent.getElementsByTagNameNS("*", localName)[0];
  return el?.textContent?.trim() || "";
}

function decodePathname(pathname: string): string {
  return pathname
    .split("/")
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .join("/");
}

/** 命名空间无关的 WebDAV PROPFIND XML 解析，兼容 d: / D: / 默认 DAV: */
export function parsePropfindXml(xml: string, requestUrl: string): WebDavEntryMeta[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new Error("WebDAV 目录响应解析失败");
  }

  const reqParsed = new URL(requestUrl);
  const reqPathNorm = decodePathname(reqParsed.pathname).replace(/\/+$/, "");
  const responses = doc.getElementsByTagNameNS("*", "response");
  const out: WebDavEntryMeta[] = [];

  for (let i = 0; i < responses.length; i += 1) {
    const resp = responses[i];
    const hrefRaw = getFirstNsText(resp, "href");
    if (!hrefRaw) continue;

    let hrefPath = "";
    try {
      const resolved = new URL(hrefRaw, reqParsed.origin);
      hrefPath = decodePathname(resolved.pathname).replace(/\/+$/, "");
    } catch {
      continue;
    }

    // 跳过当前目录自身
    if (hrefPath === reqPathNorm) continue;

    const segs = hrefPath.split("/").filter(Boolean);
    const name = segs[segs.length - 1];
    if (!name) continue;

    const isDir = resp.getElementsByTagNameNS("*", "collection").length > 0;
    const etag = getFirstNsText(resp, "getetag") || undefined;
    const lastModified = getFirstNsText(resp, "getlastmodified") || undefined;
    const lenStr = getFirstNsText(resp, "getcontentlength");
    const size = lenStr ? Number(lenStr) : undefined;

    out.push({
      name,
      rel: name,
      isDir,
      etag,
      lastModified,
      size: Number.isFinite(size) ? size : undefined,
    });
  }

  return out;
}

function activateWebDavWorkspace(ws: ActiveWebDavWorkspace): void {
  const changed = !activeWs || activeWs.id !== ws.id || activeWs.rootPath !== ws.rootPath;
  if (changed) {
    revokeWorkspaceImages();
    watchedFiles.clear();
    contentCache.clear();
    etagCache.clear();
    knownEntries.clear();
  }
  activeWs = ws;
  pendingWs = null;
}

export function deactivateWebDavWorkspace(): void {
  revokeWorkspaceImages();
  watchedFiles.clear();
  contentCache.clear();
  etagCache.clear();
  knownEntries.clear();
  activeWs = null;
  pendingWs = null;
}

export function clearPendingWebDavWorkspace(id?: string): void {
  if (!id || pendingWs?.id === id) pendingWs = null;
}

async function propfindDir(
  config: Pick<WebDavWorkspaceConfig, "username" | "password">,
  dirUrl: string,
): Promise<WebDavEntryMeta[]> {
  const target = `${dirUrl.replace(/\/+$/, "")}/`;
  const res = await davRequest(config, target, {
    method: "PROPFIND",
    headers: {
      Depth: "1",
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
  if (!res.ok) {
    throw new Error(formatWebDavError(res.status));
  }
  const xml = await res.text();
  return parsePropfindXml(xml, target);
}

export async function connectWebDavWorkspace(
  input: WebDavWorkspaceConfig,
): Promise<ActiveWorkspaceMeta> {
  const url = normalizeWebDavUrl(input.url);
  const config: WebDavWorkspaceConfig = {
    url,
    username: (input.username || "").trim(),
    password: input.password || "",
    readOnly: Boolean(input.readOnly),
    label: input.label?.trim() || undefined,
  };

  await propfindDir(config, url);

  const id = makeWorkspaceId(url);
  const name = makeWebDavDisplayName(config);
  const rootPath = makeRootPath(sanitizeRootName(name));
  const subtitle = makeSubtitle(config);

  const record: storage.WebDavWorkspaceRecord = {
    id,
    kind: "webdav",
    name,
    rootPath,
    webdav: config,
    updatedAt: Date.now(),
  };
  await storage.saveWorkspaceRecord(record);
  await storage.setLastWorkspaceId(id);

  const ws: ActiveWebDavWorkspace = {
    id,
    name,
    rootPath,
    subtitle,
    readOnly: config.readOnly,
    config,
    baseUrl: url,
    lastCheckAt: Date.now(),
  };
  activateWebDavWorkspace(ws);

  return {
    id,
    kind: "webdav",
    name,
    rootPath,
    readOnly: config.readOnly,
    subtitle,
  };
}

export async function openRecentWebDavWorkspace(id: string): Promise<string> {
  const record = await storage.getWorkspaceRecord(id).catch(() => null);
  if (!record || record.kind !== "webdav") {
    throw new Error("该 WebDAV 工作区记录已失效");
  }
  const meta = await connectWebDavWorkspace(record.webdav);
  return meta.rootPath;
}

export async function checkSavedWebDavWorkspace(
  record: storage.WebDavWorkspaceRecord,
): Promise<
  | { status: "granted"; id: string; name: string; rootPath: string }
  | { status: "prompt"; id: string; name: string; rootPath: string }
  | { status: "none" }
> {
  try {
    const meta = await connectWebDavWorkspace(record.webdav);
    return { status: "granted", id: meta.id, name: meta.name, rootPath: meta.rootPath };
  } catch {
    const displayName = makeWebDavDisplayName(record.webdav);
    pendingWs = {
      id: record.id,
      name: displayName,
      rootPath: record.rootPath,
      subtitle: makeSubtitle(record.webdav),
      readOnly: Boolean(record.webdav.readOnly),
      config: record.webdav,
      baseUrl: normalizeWebDavUrl(record.webdav.url),
      lastCheckAt: 0,
    };
    return { status: "prompt", id: record.id, name: displayName, rootPath: record.rootPath };
  }
}

export async function resumeSavedWebDavWorkspace(): Promise<string | null> {
  if (!pendingWs) return null;
  const meta = await connectWebDavWorkspace(pendingWs.config);
  return meta.rootPath;
}

export function _resetWebDavFsForTests(): void {
  deactivateWebDavWorkspace();
  externalListeners.clear();
  checkInFlight = false;
}

async function listDir(dir: string): Promise<ProviderListDirResp> {
  const ws = requireWorkspace();
  const relDir = getRelInWorkspace(ws, dir);
  const url = toRemoteUrl(ws, relDir, true);
  const entries = await propfindDir(ws.config, url);

  const dirs: ProviderDirEntryItem[] = [];
  const files: ProviderDirEntryItem[] = [];
  for (const item of entries) {
    if (!item.name || item.name.startsWith(".")) continue;
    const rel = relDir ? `${relDir}/${item.name}` : item.name;
    knownEntries.set(rel, { ...item, rel });
    if (item.etag) etagCache.set(rel, item.etag);

    if (item.isDir) {
      if (IGNORED_DIRS.has(item.name)) continue;
      dirs.push({ name: item.name, path: toVirtualPath(ws, rel) });
    } else if (hasExt(item.name, DOC_EXTS)) {
      files.push({ name: item.name, path: toVirtualPath(ws, rel) });
    }
  }

  const byName = (a: ProviderDirEntryItem, b: ProviderDirEntryItem) =>
    a.name.localeCompare(b.name, "zh-CN", { numeric: true });
  dirs.sort(byName);
  files.sort(byName);

  return {
    path: toVirtualPath(ws, relDir),
    dirs,
    files,
  };
}

async function readFileBytes(
  ws: ActiveWebDavWorkspace,
  rel: string,
): Promise<{ bytes: Uint8Array; etag: string | null; lastModified: string | null; name: string }> {
  const res = await davRequest(ws.config, toRemoteUrl(ws, rel, false), { method: "GET" });
  if (!res.ok) {
    throw new Error(formatWebDavError(res.status));
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const etag = res.headers.get("etag");
  const lastModified = res.headers.get("last-modified");
  const name = rel.split("/").pop() || rel;
  return { bytes, etag, lastModified, name };
}

async function readTextFile(
  path: string,
  opts: { smallOnly?: boolean } = {},
): Promise<ProviderReadFileResp> {
  const ws = requireWorkspace();
  const rel = getRelInWorkspace(ws, path);
  if (!rel) throw new Error("[MISSING] 文件路径无效");

  const meta = knownEntries.get(rel);
  if (opts.smallOnly && meta?.size !== undefined && meta.size > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过大小限制");
  }

  const { bytes, etag, lastModified, name } = await readFileBytes(ws, rel);
  if (opts.smallOnly && bytes.length > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过大小限制");
  }

  const { text, encoding, hadErrors } = decodeBytes(bytes);
  const eol: "LF" | "CRLF" = text.includes("\r\n") ? "CRLF" : "LF";
  const content = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const fingerprint = await computeFingerprint(bytes);

  if (etag) etagCache.set(rel, etag);
  knownEntries.set(rel, {
    name,
    rel,
    isDir: false,
    etag: etag ?? meta?.etag,
    lastModified: lastModified ?? meta?.lastModified,
    size: bytes.length,
  });
  contentCache.set(rel, { fingerprint, content });

  return {
    diskBytes: bytes.length,
    path: toVirtualPath(ws, rel),
    name,
    content,
    encoding,
    hadErrors,
    eol,
    fingerprint,
  };
}

async function headExists(ws: ActiveWebDavWorkspace, rel: string): Promise<boolean> {
  const res = await davRequest(ws.config, toRemoteUrl(ws, rel, false), { method: "HEAD" });
  if (res.status === 404) return false;
  return res.ok;
}

async function writeTextFile(
  path: string,
  content: string,
  eol: "LF" | "CRLF" = "LF",
  opts: {
    saveMode?: ProviderSaveMode;
    expectedFingerprint?: string | null;
    allowCreate?: boolean;
    createOnly?: boolean;
  } = {},
): Promise<ProviderWriteFileResp> {
  const ws = requireWorkspace();
  requireWritable(ws);

  const rel = getRelInWorkspace(ws, path);
  if (!rel) throw new Error("[MISSING] 文件路径无效");

  if (opts.createOnly && (await headExists(ws, rel))) {
    throw new Error("[CONFLICT] 同名文件已存在，请换个文件名");
  }

  const headers: Record<string, string> = {
    "Content-Type": "text/markdown; charset=utf-8",
  };
  const cachedEtag = etagCache.get(rel);
  if (!opts.createOnly && !opts.allowCreate && opts.expectedFingerprint) {
    if (cachedEtag) {
      headers["If-Match"] = cachedEtag;
    } else {
      try {
        const remote = await readFileBytes(ws, rel);
        const remoteFp = await computeFingerprint(remote.bytes);
        if (remoteFp !== opts.expectedFingerprint) {
          throw new Error("[CONFLICT] 云端文件已被修改，请先核对后再保存");
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("[CONFLICT]")) throw err;
        if (err instanceof Error && err.message.startsWith("[MISSING]")) throw err;
      }
    }
  }

  const bytes = encodeTextBytes(content, eol);
  const diskBytes = outputBytes(content, eol);
  const res = await davRequest(ws.config, toRemoteUrl(ws, rel, false), {
    method: "PUT",
    headers,
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) {
    if (res.status === 412) {
      throw new Error("[CONFLICT] 云端文件已被修改，请先核对后再保存");
    }
    throw new Error(formatWebDavError(res.status));
  }

  const fingerprint = await computeFingerprint(bytes);
  const nextEtag = res.headers.get("etag") || undefined;
  const lastModified = res.headers.get("last-modified") || undefined;
  if (nextEtag) etagCache.set(rel, nextEtag);
  else etagCache.delete(rel);

  const name = rel.split("/").pop() || rel;
  knownEntries.set(rel, {
    name,
    rel,
    isDir: false,
    etag: nextEtag,
    lastModified,
    size: bytes.length,
  });
  contentCache.set(rel, {
    fingerprint,
    content: content.replace(/\r\n/g, "\n").replace(/\r/g, "\n"),
  });

  const watched = watchedFiles.get(normalizeVirtualPath(path));
  if (watched) {
    watched.etag = nextEtag || "";
    watched.lastModified = lastModified || "";
    watched.missing = false;
  }

  let snapshotStatus: ProviderWriteFileResp["snapshotStatus"] = "skipped";
  let snapshotError: string | null = null;
  if (!isLargeDocument(content, diskBytes)) {
    try {
      snapshotStatus = await storage.historySnap(docHistoryKey(ws, path), content, {
        kind: "doc",
        throttle: opts.saveMode === "auto",
      });
    } catch (err) {
      snapshotStatus = "failed";
      snapshotError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    fingerprint,
    diskBytes,
    snapshotStatus,
    snapshotError,
  };
}

async function createFile(dir: string, name: string): Promise<string> {
  const ws = requireWorkspace();
  requireWritable(ws);
  const relDir = getRelInWorkspace(ws, dir);
  const cleanName = validateEntryName(name);
  const finalName = cleanName.includes(".") ? cleanName : `${cleanName}.md`;
  const rel = relDir ? `${relDir}/${finalName}` : finalName;
  const vPath = toVirtualPath(ws, rel);
  await writeTextFile(vPath, "", "LF", { saveMode: "manual", allowCreate: true, createOnly: true });
  return vPath;
}

async function createDir(dir: string, name: string): Promise<string> {
  const ws = requireWorkspace();
  requireWritable(ws);
  const relDir = getRelInWorkspace(ws, dir);
  const cleanName = validateEntryName(name);
  const targetRelDir = relDir ? `${relDir}/${cleanName}` : cleanName;
  const res = await davRequest(ws.config, toRemoteUrl(ws, targetRelDir, true), {
    method: "MKCOL",
  });
  if (!res.ok) {
    throw new Error(formatWebDavError(res.status));
  }
  knownEntries.set(targetRelDir, { name: cleanName, rel: targetRelDir, isDir: true });
  return toVirtualPath(ws, targetRelDir);
}

async function renameItem(from: string, newName: string): Promise<string> {
  const ws = requireWorkspace();
  requireWritable(ws);
  const fromRel = getRelInWorkspace(ws, from);
  if (!fromRel) throw new Error("[MISSING] 不能重命名工作区根目录");
  const cleanName = validateEntryName(newName);
  const parts = fromRel.split("/");
  parts[parts.length - 1] = cleanName;
  const toRel = parts.join("/");
  if (toRel === fromRel) return toVirtualPath(ws, fromRel);

  const isDir = Boolean(knownEntries.get(fromRel)?.isDir);
  const res = await davRequest(ws.config, toRemoteUrl(ws, fromRel, isDir), {
    method: "MOVE",
    headers: {
      Destination: toRemoteUrl(ws, toRel, isDir),
      Overwrite: "F",
    },
  });
  if (!res.ok) {
    if (res.status === 412) {
      throw new Error("[CONFLICT] 目标名称已存在");
    }
    throw new Error(formatWebDavError(res.status));
  }

  const prefix = `${fromRel}/`;
  const remapEntry = (k: string): string | null => {
    if (k === fromRel) return toRel;
    if (isDir && k.startsWith(prefix)) return `${toRel}/${k.slice(prefix.length)}`;
    return null;
  };

  const entryUpdates: Array<{ oldKey: string; newKey: string; meta: WebDavEntryMeta }> = [];
  for (const [k, meta] of knownEntries) {
    const nextRel = remapEntry(k);
    if (nextRel) {
      entryUpdates.push({
        oldKey: k,
        newKey: nextRel,
        meta:
          k === fromRel ? { ...meta, name: cleanName, rel: nextRel } : { ...meta, rel: nextRel },
      });
    }
  }
  for (const u of entryUpdates) {
    knownEntries.delete(u.oldKey);
    knownEntries.set(u.newKey, u.meta);
  }

  const contentUpdates: Array<{
    oldKey: string;
    newKey: string;
    cached: { fingerprint: string; content: string };
  }> = [];
  for (const [k, cached] of contentCache) {
    const nextRel = remapEntry(k);
    if (nextRel) contentUpdates.push({ oldKey: k, newKey: nextRel, cached });
  }
  for (const u of contentUpdates) {
    contentCache.delete(u.oldKey);
    contentCache.set(u.newKey, u.cached);
  }

  const etagUpdates: Array<{ oldKey: string; newKey: string; etag: string }> = [];
  for (const [k, etag] of etagCache) {
    const nextRel = remapEntry(k);
    if (nextRel) etagUpdates.push({ oldKey: k, newKey: nextRel, etag });
  }
  for (const u of etagUpdates) {
    etagCache.delete(u.oldKey);
    etagCache.set(u.newKey, u.etag);
  }

  await storage.migrateHistory(ws.id, fromRel, toRel, isDir).catch(() => {});
  return toVirtualPath(ws, toRel);
}

async function deleteItem(path: string): Promise<void> {
  const ws = requireWorkspace();
  requireWritable(ws);
  const rel = getRelInWorkspace(ws, path);
  if (!rel) throw new Error("[MISSING] 不能删除工作区根目录");
  const isDir = Boolean(knownEntries.get(rel)?.isDir);
  const res = await davRequest(ws.config, toRemoteUrl(ws, rel, isDir), {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new Error(formatWebDavError(res.status));
  }
  const prefix = `${rel}/`;
  for (const k of knownEntries.keys()) {
    if (k === rel || (isDir && k.startsWith(prefix))) knownEntries.delete(k);
  }
  for (const k of contentCache.keys()) {
    if (k === rel || (isDir && k.startsWith(prefix))) contentCache.delete(k);
  }
  for (const k of etagCache.keys()) {
    if (k === rel || (isDir && k.startsWith(prefix))) etagCache.delete(k);
  }
}

function searchWorkspace(_root: string, query: string, limit = 150): Promise<ProviderSearchHit[]> {
  const ws = requireWorkspace();
  const q = query.trim().toLowerCase();
  if (!q) return Promise.resolve([]);

  const hits: ProviderSearchHit[] = [];
  const seen = new Set<string>();

  for (const entry of knownEntries.values()) {
    if (hits.length >= limit) break;
    if (entry.isDir || !hasExt(entry.name, DOC_EXTS)) continue;
    const cached = contentCache.get(entry.rel);
    if (cached) {
      const lines = cached.content.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(q)) {
          hits.push({
            path: toVirtualPath(ws, entry.rel),
            name: entry.name,
            relPath: entry.rel,
            line: i + 1,
            snippet: lines[i].trim().slice(0, 120),
          });
          seen.add(entry.rel);
          if (hits.length >= limit) break;
        }
      }
    }
    if (!seen.has(entry.rel) && entry.rel.toLowerCase().includes(q)) {
      hits.push({
        path: toVirtualPath(ws, entry.rel),
        name: entry.name,
        relPath: entry.rel,
        line: 1,
        snippet: `文件名匹配：${entry.rel}`,
      });
    }
  }

  return Promise.resolve(hits);
}

async function ensureDir(ws: ActiveWebDavWorkspace, relDir: string): Promise<void> {
  const res = await davRequest(ws.config, toRemoteUrl(ws, relDir, true), { method: "MKCOL" });
  // 405 Method Not Allowed 在 WebDAV 中通常表示目录已存在
  if (!res.ok && res.status !== 405 && res.status !== 409) {
    throw new Error(formatWebDavError(res.status));
  }
}

async function saveAsset(
  docPath: string,
  fileName: string,
  bytes: Uint8Array,
  opts: { assetDirMode?: "per-doc" | "shared"; assetDirName?: string } = {},
): Promise<string> {
  const ws = requireWorkspace();
  requireWritable(ws);

  const docRel = getRelInWorkspace(ws, docPath);
  if (!docRel) throw new Error("文档路径无效");
  const segs = docRel.split("/").filter(Boolean);
  const parentSegs = segs.slice(0, -1);
  const docName = segs[segs.length - 1];
  const dot = docName.lastIndexOf(".");
  const docStem = dot > 0 ? docName.slice(0, dot) : docName;

  const dirName =
    opts.assetDirMode === "shared"
      ? validateSharedAssetDirName(opts.assetDirName)
      : `${docStem}.assets`;

  const assetRelDir = [...parentSegs, dirName].join("/");
  await ensureDir(ws, assetRelDir);

  const safeName = sanitizeAssetFileName(fileName);
  const finalName = `${Date.now()}-${safeName}`;
  const assetRel = `${assetRelDir}/${finalName}`;
  const res = await davRequest(ws.config, toRemoteUrl(ws, assetRel, false), {
    method: "PUT",
    headers: { "Content-Type": mimeFromName(finalName) },
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) {
    throw new Error(formatWebDavError(res.status));
  }

  const savedVirtualPath = toVirtualPath(ws, assetRel);
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const ab = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const url = URL.createObjectURL(new Blob([ab], { type: mimeFromName(finalName) }));
    const old = blobUrlCache.get(savedVirtualPath);
    if (old && old !== url) URL.revokeObjectURL(old);
    blobUrlCache.set(savedVirtualPath, url);
  }

  return `${dirName}/${finalName}`;
}

function getCachedImageBlobUrl(path: string): string {
  return blobUrlCache.get(normalizeVirtualPath(path)) || "";
}

async function getImageBlobUrl(path: string): Promise<string> {
  if (!activeWs) return "";
  const norm = normalizeVirtualPath(path);
  const cached = blobUrlCache.get(norm);
  if (cached) return cached;
  const inflight = blobUrlPending.get(norm);
  if (inflight) return inflight;

  const wsSnapshot = activeWs;
  const task = (async () => {
    try {
      const rel = getRelInWorkspace(wsSnapshot, norm);
      const { bytes, name } = await readFileBytes(wsSnapshot, rel);
      if (activeWs !== wsSnapshot) return "";
      if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return "";
      const ab = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const url = URL.createObjectURL(new Blob([ab], { type: mimeFromName(name) }));
      blobUrlCache.set(norm, url);
      return url;
    } catch {
      return "";
    } finally {
      blobUrlPending.delete(norm);
    }
  })();

  blobUrlPending.set(norm, task);
  return task;
}

async function readImageBase64(path: string): Promise<{ mime: string; base64: string }> {
  const ws = requireWorkspace();
  const rel = getRelInWorkspace(ws, path);
  const { bytes, name } = await readFileBytes(ws, rel);
  return { mime: mimeFromName(name), base64: bytesToBase64(bytes) };
}

async function importFilesToWorkspace(files: File[], targetDir?: string): Promise<string[]> {
  const ws = requireWorkspace();
  requireWritable(ws);
  const relDir = targetDir ? getRelInWorkspace(ws, targetDir) : "";
  const created: string[] = [];
  for (const file of files) {
    const safeName = validateEntryName(file.name);
    const rel = relDir ? `${relDir}/${safeName}` : safeName;
    const content = await file.text();
    const vPath = toVirtualPath(ws, rel);
    await writeTextFile(vPath, content, "LF", { saveMode: "manual", allowCreate: true });
    created.push(vPath);
  }
  return created;
}

function watchFile(path: string): void {
  if (!activeWs) return;
  try {
    const norm = normalizeVirtualPath(path);
    const rel = getRelInWorkspace(activeWs, norm);
    const meta = knownEntries.get(rel);
    watchedFiles.set(norm, {
      path,
      rel,
      etag: etagCache.get(rel) || meta?.etag || "",
      lastModified: meta?.lastModified || "",
      missing: false,
    });
  } catch {
    // 忽略非工作区路径
  }
}

function unwatchFile(path: string): void {
  watchedFiles.delete(normalizeVirtualPath(path));
}

function onExternalFileChanged(cb: (ev: ProviderExternalChangeEvent) => void): () => void {
  externalListeners.add(cb);
  return () => externalListeners.delete(cb);
}

async function checkWatchedFiles(): Promise<void> {
  if (!activeWs || checkInFlight || !watchedFiles.size) return;
  const now = Date.now();
  if (now - activeWs.lastCheckAt < WATCH_THROTTLE_MS) return;

  const wsSnapshot = activeWs;
  checkInFlight = true;
  wsSnapshot.lastCheckAt = now;
  try {
    for (const entry of watchedFiles.values()) {
      const res = await davRequest(wsSnapshot.config, toRemoteUrl(wsSnapshot, entry.rel, false), {
        method: "HEAD",
      });
      if (activeWs !== wsSnapshot) return;
      if (res.status === 404) {
        if (!entry.missing) {
          entry.missing = true;
          emitExternal({ path: entry.path, kind: "removed", timestamp: Date.now() });
        }
        continue;
      }
      if (!res.ok) continue;
      entry.missing = false;
      const nextEtag = res.headers.get("etag") || "";
      const nextLm = res.headers.get("last-modified") || "";
      const changed =
        (entry.etag && nextEtag && nextEtag !== entry.etag) ||
        (!entry.etag && entry.lastModified && nextLm && nextLm !== entry.lastModified);
      if (changed) {
        entry.etag = nextEtag;
        entry.lastModified = nextLm;
        emitExternal({ path: entry.path, kind: "modified", timestamp: Date.now() });
      } else {
        if (!entry.etag && nextEtag) entry.etag = nextEtag;
        if (!entry.lastModified && nextLm) entry.lastModified = nextLm;
      }
    }
  } catch {
    // 离线或网络波动时静默跳过
  } finally {
    checkInFlight = false;
  }
}

async function historyList(docPath: string): Promise<storage.HistorySnapMeta[]> {
  if (!activeWs) return [];
  try {
    return await storage.historyList(docHistoryKey(activeWs, docPath));
  } catch {
    return [];
  }
}

async function historyRead(docPath: string, ts: number): Promise<string> {
  const ws = requireWorkspace();
  return storage.historyRead(docHistoryKey(ws, docPath), ts);
}

async function historySnap(
  docPath: string,
  content: string,
  kind?: "doc" | "backup",
): Promise<"saved" | "unchanged"> {
  if (!activeWs) return "unchanged";
  const status = await storage.historySnap(docHistoryKey(activeWs, docPath), content, { kind });
  return status === "saved" ? "saved" : "unchanged";
}

async function historyClear(docPath: string): Promise<void> {
  if (!activeWs) return;
  await storage.historyClear(docHistoryKey(activeWs, docPath));
}

export const webdavWorkspaceProvider: WorkspaceProvider = {
  kind: "webdav",
  getActiveWorkspace(): ActiveWorkspaceMeta | null {
    if (!activeWs) return null;
    return {
      id: activeWs.id,
      kind: "webdav",
      name: activeWs.name,
      rootPath: activeWs.rootPath,
      readOnly: activeWs.readOnly,
      subtitle: activeWs.subtitle,
    };
  },
  isReadOnly: () => Boolean(activeWs?.readOnly),
  deactivate: deactivateWebDavWorkspace,
  listDir,
  readTextFile,
  writeTextFile,
  createFile,
  createDir,
  renameItem,
  deleteItem,
  searchWorkspace,
  saveAsset,
  getCachedImageBlobUrl,
  getImageBlobUrl,
  readImageBase64,
  importFilesToWorkspace,
  watchFile,
  unwatchFile,
  onExternalFileChanged,
  checkWatchedFiles,
  historyList,
  historyRead,
  historySnap,
  historyClear,
};
