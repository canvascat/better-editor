// 浏览器内工作区提供者（IndexedDB 实时保存、零权限弹窗、支持多标签同步与导出到本地文件夹）

import { APP_ID } from "../appInfo";
import { isLargeDocument, MAX_FILE_BYTES, outputBytes } from "../ui/largeFile";
import { isPathInside } from "../ui/paths";
import { DOC_EXTS } from "../utils/docExt";
import * as storage from "./pwaStorage";
import { computeFingerprint, decodeBytes } from "./webFs";
import type {
  ActiveWorkspaceMeta,
  FileFingerprintResp,
  ProviderDirEntryItem,
  ProviderExternalChangeEvent,
  ProviderHistorySnapMeta,
  ProviderListDirResp,
  ProviderReadFileResp,
  ProviderSaveMode,
  ProviderSearchHit,
  ProviderWriteFileResp,
  WorkspaceProvider,
} from "./workspaceProvider";

const IGNORED_DIRS = new Set(["node_modules", "target", "dist", ".git", ".hg", ".svn"]);
const MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024;
const BROADCAST_CHANNEL_NAME = `${APP_ID}:browser-ws`;
const BROWSER_WS_SUBTITLE = "浏览器内 · 实时保存";
const BASE64_CHUNK = 0x8000;

interface ActiveBrowserWorkspace {
  id: string;
  name: string;
  rootPath: string;
}

interface WatchedEntry {
  path: string;
  relPath: string;
  fingerprint: string;
  lastModified: number;
  missing: boolean;
}

type BrowserBroadcastMsg =
  | {
      type: "file";
      spaceId: string;
      relPath: string;
      kind: "modified" | "removed";
      fingerprint: string;
      timestamp: number;
      senderId: string;
    }
  | {
      type: "dir";
      spaceId: string;
      dirRel: string;
      senderId: string;
    };

let activeWs: ActiveBrowserWorkspace | null = null;
const blobUrlCache = new Map<string, string>();
const blobUrlPending = new Map<string, Promise<string>>();
const watchedFiles = new Map<string, WatchedEntry>();
const externalFileListeners = new Set<(ev: ProviderExternalChangeEvent) => void>();
const externalDirListeners = new Set<(dirs: string[]) => void>();
const internalWriteState = new Map<string, { fingerprint: string; updatedAt: number }>();

const senderId = genId("tab");
let channel: BroadcastChannel | null = null;

function genId(prefix = "browser"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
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

function sanitizeRootName(raw?: string): string {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/[\\/\0]+/g, "_")
    .replace(/^\.+$/, "");
  return cleaned || "我的工作区";
}

function normalizeVirtualPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

function validateEntryName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") {
    throw new Error("名称不能为空，也不能为 . 或 ..");
  }
  // oxlint-disable-next-line no-control-regex
  if (/[\\/\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error("名称不能包含斜杠或控制字符");
  }
  return trimmed;
}

function validateSharedAssetDirName(raw?: string): string {
  const name = (raw ?? "assets").trim();
  if (!name) return "assets";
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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  }
  return btoa(binary);
}

function normalizeTextForEol(content: string, eol: "LF" | "CRLF"): string {
  const lf = content.replace(/\r\n/g, "\n");
  return eol === "CRLF" ? lf.replace(/\n/g, "\r\n") : lf;
}

function textToBytes(content: string, eol: "LF" | "CRLF"): Uint8Array {
  return new TextEncoder().encode(normalizeTextForEol(content, eol));
}

function historyKey(spaceId: string, relPath: string): string {
  return `${spaceId}:${relPath}`;
}

function parentRelOf(relPath: string): string {
  const idx = relPath.lastIndexOf("/");
  return idx >= 0 ? relPath.slice(0, idx) : "";
}

function baseNameOf(relPath: string): string {
  const idx = relPath.lastIndexOf("/");
  return idx >= 0 ? relPath.slice(idx + 1) : relPath;
}

function requireActive(): ActiveBrowserWorkspace {
  if (!activeWs) throw new Error("尚未打开浏览器工作区");
  return activeWs;
}

function toRelPath(ws: ActiveBrowserWorkspace, virtualPath: string): string {
  const norm = normalizeVirtualPath(virtualPath);
  const root = normalizeVirtualPath(ws.rootPath);
  if (norm === root) return "";
  if (!isPathInside(norm, root)) {
    throw new Error("目标路径超出当前工作区范围，已拦截访问");
  }
  const rel = norm.slice(root.length + 1);
  if (!rel) return "";
  const segs = rel.split("/");
  for (const seg of segs) {
    // oxlint-disable-next-line no-control-regex
    if (!seg || seg === "." || seg === ".." || /[\x00-\x1f\x7f]/.test(seg)) {
      throw new Error("目标路径包含非法片段，已拦截访问");
    }
  }
  return segs.join("/");
}

function toVirtualPath(ws: ActiveBrowserWorkspace, relPath: string): string {
  const root = normalizeVirtualPath(ws.rootPath);
  return relPath ? `${root}/${relPath}` : root;
}

function makeMeta(ws: ActiveBrowserWorkspace): ActiveWorkspaceMeta {
  return {
    id: ws.id,
    kind: "browser",
    name: ws.name,
    rootPath: ws.rootPath,
    readOnly: false,
    subtitle: BROWSER_WS_SUBTITLE,
  };
}

function revokeCachedBlobUrls(prefix?: string): void {
  if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") {
    if (prefix) {
      for (const k of blobUrlCache.keys()) {
        if (k === prefix || k.startsWith(prefix + "/")) blobUrlCache.delete(k);
      }
    } else {
      blobUrlCache.clear();
    }
    return;
  }
  if (!prefix) {
    for (const url of blobUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    blobUrlCache.clear();
    blobUrlPending.clear();
    return;
  }
  const normPrefix = normalizeVirtualPath(prefix);
  for (const [k, url] of blobUrlCache) {
    if (k === normPrefix || k.startsWith(normPrefix + "/")) {
      URL.revokeObjectURL(url);
      blobUrlCache.delete(k);
    }
  }
  for (const k of blobUrlPending.keys()) {
    if (k === normPrefix || k.startsWith(normPrefix + "/")) {
      blobUrlPending.delete(k);
    }
  }
}

function handleBroadcastMessage(ev: MessageEvent): void {
  const msg = ev.data as BrowserBroadcastMsg | undefined;
  if (!msg || typeof msg !== "object" || msg.senderId === senderId) return;
  if (!activeWs || msg.spaceId !== activeWs.id) return;

  if (msg.type === "file") {
    const vPath = toVirtualPath(activeWs, msg.relPath);
    const watched = watchedFiles.get(vPath);
    if (watched) {
      watched.fingerprint = msg.kind === "removed" ? "" : msg.fingerprint;
      watched.lastModified = msg.timestamp;
      watched.missing = msg.kind === "removed";
    }
    if (msg.kind === "removed") {
      revokeCachedBlobUrls(vPath);
    } else {
      revokeCachedBlobUrls(vPath);
    }
    const payload: ProviderExternalChangeEvent = {
      path: vPath,
      kind: msg.kind,
      timestamp: msg.timestamp,
    };
    for (const cb of externalFileListeners) cb(payload);
    return;
  }

  if (msg.type === "dir") {
    const dirPath = toVirtualPath(activeWs, msg.dirRel);
    for (const cb of externalDirListeners) cb([dirPath]);
  }
}

function ensureChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (channel) return channel;
  channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  channel.addEventListener("message", handleBroadcastMessage);
  return channel;
}

function closeChannel(): void {
  if (!channel) return;
  channel.removeEventListener("message", handleBroadcastMessage);
  channel.close();
  channel = null;
}

function postBroadcast(msg: BrowserBroadcastMsg): void {
  try {
    ensureChannel()?.postMessage(msg);
  } catch {
    // 忽略 BroadcastChannel 不可用或已关闭
  }
}

function emitDirChangedLocal(ws: ActiveBrowserWorkspace, dirRel: string): void {
  postBroadcast({ type: "dir", spaceId: ws.id, dirRel, senderId });
}

function emitFileChangedRemote(
  ws: ActiveBrowserWorkspace,
  relPath: string,
  kind: "modified" | "removed",
  fingerprint: string,
  timestamp: number,
): void {
  postBroadcast({
    type: "file",
    spaceId: ws.id,
    relPath,
    kind,
    fingerprint,
    timestamp,
    senderId,
  });
}

async function ensureParentDirs(wsId: string, relPath: string, now: number): Promise<void> {
  const parts = relPath.split("/");
  if (parts.length <= 1) return;
  const toPut: storage.BrowserEntryRecord[] = [];
  for (let i = 1; i < parts.length; i++) {
    const dirRel = parts.slice(0, i).join("/");
    const existing = await storage.getBrowserEntry(wsId, dirRel);
    if (!existing) {
      toPut.push({
        key: storage.makeBrowserEntryKey(wsId, dirRel),
        spaceId: wsId,
        relPath: dirRel,
        kind: "dir",
        size: 0,
        updatedAt: now,
      });
    }
  }
  if (toPut.length) await storage.putBrowserEntries(toPut);
}

async function resolveUniqueRootPath(name: string, excludeId?: string): Promise<string> {
  const records = await storage.listWorkspaceRecords().catch(() => []);
  const used = new Set(
    records
      .filter((r) => r.kind === "browser" && r.id !== excludeId)
      .map((r) => normalizeVirtualPath(r.rootPath)),
  );
  const base = `/${sanitizeRootName(name)}`;
  if (!used.has(base)) return base;
  let seq = 2;
  while (used.has(`${base}-${seq}`)) seq += 1;
  return `${base}-${seq}`;
}

function activate(ws: ActiveBrowserWorkspace): ActiveWorkspaceMeta {
  if (activeWs && activeWs.id !== ws.id) {
    revokeCachedBlobUrls();
    watchedFiles.clear();
    internalWriteState.clear();
  }
  activeWs = ws;
  ensureChannel();
  return makeMeta(ws);
}

// ---------- 生命周期 API ----------
export async function createBrowserWorkspace(rawName?: string): Promise<ActiveWorkspaceMeta> {
  const name = sanitizeRootName(rawName);
  const id = genId("browser");
  const rootPath = await resolveUniqueRootPath(name);
  const now = Date.now();
  const record: storage.BrowserWorkspaceRecord = {
    id,
    kind: "browser",
    name,
    rootPath,
    updatedAt: now,
  };
  await storage.saveWorkspaceRecord(record);
  await storage.setLastWorkspaceId(id);
  // 尽力请求持久化存储配额，减少浏览器自动清理风险（不支持或被拒时静默忽略）
  void navigator.storage?.persist?.().catch(() => false);
  return activate({ id, name, rootPath });
}

export async function openWorkspaceRecord(
  record: storage.BrowserWorkspaceRecord,
): Promise<ActiveWorkspaceMeta> {
  const name = sanitizeRootName(record.name);
  const rootPath = normalizeVirtualPath(record.rootPath || `/${name}`);
  const updated: storage.BrowserWorkspaceRecord = {
    ...record,
    kind: "browser",
    name,
    rootPath,
    updatedAt: Date.now(),
  };
  await storage.saveWorkspaceRecord(updated);
  await storage.setLastWorkspaceId(updated.id);
  return activate({ id: updated.id, name, rootPath });
}

export async function ensureWelcomeBrowserWorkspace(
  docs: ReadonlyArray<{ relPath: string; content: string }>,
  opts: { id?: string; name?: string } = {},
): Promise<ActiveWorkspaceMeta> {
  const id = opts.id || "browser-welcome";
  const name = sanitizeRootName(opts.name || "欢迎使用");
  const existing = await storage.getWorkspaceRecord(id).catch(() => null);
  if (existing && existing.kind === "browser") {
    return openWorkspaceRecord(existing);
  }

  const rootPath = `/${name}`;
  const now = Date.now();
  const record: storage.BrowserWorkspaceRecord = {
    id,
    kind: "browser",
    name,
    rootPath,
    updatedAt: now,
  };
  await storage.saveWorkspaceRecord(record);

  const dirPaths = new Set<string>();
  const toPut: storage.BrowserEntryRecord[] = [];
  for (const doc of docs) {
    const cleanRel = normalizeVirtualPath(doc.relPath).replace(/^\/+/, "");
    if (!cleanRel) continue;
    const parts = cleanRel.split("/");
    for (let i = 1; i < parts.length; i++) {
      dirPaths.add(parts.slice(0, i).join("/"));
    }
    const content = doc.content.replace(/\r\n/g, "\n");
    const rawBytes = textToBytes(content, "LF");
    const fingerprint = await computeFingerprint(rawBytes);
    toPut.push({
      key: storage.makeBrowserEntryKey(id, cleanRel),
      spaceId: id,
      relPath: cleanRel,
      kind: "file",
      content,
      eol: "LF",
      encoding: "utf8",
      fingerprint,
      size: rawBytes.byteLength,
      updatedAt: now,
    });
  }

  for (const dirRel of dirPaths) {
    toPut.push({
      key: storage.makeBrowserEntryKey(id, dirRel),
      spaceId: id,
      relPath: dirRel,
      kind: "dir",
      size: 0,
      updatedAt: now,
    });
  }
  if (toPut.length) await storage.putBrowserEntries(toPut);
  await storage.markWelcomeWorkspaceSeeded(true);
  await storage.setLastWorkspaceId(id);
  void navigator.storage?.persist?.().catch(() => false);
  return activate({ id, name, rootPath });
}

export async function deleteBrowserWorkspace(id: string): Promise<void> {
  if (activeWs?.id === id) {
    deactivate();
  }
  await storage.deleteBrowserWorkspaceEntries(id);
  await storage.deleteHistoryByPrefix(`${id}:`);
  await storage.deleteWorkspaceRecord(id);
}

export function deactivate(): void {
  revokeCachedBlobUrls();
  watchedFiles.clear();
  internalWriteState.clear();
  closeChannel();
  activeWs = null;
}

// ---------- 工作区核心操作 ----------
async function listDir(dir: string): Promise<ProviderListDirResp> {
  const ws = requireActive();
  const normDir = normalizeVirtualPath(dir);
  const dirRel = toRelPath(ws, normDir);
  const prefix = dirRel ? `${dirRel}/` : "";
  const entries = await storage.listBrowserEntries(ws.id);

  const dirNames = new Set<string>();
  const fileNames = new Set<string>();

  for (const entry of entries) {
    if (prefix && !entry.relPath.startsWith(prefix)) continue;
    const rest = prefix ? entry.relPath.slice(prefix.length) : entry.relPath;
    if (!rest) continue;
    const slash = rest.indexOf("/");
    if (slash >= 0) {
      const childDir = rest.slice(0, slash);
      if (
        childDir &&
        !childDir.startsWith(".") &&
        !childDir.endsWith(".assets") &&
        !IGNORED_DIRS.has(childDir)
      ) {
        dirNames.add(childDir);
      }
    } else if (entry.kind === "dir") {
      if (!rest.startsWith(".") && !rest.endsWith(".assets") && !IGNORED_DIRS.has(rest)) {
        dirNames.add(rest);
      }
    } else if (!rest.startsWith(".") && hasExt(rest, DOC_EXTS)) {
      fileNames.add(rest);
    }
  }

  const byZh = (a: string, b: string) => a.localeCompare(b, "zh-CN", { numeric: true });
  const dirs: ProviderDirEntryItem[] = Array.from(dirNames)
    .sort(byZh)
    .map((name) => ({ name, path: `${normDir}/${name}` }));
  const files: ProviderDirEntryItem[] = Array.from(fileNames)
    .sort(byZh)
    .map((name) => ({ name, path: `${normDir}/${name}` }));

  return { path: normDir, dirs, files };
}

async function readTextFile(
  path: string,
  opts?: { smallOnly?: boolean },
): Promise<ProviderReadFileResp> {
  const ws = requireActive();
  const normPath = normalizeVirtualPath(path);
  const relPath = toRelPath(ws, normPath);
  if (!relPath) throw new Error("[MISSING] 无效的文件路径");

  const entry = await storage.getBrowserEntry(ws.id, relPath);
  if (!entry || entry.kind !== "file") {
    throw new Error("[MISSING] 文件不存在或已被移除");
  }
  if (opts?.smallOnly && entry.size > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过大小限制");
  }

  let content: string;
  let encoding = entry.encoding ?? "utf8";
  let hadErrors = false;
  let eol: "LF" | "CRLF" = entry.eol ?? "LF";
  let fingerprint = entry.fingerprint;

  if (entry.content !== undefined) {
    content = entry.content;
    if (!fingerprint) {
      fingerprint = await computeFingerprint(textToBytes(content, eol));
    }
  } else if (entry.bytes) {
    if (entry.bytes.byteLength > MAX_FILE_BYTES) {
      throw new Error("[TOO_LARGE] 文件超过大小限制");
    }
    const decoded = decodeBytes(entry.bytes);
    eol = decoded.text.includes("\r\n") ? "CRLF" : "LF";
    content = decoded.text.replace(/\r\n/g, "\n");
    encoding = decoded.encoding;
    hadErrors = decoded.hadErrors;
    if (!fingerprint) {
      fingerprint = await computeFingerprint(entry.bytes);
    }
  } else {
    content = "";
    fingerprint = fingerprint || (await computeFingerprint(new Uint8Array(0)));
  }

  const diskBytes = outputBytes(content, eol);
  if (opts?.smallOnly && diskBytes > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过大小限制");
  }

  return {
    path: normPath,
    name: baseNameOf(relPath),
    content,
    encoding,
    hadErrors,
    eol,
    fingerprint,
    diskBytes,
  };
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
  const ws = requireActive();
  const normPath = normalizeVirtualPath(path);
  const relPath = toRelPath(ws, normPath);
  if (!relPath) throw new Error("[MISSING] 无效的文件路径");

  const existing = await storage.getBrowserEntry(ws.id, relPath);
  if (opts.createOnly && existing) {
    throw new Error("[EXISTS] 目标文件已存在");
  }
  if (!existing && !opts.allowCreate && !opts.createOnly) {
    throw new Error("[MISSING] 目标文件不存在");
  }
  if (existing && opts.expectedFingerprint) {
    const currentFp =
      existing.fingerprint ||
      (existing.bytes
        ? await computeFingerprint(existing.bytes)
        : await computeFingerprint(textToBytes(existing.content ?? "", existing.eol ?? "LF")));
    if (currentFp !== opts.expectedFingerprint) {
      throw new Error("[CONFLICT] 文件已被外部修改，请先核对后再保存");
    }
  }

  const normalized = content.replace(/\r\n/g, "\n");
  const rawBytes = textToBytes(normalized, eol);
  if (rawBytes.byteLength > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过大小限制");
  }
  const fingerprint = await computeFingerprint(rawBytes);
  const now = Date.now();
  await ensureParentDirs(ws.id, relPath, now);

  const nextEntry: storage.BrowserEntryRecord = {
    key: storage.makeBrowserEntryKey(ws.id, relPath),
    spaceId: ws.id,
    relPath,
    kind: "file",
    content: normalized,
    eol,
    encoding: "utf8",
    fingerprint,
    size: rawBytes.byteLength,
    updatedAt: now,
  };
  await storage.putBrowserEntry(nextEntry);

  internalWriteState.set(normPath, { fingerprint, updatedAt: now });
  const watched = watchedFiles.get(normPath);
  if (watched) {
    watched.fingerprint = fingerprint;
    watched.lastModified = now;
    watched.missing = false;
  }

  emitFileChangedRemote(ws, relPath, "modified", fingerprint, now);
  if (!existing) emitDirChangedLocal(ws, parentRelOf(relPath));

  let snapshotStatus: ProviderWriteFileResp["snapshotStatus"] = "skipped";
  let snapshotError: string | null = null;
  const saveMode = opts.saveMode ?? "manual";
  if (!isLargeDocument(normalized, rawBytes.byteLength)) {
    try {
      const hKey = historyKey(ws.id, relPath);
      snapshotStatus = await storage.historySnap(hKey, normalized, {
        kind: "doc",
        throttle: saveMode === "auto" || saveMode === "auto-close",
        now,
      });
    } catch (err) {
      snapshotStatus = "failed";
      snapshotError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    fingerprint,
    diskBytes: rawBytes.byteLength,
    snapshotStatus,
    snapshotError,
  };
}

async function createFile(dir: string, name: string): Promise<string> {
  const ws = requireActive();
  const normDir = normalizeVirtualPath(dir);
  const dirRel = toRelPath(ws, normDir);
  const cleanName = validateEntryName(name);
  const relPath = dirRel ? `${dirRel}/${cleanName}` : cleanName;

  const existing = await storage.getBrowserEntry(ws.id, relPath);
  if (existing) throw new Error(`[EXISTS] 文件「${cleanName}」已存在`);

  const now = Date.now();
  await ensureParentDirs(ws.id, relPath, now);
  const fingerprint = await computeFingerprint(new Uint8Array(0));
  await storage.putBrowserEntry({
    key: storage.makeBrowserEntryKey(ws.id, relPath),
    spaceId: ws.id,
    relPath,
    kind: "file",
    content: "",
    eol: "LF",
    encoding: "utf8",
    fingerprint,
    size: 0,
    updatedAt: now,
  });

  emitDirChangedLocal(ws, dirRel);
  return toVirtualPath(ws, relPath);
}

async function createDir(dir: string, name: string): Promise<string> {
  const ws = requireActive();
  const normDir = normalizeVirtualPath(dir);
  const dirRel = toRelPath(ws, normDir);
  const cleanName = validateEntryName(name);
  const relPath = dirRel ? `${dirRel}/${cleanName}` : cleanName;

  const existing = await storage.getBrowserEntry(ws.id, relPath);
  if (existing) throw new Error(`[EXISTS] 文件夹「${cleanName}」已存在`);

  const now = Date.now();
  await ensureParentDirs(ws.id, relPath, now);
  await storage.putBrowserEntry({
    key: storage.makeBrowserEntryKey(ws.id, relPath),
    spaceId: ws.id,
    relPath,
    kind: "dir",
    size: 0,
    updatedAt: now,
  });

  emitDirChangedLocal(ws, dirRel);
  return toVirtualPath(ws, relPath);
}

async function renameItem(from: string, newName: string): Promise<string> {
  const ws = requireActive();
  const normFrom = normalizeVirtualPath(from);
  const fromRel = toRelPath(ws, normFrom);
  if (!fromRel) throw new Error("不能重命名当前工作区根目录");

  const cleanName = validateEntryName(newName);
  const parentRel = parentRelOf(fromRel);
  const toRel = parentRel ? `${parentRel}/${cleanName}` : cleanName;
  if (toRel === fromRel) return normFrom;

  const entries = await storage.listBrowserEntries(ws.id);
  const sourceEntry = entries.find((e) => e.relPath === fromRel);
  const hasChildren = entries.some((e) => e.relPath.startsWith(`${fromRel}/`));
  if (!sourceEntry && !hasChildren) {
    throw new Error("[MISSING] 要重命名的文件或文件夹不存在");
  }
  const isDir = sourceEntry ? sourceEntry.kind === "dir" : true;

  const conflict = entries.some((e) => e.relPath === toRel || e.relPath.startsWith(`${toRel}/`));
  if (conflict) {
    throw new Error(`[EXISTS] 同名项「${cleanName}」已存在`);
  }

  const now = Date.now();
  const toPut: storage.BrowserEntryRecord[] = [];
  const toDeleteKeys: string[] = [];

  for (const entry of entries) {
    if (entry.relPath === fromRel) {
      toDeleteKeys.push(entry.key);
      toPut.push({
        ...entry,
        key: storage.makeBrowserEntryKey(ws.id, toRel),
        relPath: toRel,
        updatedAt: now,
      });
    } else if (isDir && entry.relPath.startsWith(`${fromRel}/`)) {
      const nextRel = `${toRel}/${entry.relPath.slice(fromRel.length + 1)}`;
      toDeleteKeys.push(entry.key);
      toPut.push({
        ...entry,
        key: storage.makeBrowserEntryKey(ws.id, nextRel),
        relPath: nextRel,
        updatedAt: now,
      });
    }
  }

  if (toPut.length) await storage.putBrowserEntries(toPut);
  if (toDeleteKeys.length) await storage.deleteBrowserEntryKeys(toDeleteKeys);

  revokeCachedBlobUrls(normFrom);
  await storage.migrateHistory(ws.id, fromRel, toRel, isDir).catch((err) => {
    console.warn("迁移历史快照失败:", err);
  });

  emitFileChangedRemote(ws, fromRel, "removed", "", now);
  emitDirChangedLocal(ws, parentRel);

  return toVirtualPath(ws, toRel);
}

async function deleteItem(path: string): Promise<void> {
  const ws = requireActive();
  const normPath = normalizeVirtualPath(path);
  const relPath = toRelPath(ws, normPath);
  if (!relPath) throw new Error("不能删除当前工作区根目录");

  const entries = await storage.listBrowserEntries(ws.id);
  const toDeleteKeys = entries
    .filter((e) => e.relPath === relPath || e.relPath.startsWith(`${relPath}/`))
    .map((e) => e.key);
  if (!toDeleteKeys.length) return;

  await storage.deleteBrowserEntryKeys(toDeleteKeys);
  revokeCachedBlobUrls(normPath);

  const now = Date.now();
  emitFileChangedRemote(ws, relPath, "removed", "", now);
  emitDirChangedLocal(ws, parentRelOf(relPath));
}

async function searchWorkspace(
  root: string,
  query: string,
  limit = 150,
): Promise<ProviderSearchHit[]> {
  const ws = requireActive();
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const normRoot = normalizeVirtualPath(root);
  const rootRel = toRelPath(ws, normRoot);
  const prefix = rootRel ? `${rootRel}/` : "";
  const entries = await storage.listBrowserEntries(ws.id);

  const hits: ProviderSearchHit[] = [];
  for (const entry of entries) {
    if (hits.length >= limit) break;
    if (entry.kind !== "file") continue;
    if (prefix && !entry.relPath.startsWith(prefix)) continue;
    const subRel = prefix ? entry.relPath.slice(prefix.length) : entry.relPath;
    const parts = subRel.split("/");
    if (parts.some((p) => p.startsWith(".") || IGNORED_DIRS.has(p) || p.endsWith(".assets"))) {
      continue;
    }
    const name = parts[parts.length - 1];
    if (!hasExt(name, DOC_EXTS)) continue;
    if (entry.size > MAX_SEARCH_FILE_BYTES) continue;

    let text = entry.content;
    if (text === undefined && entry.bytes) {
      text = decodeBytes(entry.bytes).text;
    }
    if (!text) continue;

    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.toLowerCase().includes(needle)) {
        hits.push({
          path: toVirtualPath(ws, entry.relPath),
          name,
          relPath: subRel,
          line: i + 1,
          snippet: line.trim().slice(0, 140),
        });
        if (hits.length >= limit) break;
      }
    }
  }
  return hits;
}

async function saveAsset(
  docPath: string,
  fileName: string,
  bytes: Uint8Array,
  opts: { assetDirMode?: "per-doc" | "shared"; assetDirName?: string } = {},
): Promise<string> {
  const ws = requireActive();
  const docRel = toRelPath(ws, docPath);
  if (!docRel) throw new Error("文档路径无效");
  const parentRel = parentRelOf(docRel);
  const docName = baseNameOf(docRel);
  const dot = docName.lastIndexOf(".");
  const docStem = dot > 0 ? docName.slice(0, dot) : docName;

  const dirName =
    opts.assetDirMode === "shared"
      ? validateSharedAssetDirName(opts.assetDirName)
      : `${docStem}.assets`;
  const assetDirRel = parentRel ? `${parentRel}/${dirName}` : dirName;

  const safeName = sanitizeAssetFileName(fileName);
  const base = `${Date.now()}-${safeName}`;
  const lastDot = base.lastIndexOf(".");
  const stem = lastDot > 0 ? base.slice(0, lastDot) : base;
  const ext = lastDot > 0 ? base.slice(lastDot) : "";

  let seq = 0;
  let finalName = base;
  while (await storage.getBrowserEntry(ws.id, `${assetDirRel}/${finalName}`)) {
    seq += 1;
    finalName = `${stem}-${seq}${ext}`;
  }

  const assetRel = `${assetDirRel}/${finalName}`;
  const now = Date.now();
  const copy = new Uint8Array(bytes);
  const fingerprint = await computeFingerprint(copy);
  await ensureParentDirs(ws.id, assetRel, now);

  await storage.putBrowserEntry({
    key: storage.makeBrowserEntryKey(ws.id, assetRel),
    spaceId: ws.id,
    relPath: assetRel,
    kind: "file",
    bytes: copy,
    mime: mimeFromName(finalName),
    fingerprint,
    size: copy.byteLength,
    updatedAt: now,
  });

  const savedVirtualPath = toVirtualPath(ws, assetRel);
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const ab = copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) as ArrayBuffer;
    const url = URL.createObjectURL(new Blob([ab], { type: mimeFromName(finalName) }));
    const old = blobUrlCache.get(savedVirtualPath);
    if (old && old !== url) URL.revokeObjectURL(old);
    blobUrlCache.set(savedVirtualPath, url);
  }

  emitDirChangedLocal(ws, parentRel);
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
      const relPath = toRelPath(wsSnapshot, norm);
      if (!relPath) return "";
      const entry = await storage.getBrowserEntry(wsSnapshot.id, relPath);
      if (activeWs !== wsSnapshot || !entry || entry.kind !== "file") return "";
      const bytes =
        entry.bytes ?? (entry.content !== undefined ? textToBytes(entry.content, "LF") : null);
      if (!bytes) return "";
      const mime = entry.mime || mimeFromName(baseNameOf(relPath));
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

async function readImageBase64(path: string): Promise<{ mime: string; base64: string }> {
  const ws = requireActive();
  const relPath = toRelPath(ws, path);
  if (!relPath) throw new Error("[MISSING] 图片路径无效");
  const entry = await storage.getBrowserEntry(ws.id, relPath);
  if (!entry || entry.kind !== "file") throw new Error("[MISSING] 图片不存在或已被移除");
  const bytes =
    entry.bytes ??
    (entry.content !== undefined ? textToBytes(entry.content, "LF") : new Uint8Array(0));
  const mime = entry.mime || mimeFromName(baseNameOf(relPath));
  return { mime, base64: bytesToBase64(bytes) };
}

async function importFilesToWorkspace(files: File[], targetDir?: string): Promise<string[]> {
  const ws = requireActive();
  const normDir = normalizeVirtualPath(targetDir || ws.rootPath);
  const dirRel = toRelPath(ws, normDir);

  const created: string[] = [];
  for (const file of files) {
    const rawName = file.name.trim() || "imported.md";
    if (!hasExt(rawName, DOC_EXTS)) continue;
    const dot = rawName.lastIndexOf(".");
    const stem = dot > 0 ? rawName.slice(0, dot) : rawName;
    const ext = dot > 0 ? rawName.slice(dot) : ".md";
    let candidate = rawName;
    let seq = 1;
    while (await storage.getBrowserEntry(ws.id, dirRel ? `${dirRel}/${candidate}` : candidate)) {
      candidate = `${stem}-${seq}${ext}`;
      seq += 1;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const decoded = decodeBytes(bytes);
    const eol: "LF" | "CRLF" = decoded.text.includes("\r\n") ? "CRLF" : "LF";
    const content = decoded.text.replace(/\r\n/g, "\n");
    const fingerprint = await computeFingerprint(bytes);
    const relPath = dirRel ? `${dirRel}/${candidate}` : candidate;
    const now = Date.now();
    await ensureParentDirs(ws.id, relPath, now);

    await storage.putBrowserEntry({
      key: storage.makeBrowserEntryKey(ws.id, relPath),
      spaceId: ws.id,
      relPath,
      kind: "file",
      content,
      eol,
      encoding: decoded.encoding,
      fingerprint,
      size: bytes.byteLength,
      updatedAt: now,
    });
    created.push(toVirtualPath(ws, relPath));
  }

  if (created.length) emitDirChangedLocal(ws, dirRel);
  return created;
}

// ---------- 外部变更与指纹 ----------
function watchFile(path: string): void {
  if (!activeWs || !path) return;
  const norm = normalizeVirtualPath(path);
  if (watchedFiles.has(norm)) return;
  let relPath: string;
  try {
    relPath = toRelPath(activeWs, norm);
  } catch {
    return;
  }
  if (!relPath) return;
  const entry: WatchedEntry = {
    path: norm,
    relPath,
    fingerprint: "",
    lastModified: 0,
    missing: false,
  };
  watchedFiles.set(norm, entry);
  const ws = activeWs;
  void storage
    .getBrowserEntry(ws.id, relPath)
    .then((rec) => {
      if (activeWs !== ws || watchedFiles.get(norm) !== entry) return;
      if (!rec || rec.kind !== "file") {
        entry.missing = true;
        return;
      }
      entry.lastModified = rec.updatedAt;
      entry.fingerprint = rec.fingerprint ?? "";
      entry.missing = false;
    })
    .catch(() => {});
}

function unwatchFile(path: string): void {
  watchedFiles.delete(normalizeVirtualPath(path));
}

function onExternalFileChanged(cb: (ev: ProviderExternalChangeEvent) => void): () => void {
  externalFileListeners.add(cb);
  return () => externalFileListeners.delete(cb);
}

function onExternalDirChanged(cb: (dirs: string[]) => void): () => void {
  externalDirListeners.add(cb);
  return () => externalDirListeners.delete(cb);
}

async function statFileFingerprint(path: string): Promise<FileFingerprintResp | null> {
  if (!activeWs) return null;
  let relPath: string;
  try {
    relPath = toRelPath(activeWs, path);
  } catch {
    return null;
  }
  if (!relPath) return null;
  const entry = await storage.getBrowserEntry(activeWs.id, relPath);
  if (!entry || entry.kind !== "file") {
    return { exists: false, tooLarge: false, diskBytes: 0, fingerprint: null };
  }
  if (entry.size > MAX_FILE_BYTES) {
    return { exists: true, tooLarge: true, diskBytes: entry.size, fingerprint: null };
  }
  const fp =
    entry.fingerprint ||
    (entry.bytes
      ? await computeFingerprint(entry.bytes)
      : await computeFingerprint(textToBytes(entry.content ?? "", entry.eol ?? "LF")));
  return {
    exists: true,
    tooLarge: false,
    diskBytes: entry.size,
    fingerprint: fp,
  };
}

async function checkWatchedFiles(): Promise<void> {
  if (!activeWs || !watchedFiles.size) return;
  const ws = activeWs;
  for (const entry of Array.from(watchedFiles.values())) {
    if (activeWs !== ws) return;
    const rec = await storage.getBrowserEntry(ws.id, entry.relPath).catch(() => null);
    if (activeWs !== ws) return;
    if (!rec || rec.kind !== "file") {
      if (!entry.missing) {
        entry.missing = true;
        entry.fingerprint = "";
        const ev: ProviderExternalChangeEvent = {
          path: entry.path,
          kind: "removed",
          timestamp: Date.now(),
        };
        for (const cb of externalFileListeners) cb(ev);
      }
      continue;
    }
    const fp = rec.fingerprint ?? "";
    const internal = internalWriteState.get(entry.path);
    if (internal && internal.fingerprint === fp && internal.updatedAt === rec.updatedAt) {
      entry.fingerprint = fp;
      entry.lastModified = rec.updatedAt;
      entry.missing = false;
      continue;
    }
    if (entry.missing || (entry.fingerprint && fp && fp !== entry.fingerprint)) {
      entry.missing = false;
      entry.fingerprint = fp;
      entry.lastModified = rec.updatedAt;
      revokeCachedBlobUrls(entry.path);
      const ev: ProviderExternalChangeEvent = {
        path: entry.path,
        kind: "modified",
        timestamp: rec.updatedAt,
      };
      for (const cb of externalFileListeners) cb(ev);
    } else if (!entry.fingerprint && fp) {
      entry.fingerprint = fp;
      entry.lastModified = rec.updatedAt;
    }
  }
}

// ---------- 版本时光机 ----------
async function historyList(docPath: string): Promise<ProviderHistorySnapMeta[]> {
  if (!activeWs) return [];
  try {
    const relPath = toRelPath(activeWs, docPath);
    if (!relPath) return [];
    return await storage.historyList(historyKey(activeWs.id, relPath));
  } catch {
    return [];
  }
}

async function historyRead(docPath: string, ts: number): Promise<string> {
  const ws = requireActive();
  const relPath = toRelPath(ws, docPath);
  if (!relPath) throw new Error("文档路径无效");
  return storage.historyRead(historyKey(ws.id, relPath), ts);
}

async function historySnap(
  docPath: string,
  content: string,
  kind?: "doc" | "backup",
): Promise<"saved" | "unchanged"> {
  if (!activeWs) return "unchanged";
  const relPath = toRelPath(activeWs, docPath);
  if (!relPath) return "unchanged";
  const status = await storage.historySnap(historyKey(activeWs.id, relPath), content, { kind });
  return status === "saved" ? "saved" : "unchanged";
}

async function historyClear(docPath: string): Promise<void> {
  if (!activeWs) return;
  const relPath = toRelPath(activeWs, docPath);
  if (!relPath) return;
  await storage.historyClear(historyKey(activeWs.id, relPath));
}

// ---------- 导出到本地文件夹 ----------
export async function exportActiveBrowserWorkspaceToLocalFolder(): Promise<{
  fileCount: number;
  dirName: string;
} | null> {
  const ws = requireActive();
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: "readwrite" }) => Promise<FileSystemDirectoryHandle>;
    }
  ).showDirectoryPicker;
  if (typeof picker !== "function") {
    throw new Error("当前浏览器不支持导出到本地文件夹，请使用桌面版 Chrome 或 Edge");
  }

  let rootHandle: FileSystemDirectoryHandle;
  try {
    rootHandle = await picker({ mode: "readwrite" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return null;
    throw err;
  }

  const entries = await storage.listBrowserEntries(ws.id);
  const ensureDir = async (relDir: string): Promise<FileSystemDirectoryHandle> => {
    let cur = rootHandle;
    if (!relDir) return cur;
    for (const seg of relDir.split("/")) {
      cur = await cur.getDirectoryHandle(seg, { create: true });
    }
    return cur;
  };

  let fileCount = 0;
  for (const entry of entries) {
    if (entry.kind === "dir") {
      await ensureDir(entry.relPath);
      continue;
    }
    const parentHandle = await ensureDir(parentRelOf(entry.relPath));
    const fh = await parentHandle.getFileHandle(baseNameOf(entry.relPath), { create: true });
    const writable = await fh.createWritable();
    const bytes = entry.bytes ?? textToBytes(entry.content ?? "", entry.eol ?? "LF");
    await writable.write(bytes as unknown as BufferSource);
    await writable.close();
    fileCount += 1;
  }

  return { fileCount, dirName: rootHandle.name };
}

export const browserWorkspaceProvider: WorkspaceProvider = {
  kind: "browser",
  getActiveWorkspace: () => (activeWs ? makeMeta(activeWs) : null),
  isReadOnly: () => false,
  deactivate,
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
