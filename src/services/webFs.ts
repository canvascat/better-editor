// Chromium File System Access API 工作区文件系统适配层（纯工作区模式，无绝对路径暴露）

import { APP_ID } from "../appInfo";
import { DOC_EXTS } from "../utils/docExt";
import { isPathInside, isSamePath } from "../ui/paths";
import { isLargeDocument, MAX_FILE_BYTES, outputBytes } from "../ui/largeFile";
import * as storage from "./pwaStorage";
import type {
  FileFingerprintResp,
  RecentWorkspaceItem,
  WorkspaceProvider,
} from "./workspaceProvider";

export type { RecentWorkspaceItem };

export interface ActiveWorkspace {
  id: string;
  kind: "local";
  name: string;
  rootPath: string;
  readOnly: false;
  handle: FileSystemDirectoryHandle;
}

export interface PendingWorkspaceInfo {
  id: string;
  name: string;
  rootPath: string;
}

export type SavedWorkspaceCheck =
  | { status: "granted"; id: string; name: string; rootPath: string }
  | { status: "prompt"; id: string; name: string; rootPath: string }
  | { status: "none" };

export interface WebReadFileResp {
  diskBytes?: number;
  path: string;
  name: string;
  content: string;
  encoding: string;
  hadErrors?: boolean;
  eol: "LF" | "CRLF";
  fingerprint: string;
}

export type WebSaveMode = "manual" | "auto" | "auto-close";

export interface WebWriteFileResp {
  fingerprint: string;
  diskBytes?: number;
  snapshotStatus: "skipped" | "saved" | "unchanged" | "throttled" | "failed";
  snapshotError?: string | null;
}

export interface WebExternalChangeEvent {
  path: string;
  kind: "modified" | "removed";
  timestamp: number;
}

export interface WebDirEntryItem {
  name: string;
  path: string;
}

export interface WebListDirResp {
  path: string;
  dirs: WebDirEntryItem[];
  files: WebDirEntryItem[];
}

export interface WebSearchHit {
  path: string;
  name: string;
  relPath: string;
  line: number;
  snippet: string;
}

const IGNORED_DIRS = new Set(["node_modules", "target", "dist", ".git", ".hg", ".svn"]);
const MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024;

let activeWorkspace: ActiveWorkspace | null = null;
let pendingWorkspace: ActiveWorkspace | null = null;

// 图片 blob URL 缓存（按规范化虚拟路径），切工作区时统一释放
const blobUrlCache = new Map<string, string>();
const blobUrlPending = new Map<string, Promise<string>>();

// 外部变更检测
interface WatchedEntry {
  path: string;
  lastModified: number;
  fingerprint: string;
  missing: boolean;
}
const watchedFiles = new Map<string, WatchedEntry>();
const externalListeners = new Set<(ev: WebExternalChangeEvent) => void>();
const externalDirListeners = new Set<(dirs: string[]) => void>();
const IGNORED_WATCH_DIRS = new Set([".git", "node_modules", "target", "dist", ".assets"]);
let fsObserver: FileSystemObserver | null = null;
let observerTimer: number | undefined;
let pendingObserverDirs = new Set<string>();
let checkInFlight = false;

// 写后防误报记录（路径 → 最近一次内部写入指纹与修改时间）
const internalWriteState = new Map<string, { fingerprint: string; lastModified: number }>();

const hasExt = (name: string, exts: readonly string[]): boolean => {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return false;
  return exts.includes(name.slice(dot + 1).toLowerCase());
};

const mimeFromName = (name: string): string => {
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
};

function sanitizeRootName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/]+/g, "_")
    .replace(/\0/g, "");
  return cleaned || "workspace";
}

function makeRootPath(name: string): string {
  return `/${sanitizeRootName(name)}`;
}

function genId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isAbortError(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && (err as { name?: string }).name === "AbortError",
  );
}

function isNotFoundError(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && (err as { name?: string }).name === "NotFoundError",
  );
}

function isTypeMismatchError(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && (err as { name?: string }).name === "TypeMismatchError",
  );
}

function isSecurityError(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && (err as { name?: string }).name === "SecurityError",
  );
}

function normalizeVirtualPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

function getSegmentsInWorkspace(ws: ActiveWorkspace, targetPath: string): string[] {
  const normTarget = normalizeVirtualPath(targetPath);
  const normRoot = normalizeVirtualPath(ws.rootPath);
  if (!normTarget || normTarget.includes("\0") || !isPathInside(normTarget, normRoot)) {
    throw new Error("[MISSING] 路径不在当前工作区文件夹内");
  }
  if (normTarget === normRoot) return [];
  const rel = normTarget.slice(normRoot.length + 1);
  if (!rel) return [];
  const parts = rel.split("/").filter(Boolean);
  for (const part of parts) {
    if (part === "." || part === "..") {
      throw new Error("[MISSING] 路径不能包含越界目录引用");
    }
  }
  return parts;
}

function requireWorkspace(): ActiveWorkspace {
  if (!activeWorkspace) {
    throw new Error("[MISSING] 尚未打开本地文件夹，请先选择一个工作区文件夹");
  }
  return activeWorkspace;
}

function docHistoryKey(ws: ActiveWorkspace, path: string): string {
  const segs = getSegmentsInWorkspace(ws, path);
  return `${ws.id}:${segs.join("/")}`;
}

export function isFsApiSupported(): boolean {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

export function getActiveWorkspace(): ActiveWorkspace | null {
  return activeWorkspace;
}

export function getPendingWorkspace(): PendingWorkspaceInfo | null {
  if (!pendingWorkspace) return null;
  return {
    id: pendingWorkspace.id,
    name: pendingWorkspace.name,
    rootPath: pendingWorkspace.rootPath,
  };
}

export function revokeWorkspaceImages(): void {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    for (const url of blobUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
  }
  blobUrlCache.clear();
  blobUrlPending.clear();
}

function stopObserver(): void {
  if (observerTimer !== undefined && typeof window !== "undefined") {
    window.clearTimeout(observerTimer);
    observerTimer = undefined;
  }
  pendingObserverDirs.clear();
  try {
    fsObserver?.disconnect();
  } catch {
    // 忽略关闭异常
  }
  fsObserver = null;
}

function shouldIgnoreWatchSegments(segs: string[]): boolean {
  return segs.some((seg) => IGNORED_WATCH_DIRS.has(seg));
}

function collectObserverParentDir(
  ws: ActiveWorkspace,
  record: FileSystemChangeRecord,
): string | null {
  const parts = Array.isArray(record.relativePathComponents) ? record.relativePathComponents : [];
  if (!parts.length) return ws.rootPath;
  if (shouldIgnoreWatchSegments(parts)) return null;
  const parentParts = parts.slice(0, -1);
  if (!parentParts.length) return ws.rootPath;
  return `${normalizeVirtualPath(ws.rootPath)}/${parentParts.join("/")}`;
}

function startObserver(ws: ActiveWorkspace): void {
  stopObserver();
  if (typeof window === "undefined" || typeof window.FileSystemObserver !== "function") return;
  try {
    const observer = new window.FileSystemObserver((records) => {
      for (const record of records ?? []) {
        const dir = collectObserverParentDir(ws, record);
        if (dir) pendingObserverDirs.add(dir);
      }
      if (!records?.length) pendingObserverDirs.add(ws.rootPath);
      // 合并短时间内的批量文件系统事件，统一复核已打开文件与目录变更
      if (observerTimer !== undefined) window.clearTimeout(observerTimer);
      observerTimer = window.setTimeout(() => {
        observerTimer = undefined;
        const dirs = Array.from(pendingObserverDirs);
        pendingObserverDirs.clear();
        void checkWatchedFiles();
        if (dirs.length) emitExternalDirs(dirs);
      }, 180);
    });
    void observer.observe(ws.handle, { recursive: true }).catch(() => {
      // 部分环境不支持递归监听时静默降级为聚焦/切标签检测
    });
    fsObserver = observer;
  } catch {
    // 静默降级
  }
}

async function resolveOrCreateWorkspaceRecord(
  handle: FileSystemDirectoryHandle,
): Promise<ActiveWorkspace> {
  const records = await storage.listWorkspaceRecords();
  for (const rec of records) {
    if (rec.kind && rec.kind !== "local") continue;
    try {
      if (await rec.handle.isSameEntry(handle)) {
        const updated: storage.LocalWorkspaceRecord = {
          ...rec,
          kind: "local",
          name: handle.name || rec.name,
          rootPath: makeRootPath(handle.name || rec.name),
          handle,
          updatedAt: Date.now(),
        };
        await storage.saveWorkspaceRecord(updated);
        await storage.setLastWorkspaceId(updated.id);
        return {
          id: updated.id,
          kind: "local",
          name: updated.name,
          rootPath: updated.rootPath,
          readOnly: false,
          handle,
        };
      }
    } catch {
      // 跳过已失效句柄
    }
  }
  const id = genId();
  const name = sanitizeRootName(handle.name);
  const rootPath = makeRootPath(name);
  const record: storage.LocalWorkspaceRecord = {
    id,
    kind: "local",
    name,
    rootPath,
    handle,
    updatedAt: Date.now(),
  };
  await storage.saveWorkspaceRecord(record);
  await storage.setLastWorkspaceId(id);
  return { id, kind: "local", name, rootPath, readOnly: false, handle };
}

export function deactivateLocalWorkspace(): void {
  stopObserver();
  revokeWorkspaceImages();
  watchedFiles.clear();
  internalWriteState.clear();
  activeWorkspace = null;
  pendingWorkspace = null;
}

function activateWorkspace(ws: ActiveWorkspace): void {
  const changed =
    !activeWorkspace || activeWorkspace.id !== ws.id || activeWorkspace.rootPath !== ws.rootPath;
  if (changed) {
    revokeWorkspaceImages();
    watchedFiles.clear();
    internalWriteState.clear();
  }
  activeWorkspace = ws;
  pendingWorkspace = null;
  startObserver(ws);
}

/** 仅用于单元测试直接注入模拟目录句柄 */
export async function _activateWorkspaceHandleForTests(
  handle: FileSystemDirectoryHandle,
): Promise<ActiveWorkspace> {
  const ws = await resolveOrCreateWorkspaceRecord(handle);
  activateWorkspace(ws);
  return ws;
}

export function _resetWebFsForTests(): void {
  stopObserver();
  revokeWorkspaceImages();
  watchedFiles.clear();
  internalWriteState.clear();
  externalListeners.clear();
  activeWorkspace = null;
  pendingWorkspace = null;
}

async function ensurePermission(
  handle: FileSystemDirectoryHandle,
  mode: "read" | "readwrite",
  requestIfPrompt: boolean,
): Promise<PermissionState> {
  if (typeof handle.queryPermission !== "function") return "granted";
  try {
    let state = await handle.queryPermission({ mode });
    if (state === "prompt" && requestIfPrompt && typeof handle.requestPermission === "function") {
      state = await handle.requestPermission({ mode });
    }
    return state;
  } catch {
    return "denied";
  }
}

export async function pickWorkspaceFolder(): Promise<string | null> {
  if (!isFsApiSupported()) {
    throw new Error("当前浏览器不支持本地文件夹访问，请使用桌面版 Chrome 或 Edge");
  }
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await window.showDirectoryPicker!({ mode: "readwrite" });
  } catch (err) {
    if (isAbortError(err)) return null;
    if (isSecurityError(err)) {
      throw new Error("浏览器禁止直接授权系统顶级目录（如桌面、文档、下载），请选择其中的子文件夹");
    }
    throw err;
  }
  const ws = await resolveOrCreateWorkspaceRecord(handle);
  activateWorkspace(ws);
  return ws.rootPath;
}

export async function openDroppedDirectoryHandle(
  handle: FileSystemDirectoryHandle,
): Promise<string> {
  if (!isFsApiSupported()) {
    throw new Error("当前浏览器不支持本地文件夹访问，请使用桌面版 Chrome 或 Edge");
  }
  const perm = await ensurePermission(handle, "readwrite", true);
  if (perm !== "granted") {
    throw new Error("未获得文件夹读写权限，请在浏览器提示中允许访问");
  }
  const ws = await resolveOrCreateWorkspaceRecord(handle);
  activateWorkspace(ws);
  return ws.rootPath;
}

export async function checkSavedWorkspace(): Promise<SavedWorkspaceCheck> {
  if (!isFsApiSupported()) return { status: "none" };
  const record = await storage.getLastWorkspaceRecord().catch(() => null);
  if (!record || (record.kind && record.kind !== "local") || !record.handle) {
    return { status: "none" };
  }
  const perm = await ensurePermission(record.handle, "readwrite", false);
  const ws: ActiveWorkspace = {
    id: record.id,
    kind: "local",
    name: sanitizeRootName(record.handle.name || record.name),
    rootPath: makeRootPath(record.handle.name || record.name),
    readOnly: false,
    handle: record.handle,
  };
  if (perm === "granted") {
    activateWorkspace(ws);
    return { status: "granted", id: ws.id, name: ws.name, rootPath: ws.rootPath };
  }
  if (perm === "prompt") {
    pendingWorkspace = ws;
    return { status: "prompt", id: ws.id, name: ws.name, rootPath: ws.rootPath };
  }
  return { status: "none" };
}

export async function resumeSavedWorkspace(): Promise<string | null> {
  if (!pendingWorkspace) return null;
  const target = pendingWorkspace;
  const perm = await ensurePermission(target.handle, "readwrite", true);
  if (perm !== "granted") return null;
  const ws = await resolveOrCreateWorkspaceRecord(target.handle);
  activateWorkspace(ws);
  return ws.rootPath;
}

/** 清除已记住的上次工作区指向（保留当前会话内已打开标签的句柄，刷新后不再自动恢复或提示） */
export async function clearSavedWorkspaceSelection(): Promise<void> {
  pendingWorkspace = null;
  await storage.setLastWorkspaceId(null).catch(() => {});
}

export async function listRecentWorkspaces(limit = 8): Promise<RecentWorkspaceItem[]> {
  const records = await storage.listWorkspaceRecords().catch(() => []);
  const out: RecentWorkspaceItem[] = [];
  for (const rec of records) {
    if (rec.kind && rec.kind !== "local") continue;
    const name = sanitizeRootName(rec.handle?.name || rec.name);
    out.push({
      id: rec.id,
      kind: "local",
      name,
      rootPath: makeRootPath(name),
      readOnly: false,
      updatedAt: rec.updatedAt,
    });
    if (out.length >= Math.max(0, limit)) break;
  }
  return out;
}

export async function openRecentWorkspace(id: string): Promise<string | null> {
  const record = await storage.getWorkspaceRecord(id).catch(() => null);
  if (!record || (record.kind && record.kind !== "local") || !record.handle) {
    throw new Error("该历史工作区记录已失效");
  }
  const perm = await ensurePermission(record.handle, "readwrite", true);
  if (perm !== "granted") return null;

  if (typeof record.handle.entries === "function") {
    try {
      await record.handle.entries().next();
    } catch (err) {
      if (isNotFoundError(err)) {
        await storage.deleteWorkspaceRecord(id).catch(() => {});
        throw new Error("该文件夹已不存在或被移动，已从历史工作区移除");
      }
      throw err;
    }
  }

  const name = sanitizeRootName(record.handle.name || record.name);
  const rootPath = makeRootPath(name);
  const updated: storage.LocalWorkspaceRecord = {
    ...record,
    kind: "local",
    name,
    rootPath,
    updatedAt: Date.now(),
  };
  await storage.saveWorkspaceRecord(updated);
  await storage.setLastWorkspaceId(updated.id);
  activateWorkspace({
    id: updated.id,
    kind: "local",
    name,
    rootPath,
    readOnly: false,
    handle: record.handle,
  });
  return rootPath;
}

export async function removeRecentWorkspace(id: string): Promise<void> {
  if (pendingWorkspace?.id === id) pendingWorkspace = null;
  await storage.deleteWorkspaceRecord(id).catch(() => {});
}

// ---------- 目录与文件句柄定位 ----------
async function getDirHandle(
  root: FileSystemDirectoryHandle,
  segments: string[],
  create = false,
): Promise<FileSystemDirectoryHandle> {
  let dir = root;
  for (const seg of segments) {
    dir = await dir.getDirectoryHandle(seg, { create });
  }
  return dir;
}

async function getFileHandle(
  root: FileSystemDirectoryHandle,
  segments: string[],
  create = false,
): Promise<FileSystemFileHandle> {
  if (!segments.length) throw new Error("[MISSING] 无效的文件路径");
  const parent = await getDirHandle(root, segments.slice(0, -1), create);
  return parent.getFileHandle(segments[segments.length - 1], { create });
}

// ---------- 编码解码与 SHA-1 指纹 ----------
export function decodeBytes(buf: Uint8Array): {
  text: string;
  encoding: string;
  hadErrors: boolean;
} {
  let label = "utf-8";
  let encoding = "utf8";
  let body = buf;

  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    label = "utf-16le";
    encoding = "utf-16le";
    body = buf.subarray(2);
  } else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    label = "utf-16be";
    encoding = "utf-16be";
    body = buf.subarray(2);
  } else if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    label = "utf-8";
    encoding = "utf8-bom";
    body = buf.subarray(3);
  } else {
    try {
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
      return { text, encoding: "utf8", hadErrors: false };
    } catch {
      label = "gb18030";
      encoding = "gbk";
      body = buf;
    }
  }

  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(label, { fatal: true, ignoreBOM: true });
  } catch {
    // 某些精简运行环境可能缺少 gb18030，回退 utf-8 非致命解码
    const fallback = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true });
    return { text: fallback.decode(body), encoding, hadErrors: true };
  }

  try {
    return { text: decoder.decode(body), encoding, hadErrors: false };
  } catch {
    const lenient = new TextDecoder(label, { fatal: false, ignoreBOM: true });
    return { text: lenient.decode(body), encoding, hadErrors: true };
  }
}

// 轻量纯 JS SHA-1 兜底（仅在 crypto.subtle 不可用时启用，例如非安全上下文或精简测试环境）
function sha1FallbackHex(bytes: Uint8Array): string {
  const len = bytes.length;
  const bitLen = len * 8;
  const total = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(total - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (n: number, c: number) => (n << c) | (n >>> (32 - c));

  for (let i = 0; i < total; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 80; j++) w[j] = rotl(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
    let a = h0,
      b = h1,
      c = h2,
      d = h3,
      e = h4;
    for (let j = 0; j < 80; j++) {
      let f: number, k: number;
      if (j < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + f + e + k + w[j]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30) >>> 0;
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((x) => x.toString(16).padStart(8, "0")).join("");
}

export async function computeFingerprint(bytes: Uint8Array): Promise<string> {
  if (
    typeof crypto !== "undefined" &&
    crypto.subtle &&
    typeof crypto.subtle.digest === "function"
  ) {
    const ab = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const digest = await crypto.subtle.digest("SHA-1", ab);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return sha1FallbackHex(bytes);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// ---------- 文件读写 ----------
async function readFileBytes(
  ws: ActiveWorkspace,
  path: string,
): Promise<{ bytes: Uint8Array; file: File; handle: FileSystemFileHandle }> {
  const segs = getSegmentsInWorkspace(ws, path);
  let handle: FileSystemFileHandle;
  try {
    handle = await getFileHandle(ws.handle, segs, false);
  } catch (err) {
    if (isNotFoundError(err)) throw new Error("[MISSING] 文件不存在或已被移除");
    throw err;
  }
  const file = await handle.getFile();
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { bytes, file, handle };
}

export async function readTextFile(
  path: string,
  opts: { smallOnly?: boolean } = {},
): Promise<WebReadFileResp> {
  const ws = requireWorkspace();
  const segs = getSegmentsInWorkspace(ws, path);
  let handle: FileSystemFileHandle;
  try {
    handle = await getFileHandle(ws.handle, segs, false);
  } catch (err) {
    if (isNotFoundError(err)) throw new Error("[MISSING] 文件不存在或已被移除");
    throw err;
  }
  const file = await handle.getFile();
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过 10 MB，请先拆分再打开");
  }
  if (opts.smallOnly && file.size >= 2_000_000) {
    throw new Error("[LARGE_FILE] 请手动打开这篇大文件");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { text, encoding, hadErrors } = decodeBytes(bytes);
  const eol: "LF" | "CRLF" = text.includes("\r\n") ? "CRLF" : "LF";
  const content = text.replace(/\r\n/g, "\n");
  const fingerprint = await computeFingerprint(bytes);

  const key = normalizeVirtualPath(path);
  const existingWatch = watchedFiles.get(key);
  if (existingWatch) {
    existingWatch.lastModified = file.lastModified;
    existingWatch.fingerprint = fingerprint;
    existingWatch.missing = false;
  }

  return {
    diskBytes: file.size,
    path: normalizeVirtualPath(path),
    name: file.name,
    content,
    encoding,
    hadErrors,
    eol,
    fingerprint,
  };
}

export async function writeTextFile(
  path: string,
  content: string,
  eol: "LF" | "CRLF" = "LF",
  opts: {
    saveMode?: WebSaveMode;
    expectedFingerprint?: string | null;
    allowCreate?: boolean;
    createOnly?: boolean;
  } = {},
): Promise<WebWriteFileResp> {
  const ws = requireWorkspace();
  const segs = getSegmentsInWorkspace(ws, path);
  const normPath = normalizeVirtualPath(path);
  const {
    saveMode = "manual",
    expectedFingerprint = null,
    allowCreate = false,
    createOnly = false,
  } = opts;

  let existingBytes: Uint8Array | null = null;
  let existingHandle: FileSystemFileHandle | null = null;
  try {
    existingHandle = await getFileHandle(ws.handle, segs, false);
    const f = await existingHandle.getFile();
    existingBytes = new Uint8Array(await f.arrayBuffer());
  } catch (err) {
    if (!isNotFoundError(err)) throw err;
  }

  if (existingBytes !== null) {
    if (createOnly) {
      throw new Error("[CONFLICT] 目标文件已存在，请刷新或换个名称保存");
    }
    const diskFp = await computeFingerprint(existingBytes);
    if (expectedFingerprint && diskFp !== expectedFingerprint) {
      throw new Error("[CONFLICT] 磁盘上的文件已被外部修改，请先核对再保存");
    }
  } else if (!allowCreate && !createOnly) {
    throw new Error("[MISSING] 原文件已被移动或删除");
  }

  const size = outputBytes(content, eol);
  const normalizedText = content.replace(/\r?\n/g, eol === "CRLF" ? "\r\n" : "\n");
  const outBytes = new TextEncoder().encode(normalizedText);
  const newFingerprint = await computeFingerprint(outBytes);

  const handle = existingHandle ?? (await getFileHandle(ws.handle, segs, true));
  const writable = await handle.createWritable();
  await writable.write(outBytes);
  await writable.close();

  // 大文件跳过自动时光机快照，防止 IndexedDB 与主线程卡顿
  const docKey = docHistoryKey(ws, normPath);
  const large = isLargeDocument(content, size);
  let snapshotStatus: WebWriteFileResp["snapshotStatus"] = large ? "skipped" : "unchanged";
  let snapshotError: string | null = null;
  if (!large) {
    try {
      if (existingBytes !== null && saveMode === "manual") {
        const oldDecoded = decodeBytes(existingBytes);
        if (oldDecoded.hadErrors) {
          await storage.historySnap(docKey, oldDecoded.text.replace(/\r\n/g, "\n"), {
            kind: "backup",
          });
        }
      }
      snapshotStatus = await storage.historySnap(docKey, content.replace(/\r\n/g, "\n"), {
        kind: "doc",
        throttle: saveMode === "auto",
      });
    } catch (err) {
      snapshotStatus = "failed";
      snapshotError = err instanceof Error ? err.message : String(err);
    }
  }

  const updatedFile = await handle.getFile().catch(() => null);
  const lastModified = updatedFile?.lastModified ?? Date.now();
  internalWriteState.set(normPath, { fingerprint: newFingerprint, lastModified });
  const watch = watchedFiles.get(normPath);
  if (watch) {
    watch.fingerprint = newFingerprint;
    watch.lastModified = lastModified;
    watch.missing = false;
  }

  return { fingerprint: newFingerprint, diskBytes: size, snapshotStatus, snapshotError };
}

export async function writeBinaryFile(path: string, bytes: Uint8Array): Promise<void> {
  const ws = requireWorkspace();
  const segs = getSegmentsInWorkspace(ws, path);
  const handle = await getFileHandle(ws.handle, segs, true);
  const writable = await handle.createWritable();
  await writable.write(bytes as unknown as BufferSource);
  await writable.close();
}

export async function listDir(dir: string): Promise<WebListDirResp> {
  const ws = requireWorkspace();
  const normDir = normalizeVirtualPath(dir);
  const segs = getSegmentsInWorkspace(ws, normDir);
  const dirHandle = await getDirHandle(ws.handle, segs, false);

  const dirs: WebDirEntryItem[] = [];
  const files: WebDirEntryItem[] = [];

  for await (const [name, entry] of dirHandle.entries()) {
    if (name.startsWith(".") || IGNORED_DIRS.has(name)) continue;
    const childPath = `${normDir}/${name}`;
    if (entry.kind === "directory") {
      if (!name.endsWith(".assets")) {
        dirs.push({ name, path: childPath });
      }
    } else if (entry.kind === "file" && hasExt(name, DOC_EXTS)) {
      files.push({ name, path: childPath });
    }
  }

  dirs.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  files.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return { path: normDir, dirs, files };
}

function validateNewName(raw: string): string {
  const name = raw.trim();
  if (!name || name === "." || name === ".." || /[\\/:\0*?"<>|]/.test(name)) {
    throw new Error("请输入有效的文件或文件夹名称");
  }
  return name;
}

async function entryExists(parent: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await parent.getFileHandle(name, { create: false });
    return true;
  } catch (err) {
    if (!isNotFoundError(err)) return true;
  }
  try {
    await parent.getDirectoryHandle(name, { create: false });
    return true;
  } catch (err) {
    if (!isNotFoundError(err)) return true;
  }
  return false;
}

export async function createFile(dir: string, name: string): Promise<string> {
  const ws = requireWorkspace();
  const normDir = normalizeVirtualPath(dir);
  const segs = getSegmentsInWorkspace(ws, normDir);
  const cleanName = validateNewName(name);
  const fileName = cleanName.includes(".") ? cleanName : `${cleanName}.md`;
  const parent = await getDirHandle(ws.handle, segs, false);
  if (await entryExists(parent, fileName)) {
    throw new Error("目标名称已存在，请换个名称");
  }
  const fh = await parent.getFileHandle(fileName, { create: true });
  const writable = await fh.createWritable();
  await writable.write("");
  await writable.close();
  return `${normDir}/${fileName}`;
}

export async function createDir(dir: string, name: string): Promise<string> {
  const ws = requireWorkspace();
  const normDir = normalizeVirtualPath(dir);
  const segs = getSegmentsInWorkspace(ws, normDir);
  const cleanName = validateNewName(name);
  const parent = await getDirHandle(ws.handle, segs, false);
  if (await entryExists(parent, cleanName)) {
    throw new Error("目标名称已存在，请换个名称");
  }
  await parent.getDirectoryHandle(cleanName, { create: true });
  return `${normDir}/${cleanName}`;
}

async function copyDirectoryRecursive(
  src: FileSystemDirectoryHandle,
  dst: FileSystemDirectoryHandle,
): Promise<void> {
  for await (const [name, entry] of src.entries()) {
    if (entry.kind === "file") {
      const file = await (entry as FileSystemFileHandle).getFile();
      const target = await dst.getFileHandle(name, { create: true });
      const writable = await target.createWritable();
      await writable.write(await file.arrayBuffer());
      await writable.close();
    } else {
      const subDst = await dst.getDirectoryHandle(name, { create: true });
      await copyDirectoryRecursive(entry as FileSystemDirectoryHandle, subDst);
    }
  }
}

export async function renameItem(from: string, newName: string): Promise<string> {
  const ws = requireWorkspace();
  const normFrom = normalizeVirtualPath(from);
  const segs = getSegmentsInWorkspace(ws, normFrom);
  if (!segs.length) throw new Error("不能重命名当前工作区根目录");
  const cleanName = validateNewName(newName);
  const oldName = segs[segs.length - 1];
  const parentSegs = segs.slice(0, -1);
  const parent = await getDirHandle(ws.handle, parentSegs, false);
  const dstRelSegs = [...parentSegs, cleanName];
  const dstPath = [normalizeVirtualPath(ws.rootPath), ...dstRelSegs].join("/");

  if (oldName === cleanName) return dstPath;
  if (await entryExists(parent, cleanName)) {
    throw new Error("目标名称已存在，请换个名称");
  }

  let isDir = false;
  let fileHandle: FileSystemFileHandle | null = null;
  try {
    fileHandle = await parent.getFileHandle(oldName, { create: false });
  } catch (err) {
    if (isNotFoundError(err) || isTypeMismatchError(err)) isDir = true;
    else throw err;
  }

  if (!isDir && fileHandle) {
    let moved = false;
    if (typeof fileHandle.move === "function") {
      try {
        await fileHandle.move(cleanName);
        moved = true;
      } catch {
        // 部分 Chromium 本地句柄不支持直接 move，回退到复制写入后删除原文件
      }
    }
    if (!moved) {
      const srcFile = await fileHandle.getFile();
      const dstFile = await parent.getFileHandle(cleanName, { create: true });
      try {
        const writable = await dstFile.createWritable();
        await writable.write(await srcFile.arrayBuffer());
        await writable.close();
      } catch (err) {
        await parent.removeEntry(cleanName).catch(() => {});
        throw err;
      }
      await parent.removeEntry(oldName);
    }
  } else {
    const srcDir = await parent.getDirectoryHandle(oldName, { create: false });
    const dstDir = await parent.getDirectoryHandle(cleanName, { create: true });
    try {
      await copyDirectoryRecursive(srcDir, dstDir);
    } catch (err) {
      // 复制失败时尝试清理半成品目录，保留原目录完好
      await parent.removeEntry(cleanName, { recursive: true }).catch(() => {});
      throw new Error(`重命名文件夹失败: ${err instanceof Error ? err.message : String(err)}`);
    }
    await parent.removeEntry(oldName, { recursive: true });
  }

  revokeWorkspaceImages();
  await storage.migrateHistory(ws.id, segs.join("/"), dstRelSegs.join("/"), isDir).catch((e) => {
    console.warn("迁移历史快照失败:", e);
  });
  return dstPath;
}

export async function deleteItem(path: string): Promise<void> {
  const ws = requireWorkspace();
  const normPath = normalizeVirtualPath(path);
  const segs = getSegmentsInWorkspace(ws, normPath);
  if (!segs.length) throw new Error("不能删除当前工作区根目录");
  const parent = await getDirHandle(ws.handle, segs.slice(0, -1), false);
  await parent.removeEntry(segs[segs.length - 1], { recursive: true });
  revokeWorkspaceImages();
}

export async function searchWorkspace(
  root: string,
  query: string,
  limit = 150,
): Promise<WebSearchHit[]> {
  const ws = requireWorkspace();
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const normRoot = normalizeVirtualPath(root);
  const rootSegs = getSegmentsInWorkspace(ws, normRoot);
  const startDir = await getDirHandle(ws.handle, rootSegs, false);

  const hits: WebSearchHit[] = [];

  async function walk(dir: FileSystemDirectoryHandle, relPrefix: string): Promise<void> {
    if (hits.length >= limit) return;
    for await (const [name, entry] of dir.entries()) {
      if (hits.length >= limit) return;
      if (name.startsWith(".") || IGNORED_DIRS.has(name)) continue;
      const relPath = relPrefix ? `${relPrefix}/${name}` : name;
      if (entry.kind === "directory") {
        if (!name.endsWith(".assets")) {
          await walk(entry as FileSystemDirectoryHandle, relPath);
        }
      } else if (entry.kind === "file" && hasExt(name, DOC_EXTS)) {
        try {
          const file = await (entry as FileSystemFileHandle).getFile();
          if (file.size > MAX_SEARCH_FILE_BYTES) continue;
          const bytes = new Uint8Array(await file.arrayBuffer());
          const { text } = decodeBytes(bytes);
          const lines = text.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (line.toLowerCase().includes(needle)) {
              const snippet = line.trim().slice(0, 140);
              hits.push({
                path: `${normRoot}/${relPath}`,
                name,
                relPath,
                line: i + 1,
                snippet,
              });
              if (hits.length >= limit) return;
            }
          }
        } catch {
          // 跳过单个无法读取的文件
        }
      }
    }
  }

  await walk(startDir, "");
  return hits;
}

// ---------- 图片资源保存与异步预览 ----------
function validateSharedAssetDirName(raw?: string): string {
  const name = (raw ?? "assets").trim();
  if (!name) return "assets";
  // 拦截路径与控制字符（安全校验）
  // oxlint-disable-next-line no-control-regex
  if (/[\\/:<>"|?*\x00-\x1f\x7f-\x9f]|\.\./.test(name)) {
    throw new Error("共用图片目录名不能包含路径符号或特殊字符");
  }
  if (name.endsWith(".") || name.endsWith(" ")) {
    throw new Error("共用图片目录名不能以点或空格结尾");
  }
  if (/\.assets$/i.test(name)) {
    throw new Error("以 .assets 结尾的文件夹留给单篇文档使用");
  }
  return name;
}

function sanitizeAssetFileName(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]/g, "_").replace(/\.+$/, "");
  return cleaned || "img.png";
}

export async function saveAsset(
  docPath: string,
  fileName: string,
  bytes: Uint8Array,
  opts: { assetDirMode?: "per-doc" | "shared"; assetDirName?: string } = {},
): Promise<string> {
  const ws = requireWorkspace();
  const docSegs = getSegmentsInWorkspace(ws, docPath);
  if (!docSegs.length) throw new Error("文档路径无效");
  const parentSegs = docSegs.slice(0, -1);
  const docName = docSegs[docSegs.length - 1];
  const dot = docName.lastIndexOf(".");
  const docStem = dot > 0 ? docName.slice(0, dot) : docName;

  const dirName =
    opts.assetDirMode === "shared"
      ? validateSharedAssetDirName(opts.assetDirName)
      : `${docStem}.assets`;

  const parentDir = await getDirHandle(ws.handle, parentSegs, false);
  const assetDir = await parentDir.getDirectoryHandle(dirName, { create: true });

  const safeName = sanitizeAssetFileName(fileName);
  const base = `${Date.now()}-${safeName}`;
  const lastDot = base.lastIndexOf(".");
  const stem = lastDot > 0 ? base.slice(0, lastDot) : base;
  const ext = lastDot > 0 ? base.slice(lastDot) : "";

  let seq = 0;
  let finalName = base;
  while (await entryExists(assetDir, finalName)) {
    seq += 1;
    finalName = `${stem}-${seq}${ext}`;
  }

  const fh = await assetDir.getFileHandle(finalName, { create: true });
  const writable = await fh.createWritable();
  await writable.write(bytes as unknown as BufferSource);
  await writable.close();

  const savedVirtualPath = [
    normalizeVirtualPath(ws.rootPath),
    ...parentSegs,
    dirName,
    finalName,
  ].join("/");
  // 预缓存刚写入的图片，确保编辑器插入后立即可见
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

export async function readImageBase64(path: string): Promise<{ mime: string; base64: string }> {
  const ws = requireWorkspace();
  const { bytes, file } = await readFileBytes(ws, path);
  const mime = file.type && file.type.startsWith("image/") ? file.type : mimeFromName(file.name);
  return { mime, base64: bytesToBase64(bytes) };
}

export function getCachedImageBlobUrl(path: string): string {
  return blobUrlCache.get(normalizeVirtualPath(path)) || "";
}

export async function getImageBlobUrl(path: string): Promise<string> {
  if (!activeWorkspace) return "";
  const norm = normalizeVirtualPath(path);
  const cached = blobUrlCache.get(norm);
  if (cached) return cached;
  const inflight = blobUrlPending.get(norm);
  if (inflight) return inflight;

  const wsSnapshot = activeWorkspace;
  const task = (async () => {
    try {
      const { bytes, file } = await readFileBytes(wsSnapshot, norm);
      if (activeWorkspace !== wsSnapshot) return "";
      const mime =
        file.type && file.type.startsWith("image/") ? file.type : mimeFromName(file.name);
      if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return "";
      const ab = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const url = URL.createObjectURL(new Blob([ab], { type: mime }));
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

// ---------- 拖入文档复制到工作区 ----------
export async function importFilesToWorkspace(files: File[], targetDir?: string): Promise<string[]> {
  const ws = requireWorkspace();
  const normDir = normalizeVirtualPath(targetDir || ws.rootPath);
  const dirSegs = getSegmentsInWorkspace(ws, normDir);
  const dirHandle = await getDirHandle(ws.handle, dirSegs, false);

  const created: string[] = [];
  for (const file of files) {
    const rawName = file.name.trim() || "imported.md";
    if (!hasExt(rawName, DOC_EXTS)) continue;
    const dot = rawName.lastIndexOf(".");
    const stem = dot > 0 ? rawName.slice(0, dot) : rawName;
    const ext = dot > 0 ? rawName.slice(dot) : ".md";
    let candidate = rawName;
    let seq = 1;
    while (await entryExists(dirHandle, candidate)) {
      candidate = `${stem}-${seq}${ext}`;
      seq += 1;
    }
    const fh = await dirHandle.getFileHandle(candidate, { create: true });
    const writable = await fh.createWritable();
    await writable.write(await file.arrayBuffer());
    await writable.close();
    created.push(`${normDir}/${candidate}`);
  }
  return created;
}

// ---------- 版本时光机与草稿代理 ----------
export async function historyList(docPath: string): Promise<storage.HistorySnapMeta[]> {
  if (!activeWorkspace) return [];
  try {
    return await storage.historyList(docHistoryKey(activeWorkspace, docPath));
  } catch {
    return [];
  }
}

export async function historyRead(docPath: string, ts: number): Promise<string> {
  const ws = requireWorkspace();
  return storage.historyRead(docHistoryKey(ws, docPath), ts);
}

export async function historySnap(
  docPath: string,
  content: string,
  kind?: "doc" | "backup",
): Promise<"saved" | "unchanged"> {
  if (!activeWorkspace) return "unchanged";
  const status = await storage.historySnap(docHistoryKey(activeWorkspace, docPath), content, {
    kind,
  });
  return status === "saved" ? "saved" : "unchanged";
}

export async function historyClear(docPath: string): Promise<void> {
  if (!activeWorkspace) return;
  await storage.historyClear(docHistoryKey(activeWorkspace, docPath));
}

export const draftSave = (
  id: string,
  path: string | null,
  content: string,
  baseFingerprint: string | null = null,
): Promise<void> =>
  storage.draftSave({
    id,
    path,
    content,
    savedAt: Date.now(),
    baseFingerprint,
  });

export const draftClear = (id: string): Promise<void> => storage.draftClear(id);
export const draftList = (): Promise<storage.StoredDraftRecord[]> => storage.draftList();

// ---------- 外部文件变更检测 ----------
export function watchFile(path: string): void {
  if (!activeWorkspace || !path) return;
  const norm = normalizeVirtualPath(path);
  if (watchedFiles.has(norm)) return;
  const entry: WatchedEntry = { path: norm, lastModified: 0, fingerprint: "", missing: false };
  watchedFiles.set(norm, entry);
  const ws = activeWorkspace;
  void readFileBytes(ws, norm)
    .then(async ({ bytes, file }) => {
      if (activeWorkspace !== ws || watchedFiles.get(norm) !== entry) return;
      entry.lastModified = file.lastModified;
      entry.fingerprint = await computeFingerprint(bytes);
    })
    .catch(() => {
      // 注册监听时读取失败暂不误报
    });
}

export function unwatchFile(path: string): void {
  if (!path) return;
  watchedFiles.delete(normalizeVirtualPath(path));
}

export function onExternalFileChanged(cb: (ev: WebExternalChangeEvent) => void): () => void {
  externalListeners.add(cb);
  return () => externalListeners.delete(cb);
}

export function onExternalDirChanged(cb: (dirs: string[]) => void): () => void {
  externalDirListeners.add(cb);
  return () => externalDirListeners.delete(cb);
}

function emitExternal(ev: WebExternalChangeEvent): void {
  for (const cb of externalListeners) cb(ev);
}

function emitExternalDirs(dirs: string[]): void {
  for (const cb of externalDirListeners) cb(dirs);
}

export async function statFileFingerprint(path: string): Promise<FileFingerprintResp | null> {
  if (!activeWorkspace || !path) return null;
  const ws = activeWorkspace;
  try {
    const segs = getSegmentsInWorkspace(ws, normalizeVirtualPath(path));
    const fh = await getFileHandle(ws.handle, segs, false);
    const file = await fh.getFile();
    if (file.size > MAX_FILE_BYTES) {
      return { exists: true, tooLarge: true, diskBytes: file.size, fingerprint: null };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const fingerprint = await computeFingerprint(bytes);
    return { exists: true, tooLarge: false, diskBytes: file.size, fingerprint };
  } catch (err) {
    if (isNotFoundError(err)) {
      return { exists: false, tooLarge: false, diskBytes: 0, fingerprint: null };
    }
    return null;
  }
}

export async function checkWatchedFiles(): Promise<void> {
  if (!activeWorkspace || !watchedFiles.size || checkInFlight) return;
  checkInFlight = true;
  const ws = activeWorkspace;
  try {
    for (const [norm, entry] of Array.from(watchedFiles.entries())) {
      if (activeWorkspace !== ws) break;
      try {
        const segs = getSegmentsInWorkspace(ws, norm);
        const fh = await getFileHandle(ws.handle, segs, false);
        const file = await fh.getFile();
        if (entry.missing) {
          entry.missing = false;
          const bytes = new Uint8Array(await file.arrayBuffer());
          const fp = await computeFingerprint(bytes);
          entry.lastModified = file.lastModified;
          entry.fingerprint = fp;
          emitExternal({ path: entry.path, kind: "modified", timestamp: Date.now() });
          continue;
        }
        if (entry.lastModified && file.lastModified === entry.lastModified) continue;
        const bytes = new Uint8Array(await file.arrayBuffer());
        const fp = await computeFingerprint(bytes);
        const internal = internalWriteState.get(norm);
        entry.lastModified = file.lastModified;
        if (internal && internal.fingerprint === fp) {
          entry.fingerprint = fp;
          continue;
        }
        if (entry.fingerprint && entry.fingerprint !== fp) {
          entry.fingerprint = fp;
          emitExternal({ path: entry.path, kind: "modified", timestamp: Date.now() });
        } else if (!entry.fingerprint) {
          entry.fingerprint = fp;
        }
      } catch (err) {
        if (isNotFoundError(err) && !entry.missing) {
          entry.missing = true;
          emitExternal({ path: entry.path, kind: "removed", timestamp: Date.now() });
        }
      }
    }
  } finally {
    checkInFlight = false;
  }
}

// ---------- 导出文件（优先 showSaveFilePicker，取消返回 false） ----------
export interface ExportFileOptions {
  description?: string;
  mime?: string;
  extensions?: string[];
}

export async function exportBinaryFile(
  defaultName: string,
  bytes: Uint8Array,
  opts: ExportFileOptions = {},
): Promise<boolean> {
  const mime = opts.mime || mimeFromName(defaultName);
  const exts = opts.extensions?.length
    ? opts.extensions.map((e) => (e.startsWith(".") ? e : `.${e}`))
    : [];

  if (typeof window !== "undefined" && typeof window.showSaveFilePicker === "function") {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: defaultName,
        types: exts.length
          ? [{ description: opts.description || "文件", accept: { [mime]: exts } }]
          : undefined,
      });
      const writable = await handle.createWritable();
      await writable.write(bytes as unknown as BufferSource);
      await writable.close();
      return true;
    } catch (err) {
      if (isAbortError(err)) return false;
      // 某些受限场景下回退至传统 Blob 下载
    }
  }

  const ab = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const blob = new Blob([ab], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultName.split(/[\\/]/).pop() || "export";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

// ---------- 多标签页会话所有权（Web Locks API） ----------
let sessionLockHeld: boolean | null = null;
let sessionLockPromise: Promise<boolean> | null = null;

export function acquireSessionOwnership(): Promise<boolean> {
  if (sessionLockHeld !== null) return Promise.resolve(sessionLockHeld);
  if (sessionLockPromise) return sessionLockPromise;

  if (typeof navigator === "undefined" || !navigator.locks?.request) {
    sessionLockHeld = true;
    return Promise.resolve(true);
  }

  sessionLockPromise = new Promise<boolean>((resolve) => {
    void navigator
      .locks!.request(`${APP_ID}-session-owner`, { ifAvailable: true }, (lock) => {
        if (!lock) {
          sessionLockHeld = false;
          resolve(false);
          return;
        }
        sessionLockHeld = true;
        resolve(true);
        // 持有锁直至标签页关闭，防止多窗口互相覆盖 lastSession
        return new Promise<void>((release) => {
          if (typeof window !== "undefined") {
            window.addEventListener("pagehide", () => release(), { once: true });
          }
        });
      })
      .catch(() => {
        sessionLockHeld = true;
        resolve(true);
      });
  });

  return sessionLockPromise;
}

export function isSameWorkspacePath(a?: string | null, b?: string | null): boolean {
  return isSamePath(a, b);
}

export function clearPendingLocalWorkspace(): void {
  pendingWorkspace = null;
}

export const localWorkspaceProvider: WorkspaceProvider = {
  kind: "local",
  getActiveWorkspace() {
    if (!activeWorkspace) return null;
    return {
      id: activeWorkspace.id,
      kind: "local",
      name: activeWorkspace.name,
      rootPath: activeWorkspace.rootPath,
      readOnly: false,
    };
  },
  isReadOnly: () => false,
  deactivate: deactivateLocalWorkspace,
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
  onExternalDirChanged,
  statFileFingerprint,
  checkWatchedFiles,
  historyList,
  historyRead,
  historySnap,
  historyClear,
};
