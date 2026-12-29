// 统一工作区管理器：按 WorkspaceKind 分流到本地目录或云端提供者（GitHub / Gitee / WebDAV 等）

import * as browserFs from "./browserFs";
import * as giteeFs from "./giteeFs";
import * as githubFs from "./githubFs";
import * as standaloneFiles from "./standaloneFiles";
import * as storage from "./pwaStorage";
import * as webdavFs from "./webdavFs";
import * as webFs from "./webFs";
import { BUILTIN_WELCOME_DOCS, WELCOME_WORKSPACE_ID, WELCOME_WORKSPACE_NAME } from "../ui/welcome";
import type {
  ActiveWorkspaceMeta,
  GiteeWorkspaceConfig,
  GitHubWorkspaceConfig,
  ProviderExternalChangeEvent,
  ProviderSaveMode,
  RecentWorkspaceItem,
  WebDavWorkspaceConfig,
  WorkspaceKind,
  WorkspaceProvider,
} from "./workspaceProvider";

const providers: Record<WorkspaceKind, WorkspaceProvider> = {
  local: webFs.localWorkspaceProvider,
  browser: browserFs.browserWorkspaceProvider,
  github: githubFs.githubWorkspaceProvider,
  gitee: giteeFs.giteeWorkspaceProvider,
  webdav: webdavFs.webdavWorkspaceProvider,
};

let activeProvider: WorkspaceProvider = providers.local;
let pendingKind: WorkspaceKind | null = null;

function activateProvider(kind: WorkspaceKind): WorkspaceProvider {
  const next = providers[kind];
  if (activeProvider !== next) {
    activeProvider.deactivate();
    activeProvider = next;
  }
  pendingKind = null;
  return next;
}

export function getActiveWorkspace(): ActiveWorkspaceMeta | null {
  return activeProvider.getActiveWorkspace();
}

export function getActiveWorkspaceKind(): WorkspaceKind | null {
  return activeProvider.getActiveWorkspace()?.kind ?? null;
}

export function isWorkspaceReadOnly(): boolean {
  return activeProvider.isReadOnly();
}

export async function pickLocalFolder(): Promise<string | null> {
  const root = await webFs.pickWorkspaceFolder();
  if (root) activateProvider("local");
  return root;
}

export async function openDroppedDirectoryHandle(
  handle: FileSystemDirectoryHandle,
): Promise<string> {
  const root = await webFs.openDroppedDirectoryHandle(handle);
  activateProvider("local");
  return root;
}

export async function createBrowserWorkspace(name?: string): Promise<ActiveWorkspaceMeta> {
  const prev = activeProvider;
  const meta = await browserFs.createBrowserWorkspace(name);
  if (prev !== providers.browser) prev.deactivate();
  activeProvider = providers.browser;
  pendingKind = null;
  return meta;
}

export async function ensureWelcomeBrowserWorkspace(): Promise<ActiveWorkspaceMeta> {
  const prev = activeProvider;
  const meta = await browserFs.ensureWelcomeBrowserWorkspace(BUILTIN_WELCOME_DOCS, {
    id: WELCOME_WORKSPACE_ID,
    name: WELCOME_WORKSPACE_NAME,
  });
  if (prev !== providers.browser) prev.deactivate();
  activeProvider = providers.browser;
  pendingKind = null;
  return meta;
}

export async function exportBrowserWorkspaceToLocalFolder(): Promise<{
  fileCount: number;
  dirName: string;
} | null> {
  return browserFs.exportActiveBrowserWorkspaceToLocalFolder();
}

export async function connectGitHubWorkspace(
  config: GitHubWorkspaceConfig,
): Promise<ActiveWorkspaceMeta> {
  const prev = activeProvider;
  const meta = await githubFs.connectGitHubWorkspace(config);
  if (prev !== providers.github) prev.deactivate();
  activeProvider = providers.github;
  pendingKind = null;
  return meta;
}

export async function connectGiteeWorkspace(
  config: GiteeWorkspaceConfig,
): Promise<ActiveWorkspaceMeta> {
  const prev = activeProvider;
  const meta = await giteeFs.connectGiteeWorkspace(config);
  if (prev !== providers.gitee) prev.deactivate();
  activeProvider = providers.gitee;
  pendingKind = null;
  return meta;
}

export async function connectWebDavWorkspace(
  config: WebDavWorkspaceConfig,
): Promise<ActiveWorkspaceMeta> {
  const prev = activeProvider;
  const meta = await webdavFs.connectWebDavWorkspace(config);
  if (prev !== providers.webdav) prev.deactivate();
  activeProvider = providers.webdav;
  pendingKind = null;
  return meta;
}

export async function checkSavedWorkspace(): Promise<webFs.SavedWorkspaceCheck> {
  const record = await storage.getLastWorkspaceRecord().catch(() => null);
  if (!record) {
    const [seeded, existingRecords] = await Promise.all([
      storage.isWelcomeWorkspaceSeeded().catch(() => false),
      storage.listWorkspaceRecords().catch(() => []),
    ]);
    if (!seeded && existingRecords.length === 0) {
      const meta = await ensureWelcomeBrowserWorkspace();
      return { status: "granted", id: meta.id, name: meta.name, rootPath: meta.rootPath };
    }
    return { status: "none" };
  }
  if (record.kind === "browser") {
    const meta = await browserFs.openWorkspaceRecord(record);
    activateProvider("browser");
    return { status: "granted", id: meta.id, name: meta.name, rootPath: meta.rootPath };
  }
  if (record.kind === "github") {
    const res = await githubFs.checkSavedGitHubWorkspace(record);
    if (res.status === "granted") activateProvider("github");
    else if (res.status === "prompt") pendingKind = "github";
    return res;
  }
  if (record.kind === "gitee") {
    const res = await giteeFs.checkSavedGiteeWorkspace(record);
    if (res.status === "granted") activateProvider("gitee");
    else if (res.status === "prompt") pendingKind = "gitee";
    return res;
  }
  if (record.kind === "webdav") {
    const res = await webdavFs.checkSavedWebDavWorkspace(record);
    if (res.status === "granted") activateProvider("webdav");
    else if (res.status === "prompt") pendingKind = "webdav";
    return res;
  }
  const res = await webFs.checkSavedWorkspace();
  if (res.status === "granted") activateProvider("local");
  else if (res.status === "prompt") pendingKind = "local";
  return res;
}

export async function resumeSavedWorkspace(): Promise<string | null> {
  if (pendingKind === "github") {
    const root = await githubFs.resumeSavedGitHubWorkspace();
    if (root) activateProvider("github");
    return root;
  }
  if (pendingKind === "gitee") {
    const root = await giteeFs.resumeSavedGiteeWorkspace();
    if (root) activateProvider("gitee");
    return root;
  }
  if (pendingKind === "webdav") {
    const root = await webdavFs.resumeSavedWebDavWorkspace();
    if (root) activateProvider("webdav");
    return root;
  }
  const root = await webFs.resumeSavedWorkspace();
  if (root) activateProvider("local");
  return root;
}

export async function clearSavedWorkspaceSelection(): Promise<void> {
  pendingKind = null;
  githubFs.clearPendingGitHubWorkspace();
  giteeFs.clearPendingGiteeWorkspace();
  webdavFs.clearPendingWebDavWorkspace();
  await webFs.clearSavedWorkspaceSelection();
}

export async function listRecentWorkspaces(limit = 10): Promise<RecentWorkspaceItem[]> {
  const records = await storage.listWorkspaceRecords().catch(() => []);
  const fsSupported = webFs.isFsApiSupported();
  const visibleRecords = fsSupported
    ? records
    : records.filter((rec) => rec.kind && rec.kind !== "local");
  return visibleRecords.slice(0, Math.max(0, limit)).map((rec) => {
    if (rec.kind === "browser") {
      return {
        id: rec.id,
        kind: "browser" as const,
        name: rec.name,
        rootPath: rec.rootPath,
        readOnly: false,
        subtitle: "浏览器内 · 实时保存",
        updatedAt: rec.updatedAt,
      };
    }
    if (rec.kind === "github") {
      const repoPath = rec.github.subpath
        ? `${rec.github.owner}/${rec.github.repo}/${rec.github.subpath}`
        : `${rec.github.owner}/${rec.github.repo}`;
      return {
        id: rec.id,
        kind: "github" as const,
        name: repoPath,
        rootPath: rec.rootPath,
        readOnly: Boolean(rec.github.readOnly || !rec.github.token.trim()),
        subtitle: `${rec.github.owner}/${rec.github.repo} · ${rec.github.branch}`,
        updatedAt: rec.updatedAt,
      };
    }
    if (rec.kind === "gitee") {
      const repoPath = rec.gitee.subpath
        ? `${rec.gitee.owner}/${rec.gitee.repo}/${rec.gitee.subpath}`
        : `${rec.gitee.owner}/${rec.gitee.repo}`;
      return {
        id: rec.id,
        kind: "gitee" as const,
        name: repoPath,
        rootPath: rec.rootPath,
        readOnly: Boolean(rec.gitee.readOnly || !rec.gitee.token.trim()),
        subtitle: `${rec.gitee.owner}/${rec.gitee.repo} · ${rec.gitee.branch}`,
        updatedAt: rec.updatedAt,
      };
    }
    if (rec.kind === "webdav") {
      const name = webdavFs.makeWebDavDisplayName(rec.webdav);
      let subtitle = rec.webdav.url;
      try {
        const u = new URL(rec.webdav.url);
        subtitle = rec.webdav.username.trim() ? `${rec.webdav.username.trim()}@${u.host}` : u.host;
      } catch {
        // 保留原始 URL
      }
      return {
        id: rec.id,
        kind: "webdav" as const,
        name,
        rootPath: rec.rootPath,
        readOnly: Boolean(rec.webdav.readOnly),
        subtitle,
        updatedAt: rec.updatedAt,
      };
    }
    const name = (rec.handle?.name || rec.name || "workspace").trim();
    return {
      id: rec.id,
      kind: "local" as const,
      name,
      rootPath: rec.rootPath || `/${name}`,
      readOnly: false,
      updatedAt: rec.updatedAt,
    };
  });
}

export async function openRecentWorkspace(id: string): Promise<string | null> {
  const record = await storage.getWorkspaceRecord(id).catch(() => null);
  if (!record) {
    throw new Error("该历史工作区记录已失效");
  }
  if (record.kind === "browser") {
    const meta = await browserFs.openWorkspaceRecord(record);
    activateProvider("browser");
    return meta.rootPath;
  }
  if (record.kind === "github") {
    const root = await githubFs.openRecentGitHubWorkspace(id);
    activateProvider("github");
    return root;
  }
  if (record.kind === "gitee") {
    const root = await giteeFs.openRecentGiteeWorkspace(id);
    activateProvider("gitee");
    return root;
  }
  if (record.kind === "webdav") {
    const root = await webdavFs.openRecentWebDavWorkspace(id);
    activateProvider("webdav");
    return root;
  }
  if (!webFs.isFsApiSupported()) {
    throw new Error("当前浏览器不支持本地文件夹访问，请使用桌面版 Chrome 或 Edge");
  }
  const root = await webFs.openRecentWorkspace(id);
  if (root) activateProvider("local");
  return root;
}

export async function removeRecentWorkspace(id: string): Promise<void> {
  if (webFs.getPendingWorkspace()?.id === id) webFs.clearPendingLocalWorkspace();
  githubFs.clearPendingGitHubWorkspace(id);
  giteeFs.clearPendingGiteeWorkspace(id);
  webdavFs.clearPendingWebDavWorkspace(id);
  const record = await storage.getWorkspaceRecord(id).catch(() => null);
  if (record?.kind === "browser") {
    await browserFs.deleteBrowserWorkspace(id);
    if (
      activeProvider === providers.browser &&
      !browserFs.browserWorkspaceProvider.getActiveWorkspace()
    ) {
      activeProvider = providers.local;
    }
    return;
  }
  await storage.deleteWorkspaceRecord(id).catch(() => {});
}

// ---------- 文件与目录方法统一委托 ----------
export {
  isStandaloneFilePath,
  registerStandaloneFileHandle,
  unregisterStandaloneFile,
} from "./standaloneFiles";

export const listDir = (dir: string) => activeProvider.listDir(dir);
export const readTextFile = (path: string, opts?: { smallOnly?: boolean }) =>
  standaloneFiles.isStandaloneFilePath(path)
    ? standaloneFiles.readTextFile(path, opts)
    : activeProvider.readTextFile(path, opts);
export const writeTextFile = (
  path: string,
  content: string,
  eol: "LF" | "CRLF" = "LF",
  opts: {
    saveMode?: ProviderSaveMode;
    expectedFingerprint?: string | null;
    allowCreate?: boolean;
    createOnly?: boolean;
  } = {},
) =>
  standaloneFiles.isStandaloneFilePath(path)
    ? standaloneFiles.writeTextFile(path, content, eol, opts)
    : activeProvider.writeTextFile(path, content, eol, opts);
export const createFile = (dir: string, name: string) => activeProvider.createFile(dir, name);
export const createDir = (dir: string, name: string) => activeProvider.createDir(dir, name);
export const renameItem = (from: string, newName: string) =>
  activeProvider.renameItem(from, newName);
export const deleteItem = (path: string) => activeProvider.deleteItem(path);
export const searchWorkspace = (root: string, query: string, limit = 150) =>
  activeProvider.searchWorkspace(root, query, limit);
export const saveAsset = (
  docPath: string,
  fileName: string,
  bytes: Uint8Array,
  opts?: { assetDirMode?: "per-doc" | "shared"; assetDirName?: string },
) =>
  standaloneFiles.isStandaloneFilePath(docPath)
    ? Promise.reject(new Error("单文件模式无法保存本地图片，请打开所在文件夹后再插图"))
    : activeProvider.saveAsset(docPath, fileName, bytes, opts);
export const getCachedImageBlobUrl = (path: string) => activeProvider.getCachedImageBlobUrl(path);
export const getImageBlobUrl = (path: string) => activeProvider.getImageBlobUrl(path);
export const readImageBase64 = (path: string) => activeProvider.readImageBase64(path);
export const importFilesToWorkspace = (files: File[], targetDir?: string) =>
  activeProvider.importFilesToWorkspace(files, targetDir);
export const watchFile = (path: string) =>
  standaloneFiles.isStandaloneFilePath(path)
    ? standaloneFiles.watchFile(path)
    : activeProvider.watchFile(path);
export const unwatchFile = (path: string) =>
  standaloneFiles.isStandaloneFilePath(path)
    ? standaloneFiles.unwatchFile(path)
    : activeProvider.unwatchFile(path);
export const onExternalFileChanged = (cb: (ev: ProviderExternalChangeEvent) => void) => {
  const unsubs = [
    ...Object.values(providers).map((p) => p.onExternalFileChanged(cb)),
    standaloneFiles.onExternalFileChanged(cb),
  ];
  return () => {
    for (const unsub of unsubs) unsub();
  };
};
export const onExternalDirChanged = (cb: (dirs: string[]) => void) => {
  const unsubs = Object.values(providers)
    .map((p) => p.onExternalDirChanged?.(cb))
    .filter((fn): fn is () => void => Boolean(fn));
  return () => {
    for (const unsub of unsubs) unsub();
  };
};
export const statFileFingerprint = (path: string) =>
  standaloneFiles.isStandaloneFilePath(path)
    ? standaloneFiles.statFileFingerprint(path)
    : (activeProvider.statFileFingerprint?.(path) ?? Promise.resolve(null));
export const isLocalFilePath = (path: string | null | undefined) => {
  if (!path) return false;
  if (standaloneFiles.isStandaloneFilePath(path)) return true;
  if (activeProvider.kind === "local") return true;
  if (activeProvider.kind === "browser") {
    const ws = activeProvider.getActiveWorkspace();
    return Boolean(ws && path.startsWith(ws.rootPath + "/"));
  }
  return false;
};
export const checkWatchedFiles = async () => {
  await Promise.all([activeProvider.checkWatchedFiles(), standaloneFiles.checkWatchedFiles()]);
};
export const historyList = (docPath: string) =>
  standaloneFiles.isStandaloneFilePath(docPath)
    ? Promise.resolve([])
    : activeProvider.historyList(docPath);
export const historyRead = (docPath: string, ts: number) => activeProvider.historyRead(docPath, ts);
export const historySnap = (docPath: string, content: string, kind?: "doc" | "backup") =>
  standaloneFiles.isStandaloneFilePath(docPath)
    ? Promise.resolve("unchanged" as const)
    : activeProvider.historySnap(docPath, content, kind);
export const historyClear = (docPath: string) =>
  standaloneFiles.isStandaloneFilePath(docPath)
    ? Promise.resolve()
    : activeProvider.historyClear(docPath);

export function _resetWorkspaceManagerForTests(): void {
  browserFs.deactivate();
  activeProvider = providers.local;
  pendingKind = null;
  standaloneFiles._resetStandaloneFilesForTests();
}
