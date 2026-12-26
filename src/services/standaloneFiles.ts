// PWA 单文件句柄管理服务（支持 file_handlers launchQueue 与无工作区拖放单文件读写、SHA-1 防覆盖与外部变更检测）

import { MAX_FILE_BYTES, outputBytes } from "../ui/largeFile";
import * as webFs from "./webFs";
import type { FileFingerprintResp } from "./workspaceProvider";

export const STANDALONE_PREFIX = "/__single__/";
const STANDALONE_PATH_RE = /^\/__single__\/[^/]+\/.+/;

/** 判断路径是否为单文件模式生成的虚拟路径 */
export function isStandaloneFilePath(path: string | null | undefined): boolean {
  if (!path) return false;
  return STANDALONE_PATH_RE.test(path.replace(/\\/g, "/"));
}

interface StandaloneEntry {
  id: string;
  path: string;
  handle: FileSystemFileHandle;
  observer: FileSystemObserver | null;
}

interface StandaloneWatchEntry {
  path: string;
  lastModified: number;
  fingerprint: string;
  missing: boolean;
}

const entries = new Map<string, StandaloneEntry>();
const watchedFiles = new Map<string, StandaloneWatchEntry>();
const internalWriteState = new Map<string, { fingerprint: string; lastModified: number }>();
const externalListeners = new Set<(ev: webFs.WebExternalChangeEvent) => void>();
let observerTimer: number | undefined;
let checkInFlight = false;

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

function genId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/]+/g, "_")
    .replace(/\0/g, "");
  return cleaned || "untitled.md";
}

function isNotFoundError(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && (err as { name?: string }).name === "NotFoundError",
  );
}

async function ensureFilePermission(
  handle: FileSystemFileHandle,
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

function emitExternal(ev: webFs.WebExternalChangeEvent): void {
  for (const cb of externalListeners) cb(ev);
}

function stopEntryObserver(entry: StandaloneEntry): void {
  try {
    entry.observer?.disconnect();
  } catch {
    // 忽略关闭异常
  }
  entry.observer = null;
}

function startEntryObserver(entry: StandaloneEntry): void {
  stopEntryObserver(entry);
  if (typeof window === "undefined" || typeof window.FileSystemObserver !== "function") return;
  try {
    const observer = new window.FileSystemObserver(() => {
      if (observerTimer !== undefined) window.clearTimeout(observerTimer);
      observerTimer = window.setTimeout(() => {
        observerTimer = undefined;
        void checkWatchedFiles();
      }, 180);
    });
    void observer.observe(entry.handle).catch(() => {
      // 不支持单文件监听时静默降级为聚焦/切标签检测
    });
    entry.observer = observer;
  } catch {
    // 静默降级
  }
}

/**
 * 注册一个单文件句柄：
 * 1. 若命中当前激活的本地工作区，直接返回工作区路径（保留目录树与相对图片）；
 * 2. 若已注册同一文件句柄，复用原虚拟路径避免重复开标签；
 * 3. 否则分配临时 `/__single__/<id>/<name>` 路径。
 */
export async function registerStandaloneFileHandle(
  handle: FileSystemFileHandle,
): Promise<{ path: string; standalone: boolean }> {
  const ws = webFs.getActiveWorkspace();
  if (ws && typeof ws.handle.resolve === "function") {
    try {
      const rel = await ws.handle.resolve(handle);
      if (Array.isArray(rel) && rel.length > 0) {
        return { path: `${normalizePath(ws.rootPath)}/${rel.join("/")}`, standalone: false };
      }
    } catch {
      // resolve 失败时退回单文件模式
    }
  }

  for (const entry of entries.values()) {
    try {
      if (
        typeof entry.handle.isSameEntry === "function" &&
        (await entry.handle.isSameEntry(handle))
      ) {
        entry.handle = handle;
        return { path: entry.path, standalone: true };
      }
    } catch {
      // 跳过已失效句柄
    }
  }

  const id = genId();
  const safeName = sanitizeFileName(handle.name);
  const path = `${STANDALONE_PREFIX}${id}/${safeName}`;
  entries.set(path, { id, path, handle, observer: null });
  return { path, standalone: true };
}

export function unregisterStandaloneFile(path: string): void {
  const norm = normalizePath(path);
  const entry = entries.get(norm);
  if (entry) {
    stopEntryObserver(entry);
    entries.delete(norm);
  }
  watchedFiles.delete(norm);
  internalWriteState.delete(norm);
}

export async function readTextFile(
  path: string,
  opts: { smallOnly?: boolean } = {},
): Promise<webFs.WebReadFileResp> {
  const norm = normalizePath(path);
  const entry = entries.get(norm);
  if (!entry) {
    throw new Error("[MISSING] 该单文件句柄已失效，请重新打开文件");
  }
  const perm = await ensureFilePermission(entry.handle, "read", true);
  if (perm !== "granted") {
    throw new Error("未获得该文件的读取权限，请在浏览器提示中允许访问");
  }

  let file: File;
  try {
    file = await entry.handle.getFile();
  } catch (err) {
    if (isNotFoundError(err)) throw new Error("[MISSING] 文件不存在或已被移动");
    throw err;
  }

  if (file.size > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过 10 MB，请先拆分再打开");
  }
  if (opts.smallOnly && file.size >= 2_000_000) {
    throw new Error("[LARGE_FILE] 请手动打开这篇大文件");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const { text, encoding, hadErrors } = webFs.decodeBytes(bytes);
  const eol: "LF" | "CRLF" = text.includes("\r\n") ? "CRLF" : "LF";
  const content = text.replace(/\r\n/g, "\n");
  const fingerprint = await webFs.computeFingerprint(bytes);

  const existingWatch = watchedFiles.get(norm);
  if (existingWatch) {
    existingWatch.lastModified = file.lastModified;
    existingWatch.fingerprint = fingerprint;
    existingWatch.missing = false;
  }

  return {
    diskBytes: file.size,
    path: norm,
    name: file.name || entry.handle.name,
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
    saveMode?: webFs.WebSaveMode;
    expectedFingerprint?: string | null;
    allowCreate?: boolean;
    createOnly?: boolean;
  } = {},
): Promise<webFs.WebWriteFileResp> {
  const norm = normalizePath(path);
  const entry = entries.get(norm);
  if (!entry) {
    throw new Error("[MISSING] 原文件句柄已失效，请另存为到工作区");
  }
  const { saveMode = "manual", expectedFingerprint = null } = opts;

  const perm = await ensureFilePermission(entry.handle, "readwrite", saveMode === "manual");
  if (perm !== "granted") {
    throw new Error("未获得该文件的写入权限，请按 Ctrl+S 手动保存并允许写入");
  }

  let existingBytes: Uint8Array;
  try {
    const file = await entry.handle.getFile();
    existingBytes = new Uint8Array(await file.arrayBuffer());
  } catch (err) {
    if (isNotFoundError(err)) throw new Error("[MISSING] 原文件已被移动或删除");
    throw err;
  }

  const diskFp = await webFs.computeFingerprint(existingBytes);
  if (expectedFingerprint && diskFp !== expectedFingerprint) {
    throw new Error("[CONFLICT] 磁盘上的文件已被外部修改，请先核对再保存");
  }

  const size = outputBytes(content, eol);
  const normalizedText = content.replace(/\r?\n/g, eol === "CRLF" ? "\r\n" : "\n");
  const outBytes = new TextEncoder().encode(normalizedText);
  const newFingerprint = await webFs.computeFingerprint(outBytes);

  const writable = await entry.handle.createWritable();
  await writable.write(outBytes);
  await writable.close();

  const updatedFile = await entry.handle.getFile().catch(() => null);
  const lastModified = updatedFile?.lastModified ?? Date.now();
  internalWriteState.set(norm, { fingerprint: newFingerprint, lastModified });
  const watch = watchedFiles.get(norm);
  if (watch) {
    watch.fingerprint = newFingerprint;
    watch.lastModified = lastModified;
    watch.missing = false;
  }

  return {
    fingerprint: newFingerprint,
    diskBytes: size,
    snapshotStatus: "skipped",
    snapshotError: null,
  };
}

export function watchFile(path: string): void {
  const norm = normalizePath(path);
  const entry = entries.get(norm);
  if (!entry || watchedFiles.has(norm)) return;
  const watch: StandaloneWatchEntry = {
    path: norm,
    lastModified: 0,
    fingerprint: "",
    missing: false,
  };
  watchedFiles.set(norm, watch);
  startEntryObserver(entry);
  void entry.handle
    .getFile()
    .then(async (file) => {
      if (watchedFiles.get(norm) !== watch) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      watch.lastModified = file.lastModified;
      watch.fingerprint = await webFs.computeFingerprint(bytes);
    })
    .catch(() => {
      // 注册监听时读取失败暂不误报
    });
}

export function unwatchFile(path: string): void {
  const norm = normalizePath(path);
  const entry = entries.get(norm);
  if (entry) stopEntryObserver(entry);
  watchedFiles.delete(norm);
}

export function onExternalFileChanged(cb: (ev: webFs.WebExternalChangeEvent) => void): () => void {
  externalListeners.add(cb);
  return () => externalListeners.delete(cb);
}

export async function statFileFingerprint(path: string): Promise<FileFingerprintResp | null> {
  const norm = normalizePath(path);
  const entry = entries.get(norm);
  if (!entry) return null;
  try {
    const file = await entry.handle.getFile();
    if (file.size > MAX_FILE_BYTES) {
      return { exists: true, tooLarge: true, diskBytes: file.size, fingerprint: null };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const fingerprint = await webFs.computeFingerprint(bytes);
    return { exists: true, tooLarge: false, diskBytes: file.size, fingerprint };
  } catch (err) {
    if (isNotFoundError(err)) {
      return { exists: false, tooLarge: false, diskBytes: 0, fingerprint: null };
    }
    return null;
  }
}

export async function checkWatchedFiles(): Promise<void> {
  if (!watchedFiles.size || checkInFlight) return;
  checkInFlight = true;
  try {
    for (const [norm, watch] of Array.from(watchedFiles.entries())) {
      const entry = entries.get(norm);
      if (!entry) continue;
      try {
        const file = await entry.handle.getFile();
        if (watch.missing) {
          watch.missing = false;
          const bytes = new Uint8Array(await file.arrayBuffer());
          const fp = await webFs.computeFingerprint(bytes);
          watch.lastModified = file.lastModified;
          watch.fingerprint = fp;
          emitExternal({ path: watch.path, kind: "modified", timestamp: Date.now() });
          continue;
        }
        if (watch.lastModified && file.lastModified === watch.lastModified) continue;
        const bytes = new Uint8Array(await file.arrayBuffer());
        const fp = await webFs.computeFingerprint(bytes);
        const internal = internalWriteState.get(norm);
        watch.lastModified = file.lastModified;
        if (internal && internal.fingerprint === fp) {
          watch.fingerprint = fp;
          continue;
        }
        if (watch.fingerprint && watch.fingerprint !== fp) {
          watch.fingerprint = fp;
          emitExternal({ path: watch.path, kind: "modified", timestamp: Date.now() });
        } else if (!watch.fingerprint) {
          watch.fingerprint = fp;
        }
      } catch (err) {
        if (isNotFoundError(err) && !watch.missing) {
          watch.missing = true;
          emitExternal({ path: watch.path, kind: "removed", timestamp: Date.now() });
        }
      }
    }
  } finally {
    checkInFlight = false;
  }
}

export function _resetStandaloneFilesForTests(): void {
  if (observerTimer !== undefined && typeof window !== "undefined") {
    window.clearTimeout(observerTimer);
    observerTimer = undefined;
  }
  for (const entry of entries.values()) {
    stopEntryObserver(entry);
  }
  entries.clear();
  watchedFiles.clear();
  internalWriteState.clear();
  externalListeners.clear();
  checkInFlight = false;
}
