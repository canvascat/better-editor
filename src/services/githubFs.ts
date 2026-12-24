// GitHub REST API 云端工作区提供者（纯 fetch、零第三方依赖、支持公开库免 Token 只读）

import { DOC_EXTS } from "../utils/docExt";
import { isPathInside } from "../ui/paths";
import { isLargeDocument, MAX_FILE_BYTES, outputBytes } from "../ui/largeFile";
import * as storage from "./pwaStorage";
import { decodeBytes } from "./webFs";
import type {
  ActiveWorkspaceMeta,
  GitHubWorkspaceConfig,
  ProviderDirEntryItem,
  ProviderExternalChangeEvent,
  ProviderListDirResp,
  ProviderReadFileResp,
  ProviderSaveMode,
  ProviderSearchHit,
  ProviderWriteFileResp,
  WorkspaceProvider,
} from "./workspaceProvider";

const DEFAULT_API_BASE = "https://api.github.com";
const IGNORED_DIRS = new Set(["node_modules", "target", "dist", ".git", ".hg", ".svn"]);
const WATCH_THROTTLE_MS = 30_000;
const BASE64_CHUNK = 0x8000;
const NAME_RE = /^[A-Za-z0-9._-]+$/;

interface GitHubBlobEntry {
  sha: string;
  size: number;
}

interface ActiveGitHubWorkspace {
  id: string;
  name: string;
  rootPath: string;
  subtitle: string;
  readOnly: boolean;
  config: GitHubWorkspaceConfig;
  apiBase: string;
  headSha: string | null;
  headEtag: string | null;
  lastCheckAt: number;
}

interface ParsedRepoInput {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
}

interface GitHubRepoResp {
  name?: string;
  default_branch?: string;
  permissions?: {
    push?: boolean;
    pull?: boolean;
  };
}

interface GitHubTreeResp {
  sha?: string;
  truncated?: boolean;
  tree?: Array<{
    path: string;
    mode?: string;
    type: "blob" | "tree" | "commit";
    sha: string;
    size?: number;
  }>;
}

interface GitHubContentsResp {
  type?: string;
  sha?: string;
  size?: number;
  name?: string;
  content?: string;
  encoding?: string;
}

interface GitHubCommitResp {
  sha?: string;
  commit?: {
    tree?: { sha?: string };
  };
}

let activeWs: ActiveGitHubWorkspace | null = null;
let pendingWs: ActiveGitHubWorkspace | null = null;

// 相对于 subpath 的目录树与缓存
const treeBlobs = new Map<string, GitHubBlobEntry>();
const treeDirs = new Set<string>();
const contentCache = new Map<string, { sha: string; content: string }>();
const blobUrlCache = new Map<string, string>();
const blobUrlPending = new Map<string, Promise<string>>();
const watchedFiles = new Map<
  string,
  { path: string; rel: string; sha: string; missing: boolean }
>();
const externalListeners = new Set<(ev: ProviderExternalChangeEvent) => void>();
let checkInFlight = false;

function sanitizeRootName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/]+/g, "_")
    .replace(/\0/g, "");
  return cleaned || "github-notes";
}

function makeRootPath(name: string): string {
  return `/${sanitizeRootName(name)}`;
}

function normalizeVirtualPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

function normalizeSubpath(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned) return "";
  const parts = cleaned.split("/").filter(Boolean);
  for (const part of parts) {
    // oxlint-disable-next-line no-control-regex
    if (part === "." || part === ".." || /[\x00-\x1f\x7f]/.test(part)) {
      throw new Error("子目录路径不合法");
    }
  }
  return parts.join("/");
}

function encodeRepoPath(repoPath: string): string {
  return repoPath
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

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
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

export function parseGitHubRepoInput(raw: string): ParsedRepoInput {
  const input = raw.trim();
  if (!input) {
    throw new Error("请输入 GitHub 仓库地址或 owner/repo");
  }

  let owner = "";
  let repo = "";
  let branch: string | undefined;
  let subpath: string | undefined;

  if (/^https?:\/\//i.test(input)) {
    let parsed: URL;
    try {
      parsed = new URL(input);
    } catch {
      throw new Error("仓库 URL 格式不正确");
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      throw new Error("请输入 github.com 仓库链接或 owner/repo");
    }
    const segs = parsed.pathname.split("/").filter(Boolean);
    if (segs.length < 2) {
      throw new Error("仓库地址需包含用户名和仓库名（如 owner/repo）");
    }
    owner = segs[0];
    repo = segs[1].replace(/\.git$/i, "");
    if (segs[2] === "tree" && segs.length >= 4) {
      branch = decodeURIComponent(segs[3]);
      if (segs.length > 4) {
        subpath = normalizeSubpath(segs.slice(4).map(decodeURIComponent).join("/"));
      }
    }
  } else {
    const segs = input
      .replace(/^\/+|\/+$/g, "")
      .split("/")
      .filter(Boolean);
    if (segs.length < 2) {
      throw new Error("请输入 owner/repo 格式或完整 GitHub 链接");
    }
    owner = segs[0];
    repo = segs[1].replace(/\.git$/i, "");
    if (segs.length > 2) {
      subpath = normalizeSubpath(segs.slice(2).join("/"));
    }
  }

  if (!NAME_RE.test(owner) || owner === "." || owner === "..") {
    throw new Error("仓库用户名不合法");
  }
  if (!NAME_RE.test(repo) || repo === "." || repo === "..") {
    throw new Error("仓库名称不合法");
  }

  return { owner, repo, branch, subpath };
}

function makeWorkspaceId(config: {
  owner: string;
  repo: string;
  branch: string;
  subpath: string;
}): string {
  const base = `gh:${config.owner.toLowerCase()}/${config.repo.toLowerCase()}@${config.branch}`;
  return config.subpath ? `${base}:${config.subpath}` : base;
}

function makeSubtitle(config: { owner: string; repo: string; branch: string }): string {
  return `${config.owner}/${config.repo} · ${config.branch}`;
}

function makeDisplayName(config: { owner: string; repo: string; subpath: string }): string {
  const base = `${config.owner}/${config.repo}`;
  return config.subpath ? `${base}/${config.subpath}` : base;
}

function requireWorkspace(): ActiveGitHubWorkspace {
  if (!activeWs) {
    throw new Error("[MISSING] 尚未连接 GitHub 云端仓库");
  }
  return activeWs;
}

function requireWritable(ws: ActiveGitHubWorkspace): void {
  if (ws.readOnly) {
    throw new Error("当前云端仓库处于只读模式，无法保存修改");
  }
}

function getRelInWorkspace(ws: ActiveGitHubWorkspace, targetPath: string): string {
  const normTarget = normalizeVirtualPath(targetPath);
  const normRoot = normalizeVirtualPath(ws.rootPath);
  if (!normTarget || normTarget.includes("\0") || !isPathInside(normTarget, normRoot)) {
    throw new Error("[MISSING] 路径不在当前云端工作区内");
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

function toRepoPath(ws: ActiveGitHubWorkspace, rel: string): string {
  const cleanRel = rel.replace(/^\/+|\/+$/g, "");
  if (!ws.config.subpath) return cleanRel;
  return cleanRel ? `${ws.config.subpath}/${cleanRel}` : ws.config.subpath;
}

function toVirtualPath(ws: ActiveGitHubWorkspace, rel: string): string {
  const root = normalizeVirtualPath(ws.rootPath);
  const cleanRel = rel.replace(/^\/+|\/+$/g, "");
  return cleanRel ? `${root}/${cleanRel}` : root;
}

function docHistoryKey(ws: ActiveGitHubWorkspace, path: string): string {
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

function registerParentDirs(rel: string): void {
  const parts = rel.split("/").filter(Boolean);
  let cur = "";
  for (let i = 0; i < parts.length - 1; i += 1) {
    cur = cur ? `${cur}/${parts[i]}` : parts[i];
    treeDirs.add(cur);
  }
}

function formatGitHubError(status: number, bodyText: string, hasToken: boolean): string {
  let apiMsg = "";
  try {
    const parsed = JSON.parse(bodyText) as { message?: string };
    if (typeof parsed.message === "string") apiMsg = parsed.message;
  } catch {
    // 非 JSON 响应忽略细节
  }
  if (status === 401) {
    return "GitHub Token 无效或已过期，请检查后重试";
  }
  if (status === 403) {
    if (/rate limit/i.test(apiMsg)) {
      return hasToken
        ? "GitHub API 调用频率超限，请稍后再试"
        : "GitHub 匿名访问频率超限，建议填写 Token 或稍后再试";
    }
    return "没有权限访问该仓库或执行此操作";
  }
  if (status === 404) {
    return hasToken
      ? "未找到该仓库、分支或无访问权限"
      : "未找到该公开仓库或分支（私有仓库请填写 Token）";
  }
  if (status === 409) {
    return "[CONFLICT] 云端文件已被修改，请先核对后再保存";
  }
  return apiMsg
    ? `GitHub API 请求失败（${status}）：${apiMsg}`
    : `GitHub API 请求失败（${status}）`;
}

async function ghRequest(
  apiBase: string,
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/vnd.github+json");
  headers.set("X-GitHub-Api-Version", "2022-11-28");
  if (token.trim()) {
    headers.set("Authorization", `Bearer ${token.trim()}`);
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const base = apiBase.replace(/\/+$/, "");
  return fetch(`${base}${path}`, { ...init, headers });
}

async function ghJson<T>(
  apiBase: string,
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await ghRequest(apiBase, path, token, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(formatGitHubError(res.status, text, Boolean(token.trim())));
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function repoBasePath(config: Pick<GitHubWorkspaceConfig, "owner" | "repo">): string {
  return `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
}

function rebuildTreeCache(tree: NonNullable<GitHubTreeResp["tree"]>, subpath: string): boolean {
  treeBlobs.clear();
  treeDirs.clear();
  const prefix = subpath ? `${subpath}/` : "";
  let subpathFound = !subpath;

  for (const item of tree) {
    if (subpath) {
      if (item.path === subpath && item.type === "tree") {
        subpathFound = true;
        continue;
      }
      if (!item.path.startsWith(prefix)) continue;
      subpathFound = true;
    }
    const rel = subpath ? item.path.slice(prefix.length) : item.path;
    if (!rel) continue;
    if (item.type === "tree") {
      treeDirs.add(rel);
      registerParentDirs(rel);
    } else if (item.type === "blob") {
      treeBlobs.set(rel, { sha: item.sha, size: item.size ?? 0 });
      registerParentDirs(rel);
    }
  }
  return subpathFound;
}

async function fetchAndLoadTree(
  apiBase: string,
  config: GitHubWorkspaceConfig,
): Promise<{ headSha: string | null }> {
  const rBase = repoBasePath(config);
  const treeResp = await ghJson<GitHubTreeResp>(
    apiBase,
    `${rBase}/git/trees/${encodeURIComponent(config.branch)}?recursive=1`,
    config.token,
  );
  const entries = treeResp.tree ?? [];
  const found = rebuildTreeCache(entries, config.subpath);
  if (config.subpath && !found) {
    throw new Error(`分支「${config.branch}」中不存在子目录「${config.subpath}」`);
  }
  return { headSha: treeResp.sha ?? null };
}

async function getHeadCommit(
  apiBase: string,
  config: GitHubWorkspaceConfig,
): Promise<{ commitSha: string; treeSha: string }> {
  const rBase = repoBasePath(config);
  const commit = await ghJson<GitHubCommitResp>(
    apiBase,
    `${rBase}/commits/${encodeURIComponent(config.branch)}`,
    config.token,
  );
  const commitSha = commit.sha;
  const treeSha = commit.commit?.tree?.sha;
  if (!commitSha || !treeSha) {
    throw new Error("无法获取当前分支最新提交信息");
  }
  return { commitSha, treeSha };
}

async function commitTreeChanges(
  ws: ActiveGitHubWorkspace,
  treeChanges: Array<{
    path: string;
    mode: "100644";
    type: "blob";
    sha: string | null;
  }>,
  message: string,
): Promise<string> {
  const rBase = repoBasePath(ws.config);
  const { commitSha, treeSha } = await getHeadCommit(ws.apiBase, ws.config);

  const newTree = await ghJson<{ sha: string }>(ws.apiBase, `${rBase}/git/trees`, ws.config.token, {
    method: "POST",
    body: JSON.stringify({
      base_tree: treeSha,
      tree: treeChanges,
    }),
  });

  const newCommit = await ghJson<{ sha: string }>(
    ws.apiBase,
    `${rBase}/git/commits`,
    ws.config.token,
    {
      method: "POST",
      body: JSON.stringify({
        message,
        tree: newTree.sha,
        parents: [commitSha],
      }),
    },
  );

  const refRes = await ghRequest(
    ws.apiBase,
    `${rBase}/git/refs/heads/${encodeURIComponent(ws.config.branch)}`,
    ws.config.token,
    {
      method: "PATCH",
      body: JSON.stringify({ sha: newCommit.sha, force: false }),
    },
  );
  if (!refRes.ok) {
    const text = await refRes.text().catch(() => "");
    if (refRes.status === 422 || refRes.status === 409) {
      throw new Error("[CONFLICT] 云端分支有新提交，请刷新后重试");
    }
    throw new Error(formatGitHubError(refRes.status, text, Boolean(ws.config.token.trim())));
  }

  ws.headSha = newCommit.sha;
  ws.headEtag = null;
  ws.lastCheckAt = Date.now();
  return newCommit.sha;
}

async function readBlobBytesByPath(
  ws: ActiveGitHubWorkspace,
  rel: string,
): Promise<{ bytes: Uint8Array; sha: string; name: string }> {
  const repoPath = toRepoPath(ws, rel);
  const rBase = repoBasePath(ws.config);
  const resp = await ghJson<GitHubContentsResp>(
    ws.apiBase,
    `${rBase}/contents/${encodeRepoPath(repoPath)}?ref=${encodeURIComponent(ws.config.branch)}`,
    ws.config.token,
  );
  if (resp.type !== "file" || !resp.sha) {
    throw new Error("[MISSING] 目标不是有效的文件");
  }

  let bytes: Uint8Array;
  if (typeof resp.content === "string" && resp.encoding === "base64") {
    bytes = base64ToBytes(resp.content);
  } else {
    // 超过 1MB 的文件 Contents API 不内联 content，改用 Git Blob API 拉取
    const blob = await ghJson<{ content?: string; encoding?: string }>(
      ws.apiBase,
      `${rBase}/git/blobs/${encodeURIComponent(resp.sha)}`,
      ws.config.token,
    );
    if (typeof blob.content !== "string") {
      throw new Error("无法读取远端文件内容");
    }
    bytes = base64ToBytes(blob.content);
  }

  const name = resp.name || rel.split("/").pop() || rel;
  return { bytes, sha: resp.sha, name };
}

function activateGitHubWorkspace(ws: ActiveGitHubWorkspace): void {
  const changed = !activeWs || activeWs.id !== ws.id || activeWs.rootPath !== ws.rootPath;
  if (changed) {
    revokeWorkspaceImages();
    watchedFiles.clear();
    contentCache.clear();
  }
  activeWs = ws;
  pendingWs = null;
}

export function deactivateGitHubWorkspace(): void {
  revokeWorkspaceImages();
  watchedFiles.clear();
  contentCache.clear();
  treeBlobs.clear();
  treeDirs.clear();
  activeWs = null;
  pendingWs = null;
}

export function clearPendingGitHubWorkspace(id?: string): void {
  if (!id || pendingWs?.id === id) pendingWs = null;
}

export async function connectGitHubWorkspace(
  input: GitHubWorkspaceConfig,
): Promise<ActiveWorkspaceMeta> {
  const owner = input.owner.trim();
  const repo = input.repo.trim();
  if (!NAME_RE.test(owner) || owner === "." || owner === "..") {
    throw new Error("仓库用户名不合法");
  }
  if (!NAME_RE.test(repo) || repo === "." || repo === "..") {
    throw new Error("仓库名称不合法");
  }
  const subpath = normalizeSubpath(input.subpath || "");
  const token = (input.token || "").trim();
  const apiBase = (input.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");

  const rBase = repoBasePath({ owner, repo });
  const repoInfo = await ghJson<GitHubRepoResp>(apiBase, rBase, token);
  const branch = input.branch.trim() || repoInfo.default_branch || "main";
  const effectiveReadOnly =
    Boolean(input.readOnly) || !token || repoInfo.permissions?.push === false;

  const config: GitHubWorkspaceConfig = {
    owner,
    repo,
    branch,
    subpath,
    token,
    readOnly: effectiveReadOnly,
    apiBase: apiBase === DEFAULT_API_BASE ? undefined : apiBase,
  };

  await fetchAndLoadTree(apiBase, config);

  const id = makeWorkspaceId(config);
  const name = makeDisplayName(config);
  const rootPath = makeRootPath(config.subpath ? `${config.repo}_${config.subpath}` : config.repo);
  const subtitle = makeSubtitle(config);

  const record: storage.GitHubWorkspaceRecord = {
    id,
    kind: "github",
    name,
    rootPath,
    github: config,
    updatedAt: Date.now(),
  };
  await storage.saveWorkspaceRecord(record);
  await storage.setLastWorkspaceId(id);

  const ws: ActiveGitHubWorkspace = {
    id,
    name,
    rootPath,
    subtitle,
    readOnly: effectiveReadOnly,
    config,
    apiBase,
    headSha: null,
    headEtag: null,
    lastCheckAt: Date.now(),
  };
  activateGitHubWorkspace(ws);

  return {
    id,
    kind: "github",
    name,
    rootPath,
    readOnly: effectiveReadOnly,
    subtitle,
  };
}

export async function openRecentGitHubWorkspace(id: string): Promise<string> {
  const record = await storage.getWorkspaceRecord(id).catch(() => null);
  if (!record || record.kind !== "github") {
    throw new Error("该云端工作区记录已失效");
  }
  const meta = await connectGitHubWorkspace(record.github);
  return meta.rootPath;
}

export async function checkSavedGitHubWorkspace(
  record: storage.GitHubWorkspaceRecord,
): Promise<
  | { status: "granted"; id: string; name: string; rootPath: string }
  | { status: "prompt"; id: string; name: string; rootPath: string }
  | { status: "none" }
> {
  try {
    const meta = await connectGitHubWorkspace(record.github);
    return { status: "granted", id: meta.id, name: meta.name, rootPath: meta.rootPath };
  } catch {
    const displayName = makeDisplayName(record.github);
    pendingWs = {
      id: record.id,
      name: displayName,
      rootPath: record.rootPath,
      subtitle: makeSubtitle(record.github),
      readOnly: Boolean(record.github.readOnly || !record.github.token.trim()),
      config: record.github,
      apiBase: (record.github.apiBase || DEFAULT_API_BASE).replace(/\/+$/, ""),
      headSha: null,
      headEtag: null,
      lastCheckAt: 0,
    };
    return { status: "prompt", id: record.id, name: displayName, rootPath: record.rootPath };
  }
}

export async function resumeSavedGitHubWorkspace(): Promise<string | null> {
  if (!pendingWs) return null;
  const meta = await connectGitHubWorkspace(pendingWs.config);
  return meta.rootPath;
}

export function _resetGitHubFsForTests(): void {
  deactivateGitHubWorkspace();
  externalListeners.clear();
  checkInFlight = false;
}

function listDir(dir: string): Promise<ProviderListDirResp> {
  const ws = requireWorkspace();
  const relDir = getRelInWorkspace(ws, dir);
  const prefix = relDir ? `${relDir}/` : "";
  const dirNames = new Set<string>();
  const fileNames = new Set<string>();

  for (const d of treeDirs) {
    if (!d.startsWith(prefix)) continue;
    const rest = d.slice(prefix.length);
    if (!rest) continue;
    const seg = rest.split("/")[0];
    if (!seg || seg.startsWith(".") || IGNORED_DIRS.has(seg)) continue;
    dirNames.add(seg);
  }

  for (const f of treeBlobs.keys()) {
    if (!f.startsWith(prefix)) continue;
    const rest = f.slice(prefix.length);
    if (!rest) continue;
    const parts = rest.split("/");
    if (parts.length > 1) {
      const seg = parts[0];
      if (seg && !seg.startsWith(".") && !IGNORED_DIRS.has(seg)) dirNames.add(seg);
      continue;
    }
    const name = parts[0];
    if (!name || name.startsWith(".") || !hasExt(name, DOC_EXTS)) continue;
    fileNames.add(name);
  }

  const byName = (a: ProviderDirEntryItem, b: ProviderDirEntryItem) =>
    a.name.localeCompare(b.name, "zh-CN", { numeric: true });

  const dirs = [...dirNames]
    .map((name) => ({ name, path: toVirtualPath(ws, relDir ? `${relDir}/${name}` : name) }))
    .sort(byName);
  const files = [...fileNames]
    .map((name) => ({ name, path: toVirtualPath(ws, relDir ? `${relDir}/${name}` : name) }))
    .sort(byName);

  return Promise.resolve({
    path: toVirtualPath(ws, relDir),
    dirs,
    files,
  });
}

async function readTextFile(
  path: string,
  opts: { smallOnly?: boolean } = {},
): Promise<ProviderReadFileResp> {
  const ws = requireWorkspace();
  const rel = getRelInWorkspace(ws, path);
  if (!rel) throw new Error("[MISSING] 文件路径无效");

  const meta = treeBlobs.get(rel);
  if (opts.smallOnly && meta && meta.size > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过大小限制");
  }

  const { bytes, sha, name } = await readBlobBytesByPath(ws, rel);
  if (opts.smallOnly && bytes.length > MAX_FILE_BYTES) {
    throw new Error("[TOO_LARGE] 文件超过大小限制");
  }

  const { text, encoding, hadErrors } = decodeBytes(bytes);
  const eol: "LF" | "CRLF" = text.includes("\r\n") ? "CRLF" : "LF";
  const content = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  treeBlobs.set(rel, { sha, size: bytes.length });
  registerParentDirs(rel);
  contentCache.set(rel, { sha, content });

  return {
    diskBytes: bytes.length,
    path: toVirtualPath(ws, rel),
    name,
    content,
    encoding,
    hadErrors,
    eol,
    fingerprint: sha,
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
  const ws = requireWorkspace();
  requireWritable(ws);

  const rel = getRelInWorkspace(ws, path);
  if (!rel) throw new Error("[MISSING] 文件路径无效");

  const repoPath = toRepoPath(ws, rel);
  const bytes = encodeTextBytes(content, eol);
  const diskBytes = outputBytes(content, eol);
  const knownSha = treeBlobs.get(rel)?.sha ?? null;

  if (opts.createOnly && knownSha) {
    throw new Error("[CONFLICT] 同名文件已存在，请换个文件名");
  }
  if (
    !opts.allowCreate &&
    !opts.createOnly &&
    opts.expectedFingerprint &&
    knownSha &&
    knownSha !== opts.expectedFingerprint
  ) {
    throw new Error("[CONFLICT] 云端文件已被修改，请先核对后再保存");
  }

  const body: Record<string, unknown> = {
    message: opts.createOnly ? `docs: create ${rel}` : `docs: update ${rel}`,
    content: bytesToBase64(bytes),
    branch: ws.config.branch,
  };
  if (!opts.createOnly) {
    const shaToSend = opts.expectedFingerprint || knownSha;
    if (shaToSend) body.sha = shaToSend;
  }

  const rBase = repoBasePath(ws.config);
  const res = await ghRequest(
    ws.apiBase,
    `${rBase}/contents/${encodeRepoPath(repoPath)}`,
    ws.config.token,
    { method: "PUT", body: JSON.stringify(body) },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 409) {
      throw new Error("[CONFLICT] 云端文件已被修改，请先核对后再保存");
    }
    if (res.status === 422 && opts.createOnly) {
      throw new Error("[CONFLICT] 同名文件已存在，请换个文件名");
    }
    throw new Error(formatGitHubError(res.status, text, Boolean(ws.config.token.trim())));
  }

  const json = (await res.json()) as { content?: { sha?: string }; commit?: { sha?: string } };
  const nextSha = json.content?.sha || "";
  if (nextSha) {
    treeBlobs.set(rel, { sha: nextSha, size: bytes.length });
    registerParentDirs(rel);
    contentCache.set(rel, {
      sha: nextSha,
      content: content.replace(/\r\n/g, "\n").replace(/\r/g, "\n"),
    });
  }
  if (json.commit?.sha) {
    ws.headSha = json.commit.sha;
    ws.headEtag = null;
    ws.lastCheckAt = Date.now();
  }
  const watched = watchedFiles.get(normalizeVirtualPath(path));
  if (watched && nextSha) {
    watched.sha = nextSha;
    watched.missing = false;
  }

  let snapshotStatus: ProviderWriteFileResp["snapshotStatus"] = "skipped";
  let snapshotError: string | null = null;
  if (!isLargeDocument(content, diskBytes)) {
    try {
      const snap = await storage.historySnap(docHistoryKey(ws, path), content, {
        kind: "doc",
        throttle: opts.saveMode === "auto",
      });
      snapshotStatus = snap;
    } catch (err) {
      snapshotStatus = "failed";
      snapshotError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    fingerprint: nextSha,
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
  if (treeBlobs.has(rel)) {
    throw new Error("[CONFLICT] 同名文件已存在");
  }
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
  // Git 不支持空目录，通过创建 .gitkeep 占位文件落盘目录
  const keepRel = `${targetRelDir}/.gitkeep`;
  const repoPath = toRepoPath(ws, keepRel);
  const rBase = repoBasePath(ws.config);
  const resp = await ghJson<{ content?: { sha?: string }; commit?: { sha?: string } }>(
    ws.apiBase,
    `${rBase}/contents/${encodeRepoPath(repoPath)}`,
    ws.config.token,
    {
      method: "PUT",
      body: JSON.stringify({
        message: `docs: create folder ${targetRelDir}`,
        content: "",
        branch: ws.config.branch,
      }),
    },
  );
  treeDirs.add(targetRelDir);
  registerParentDirs(targetRelDir);
  if (resp.content?.sha) {
    treeBlobs.set(keepRel, { sha: resp.content.sha, size: 0 });
  }
  if (resp.commit?.sha) {
    ws.headSha = resp.commit.sha;
    ws.headEtag = null;
  }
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

  const isFile = treeBlobs.has(fromRel);
  const prefix = `${fromRel}/`;
  const affectedFiles: Array<{ oldRel: string; newRel: string; sha: string; size: number }> = [];

  if (isFile) {
    if (treeBlobs.has(toRel) || treeDirs.has(toRel)) {
      throw new Error("[CONFLICT] 目标名称已存在");
    }
    const meta = treeBlobs.get(fromRel)!;
    affectedFiles.push({ oldRel: fromRel, newRel: toRel, sha: meta.sha, size: meta.size });
  } else {
    if (treeBlobs.has(toRel) || treeDirs.has(toRel)) {
      throw new Error("[CONFLICT] 目标名称已存在");
    }
    for (const [rel, meta] of treeBlobs.entries()) {
      if (rel.startsWith(prefix)) {
        affectedFiles.push({
          oldRel: rel,
          newRel: `${toRel}/${rel.slice(prefix.length)}`,
          sha: meta.sha,
          size: meta.size,
        });
      }
    }
    if (!affectedFiles.length) {
      throw new Error("[MISSING] 未找到要重命名的文件或文件夹");
    }
  }

  const changes: Array<{ path: string; mode: "100644"; type: "blob"; sha: string | null }> = [];
  for (const item of affectedFiles) {
    changes.push({
      path: toRepoPath(ws, item.newRel),
      mode: "100644",
      type: "blob",
      sha: item.sha,
    });
    changes.push({ path: toRepoPath(ws, item.oldRel), mode: "100644", type: "blob", sha: null });
  }

  await commitTreeChanges(ws, changes, `docs: rename ${fromRel} to ${toRel}`);

  // 更新内存树与缓存
  if (!isFile) {
    const nextDirs = new Set<string>();
    for (const d of treeDirs) {
      if (d === fromRel) nextDirs.add(toRel);
      else if (d.startsWith(prefix)) nextDirs.add(`${toRel}/${d.slice(prefix.length)}`);
      else nextDirs.add(d);
    }
    treeDirs.clear();
    for (const d of nextDirs) treeDirs.add(d);
  }
  for (const item of affectedFiles) {
    treeBlobs.delete(item.oldRel);
    treeBlobs.set(item.newRel, { sha: item.sha, size: item.size });
    registerParentDirs(item.newRel);
    const cached = contentCache.get(item.oldRel);
    if (cached) {
      contentCache.delete(item.oldRel);
      contentCache.set(item.newRel, cached);
    }
  }

  await storage.migrateHistory(ws.id, fromRel, toRel, !isFile).catch(() => {});
  return toVirtualPath(ws, toRel);
}

async function deleteItem(path: string): Promise<void> {
  const ws = requireWorkspace();
  requireWritable(ws);
  const rel = getRelInWorkspace(ws, path);
  if (!rel) throw new Error("[MISSING] 不能删除工作区根目录");

  if (treeBlobs.has(rel)) {
    const meta = treeBlobs.get(rel)!;
    const rBase = repoBasePath(ws.config);
    const resp = await ghJson<{ commit?: { sha?: string } }>(
      ws.apiBase,
      `${rBase}/contents/${encodeRepoPath(toRepoPath(ws, rel))}`,
      ws.config.token,
      {
        method: "DELETE",
        body: JSON.stringify({
          message: `docs: delete ${rel}`,
          sha: meta.sha,
          branch: ws.config.branch,
        }),
      },
    );
    treeBlobs.delete(rel);
    contentCache.delete(rel);
    if (resp?.commit?.sha) {
      ws.headSha = resp.commit.sha;
      ws.headEtag = null;
    }
    return;
  }

  const prefix = `${rel}/`;
  const toDelete: string[] = [];
  for (const f of treeBlobs.keys()) {
    if (f.startsWith(prefix)) toDelete.push(f);
  }
  if (!toDelete.length) {
    throw new Error("[MISSING] 未找到要删除的文件或文件夹");
  }

  await commitTreeChanges(
    ws,
    toDelete.map((itemRel) => ({
      path: toRepoPath(ws, itemRel),
      mode: "100644" as const,
      type: "blob" as const,
      sha: null,
    })),
    `docs: delete folder ${rel}`,
  );

  for (const itemRel of toDelete) {
    treeBlobs.delete(itemRel);
    contentCache.delete(itemRel);
  }
  for (const d of treeDirs) {
    if (d === rel || d.startsWith(prefix)) treeDirs.delete(d);
  }
}

function searchWorkspace(_root: string, query: string, limit = 150): Promise<ProviderSearchHit[]> {
  const ws = requireWorkspace();
  const q = query.trim().toLowerCase();
  if (!q) return Promise.resolve([]);

  const hits: ProviderSearchHit[] = [];
  const seen = new Set<string>();

  for (const rel of treeBlobs.keys()) {
    if (hits.length >= limit) break;
    const name = rel.split("/").pop() || rel;
    if (!hasExt(name, DOC_EXTS)) continue;
    const cached = contentCache.get(rel);
    if (cached) {
      const lines = cached.content.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(q)) {
          hits.push({
            path: toVirtualPath(ws, rel),
            name,
            relPath: rel,
            line: i + 1,
            snippet: lines[i].trim().slice(0, 120),
          });
          seen.add(rel);
          if (hits.length >= limit) break;
        }
      }
    }
    if (!seen.has(rel) && rel.toLowerCase().includes(q)) {
      hits.push({
        path: toVirtualPath(ws, rel),
        name,
        relPath: rel,
        line: 1,
        snippet: `文件名匹配：${rel}`,
      });
    }
  }

  return Promise.resolve(hits);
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

  const safeName = sanitizeAssetFileName(fileName);
  const finalName = `${Date.now()}-${safeName}`;
  const assetRel = [...parentSegs, dirName, finalName].join("/");
  const repoPath = toRepoPath(ws, assetRel);
  const rBase = repoBasePath(ws.config);

  const resp = await ghJson<{ content?: { sha?: string }; commit?: { sha?: string } }>(
    ws.apiBase,
    `${rBase}/contents/${encodeRepoPath(repoPath)}`,
    ws.config.token,
    {
      method: "PUT",
      body: JSON.stringify({
        message: `assets: add ${finalName}`,
        content: bytesToBase64(bytes),
        branch: ws.config.branch,
      }),
    },
  );

  if (resp.content?.sha) {
    treeBlobs.set(assetRel, { sha: resp.content.sha, size: bytes.length });
    registerParentDirs(assetRel);
  }
  if (resp.commit?.sha) {
    ws.headSha = resp.commit.sha;
    ws.headEtag = null;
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
      const { bytes, name } = await readBlobBytesByPath(wsSnapshot, rel);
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
  const { bytes, name } = await readBlobBytesByPath(ws, rel);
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
    const sha = treeBlobs.get(rel)?.sha || "";
    watchedFiles.set(norm, { path, rel, sha, missing: false });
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
    const headers: Record<string, string> = {};
    if (wsSnapshot.headEtag) headers["If-None-Match"] = wsSnapshot.headEtag;
    const rBase = repoBasePath(wsSnapshot.config);
    const res = await ghRequest(
      wsSnapshot.apiBase,
      `${rBase}/commits/${encodeURIComponent(wsSnapshot.config.branch)}`,
      wsSnapshot.config.token,
      { headers },
    );
    if (res.status === 304 || !res.ok || activeWs !== wsSnapshot) return;

    const etag = res.headers.get("etag");
    if (etag) wsSnapshot.headEtag = etag;
    const commit = (await res.json()) as GitHubCommitResp;
    if (commit.sha && commit.sha === wsSnapshot.headSha) return;
    wsSnapshot.headSha = commit.sha ?? wsSnapshot.headSha;

    await fetchAndLoadTree(wsSnapshot.apiBase, wsSnapshot.config);
    if (activeWs !== wsSnapshot) return;

    for (const entry of watchedFiles.values()) {
      const latest = treeBlobs.get(entry.rel);
      if (!latest) {
        if (!entry.missing) {
          entry.missing = true;
          emitExternal({ path: entry.path, kind: "removed", timestamp: Date.now() });
        }
        continue;
      }
      entry.missing = false;
      if (entry.sha && latest.sha !== entry.sha) {
        entry.sha = latest.sha;
        emitExternal({ path: entry.path, kind: "modified", timestamp: Date.now() });
      } else if (!entry.sha) {
        entry.sha = latest.sha;
      }
    }
  } catch {
    // 离线或临时网络波动时静默跳过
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

export const githubWorkspaceProvider: WorkspaceProvider = {
  kind: "github",
  getActiveWorkspace(): ActiveWorkspaceMeta | null {
    if (!activeWs) return null;
    return {
      id: activeWs.id,
      kind: "github",
      name: activeWs.name,
      rootPath: activeWs.rootPath,
      readOnly: activeWs.readOnly,
      subtitle: activeWs.subtitle,
    };
  },
  isReadOnly: () => Boolean(activeWs?.readOnly),
  deactivate: deactivateGitHubWorkspace,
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
