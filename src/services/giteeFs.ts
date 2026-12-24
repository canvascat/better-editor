// Gitee OpenAPI v5 云端工作区提供者（纯 fetch、零第三方依赖、支持公开库免 Token 只读）

import { DOC_EXTS } from "../utils/docExt";
import { isPathInside } from "../ui/paths";
import { isLargeDocument, MAX_FILE_BYTES, outputBytes } from "../ui/largeFile";
import * as storage from "./pwaStorage";
import { decodeBytes } from "./webFs";
import type {
  ActiveWorkspaceMeta,
  GiteeWorkspaceConfig,
  ProviderDirEntryItem,
  ProviderExternalChangeEvent,
  ProviderListDirResp,
  ProviderReadFileResp,
  ProviderSaveMode,
  ProviderSearchHit,
  ProviderWriteFileResp,
  WorkspaceProvider,
} from "./workspaceProvider";

const DEFAULT_API_BASE = "https://gitee.com/api/v5";
const IGNORED_DIRS = new Set(["node_modules", "target", "dist", ".git", ".hg", ".svn"]);
const WATCH_THROTTLE_MS = 30_000;
const BASE64_CHUNK = 0x8000;
const NAME_RE = /^[A-Za-z0-9._-]+$/;

interface GiteeBlobEntry {
  sha: string;
  size: number;
}

interface ActiveGiteeWorkspace {
  id: string;
  name: string;
  rootPath: string;
  subtitle: string;
  readOnly: boolean;
  config: GiteeWorkspaceConfig;
  apiBase: string;
  headSha: string | null;
  lastCheckAt: number;
}

interface ParsedRepoInput {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
}

interface GiteeRepoResp {
  name?: string;
  default_branch?: string;
  permission?: { push?: boolean; pull?: boolean };
  permissions?: { push?: boolean; pull?: boolean };
}

interface GiteeTreeResp {
  sha?: string;
  truncated?: boolean;
  tree?: Array<{
    path: string;
    type: "blob" | "tree" | "commit";
    sha: string;
    size?: number;
  }>;
}

interface GiteeContentsResp {
  type?: string;
  sha?: string;
  size?: number;
  name?: string;
  content?: string;
  encoding?: string;
}

interface GiteeCommitResp {
  sha?: string;
}

let activeWs: ActiveGiteeWorkspace | null = null;
let pendingWs: ActiveGiteeWorkspace | null = null;

const treeBlobs = new Map<string, GiteeBlobEntry>();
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
  return cleaned || "gitee-notes";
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

export function parseGiteeRepoInput(raw: string): ParsedRepoInput {
  const input = raw.trim();
  if (!input) {
    throw new Error("请输入 Gitee 仓库地址或 owner/repo");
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
    if (host !== "gitee.com" && host !== "www.gitee.com") {
      throw new Error("请输入 gitee.com 仓库链接或 owner/repo");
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
      throw new Error("请输入 owner/repo 格式或完整 Gitee 链接");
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
  const base = `gitee:${config.owner.toLowerCase()}/${config.repo.toLowerCase()}@${config.branch}`;
  return config.subpath ? `${base}:${config.subpath}` : base;
}

function makeSubtitle(config: { owner: string; repo: string; branch: string }): string {
  return `${config.owner}/${config.repo} · ${config.branch}`;
}

function makeDisplayName(config: { owner: string; repo: string; subpath: string }): string {
  const base = `${config.owner}/${config.repo}`;
  return config.subpath ? `${base}/${config.subpath}` : base;
}

function requireWorkspace(): ActiveGiteeWorkspace {
  if (!activeWs) {
    throw new Error("[MISSING] 尚未连接 Gitee 云端仓库");
  }
  return activeWs;
}

function requireWritable(ws: ActiveGiteeWorkspace): void {
  if (ws.readOnly) {
    throw new Error("当前云端仓库处于只读模式，无法保存修改");
  }
}

function getRelInWorkspace(ws: ActiveGiteeWorkspace, targetPath: string): string {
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

function toRepoPath(ws: ActiveGiteeWorkspace, rel: string): string {
  const cleanRel = rel.replace(/^\/+|\/+$/g, "");
  if (!ws.config.subpath) return cleanRel;
  return cleanRel ? `${ws.config.subpath}/${cleanRel}` : ws.config.subpath;
}

function toVirtualPath(ws: ActiveGiteeWorkspace, rel: string): string {
  const root = normalizeVirtualPath(ws.rootPath);
  const cleanRel = rel.replace(/^\/+|\/+$/g, "");
  return cleanRel ? `${root}/${cleanRel}` : root;
}

function docHistoryKey(ws: ActiveGiteeWorkspace, path: string): string {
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

function formatGiteeError(status: number, bodyText: string, hasToken: boolean): string {
  let apiMsg = "";
  try {
    const parsed = JSON.parse(bodyText) as { message?: string };
    if (typeof parsed.message === "string") apiMsg = parsed.message;
  } catch {
    // 非 JSON 响应忽略细节
  }
  if (status === 401) {
    return "Gitee 私人令牌无效或已过期，请检查后重试";
  }
  if (status === 403) {
    if (/rate limit/i.test(apiMsg)) {
      return hasToken
        ? "Gitee API 调用频率超限，请稍后再试"
        : "Gitee 匿名访问频率超限，建议填写私人令牌或稍后再试";
    }
    return "没有权限访问该 Gitee 仓库或执行此操作";
  }
  if (status === 404) {
    return hasToken
      ? "未找到该 Gitee 仓库、分支或无访问权限"
      : "未找到该公开 Gitee 仓库或分支（私有仓库请填写私人令牌）";
  }
  if (status === 409) {
    return "[CONFLICT] 云端文件已被修改，请先核对后再保存";
  }
  return apiMsg ? `Gitee API 请求失败（${status}）：${apiMsg}` : `Gitee API 请求失败（${status}）`;
}

async function giteeRequest(
  apiBase: string,
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (token.trim()) {
    headers.set("Authorization", `Bearer ${token.trim()}`);
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const base = apiBase.replace(/\/+$/, "");
  return fetch(`${base}${path}`, { ...init, headers });
}

async function giteeJson<T>(
  apiBase: string,
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await giteeRequest(apiBase, path, token, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(formatGiteeError(res.status, text, Boolean(token.trim())));
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function repoBasePath(config: Pick<GiteeWorkspaceConfig, "owner" | "repo">): string {
  return `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
}

function rebuildTreeCache(tree: NonNullable<GiteeTreeResp["tree"]>, subpath: string): boolean {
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

async function fetchAndLoadTree(apiBase: string, config: GiteeWorkspaceConfig): Promise<void> {
  const rBase = repoBasePath(config);
  const treeResp = await giteeJson<GiteeTreeResp>(
    apiBase,
    `${rBase}/git/trees/${encodeURIComponent(config.branch)}?recursive=1`,
    config.token,
  );
  const entries = treeResp.tree ?? [];
  const found = rebuildTreeCache(entries, config.subpath);
  if (config.subpath && !found) {
    throw new Error(`分支「${config.branch}」中不存在子目录「${config.subpath}」`);
  }
}

async function readBlobBytesByPath(
  ws: ActiveGiteeWorkspace,
  rel: string,
): Promise<{ bytes: Uint8Array; sha: string; name: string }> {
  const repoPath = toRepoPath(ws, rel);
  const rBase = repoBasePath(ws.config);
  const resp = await giteeJson<GiteeContentsResp>(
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
    const blob = await giteeJson<{ content?: string }>(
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

function activateGiteeWorkspace(ws: ActiveGiteeWorkspace): void {
  const changed = !activeWs || activeWs.id !== ws.id || activeWs.rootPath !== ws.rootPath;
  if (changed) {
    revokeWorkspaceImages();
    watchedFiles.clear();
    contentCache.clear();
  }
  activeWs = ws;
  pendingWs = null;
}

export function deactivateGiteeWorkspace(): void {
  revokeWorkspaceImages();
  watchedFiles.clear();
  contentCache.clear();
  treeBlobs.clear();
  treeDirs.clear();
  activeWs = null;
  pendingWs = null;
}

export function clearPendingGiteeWorkspace(id?: string): void {
  if (!id || pendingWs?.id === id) pendingWs = null;
}

export async function connectGiteeWorkspace(
  input: GiteeWorkspaceConfig,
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
  const repoInfo = await giteeJson<GiteeRepoResp>(apiBase, rBase, token);
  const branch = input.branch.trim() || repoInfo.default_branch || "master";
  const pushPerm = repoInfo.permission?.push ?? repoInfo.permissions?.push;
  const effectiveReadOnly = Boolean(input.readOnly) || !token || pushPerm === false;

  const config: GiteeWorkspaceConfig = {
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

  const record: storage.GiteeWorkspaceRecord = {
    id,
    kind: "gitee",
    name,
    rootPath,
    gitee: config,
    updatedAt: Date.now(),
  };
  await storage.saveWorkspaceRecord(record);
  await storage.setLastWorkspaceId(id);

  const ws: ActiveGiteeWorkspace = {
    id,
    name,
    rootPath,
    subtitle,
    readOnly: effectiveReadOnly,
    config,
    apiBase,
    headSha: null,
    lastCheckAt: Date.now(),
  };
  activateGiteeWorkspace(ws);

  return {
    id,
    kind: "gitee",
    name,
    rootPath,
    readOnly: effectiveReadOnly,
    subtitle,
  };
}

export async function openRecentGiteeWorkspace(id: string): Promise<string> {
  const record = await storage.getWorkspaceRecord(id).catch(() => null);
  if (!record || record.kind !== "gitee") {
    throw new Error("该 Gitee 工作区记录已失效");
  }
  const meta = await connectGiteeWorkspace(record.gitee);
  return meta.rootPath;
}

export async function checkSavedGiteeWorkspace(
  record: storage.GiteeWorkspaceRecord,
): Promise<
  | { status: "granted"; id: string; name: string; rootPath: string }
  | { status: "prompt"; id: string; name: string; rootPath: string }
  | { status: "none" }
> {
  try {
    const meta = await connectGiteeWorkspace(record.gitee);
    return { status: "granted", id: meta.id, name: meta.name, rootPath: meta.rootPath };
  } catch {
    const displayName = makeDisplayName(record.gitee);
    pendingWs = {
      id: record.id,
      name: displayName,
      rootPath: record.rootPath,
      subtitle: makeSubtitle(record.gitee),
      readOnly: Boolean(record.gitee.readOnly || !record.gitee.token.trim()),
      config: record.gitee,
      apiBase: (record.gitee.apiBase || DEFAULT_API_BASE).replace(/\/+$/, ""),
      headSha: null,
      lastCheckAt: 0,
    };
    return { status: "prompt", id: record.id, name: displayName, rootPath: record.rootPath };
  }
}

export async function resumeSavedGiteeWorkspace(): Promise<string | null> {
  if (!pendingWs) return null;
  const meta = await connectGiteeWorkspace(pendingWs.config);
  return meta.rootPath;
}

export function _resetGiteeFsForTests(): void {
  deactivateGiteeWorkspace();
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

async function putOrPostContent(
  ws: ActiveGiteeWorkspace,
  repoPath: string,
  method: "POST" | "PUT",
  base64Content: string,
  message: string,
  sha?: string | null,
): Promise<{ content?: { sha?: string }; commit?: { sha?: string } }> {
  const body: Record<string, unknown> = {
    content: base64Content,
    message,
    branch: ws.config.branch,
  };
  if (method === "PUT" && sha) {
    body.sha = sha;
  }
  const rBase = repoBasePath(ws.config);
  const res = await giteeRequest(
    ws.apiBase,
    `${rBase}/contents/${encodeRepoPath(repoPath)}`,
    ws.config.token,
    { method, body: JSON.stringify(body) },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 409) {
      throw new Error("[CONFLICT] 云端文件已被修改，请先核对后再保存");
    }
    if (method === "POST" && res.status === 400 && /exists|已存在/i.test(text)) {
      throw new Error("[CONFLICT] 同名文件已存在，请换个文件名");
    }
    throw new Error(formatGiteeError(res.status, text, Boolean(ws.config.token.trim())));
  }
  return (await res.json()) as { content?: { sha?: string }; commit?: { sha?: string } };
}

async function deleteRepoFile(
  ws: ActiveGiteeWorkspace,
  repoPath: string,
  sha: string,
  message: string,
): Promise<string | null> {
  const rBase = repoBasePath(ws.config);
  const query = new URLSearchParams({
    sha,
    message,
    branch: ws.config.branch,
  });
  const resp = await giteeJson<{ commit?: { sha?: string } }>(
    ws.apiBase,
    `${rBase}/contents/${encodeRepoPath(repoPath)}?${query.toString()}`,
    ws.config.token,
    { method: "DELETE" },
  );
  return resp?.commit?.sha ?? null;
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

  const isCreate = Boolean(opts.createOnly || (!opts.expectedFingerprint && !knownSha));
  const json = await putOrPostContent(
    ws,
    repoPath,
    isCreate ? "POST" : "PUT",
    bytesToBase64(bytes),
    isCreate ? `docs: create ${rel}` : `docs: update ${rel}`,
    opts.expectedFingerprint || knownSha,
  );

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
  const keepRel = `${targetRelDir}/.gitkeep`;
  const resp = await putOrPostContent(
    ws,
    toRepoPath(ws, keepRel),
    "POST",
    "",
    `docs: create folder ${targetRelDir}`,
  );
  treeDirs.add(targetRelDir);
  registerParentDirs(targetRelDir);
  if (resp.content?.sha) {
    treeBlobs.set(keepRel, { sha: resp.content.sha, size: 0 });
  }
  if (resp.commit?.sha) {
    ws.headSha = resp.commit.sha;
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
  if (treeBlobs.has(toRel) || treeDirs.has(toRel)) {
    throw new Error("[CONFLICT] 目标名称已存在");
  }

  const isFile = treeBlobs.has(fromRel);
  const prefix = `${fromRel}/`;
  const affected: Array<{ oldRel: string; newRel: string; sha: string }> = [];

  if (isFile) {
    const meta = treeBlobs.get(fromRel)!;
    affected.push({ oldRel: fromRel, newRel: toRel, sha: meta.sha });
  } else {
    for (const [rel, meta] of treeBlobs.entries()) {
      if (rel.startsWith(prefix)) {
        affected.push({
          oldRel: rel,
          newRel: `${toRel}/${rel.slice(prefix.length)}`,
          sha: meta.sha,
        });
      }
    }
    if (!affected.length) {
      throw new Error("[MISSING] 未找到要重命名的文件或文件夹");
    }
  }

  // Gitee OpenAPI v5 无 Git Trees 写接口：逐项复制新路径全部成功后删除旧路径
  const createdEntries: Array<{ oldRel: string; newRel: string; newSha: string; size: number }> =
    [];
  for (const item of affected) {
    const { bytes } = await readBlobBytesByPath(ws, item.oldRel);
    const resp = await putOrPostContent(
      ws,
      toRepoPath(ws, item.newRel),
      "POST",
      bytesToBase64(bytes),
      `docs: rename ${item.oldRel} to ${item.newRel}`,
    );
    createdEntries.push({
      oldRel: item.oldRel,
      newRel: item.newRel,
      newSha: resp.content?.sha || item.sha,
      size: bytes.length,
    });
  }

  for (const item of affected) {
    const commitSha = await deleteRepoFile(
      ws,
      toRepoPath(ws, item.oldRel),
      item.sha,
      `docs: remove ${item.oldRel} after rename`,
    );
    if (commitSha) ws.headSha = commitSha;
  }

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
  for (const entry of createdEntries) {
    treeBlobs.delete(entry.oldRel);
    treeBlobs.set(entry.newRel, { sha: entry.newSha, size: entry.size });
    registerParentDirs(entry.newRel);
    const cached = contentCache.get(entry.oldRel);
    if (cached) {
      contentCache.delete(entry.oldRel);
      contentCache.set(entry.newRel, { sha: entry.newSha, content: cached.content });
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
    const commitSha = await deleteRepoFile(
      ws,
      toRepoPath(ws, rel),
      meta.sha,
      `docs: delete ${rel}`,
    );
    treeBlobs.delete(rel);
    contentCache.delete(rel);
    if (commitSha) ws.headSha = commitSha;
    return;
  }

  const prefix = `${rel}/`;
  const toDelete: Array<{ rel: string; sha: string }> = [];
  for (const [itemRel, meta] of treeBlobs.entries()) {
    if (itemRel.startsWith(prefix)) toDelete.push({ rel: itemRel, sha: meta.sha });
  }
  if (!toDelete.length) {
    throw new Error("[MISSING] 未找到要删除的文件或文件夹");
  }

  for (const item of toDelete) {
    const commitSha = await deleteRepoFile(
      ws,
      toRepoPath(ws, item.rel),
      item.sha,
      `docs: delete ${item.rel}`,
    );
    treeBlobs.delete(item.rel);
    contentCache.delete(item.rel);
    if (commitSha) ws.headSha = commitSha;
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

  const resp = await putOrPostContent(
    ws,
    toRepoPath(ws, assetRel),
    "POST",
    bytesToBase64(bytes),
    `assets: add ${finalName}`,
  );
  if (resp.content?.sha) {
    treeBlobs.set(assetRel, { sha: resp.content.sha, size: bytes.length });
    registerParentDirs(assetRel);
  }
  if (resp.commit?.sha) {
    ws.headSha = resp.commit.sha;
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
    const rBase = repoBasePath(wsSnapshot.config);
    const commit = await giteeJson<GiteeCommitResp>(
      wsSnapshot.apiBase,
      `${rBase}/commits/${encodeURIComponent(wsSnapshot.config.branch)}`,
      wsSnapshot.config.token,
    );
    if (activeWs !== wsSnapshot) return;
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

export const giteeWorkspaceProvider: WorkspaceProvider = {
  kind: "gitee",
  getActiveWorkspace(): ActiveWorkspaceMeta | null {
    if (!activeWs) return null;
    return {
      id: activeWs.id,
      kind: "gitee",
      name: activeWs.name,
      rootPath: activeWs.rootPath,
      readOnly: activeWs.readOnly,
      subtitle: activeWs.subtitle,
    };
  },
  isReadOnly: () => Boolean(activeWs?.readOnly),
  deactivate: deactivateGiteeWorkspace,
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
