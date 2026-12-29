// 桥接层：纯 Chromium PWA 实现（File System Access API + IndexedDB + localStorage）

import { APP_ID, APP_NAME, APP_VERSION } from "../appInfo";
import type { LocalePreference } from "../i18n";
import type { SkinId, ThemeMode } from "../styles/skins";
import { fileUrlToLocalPath, resolveLocalPath } from "../ui/paths";
import { checkedFile, outputBytes } from "../ui/largeFile";
import type { LastSession } from "../ui/session";
import * as imageHost from "./imageHost";
import * as webFs from "./webFs";
import * as workspaceManager from "./workspaceManager";

export {
  DEFAULT_IMAGE_HOST_SETTINGS,
  isImageHostConfigured,
  normalizeImageHostSettings,
  type GitHubImageHostConfig,
  type ImageHostKind,
  type ImageHostSettings,
  type ImageHostTestResult,
  type ImageUploadResult,
  type S3ImageHostConfig,
} from "./imageHost";

export type {
  ActiveWorkspace,
  ExportFileOptions,
  PendingWorkspaceInfo,
  SavedWorkspaceCheck,
} from "./webFs";
export { isCloudWorkspaceKind } from "./workspaceProvider";
export type {
  ActiveWorkspaceMeta,
  FileFingerprintResp,
  GiteeWorkspaceConfig,
  GitHubWorkspaceConfig,
  RecentWorkspaceItem,
  WebDavWorkspaceConfig,
  WorkspaceKind,
} from "./workspaceProvider";

export interface ReadFileResp {
  diskBytes?: number;
  path: string;
  name: string;
  content: string;
  encoding: string;
  hadErrors?: boolean;
  eol: "LF" | "CRLF";
  fingerprint?: string;
}

export type SaveMode = "manual" | "auto" | "auto-close";
export interface WriteFileResp {
  fingerprint: string;
  diskBytes?: number;
  snapshotStatus: "skipped" | "saved" | "unchanged" | "throttled" | "failed";
  snapshotError?: string | null;
}

export interface ExternalFileChangeEvent {
  /** 前端调用 watchFile 时传入的虚拟路径 */
  path: string;
  kind: "modified" | "removed";
  timestamp: number;
}

export interface DirEntryItem {
  name: string;
  path: string;
}

export interface ListDirResp {
  path: string;
  dirs: DirEntryItem[];
  files: DirEntryItem[];
}

export interface SearchHit {
  path: string;
  name: string;
  relPath: string;
  line: number;
  snippet: string;
}

export interface HistorySnapMeta {
  ts: number;
  size: number;
}

export interface DraftRecord {
  id: string;
  path: string | null;
  content: string;
  savedAt: number;
  baseFingerprint?: string | null;
}

export interface CustomThemeMeta {
  id: string;
  name: string;
  path: string;
  size: number;
}

export interface AppSettings {
  /** 界面语言偏好：跟随系统 / 简体中文 / English（默认 zh-CN） */
  locale?: LocalePreference;
  autoSave?: boolean;
  /** 云端仓库是否自动保存（默认 false，手动 Ctrl+S 提交） */
  cloudAutoSave?: boolean;
  /** 云端仓库自动保存间隔（秒，默认 60） */
  cloudAutoSaveIntervalSec?: number;
  /** 用户自定义快捷键覆盖表（actionId -> 规范化组合键；空字符串表示已解绑） */
  customShortcuts?: Record<string, string>;
  assetDirMode?: "per-doc" | "shared" | "image-host";
  assetDirName?: string;
  imageHost?: imageHost.ImageHostSettings;
  showReadingTime?: boolean;
  softLineBreaks?: boolean;
  /** 是否启用 MDX 组件渲染与快捷插入（默认 true） */
  enableMdx?: boolean;
  skin?: SkinId;
  /** 明暗模式：浅色 / 深色 / 跟随系统（默认跟随当前皮肤） */
  themeMode?: ThemeMode;
  /** 首选浅色皮肤（默认 porcelain） */
  lightSkin?: SkinId;
  /** 首选深色皮肤（默认 midnight） */
  darkSkin?: SkinId;
  sidebar?: boolean;
  focusMode?: boolean;
  typewriterMode?: boolean;
  splitSyncScroll?: boolean;
  splitRatio?: number;
  immersiveWing?: "mist" | "desk";
  /** 当前启用的自定义主题 ID，空字符串表示仅用内置皮肤 */
  customThemeId?: string;
  /** 设置中心内联编写的附加自定义 CSS */
  customCss?: string;
  /** 是否在顶栏显示「发布 / 导出」按钮，默认 true */
  showPublishButton?: boolean;
  /** 界面字体，空字符串表示跟随主题 */
  uiFont?: string;
  /** 编辑器正文字体，空字符串表示跟随主题 */
  editorFont?: string;
  /** 代码字体，空字符串表示跟随主题 */
  codeFont?: string;
  /** 编辑区正文字号（px，默认 15.5，支持 Ctrl+滚轮调节） */
  editorFontSize?: number;
  /** 正文默认行距（默认 1.82） */
  editorLineHeight?: number;
  /** 左侧目录 / 大纲栏宽度（px，默认 248，范围 180 ~ 520） */
  sidebarWidth?: number;
  sidebarPane?: "files" | "outline" | "search";
  /** 大纲停靠位置：左侧栏页签（默认）或右侧独立栏 */
  outlineDock?: "left" | "right";
  /** 正文版心宽度（px，默认 780，范围 560 ~ 1600） */
  editorWidth?: number;
  editorMaxWidth?: number;
  /** 正文是否铺满可用宽度，默认 false */
  editorFullWidth?: boolean;
  /** 启动后是否自动静默检查更新，默认 true */
  autoCheckUpdate?: boolean;
  /** 用户选择跳过的版本号，启动时不再打扰 */
  skipUpdateVersion?: string;
  recentDir?: string;
  restoreSession?: boolean;
  lastSession?: LastSession | null;
}

let settingsLoadFailed = false;
export const wasSettingsLoadFailed = () => settingsLoadFailed;

const LS_SETTINGS = `${APP_ID}-v1-settings`;
const LS_THEMES = `${APP_ID}-v1-themes`;
const MAX_THEME_CSS_BYTES = 512 * 1024;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

// 缺少设置可正常新建；格式损坏时只用默认值运行，避免自动保存覆盖原文。
function readLocalSettings(): AppSettings | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(LS_SETTINGS) ?? "{}");
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

function readLocalThemes(): Record<string, { name: string; css: string }> {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_THEMES) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function writeLocalThemes(map: Record<string, { name: string; css: string }>): void {
  localStorage.setItem(LS_THEMES, JSON.stringify(map));
}

function safeThemeId(raw: string): string {
  const id = raw
    .trim()
    .replace(/\.css$/i, "")
    .trim();
  if (!id || id === "." || id === ".." || id.length > 64) throw new Error("主题名称不合法");
  // 拦截主题名中的非法路径与控制字符
  // oxlint-disable-next-line no-control-regex
  if (/[/\\:*?"<>|\u0000-\u001f]/.test(id)) throw new Error("主题名称包含非法字符");
  return id;
}

function localThemeMetas(): CustomThemeMeta[] {
  const map = readLocalThemes();
  return Object.entries(map)
    .map(([id, t]) => ({
      id,
      name: t.name || id,
      path: `themes/${id}.css`,
      size: new TextEncoder().encode(t.css).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const THEME_TEMPLATE = `/* ${APP_NAME} 自定义 CSS 主题示例（适配新版变量并兼容旧变量）
   若做暗色主题，请加上 color-scheme: dark; ，界面滚动条与表单会自动切到暗色。 */
:root {
  color-scheme: light;
  --ui-bg: #fbfdff;
  --ui-panel: #f1f5fb;
  --ui-card: #ffffff;
  --ui-float: rgba(255, 255, 255, 0.88);
  --ui-border: rgba(25, 48, 94, 0.085);
  --ui-border2: rgba(25, 48, 94, 0.16);
  --ui-text: #131b2e;
  --ui-text2: #4a5670;
  --ui-accent: #1f7a5c;
  --ui-accent-soft: rgba(31, 122, 92, 0.10);
  --ui-code-bg: #f4f7fc;
  --font-ui: "Inter", "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-body: "Inter", "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-editor: var(--font-body);
  --editor-line-height: 1.85;
  --ui-radius: 8px;
}

.ProseMirror {
  line-height: var(--editor-line-height, 1.85);
  letter-spacing: 0.01em;
}
`;

/** 当前是否为 macOS（快捷键文案与平台样式区分） */
export const isMac = (): boolean =>
  typeof navigator !== "undefined" && /mac/i.test(navigator.userAgent);

/** 当前是否为 Windows */
export const isWindows = (): boolean =>
  typeof navigator !== "undefined" && !isMac() && /windows/i.test(navigator.userAgent || "");

/** 同步返回可用于 <img> 的地址：外链/data/blob 原样返回，工作区内图片返回已缓存 blob URL */
export function resolveImageDisplaySrc(src: string, docPath: string | null): string {
  if (/^(?:https?:|data:|blob:)/i.test(src)) return src;
  if (workspaceManager.isStandaloneFilePath(docPath)) return "";
  const path = resolveLocalPath(docPath, src);
  if (path) {
    if (workspaceManager.isStandaloneFilePath(path)) return "";
    const ws = workspaceManager.getActiveWorkspace();
    if (!ws || !path.startsWith(ws.rootPath + "/")) return "";
    return workspaceManager.getCachedImageBlobUrl(path);
  }
  return /^file:\/\//i.test(src) ? "" : src;
}

/** 异步从当前工作区读取图片并生成缓存 blob URL */
export async function resolveImageDisplaySrcAsync(
  src: string,
  docPath: string | null,
): Promise<string> {
  if (/^(?:https?:|data:|blob:)/i.test(src)) return src;
  if (workspaceManager.isStandaloneFilePath(docPath)) return "";
  const path = resolveLocalPath(docPath, src);
  if (!path) return /^file:\/\//i.test(src) ? "" : src;
  if (workspaceManager.isStandaloneFilePath(path)) return "";
  const ws = workspaceManager.getActiveWorkspace();
  if (!ws || !path.startsWith(ws.rootPath + "/")) return "";
  return workspaceManager.getImageBlobUrl(path);
}

export const fileUrlToPath = fileUrlToLocalPath;

export function resolveLocalFilePath(src: string, docPath: string | null): string | null {
  if (/^(?:https?:|data:|blob:)/i.test(src)) return null;
  if (workspaceManager.isStandaloneFilePath(docPath)) return null;
  const resolved = resolveLocalPath(docPath, src);
  if (!resolved || workspaceManager.isStandaloneFilePath(resolved)) return null;
  const ws = workspaceManager.getActiveWorkspace();
  if (!ws) return resolved;
  return resolved.startsWith(ws.rootPath + "/") ? resolved : null;
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  const clamp = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

export const bridge = {
  isFsApiSupported: (): boolean => webFs.isFsApiSupported(),
  isStandaloneFilePath: (path: string | null | undefined): boolean =>
    workspaceManager.isStandaloneFilePath(path),
  registerStandaloneFileHandle: (handle: FileSystemFileHandle) =>
    workspaceManager.registerStandaloneFileHandle(handle),
  unregisterStandaloneFile: (path: string): void => workspaceManager.unregisterStandaloneFile(path),

  checkSavedWorkspace: () => workspaceManager.checkSavedWorkspace(),
  resumeSavedWorkspace: () => workspaceManager.resumeSavedWorkspace(),
  clearSavedWorkspaceSelection: () => workspaceManager.clearSavedWorkspaceSelection(),
  listRecentWorkspaces: (limit?: number) => workspaceManager.listRecentWorkspaces(limit),
  openRecentWorkspace: (id: string) => workspaceManager.openRecentWorkspace(id),
  removeRecentWorkspace: (id: string) => workspaceManager.removeRecentWorkspace(id),
  createBrowserWorkspace: (name?: string) => workspaceManager.createBrowserWorkspace(name),
  ensureWelcomeBrowserWorkspace: () => workspaceManager.ensureWelcomeBrowserWorkspace(),
  exportBrowserWorkspaceToLocalFolder: () => workspaceManager.exportBrowserWorkspaceToLocalFolder(),
  connectGitHubWorkspace: (config: import("./workspaceProvider").GitHubWorkspaceConfig) =>
    workspaceManager.connectGitHubWorkspace(config),
  connectGiteeWorkspace: (config: import("./workspaceProvider").GiteeWorkspaceConfig) =>
    workspaceManager.connectGiteeWorkspace(config),
  connectWebDavWorkspace: (config: import("./workspaceProvider").WebDavWorkspaceConfig) =>
    workspaceManager.connectWebDavWorkspace(config),
  getActiveWorkspace: () => workspaceManager.getActiveWorkspace(),
  getActiveWorkspaceKind: () => workspaceManager.getActiveWorkspaceKind(),
  isWorkspaceReadOnly: () => workspaceManager.isWorkspaceReadOnly(),
  getPendingWorkspace: () => webFs.getPendingWorkspace(),
  openDroppedDirectoryHandle: (handle: FileSystemDirectoryHandle) =>
    workspaceManager.openDroppedDirectoryHandle(handle),
  importFilesToWorkspace: (files: File[], targetDir?: string) =>
    workspaceManager.importFilesToWorkspace(files, targetDir),
  checkWatchedFiles: () => workspaceManager.checkWatchedFiles(),
  exportBinaryFile: (defaultName: string, bytes: Uint8Array, opts?: webFs.ExportFileOptions) =>
    webFs.exportBinaryFile(defaultName, bytes, opts),

  async sessionIsOwner(): Promise<boolean> {
    return webFs.acquireSessionOwnership();
  },

  async sessionSave(session: LastSession): Promise<boolean> {
    if (readLocalSettings()?.restoreSession !== true) return false;
    await bridge.settingsSet({ lastSession: session });
    return true;
  },

  async pickFolder(): Promise<string | null> {
    return workspaceManager.pickLocalFolder();
  },

  async readTextFile(path: string, opts?: { smallOnly?: boolean }): Promise<ReadFileResp> {
    return checkedFile(await workspaceManager.readTextFile(path, opts), opts?.smallOnly);
  },

  async writeTextFile(
    path: string,
    content: string,
    eol: "LF" | "CRLF" = "LF",
    opts: {
      saveMode?: SaveMode;
      expectedFingerprint?: string | null;
      allowCreate?: boolean;
      createOnly?: boolean;
    } = {},
  ): Promise<WriteFileResp> {
    const diskBytes = outputBytes(content, eol);
    const res = await workspaceManager.writeTextFile(path, content, eol, opts);
    return { ...res, diskBytes: res.diskBytes ?? diskBytes };
  },

  async watchFile(path: string): Promise<void> {
    workspaceManager.watchFile(path);
  },

  async unwatchFile(path: string): Promise<void> {
    workspaceManager.unwatchFile(path);
  },

  async onExternalFileChanged(cb: (ev: ExternalFileChangeEvent) => void): Promise<() => void> {
    return workspaceManager.onExternalFileChanged(cb);
  },

  async onExternalDirChanged(cb: (dirs: string[]) => void): Promise<() => void> {
    return workspaceManager.onExternalDirChanged(cb);
  },

  async statFileFingerprint(path: string) {
    return workspaceManager.statFileFingerprint(path);
  },

  isLocalFilePath(path: string | null | undefined): boolean {
    return workspaceManager.isLocalFilePath(path);
  },

  async listDir(dir: string): Promise<ListDirResp> {
    return workspaceManager.listDir(dir);
  },

  async createFile(dir: string, name: string): Promise<string> {
    return workspaceManager.createFile(dir, name);
  },

  async createDir(dir: string, name: string): Promise<string> {
    return workspaceManager.createDir(dir, name);
  },

  async renameItem(from: string, newName: string): Promise<string> {
    return workspaceManager.renameItem(from, newName);
  },

  async deleteItem(path: string): Promise<void> {
    return workspaceManager.deleteItem(path);
  },

  async searchWorkspace(root: string, query: string, limit = 150): Promise<SearchHit[]> {
    return workspaceManager.searchWorkspace(root, query, limit);
  },

  async saveAsset(
    docPath: string,
    fileName: string,
    bytes: Uint8Array,
    opts: { assetDirMode?: "per-doc" | "shared"; assetDirName?: string } = {},
  ): Promise<string> {
    return workspaceManager.saveAsset(docPath, fileName, bytes, opts);
  },

  async uploadImageToHost(
    fileName: string,
    bytes: Uint8Array,
    mime: string,
    settings?: imageHost.ImageHostSettings,
  ): Promise<imageHost.ImageUploadResult> {
    return imageHost.uploadImageToHost(settings, { fileName, bytes, mime });
  },

  async testImageHostConnection(
    settings?: imageHost.ImageHostSettings,
  ): Promise<imageHost.ImageHostTestResult> {
    return imageHost.testImageHostConnection(settings);
  },

  async readImageBase64(path: string): Promise<{ mime: string; base64: string }> {
    return workspaceManager.readImageBase64(path);
  },

  async historyList(docPath: string): Promise<HistorySnapMeta[]> {
    return workspaceManager.historyList(docPath);
  },

  async historyRead(docPath: string, ts: number): Promise<string> {
    return workspaceManager.historyRead(docPath, ts);
  },

  async historySnap(
    docPath: string,
    content: string,
    kind?: "doc" | "backup",
  ): Promise<"saved" | "unchanged"> {
    return workspaceManager.historySnap(docPath, content, kind);
  },

  async historyClear(docPath: string): Promise<void> {
    return workspaceManager.historyClear(docPath);
  },

  async draftSave(
    id: string,
    path: string | null,
    content: string,
    baseFingerprint: string | null = null,
  ): Promise<void> {
    return webFs.draftSave(id, path, content, baseFingerprint);
  },

  async draftClear(id: string): Promise<void> {
    return webFs.draftClear(id);
  },

  async draftList(): Promise<DraftRecord[]> {
    return webFs.draftList();
  },

  async settingsGet(): Promise<AppSettings> {
    try {
      const value = readLocalSettings();
      if (!isPlainObject(value)) settingsLoadFailed = true;
      return isPlainObject(value) ? value : {};
    } catch (e) {
      settingsLoadFailed = true;
      console.error("读取设置失败，已回退默认设置：", e);
      return {};
    }
  },

  async settingsSet(patch: Partial<AppSettings>): Promise<void> {
    const cur = readLocalSettings();
    if (cur) localStorage.setItem(LS_SETTINGS, JSON.stringify({ ...cur, ...patch }));
  },

  async flushSettings(): Promise<void> {
    // localStorage 同步写入，无需等待队列
  },

  /** 把当前皮肤顶栏底色同步到浏览器 theme-color 元标签 */
  async syncWindowChrome(
    bg: [number, number, number],
    _text: [number, number, number],
    _isDark: boolean,
  ): Promise<void> {
    if (typeof document === "undefined") return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.content = rgbToHex(bg);
  },

  async themesList(): Promise<CustomThemeMeta[]> {
    return localThemeMetas();
  },

  async themesRead(id: string): Promise<string> {
    const theme = readLocalThemes()[safeThemeId(id)];
    if (!theme) throw new Error("主题文件不存在");
    return theme.css;
  },

  /** 导入 .css 主题；用户取消选择时返回 null */
  async themesImport(): Promise<CustomThemeMeta | null> {
    const file = await new Promise<File | null>((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".css";
      input.addEventListener("change", () => resolve(input.files?.[0] || null), { once: true });
      input.addEventListener("cancel", () => resolve(null), { once: true });
      input.click();
    });
    if (!file) return null;
    if (file.size > MAX_THEME_CSS_BYTES) throw new Error("主题文件超过 512 KB 上限");
    const css = await file.text();
    const id = safeThemeId(file.name);
    const map = readLocalThemes();
    map[id] = { name: id, css };
    writeLocalThemes(map);
    return { id, name: id, path: `themes/${id}.css`, size: file.size };
  },

  async themesCreateTemplate(): Promise<CustomThemeMeta> {
    const id = "custom-template";
    const map = readLocalThemes();
    if (!map[id]) {
      map[id] = { name: id, css: THEME_TEMPLATE };
      writeLocalThemes(map);
    }
    const css = map[id].css;
    return {
      id,
      name: id,
      path: `themes/${id}.css`,
      size: new TextEncoder().encode(css).length,
    };
  },

  /** 导出当前选中的自定义主题，若未指定则导出示例模板 .css */
  async exportThemeCss(id?: string): Promise<boolean> {
    const map = readLocalThemes();
    const cleanId = id ? safeThemeId(id) : "";
    const content = (cleanId && map[cleanId]?.css) || THEME_TEMPLATE;
    const fileName = `${cleanId || `${APP_ID}-theme`}.css`;
    return webFs.exportBinaryFile(fileName, new TextEncoder().encode(content), {
      description: "CSS 主题文件",
      mime: "text/css",
      extensions: ["css"],
    });
  },

  async openExternal(url: string): Promise<void> {
    if (!/^(https?:|mailto:)/i.test(url)) return;
    window.open(url, "_blank", "noopener");
  },

  async getAppVersion(): Promise<string> {
    return APP_VERSION;
  },
};
