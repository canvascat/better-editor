// 可扩展工作区提供者抽象层（本地目录 / 浏览器内工作区 / GitHub / Gitee / WebDAV）

export type WorkspaceKind = "local" | "browser" | "github" | "gitee" | "webdav";

export function isCloudWorkspaceKind(kind: WorkspaceKind | null | undefined): boolean {
  return kind === "github" || kind === "gitee" || kind === "webdav";
}

export interface ActiveWorkspaceMeta {
  id: string;
  kind: WorkspaceKind;
  name: string;
  rootPath: string;
  readOnly: boolean;
  subtitle?: string;
}

export interface RecentWorkspaceItem {
  id: string;
  kind: WorkspaceKind;
  name: string;
  rootPath: string;
  readOnly?: boolean;
  subtitle?: string;
  updatedAt: number;
}

export interface GitHubWorkspaceConfig {
  owner: string;
  repo: string;
  branch: string;
  subpath: string;
  token: string;
  readOnly: boolean;
  apiBase?: string;
}

export interface GiteeWorkspaceConfig {
  owner: string;
  repo: string;
  branch: string;
  subpath: string;
  token: string;
  readOnly: boolean;
  apiBase?: string;
}

export interface WebDavWorkspaceConfig {
  url: string;
  username: string;
  password: string;
  readOnly: boolean;
  label?: string;
}

export interface ProviderReadFileResp {
  diskBytes?: number;
  path: string;
  name: string;
  content: string;
  encoding: string;
  hadErrors?: boolean;
  eol: "LF" | "CRLF";
  fingerprint: string;
}

export type ProviderSaveMode = "manual" | "auto" | "auto-close";

export interface ProviderWriteFileResp {
  fingerprint: string;
  diskBytes?: number;
  snapshotStatus: "skipped" | "saved" | "unchanged" | "throttled" | "failed";
  snapshotError?: string | null;
}

export interface ProviderExternalChangeEvent {
  path: string;
  kind: "modified" | "removed";
  timestamp: number;
}

export interface FileFingerprintResp {
  exists: boolean;
  tooLarge: boolean;
  diskBytes: number;
  fingerprint: string | null;
}

export interface ProviderDirEntryItem {
  name: string;
  path: string;
}

export interface ProviderListDirResp {
  path: string;
  dirs: ProviderDirEntryItem[];
  files: ProviderDirEntryItem[];
}

export interface ProviderSearchHit {
  path: string;
  name: string;
  relPath: string;
  line: number;
  snippet: string;
}

export interface ProviderHistorySnapMeta {
  ts: number;
  size: number;
}

export interface WorkspaceProvider {
  readonly kind: WorkspaceKind;
  getActiveWorkspace(): ActiveWorkspaceMeta | null;
  isReadOnly(): boolean;
  deactivate(): void;

  listDir(dir: string): Promise<ProviderListDirResp>;
  readTextFile(path: string, opts?: { smallOnly?: boolean }): Promise<ProviderReadFileResp>;
  writeTextFile(
    path: string,
    content: string,
    eol?: "LF" | "CRLF",
    opts?: {
      saveMode?: ProviderSaveMode;
      expectedFingerprint?: string | null;
      allowCreate?: boolean;
      createOnly?: boolean;
    },
  ): Promise<ProviderWriteFileResp>;
  createFile(dir: string, name: string): Promise<string>;
  createDir(dir: string, name: string): Promise<string>;
  renameItem(from: string, newName: string): Promise<string>;
  deleteItem(path: string): Promise<void>;
  searchWorkspace(root: string, query: string, limit?: number): Promise<ProviderSearchHit[]>;

  saveAsset(
    docPath: string,
    fileName: string,
    bytes: Uint8Array,
    opts?: { assetDirMode?: "per-doc" | "shared"; assetDirName?: string },
  ): Promise<string>;
  getCachedImageBlobUrl(path: string): string;
  getImageBlobUrl(path: string): Promise<string>;
  readImageBase64(path: string): Promise<{ mime: string; base64: string }>;
  importFilesToWorkspace(files: File[], targetDir?: string): Promise<string[]>;

  watchFile(path: string): void;
  unwatchFile(path: string): void;
  onExternalFileChanged(cb: (ev: ProviderExternalChangeEvent) => void): () => void;
  onExternalDirChanged?(cb: (dirs: string[]) => void): () => void;
  statFileFingerprint?(path: string): Promise<FileFingerprintResp | null>;
  checkWatchedFiles(): Promise<void>;

  historyList(docPath: string): Promise<ProviderHistorySnapMeta[]>;
  historyRead(docPath: string, ts: number): Promise<string>;
  historySnap(
    docPath: string,
    content: string,
    kind?: "doc" | "backup",
  ): Promise<"saved" | "unchanged">;
  historyClear(docPath: string): Promise<void>;
}
