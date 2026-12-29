// PWA IndexedDB 持久层：保存工作区句柄/配置、版本时光机快照与崩溃草稿
// 在无 IndexedDB 环境（如 jsdom 单测）下自动退化为内存存储

import { APP_ID } from "../appInfo";
import type {
  GiteeWorkspaceConfig,
  GitHubWorkspaceConfig,
  WebDavWorkspaceConfig,
} from "./workspaceProvider";

export type { GiteeWorkspaceConfig, GitHubWorkspaceConfig, WebDavWorkspaceConfig };

export interface LocalWorkspaceRecord {
  id: string;
  kind?: "local";
  name: string;
  rootPath: string;
  handle: FileSystemDirectoryHandle;
  updatedAt: number;
}

export interface GitHubWorkspaceRecord {
  id: string;
  kind: "github";
  name: string;
  rootPath: string;
  github: GitHubWorkspaceConfig;
  updatedAt: number;
}

export interface GiteeWorkspaceRecord {
  id: string;
  kind: "gitee";
  name: string;
  rootPath: string;
  gitee: GiteeWorkspaceConfig;
  updatedAt: number;
}

export interface WebDavWorkspaceRecord {
  id: string;
  kind: "webdav";
  name: string;
  rootPath: string;
  webdav: WebDavWorkspaceConfig;
  updatedAt: number;
}

export interface BrowserWorkspaceRecord {
  id: string;
  kind: "browser";
  name: string;
  rootPath: string;
  updatedAt: number;
}

export interface BrowserEntryRecord {
  /** `${spaceId}:${relPath}`，relPath 为不带首尾斜杠的相对路径 */
  key: string;
  spaceId: string;
  relPath: string;
  kind: "dir" | "file";
  content?: string;
  bytes?: Uint8Array;
  mime?: string;
  eol?: "LF" | "CRLF";
  encoding?: string;
  fingerprint?: string;
  size: number;
  updatedAt: number;
}

export type WorkspaceRecord =
  | LocalWorkspaceRecord
  | BrowserWorkspaceRecord
  | GitHubWorkspaceRecord
  | GiteeWorkspaceRecord
  | WebDavWorkspaceRecord;

export interface HistorySnapRecord {
  id?: number;
  docKey: string;
  ts: number;
  size: number;
  content: string;
  kind: "doc" | "backup";
}

export interface HistorySnapMeta {
  ts: number;
  size: number;
}

export interface StoredDraftRecord {
  id: string;
  path: string | null;
  content: string;
  savedAt: number;
  baseFingerprint?: string | null;
}

const DB_NAME = `${APP_ID}-pwa`;
const DB_VERSION = 2;
const STORE_WORKSPACES = "workspaces";
const STORE_META = "meta";
const STORE_HISTORY = "history";
const STORE_DRAFTS = "drafts";
const STORE_BROWSER_ENTRIES = "browser_entries";

const META_LAST_WS_ID = "lastWorkspaceId";
const META_WELCOME_SEEDED = "welcomeWorkspaceSeeded";
const HISTORY_MAX_COUNT = 50;
const HISTORY_AUTO_THROTTLE_MS = 60_000;

const byteLen = (s: string): number => new TextEncoder().encode(s).length;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WORKSPACES)) {
        db.createObjectStore(STORE_WORKSPACES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        const hist = db.createObjectStore(STORE_HISTORY, { keyPath: "id", autoIncrement: true });
        hist.createIndex("by_docKey", "docKey", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_BROWSER_ENTRIES)) {
        const entries = db.createObjectStore(STORE_BROWSER_ENTRIES, { keyPath: "key" });
        entries.createIndex("by_spaceId", "spaceId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("无法打开本地数据库 IndexedDB"));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("数据库操作失败"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("数据库事务失败"));
    tx.onabort = () => reject(tx.error ?? new Error("数据库事务已中止"));
  });
}

// ---------- 无 IndexedDB 环境内存回退 ----------
const memWorkspaces = new Map<string, WorkspaceRecord>();
const memMeta = new Map<string, unknown>();
const memHistory: HistorySnapRecord[] = [];
let memHistorySeq = 1;
const memDrafts = new Map<string, StoredDraftRecord>();
const memBrowserEntries = new Map<string, BrowserEntryRecord>();

function cloneBrowserEntry(rec: BrowserEntryRecord): BrowserEntryRecord {
  return rec.bytes ? { ...rec, bytes: new Uint8Array(rec.bytes) } : { ...rec };
}

export function _resetMemoryStorageForTests(): void {
  memWorkspaces.clear();
  memMeta.clear();
  memHistory.length = 0;
  memHistorySeq = 1;
  memDrafts.clear();
  memBrowserEntries.clear();
}

// ---------- 工作区句柄持久化 ----------
export async function saveWorkspaceRecord(record: WorkspaceRecord): Promise<void> {
  if (!hasIndexedDb()) {
    memWorkspaces.set(record.id, record);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_WORKSPACES, "readwrite");
  tx.objectStore(STORE_WORKSPACES).put(record);
  await txDone(tx);
}

export async function listWorkspaceRecords(): Promise<WorkspaceRecord[]> {
  if (!hasIndexedDb()) {
    return [...memWorkspaces.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }
  const db = await openDb();
  const tx = db.transaction(STORE_WORKSPACES, "readonly");
  const rows = (await reqToPromise(tx.objectStore(STORE_WORKSPACES).getAll())) as WorkspaceRecord[];
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getWorkspaceRecord(id: string): Promise<WorkspaceRecord | null> {
  if (!hasIndexedDb()) {
    return memWorkspaces.get(id) ?? null;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_WORKSPACES, "readonly");
  const row = (await reqToPromise(tx.objectStore(STORE_WORKSPACES).get(id))) as
    | WorkspaceRecord
    | undefined;
  return row ?? null;
}

export async function deleteWorkspaceRecord(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memWorkspaces.delete(id);
    if (memMeta.get(META_LAST_WS_ID) === id) memMeta.delete(META_LAST_WS_ID);
    return;
  }
  const db = await openDb();
  const tx = db.transaction([STORE_WORKSPACES, STORE_META], "readwrite");
  tx.objectStore(STORE_WORKSPACES).delete(id);
  const metaStore = tx.objectStore(STORE_META);
  const meta = (await reqToPromise(metaStore.get(META_LAST_WS_ID))) as
    | { value?: string }
    | undefined;
  if (meta?.value === id) metaStore.delete(META_LAST_WS_ID);
  await txDone(tx);
}

export async function setLastWorkspaceId(id: string | null): Promise<void> {
  if (!hasIndexedDb()) {
    if (id === null) memMeta.delete(META_LAST_WS_ID);
    else memMeta.set(META_LAST_WS_ID, id);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_META, "readwrite");
  const store = tx.objectStore(STORE_META);
  if (id === null) store.delete(META_LAST_WS_ID);
  else store.put({ key: META_LAST_WS_ID, value: id });
  await txDone(tx);
}

export async function getLastWorkspaceRecord(): Promise<WorkspaceRecord | null> {
  if (!hasIndexedDb()) {
    const id = memMeta.get(META_LAST_WS_ID);
    return typeof id === "string" ? (memWorkspaces.get(id) ?? null) : null;
  }
  const db = await openDb();
  const tx = db.transaction([STORE_META, STORE_WORKSPACES], "readonly");
  const meta = (await reqToPromise(tx.objectStore(STORE_META).get(META_LAST_WS_ID))) as
    | { value?: string }
    | undefined;
  if (!meta?.value) return null;
  const ws = (await reqToPromise(tx.objectStore(STORE_WORKSPACES).get(meta.value))) as
    | WorkspaceRecord
    | undefined;
  return ws ?? null;
}

export async function isWelcomeWorkspaceSeeded(): Promise<boolean> {
  if (!hasIndexedDb()) {
    return memMeta.get(META_WELCOME_SEEDED) === true;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_META, "readonly");
  const row = (await reqToPromise(tx.objectStore(STORE_META).get(META_WELCOME_SEEDED))) as
    | { value?: boolean }
    | undefined;
  return row?.value === true;
}

export async function markWelcomeWorkspaceSeeded(seeded = true): Promise<void> {
  if (!hasIndexedDb()) {
    if (seeded) memMeta.set(META_WELCOME_SEEDED, true);
    else memMeta.delete(META_WELCOME_SEEDED);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_META, "readwrite");
  const store = tx.objectStore(STORE_META);
  if (seeded) store.put({ key: META_WELCOME_SEEDED, value: true });
  else store.delete(META_WELCOME_SEEDED);
  await txDone(tx);
}

// ---------- 版本时光机（History） ----------
async function getHistoryRowsForKey(docKey: string): Promise<HistorySnapRecord[]> {
  if (!hasIndexedDb()) {
    return memHistory.filter((r) => r.docKey === docKey).sort((a, b) => b.ts - a.ts);
  }
  const db = await openDb();
  const tx = db.transaction(STORE_HISTORY, "readonly");
  const idx = tx.objectStore(STORE_HISTORY).index("by_docKey");
  const rows = (await reqToPromise(idx.getAll(docKey))) as HistorySnapRecord[];
  return rows.sort((a, b) => b.ts - a.ts);
}

export async function historyList(docKey: string): Promise<HistorySnapMeta[]> {
  const rows = await getHistoryRowsForKey(docKey);
  return rows.map((r) => ({ ts: r.ts, size: r.size }));
}

export async function historyRead(docKey: string, ts: number): Promise<string> {
  const rows = await getHistoryRowsForKey(docKey);
  const found = rows.find((r) => r.ts === ts);
  if (!found) throw new Error("未找到指定的历史快照");
  return found.content;
}

export async function historySnap(
  docKey: string,
  content: string,
  opts: { kind?: "doc" | "backup"; throttle?: boolean; now?: number } = {},
): Promise<"saved" | "unchanged" | "throttled"> {
  const kind = opts.kind ?? "doc";
  const now = opts.now ?? Date.now();
  const existing = await getHistoryRowsForKey(docKey);
  const latest = existing[0];

  if (kind !== "backup" && latest) {
    if (latest.content === content) return "unchanged";
    if (opts.throttle && now - latest.ts < HISTORY_AUTO_THROTTLE_MS) return "throttled";
  }

  // 确保同毫秒连续快照时间戳严格递增
  const ts = latest && now <= latest.ts ? latest.ts + 1 : now;
  const record: HistorySnapRecord = {
    docKey,
    ts,
    size: byteLen(content),
    content,
    kind,
  };

  if (!hasIndexedDb()) {
    record.id = memHistorySeq++;
    memHistory.push(record);
    const all = memHistory.filter((r) => r.docKey === docKey).sort((a, b) => b.ts - a.ts);
    if (all.length > HISTORY_MAX_COUNT) {
      const dropIds = new Set(all.slice(HISTORY_MAX_COUNT).map((r) => r.id));
      for (let i = memHistory.length - 1; i >= 0; i--) {
        if (dropIds.has(memHistory[i].id)) memHistory.splice(i, 1);
      }
    }
    return "saved";
  }

  const db = await openDb();
  const tx = db.transaction(STORE_HISTORY, "readwrite");
  const store = tx.objectStore(STORE_HISTORY);
  store.add(record);
  if (existing.length + 1 > HISTORY_MAX_COUNT) {
    for (const old of existing.slice(HISTORY_MAX_COUNT - 1)) {
      if (old.id !== undefined) store.delete(old.id);
    }
  }
  await txDone(tx);
  return "saved";
}

export async function historyClear(docKey: string): Promise<void> {
  if (!hasIndexedDb()) {
    for (let i = memHistory.length - 1; i >= 0; i--) {
      if (memHistory[i].docKey === docKey) memHistory.splice(i, 1);
    }
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_HISTORY, "readwrite");
  const store = tx.objectStore(STORE_HISTORY);
  const idx = store.index("by_docKey");
  const rows = (await reqToPromise(idx.getAll(docKey))) as HistorySnapRecord[];
  for (const r of rows) {
    if (r.id !== undefined) store.delete(r.id);
  }
  await txDone(tx);
}

/** 重命名文件或目录后迁移 IndexedDB 中的历史快照 docKey */
export async function migrateHistory(
  wsId: string,
  fromRel: string,
  toRel: string,
  isDir: boolean,
): Promise<void> {
  const fromKey = `${wsId}:${fromRel}`;
  const toKey = `${wsId}:${toRel}`;
  const prefix = `${wsId}:${fromRel}/`;
  const remap = (docKey: string): string | null => {
    if (!isDir) return docKey === fromKey ? toKey : null;
    if (docKey === fromKey) return toKey;
    if (docKey.startsWith(prefix)) return `${wsId}:${toRel}/${docKey.slice(prefix.length)}`;
    return null;
  };

  if (!hasIndexedDb()) {
    for (const r of memHistory) {
      const next = remap(r.docKey);
      if (next) r.docKey = next;
    }
    return;
  }

  const db = await openDb();
  const tx = db.transaction(STORE_HISTORY, "readwrite");
  const store = tx.objectStore(STORE_HISTORY);
  const all = (await reqToPromise(store.getAll())) as HistorySnapRecord[];
  for (const r of all) {
    const next = remap(r.docKey);
    if (next) {
      store.put({ ...r, docKey: next });
    }
  }
  await txDone(tx);
}

// ---------- 崩溃草稿（Drafts） ----------
export async function draftSave(record: StoredDraftRecord): Promise<void> {
  if (!hasIndexedDb()) {
    memDrafts.set(record.id, { ...record });
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_DRAFTS, "readwrite");
  tx.objectStore(STORE_DRAFTS).put(record);
  await txDone(tx);
}

export async function draftClear(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memDrafts.delete(id);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_DRAFTS, "readwrite");
  tx.objectStore(STORE_DRAFTS).delete(id);
  await txDone(tx);
}

export async function draftList(): Promise<StoredDraftRecord[]> {
  if (!hasIndexedDb()) {
    return [...memDrafts.values()].sort((a, b) => b.savedAt - a.savedAt);
  }
  const db = await openDb();
  const tx = db.transaction(STORE_DRAFTS, "readonly");
  const rows = (await reqToPromise(tx.objectStore(STORE_DRAFTS).getAll())) as StoredDraftRecord[];
  return rows.sort((a, b) => b.savedAt - a.savedAt);
}

// ---------- 浏览器内工作区条目（Browser Entries） ----------
export function makeBrowserEntryKey(spaceId: string, relPath: string): string {
  return `${spaceId}:${relPath}`;
}

export async function listBrowserEntries(spaceId: string): Promise<BrowserEntryRecord[]> {
  if (!hasIndexedDb()) {
    const out: BrowserEntryRecord[] = [];
    for (const entry of memBrowserEntries.values()) {
      if (entry.spaceId === spaceId) out.push(cloneBrowserEntry(entry));
    }
    return out;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BROWSER_ENTRIES, "readonly");
  const idx = tx.objectStore(STORE_BROWSER_ENTRIES).index("by_spaceId");
  const rows = (await reqToPromise(idx.getAll(spaceId))) as BrowserEntryRecord[];
  return rows;
}

export async function getBrowserEntry(
  spaceId: string,
  relPath: string,
): Promise<BrowserEntryRecord | null> {
  const key = makeBrowserEntryKey(spaceId, relPath);
  if (!hasIndexedDb()) {
    const found = memBrowserEntries.get(key);
    return found ? cloneBrowserEntry(found) : null;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BROWSER_ENTRIES, "readonly");
  const row = (await reqToPromise(tx.objectStore(STORE_BROWSER_ENTRIES).get(key))) as
    | BrowserEntryRecord
    | undefined;
  return row ?? null;
}

export async function putBrowserEntry(entry: BrowserEntryRecord): Promise<void> {
  await putBrowserEntries([entry]);
}

export async function putBrowserEntries(entries: BrowserEntryRecord[]): Promise<void> {
  if (!entries.length) return;
  if (!hasIndexedDb()) {
    for (const entry of entries) {
      memBrowserEntries.set(entry.key, cloneBrowserEntry(entry));
    }
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BROWSER_ENTRIES, "readwrite");
  const store = tx.objectStore(STORE_BROWSER_ENTRIES);
  for (const entry of entries) {
    store.put(entry);
  }
  await txDone(tx);
}

export async function deleteBrowserEntryKeys(keys: string[]): Promise<void> {
  if (!keys.length) return;
  if (!hasIndexedDb()) {
    for (const key of keys) memBrowserEntries.delete(key);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BROWSER_ENTRIES, "readwrite");
  const store = tx.objectStore(STORE_BROWSER_ENTRIES);
  for (const key of keys) store.delete(key);
  await txDone(tx);
}

export async function deleteBrowserWorkspaceEntries(spaceId: string): Promise<void> {
  if (!hasIndexedDb()) {
    for (const [key, entry] of memBrowserEntries) {
      if (entry.spaceId === spaceId) memBrowserEntries.delete(key);
    }
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BROWSER_ENTRIES, "readwrite");
  const store = tx.objectStore(STORE_BROWSER_ENTRIES);
  const idx = store.index("by_spaceId");
  const keys = (await reqToPromise(idx.getAllKeys(spaceId))) as IDBValidKey[];
  for (const key of keys) store.delete(key);
  await txDone(tx);
}

export async function deleteHistoryByPrefix(docKeyPrefix: string): Promise<void> {
  if (!hasIndexedDb()) {
    for (let i = memHistory.length - 1; i >= 0; i--) {
      if (memHistory[i].docKey.startsWith(docKeyPrefix)) memHistory.splice(i, 1);
    }
    return;
  }
  const db = await openDb();
  const tx = db.transaction(STORE_HISTORY, "readwrite");
  const store = tx.objectStore(STORE_HISTORY);
  const all = (await reqToPromise(store.getAll())) as HistorySnapRecord[];
  for (const r of all) {
    if (r.docKey.startsWith(docKeyPrefix) && r.id !== undefined) {
      store.delete(r.id);
    }
  }
  await txDone(tx);
}
