// WebMCP 渐进增强适配层：零依赖暴露受控的只读与协同写作工具

import { isPathInside } from "../ui/paths";
import { isDocumentPath } from "../utils/docExt";
import type { DirEntryItem, HistorySnapMeta, SearchHit, WorkspaceKind } from "./bridge";
import { countDocumentWords } from "./typography";

export const DEFAULT_MAX_CHARS = 40_000;
export const MAX_ALLOWED_CHARS = 120_000;
export const DEFAULT_SEARCH_LIMIT = 50;
export const MAX_SEARCH_LIMIT = 150;

export interface WebMcpTabSummary {
  id: string;
  title: string;
  path: string | null;
  dirty: boolean;
  largeFileMode: boolean;
  viewMode: "rich" | "source";
}

export interface WebMcpWorkspaceStatus {
  hasWorkspace: boolean;
  workspaceDir: string | null;
  workspaceName: string | null;
  workspaceKind: WorkspaceKind | null;
  readOnly: boolean;
  activeTabId: string;
  tabs: WebMcpTabSummary[];
}

export interface WebMcpActiveDocument {
  id: string;
  title: string;
  path: string | null;
  dirty: boolean;
  largeFileMode: boolean;
  viewMode: "rich" | "source";
  content: string;
}

export interface WebMcpHeading {
  level: number;
  text: string;
  pos: number;
}

export interface WebMcpSelection {
  hasSelection: boolean;
  mode: "rich" | "source";
  markdown: string;
}

export interface WebMcpTabContentRecord {
  id: string;
  title: string;
  path: string | null;
  content: string;
  dirty: boolean;
  largeFileMode: boolean;
  viewMode: "rich" | "source";
}

export interface WebMcpDeps {
  getWorkspaceStatus: () => WebMcpWorkspaceStatus;
  getActiveDocument: () => WebMcpActiveDocument | null;
  getTabByPath: (path: string) => WebMcpTabContentRecord | null;
  getDocumentOutline: () => {
    title: string;
    path: string | null;
    largeFileMode: boolean;
    headings: WebMcpHeading[];
  } | null;
  getSelection: () => WebMcpSelection | null;
  listDir: (dir: string) => Promise<{ path: string; dirs: DirEntryItem[]; files: DirEntryItem[] }>;
  searchWorkspace: (root: string, query: string, limit: number) => Promise<SearchHit[]>;
  readTextFile: (path: string) => Promise<{ path: string; name: string; content: string }>;
  historyList: (path: string) => Promise<HistorySnapMeta[]>;
  historyRead: (path: string, ts: number) => Promise<string>;
}

export interface WebMcpController {
  supported: boolean;
  toolNames: string[];
  destroy: () => void;
}

export interface SliceDocumentResult {
  text: string;
  totalLines: number;
  totalChars: number;
  returnedStartLine: number;
  returnedEndLine: number;
  truncated: boolean;
}

export function resolveModelContext(
  doc?: Pick<Document, "modelContext"> | null,
  nav?: Pick<Navigator, "modelContext"> | null,
): ModelContext | null {
  const targetDoc = doc === undefined ? (typeof document !== "undefined" ? document : null) : doc;
  const targetNav = nav === undefined ? (typeof navigator !== "undefined" ? navigator : null) : nav;
  const fromDoc = targetDoc?.modelContext;
  if (fromDoc && typeof fromDoc.registerTool === "function") return fromDoc;
  const fromNav = targetNav?.modelContext;
  if (fromNav && typeof fromNav.registerTool === "function") return fromNav;
  return null;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function detectRootPrefix(p: string): string {
  const norm = p.replace(/\\/g, "/");
  return norm.match(/^(?:[a-z]:\/|\/\/[^/]+\/[^/]+|\/)/i)?.[0] ?? "";
}

function trimTrailingSlashes(p: string): string {
  const root = detectRootPrefix(p);
  const trimmed = p.replace(/\/+$/, "");
  return trimmed.length < root.length ? p.slice(0, root.length) : trimmed;
}

function isAbsolutePathLike(p: string): boolean {
  return /^(?:[a-z]:\/|\/\/|\/)/i.test(p);
}

function normalizePosixLike(p: string): string {
  const root = detectRootPrefix(p);
  const parts: string[] = [];
  for (const seg of p.slice(root.length).split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length > 0) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  const prefix = root && parts.length ? (root.endsWith("/") ? root : `${root}/`) : root;
  return prefix + parts.join("/");
}

/**
 * 将相对或绝对路径解析并限制在当前工作区根目录内。
 * 拒绝控制字符、通过 `..` 试图逃出根目录的相对路径及工作区外绝对路径。
 */
export function resolveWorkspaceScopedPath(
  workspaceDir: string | null | undefined,
  rawPath?: string | null,
): string {
  if (!workspaceDir || !workspaceDir.trim()) {
    throw new Error("当前尚未打开工作区");
  }
  const root = trimTrailingSlashes(workspaceDir.trim().replace(/\\/g, "/"));
  if (hasControlChar(root)) {
    throw new Error("工作区路径无效");
  }
  const input = (rawPath ?? "").trim();
  if (!input || input === "." || input === "/") {
    return root;
  }
  if (hasControlChar(input)) {
    throw new Error("路径包含非法控制字符");
  }
  const normalizedInput = input.replace(/\\/g, "/");
  let candidate: string;
  if (isAbsolutePathLike(normalizedInput)) {
    candidate = trimTrailingSlashes(normalizePosixLike(normalizedInput));
  } else {
    const stack: string[] = [];
    for (const seg of normalizedInput.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (stack.length === 0) {
          throw new Error("路径超出当前工作区范围");
        }
        stack.pop();
      } else {
        stack.push(seg);
      }
    }
    candidate =
      stack.length === 0 ? root : `${root.endsWith("/") ? root : `${root}/`}${stack.join("/")}`;
  }
  if (!isPathInside(candidate, root)) {
    throw new Error("路径超出当前工作区范围");
  }
  return candidate;
}

function toPositiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const n = Math.floor(value);
  return n >= 1 ? n : undefined;
}

/** 按 1-based 行区间与最大字符数切片文本，避免大文档撑爆 Agent 上下文 */
export function sliceDocumentText(
  text: string,
  opts: { startLine?: number; endLine?: number; maxChars?: number } = {},
): SliceDocumentResult {
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const totalLines = lines.length;
  const totalChars = normalized.length;
  const maxChars = Math.min(
    MAX_ALLOWED_CHARS,
    Math.max(100, toPositiveInt(opts.maxChars) ?? DEFAULT_MAX_CHARS),
  );
  const startLine = Math.min(totalLines, toPositiveInt(opts.startLine) ?? 1);
  const requestedEnd = toPositiveInt(opts.endLine) ?? totalLines;
  const endLine = Math.max(startLine, Math.min(totalLines, requestedEnd));

  const sliced = lines.slice(startLine - 1, endLine).join("\n");
  let truncated = startLine > 1 || endLine < totalLines;
  let resultText = sliced;
  let returnedEndLine = endLine;

  if (resultText.length > maxChars) {
    resultText = resultText.slice(0, maxChars);
    truncated = true;
    const lineBreaks = resultText.split("\n").length;
    returnedEndLine = Math.min(endLine, startLine + lineBreaks - 1);
  }

  return {
    text: resultText,
    totalLines,
    totalChars,
    returnedStartLine: startLine,
    returnedEndLine,
    truncated,
  };
}

function formatSuccess(payload: unknown): ModelContextToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
}

function formatError(err: unknown): ModelContextToolResult {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: message }) }],
  };
}

function readOptionalString(input: Record<string, unknown>, key: string): string | undefined {
  const val = input[key];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== "string") throw new Error(`参数 ${key} 必须是字符串`);
  return val;
}

function readRequiredString(input: Record<string, unknown>, key: string): string {
  const val = input[key];
  if (typeof val !== "string" || !val.trim()) {
    throw new Error(`缺少必填参数 ${key}`);
  }
  return val;
}

function readOptionalInt(input: Record<string, unknown>, key: string): number | undefined {
  const val = input[key];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new Error(`参数 ${key} 必须是数字`);
  }
  return Math.floor(val);
}

function readRequiredInt(input: Record<string, unknown>, key: string): number {
  const val = input[key];
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new Error(`缺少必填数字参数 ${key}`);
  }
  return Math.floor(val);
}

function sliceOptionsFromInput(input: Record<string, unknown>) {
  return {
    startLine: readOptionalInt(input, "startLine"),
    endLine: readOptionalInt(input, "endLine"),
    maxChars: readOptionalInt(input, "maxChars"),
  };
}

function buildTools(deps: WebMcpDeps): ModelContextTool[] {
  const resolveHistoryTargetPath = (rawPath?: string): string => {
    const ws = deps.getWorkspaceStatus();
    if (rawPath && rawPath.trim()) {
      return resolveWorkspaceScopedPath(ws.workspaceDir, rawPath);
    }
    const active = deps.getActiveDocument();
    if (!active?.path) {
      throw new Error("当前文档尚未保存到工作区，暂无历史快照");
    }
    return ws.workspaceDir ? resolveWorkspaceScopedPath(ws.workspaceDir, active.path) : active.path;
  };

  return [
    {
      name: "get_workspace_status",
      description: "获取当前工作区状态（类型、只读状态、已打开标签页列表与当前活动标签页）。",
      inputSchema: {
        type: "object",
        properties: {},
      },
      annotations: { readOnlyHint: true },
      execute: () => deps.getWorkspaceStatus(),
    },
    {
      name: "get_active_document",
      description: "读取当前活动文档的元信息、字数统计和 Markdown 正文；支持按行分段与截断。",
      inputSchema: {
        type: "object",
        properties: {
          startLine: { type: "number", description: "起始行号（1-based，可选）" },
          endLine: { type: "number", description: "结束行号（1-based，含该行，可选）" },
          maxChars: {
            type: "number",
            description: `最大返回字符数（默认 ${DEFAULT_MAX_CHARS}，上限 ${MAX_ALLOWED_CHARS}）`,
          },
        },
      },
      annotations: { readOnlyHint: true },
      execute: (input) => {
        const doc = deps.getActiveDocument();
        if (!doc) throw new Error("当前没有打开的活动文档");
        const words = countDocumentWords(doc.content);
        const sliced = sliceDocumentText(doc.content, sliceOptionsFromInput(input));
        return {
          id: doc.id,
          title: doc.title,
          path: doc.path,
          dirty: doc.dirty,
          largeFileMode: doc.largeFileMode,
          viewMode: doc.viewMode,
          words,
          content: sliced.text,
          totalLines: sliced.totalLines,
          totalChars: sliced.totalChars,
          returnedStartLine: sliced.returnedStartLine,
          returnedEndLine: sliced.returnedEndLine,
          truncated: sliced.truncated,
        };
      },
    },
    {
      name: "get_document_outline",
      description: "获取当前活动文档的标题大纲（层级、文本与位置）。",
      inputSchema: {
        type: "object",
        properties: {},
      },
      annotations: { readOnlyHint: true },
      execute: () => {
        const outline = deps.getDocumentOutline();
        if (!outline) throw new Error("当前没有打开的活动文档");
        return outline;
      },
    },
    {
      name: "get_selection",
      description: "获取当前编辑器选区对应的 Markdown 文本。",
      inputSchema: {
        type: "object",
        properties: {},
      },
      annotations: { readOnlyHint: true },
      execute: () => {
        const sel = deps.getSelection();
        if (!sel) throw new Error("当前没有打开的活动文档");
        return sel;
      },
    },
    {
      name: "list_workspace_files",
      description: "列出当前工作区根目录或指定子目录内的文件夹与文档列表。",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "工作区内的相对或绝对子目录路径（缺省为根目录）" },
        },
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const ws = deps.getWorkspaceStatus();
        const dir = resolveWorkspaceScopedPath(ws.workspaceDir, readOptionalString(input, "path"));
        const res = await deps.listDir(dir);
        return { dir: res.path, dirs: res.dirs, files: res.files };
      },
    },
    {
      name: "search_workspace",
      description: "在当前工作区内按关键词全文检索文档内容。",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "检索关键词" },
          limit: {
            type: "number",
            description: `返回结果上限（默认 ${DEFAULT_SEARCH_LIMIT}，范围 1~${MAX_SEARCH_LIMIT}）`,
          },
        },
        required: ["query"],
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const ws = deps.getWorkspaceStatus();
        const root = resolveWorkspaceScopedPath(ws.workspaceDir);
        const query = readRequiredString(input, "query").trim();
        const rawLimit = readOptionalInt(input, "limit") ?? DEFAULT_SEARCH_LIMIT;
        const limit = Math.min(MAX_SEARCH_LIMIT, Math.max(1, rawLimit));
        const hits = await deps.searchWorkspace(root, query, limit);
        return { query, total: hits.length, hits };
      },
    },
    {
      name: "read_workspace_document",
      description: "读取当前工作区内指定文档的内容（若该文档已在标签页打开，优先返回最新内存态）。",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "工作区内的文档路径（支持相对或绝对路径）" },
          startLine: { type: "number", description: "起始行号（1-based，可选）" },
          endLine: { type: "number", description: "结束行号（1-based，含该行，可选）" },
          maxChars: {
            type: "number",
            description: `最大返回字符数（默认 ${DEFAULT_MAX_CHARS}，上限 ${MAX_ALLOWED_CHARS}）`,
          },
        },
        required: ["path"],
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const ws = deps.getWorkspaceStatus();
        const resolved = resolveWorkspaceScopedPath(
          ws.workspaceDir,
          readRequiredString(input, "path"),
        );
        if (!isDocumentPath(resolved)) {
          throw new Error("仅支持读取受支持的文档格式（.md / .mdx / .markdown / .mdown / .txt）");
        }
        const sliceOpts = sliceOptionsFromInput(input);
        const openTab = deps.getTabByPath(resolved);
        if (openTab) {
          const isActive = openTab.id === ws.activeTabId;
          const activeDoc = isActive ? deps.getActiveDocument() : null;
          const content = activeDoc ? activeDoc.content : openTab.content;
          const sliced = sliceDocumentText(content, sliceOpts);
          return {
            path: openTab.path ?? resolved,
            title: openTab.title,
            source: "open-tab",
            dirty: activeDoc ? activeDoc.dirty : openTab.dirty,
            content: sliced.text,
            totalLines: sliced.totalLines,
            totalChars: sliced.totalChars,
            returnedStartLine: sliced.returnedStartLine,
            returnedEndLine: sliced.returnedEndLine,
            truncated: sliced.truncated,
          };
        }
        const file = await deps.readTextFile(resolved);
        const sliced = sliceDocumentText(file.content, sliceOpts);
        return {
          path: file.path,
          title: file.name,
          source: "workspace",
          dirty: false,
          content: sliced.text,
          totalLines: sliced.totalLines,
          totalChars: sliced.totalChars,
          returnedStartLine: sliced.returnedStartLine,
          returnedEndLine: sliced.returnedEndLine,
          truncated: sliced.truncated,
        };
      },
    },
    {
      name: "list_document_history",
      description: "列出指定文档（缺省为当前活动文档）的时光机历史快照元数据。",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "工作区内的文档路径（缺省为当前活动文档）" },
        },
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const targetPath = resolveHistoryTargetPath(readOptionalString(input, "path"));
        const snaps = await deps.historyList(targetPath);
        return { path: targetPath, snaps };
      },
    },
    {
      name: "read_document_history",
      description: "读取指定时间戳的时光机历史快照内容，支持按行分段与截断。",
      inputSchema: {
        type: "object",
        properties: {
          ts: { type: "number", description: "快照时间戳（由 list_document_history 返回）" },
          path: { type: "string", description: "工作区内的文档路径（缺省为当前活动文档）" },
          startLine: { type: "number", description: "起始行号（1-based，可选）" },
          endLine: { type: "number", description: "结束行号（1-based，含该行，可选）" },
          maxChars: {
            type: "number",
            description: `最大返回字符数（默认 ${DEFAULT_MAX_CHARS}，上限 ${MAX_ALLOWED_CHARS}）`,
          },
        },
        required: ["ts"],
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const ts = readRequiredInt(input, "ts");
        const targetPath = resolveHistoryTargetPath(readOptionalString(input, "path"));
        const raw = await deps.historyRead(targetPath, ts);
        const sliced = sliceDocumentText(raw, sliceOptionsFromInput(input));
        return {
          path: targetPath,
          ts,
          content: sliced.text,
          totalLines: sliced.totalLines,
          totalChars: sliced.totalChars,
          returnedStartLine: sliced.returnedStartLine,
          returnedEndLine: sliced.returnedEndLine,
          truncated: sliced.truncated,
        };
      },
    },
  ];
}

function wrapTool(tool: ModelContextTool): ModelContextTool {
  return {
    ...tool,
    execute: async (input, client) => {
      try {
        const safeInput = input && typeof input === "object" ? input : {};
        const payload = await tool.execute(safeInput, client);
        return formatSuccess(payload);
      } catch (err) {
        return formatError(err);
      }
    },
  };
}

/** 创建并注册 WebMCP 控制器（无浏览器支持时静默 no-op） */
export function createWebMcpController(
  deps: WebMcpDeps,
  opts: { modelContext?: ModelContext | null } = {},
): WebMcpController {
  const mc = opts.modelContext === undefined ? resolveModelContext() : opts.modelContext;
  if (!mc) {
    return {
      supported: false,
      toolNames: [],
      destroy() {},
    };
  }

  const controller = new AbortController();
  const registeredNames: string[] = [];
  let destroyed = false;

  const tools = buildTools(deps).map(wrapTool);
  for (const tool of tools) {
    try {
      const maybePromise = mc.registerTool(tool, { signal: controller.signal });
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === "function") {
        void (maybePromise as Promise<void>).catch(() => {
          // 忽略浏览器实验性实现下的异步注册拒绝
        });
      }
      registeredNames.push(tool.name);
    } catch {
      // 兼容不接受第二个参数（options.signal）的早期原型实现
      try {
        const fallbackPromise = mc.registerTool(tool);
        if (fallbackPromise && typeof (fallbackPromise as Promise<void>).catch === "function") {
          void (fallbackPromise as Promise<void>).catch(() => {});
        }
        registeredNames.push(tool.name);
      } catch {
        // 单个工具注册失败不影响其他工具与主应用运行
      }
    }
  }

  return {
    supported: true,
    toolNames: registeredNames,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      controller.abort();
      if (typeof mc.unregisterTool === "function") {
        for (const name of registeredNames) {
          try {
            const res = mc.unregisterTool(name);
            if (res && typeof (res as Promise<void>).catch === "function") {
              void (res as Promise<void>).catch(() => {});
            }
          } catch {
            // 忽略注销异常
          }
        }
      }
    },
  };
}

export function initWebMcp(deps: WebMcpDeps): WebMcpController {
  return createWebMcpController(deps);
}
