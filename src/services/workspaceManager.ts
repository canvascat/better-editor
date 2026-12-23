// 统一工作区管理器：按 WorkspaceKind 分流到本地目录或云端提供者（GitHub 等）

import * as githubFs from "./githubFs";
import * as storage from "./pwaStorage";
import * as webFs from "./webFs";
import type {
  ActiveWorkspaceMeta,
  GitHubWorkspaceConfig,
  ProviderExternalChangeEvent,
  ProviderSaveMode,
  RecentWorkspaceItem,
  WorkspaceKind,
  WorkspaceProvider,
} from "./workspaceProvider";

const providers: Record<WorkspaceKind, WorkspaceProvider> = {
  local: webFs.localWorkspaceProvider,
  github: githubFs.githubWorkspaceProvider,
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

export async function checkSavedWorkspace(): Promise<webFs.SavedWorkspaceCheck> {
  const record = await storage.getLastWorkspaceRecord().catch(() => null);
  if (!record) return { status: "none" };
  if (record.kind === "github") {
    const res = await githubFs.checkSavedGitHubWorkspace(record);
    if (res.status === "granted") {
      activateProvider("github");
    } else if (res.status === "prompt") {
      pendingKind = "github";
    }
    return res;
  }
  const res = await webFs.checkSavedWorkspace();
  if (res.status === "granted") {
    activateProvider("local");
  } else if (res.status === "prompt") {
    pendingKind = "local";
  }
  return res;
}

export async function resumeSavedWorkspace(): Promise<string | null> {
  if (pendingKind === "github") {
    const root = await githubFs.resumeSavedGitHubWorkspace();
    if (root) activateProvider("github");
    return root;
  }
  const root = await webFs.resumeSavedWorkspace();
  if (root) activateProvider("local");
  return root;
}

export async function clearSavedWorkspaceSelection(): Promise<void> {
  pendingKind = null;
  githubFs.clearPendingGitHubWorkspace();
  await webFs.clearSavedWorkspaceSelection();
}

export async function listRecentWorkspaces(limit = 10): Promise<RecentWorkspaceItem[]> {
  const records = await storage.listWorkspaceRecords().catch(() => []);
  return records.slice(0, Math.max(0, limit)).map((rec) => {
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
  if (record.kind === "github") {
    const root = await githubFs.openRecentGitHubWorkspace(id);
    activateProvider("github");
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
  await storage.deleteWorkspaceRecord(id).catch(() => {});
}

// ---------- 文件与目录方法统一委托 ----------
export const listDir = (dir: string) => activeProvider.listDir(dir);
export const readTextFile = (path: string, opts?: { smallOnly?: boolean }) =>
  activeProvider.readTextFile(path, opts);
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
) => activeProvider.writeTextFile(path, content, eol, opts);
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
) => activeProvider.saveAsset(docPath, fileName, bytes, opts);
export const getCachedImageBlobUrl = (path: string) => activeProvider.getCachedImageBlobUrl(path);
export const getImageBlobUrl = (path: string) => activeProvider.getImageBlobUrl(path);
export const readImageBase64 = (path: string) => activeProvider.readImageBase64(path);
export const importFilesToWorkspace = (files: File[], targetDir?: string) =>
  activeProvider.importFilesToWorkspace(files, targetDir);
export const watchFile = (path: string) => activeProvider.watchFile(path);
export const unwatchFile = (path: string) => activeProvider.unwatchFile(path);
export const onExternalFileChanged = (cb: (ev: ProviderExternalChangeEvent) => void) => {
  const unsubLocal = providers.local.onExternalFileChanged(cb);
  const unsubGithub = providers.github.onExternalFileChanged(cb);
  return () => {
    unsubLocal();
    unsubGithub();
  };
};
export const checkWatchedFiles = () => activeProvider.checkWatchedFiles();
export const historyList = (docPath: string) => activeProvider.historyList(docPath);
export const historyRead = (docPath: string, ts: number) => activeProvider.historyRead(docPath, ts);
export const historySnap = (docPath: string, content: string, kind?: "doc" | "backup") =>
  activeProvider.historySnap(docPath, content, kind);
export const historyClear = (docPath: string) => activeProvider.historyClear(docPath);

export function _resetWorkspaceManagerForTests(): void {
  activeProvider = providers.local;
  pendingKind = null;
}
