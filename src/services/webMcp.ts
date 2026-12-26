// WebMCP 渐进增强适配层：零依赖暴露受控的只读与协同写作工具

import type { MdxComponentId } from "../editor/mdxInsert";
import type { ConfirmChoice, ConfirmDialogOptions } from "../ui/dialogs";
import { isPathInside } from "../ui/paths";
import { isDocumentPath } from "../utils/docExt";
import type { DirEntryItem, HistorySnapMeta, SearchHit, WorkspaceKind } from "./bridge";
import { countDocumentWords } from "./typography";

export const PUBLISH_TARGETS = ["wechat", "zhihu", "juejin", "card", "export"] as const;
export type WebMcpPublishTarget = (typeof PUBLISH_TARGETS)[number];

export const MDX_COMPONENT_IDS: readonly MdxComponentId[] = [
  "callout",
  "tabs",
  "card",
  "details",
  "steps",
  "qrcode",
  "mdx-block",
  "badge",
  "kbd",
  "expr",
];

const BLOB_MARKDOWN_RE = /!\[[^\]]*\]\(\s*blob:/i;
const BLOB_IMG_HTML_RE = /<img\b[^>]*\bsrc\s*=\s*["']?\s*blob:/i;
const BLOB_LINK_RE = /\]\(\s*blob:/i;

/** 拒绝将浏览器临时 blob: URL 写入 Markdown 源码 */
export function assertSafeMarkdown(markdown: string): void {
  if (
    BLOB_MARKDOWN_RE.test(markdown) ||
    BLOB_IMG_HTML_RE.test(markdown) ||
    BLOB_LINK_RE.test(markdown)
  ) {
    throw new Error("不允许将临时 blob: 地址写入 Markdown 源码");
  }
}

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
  // 阶段 2：写门禁与内存态可撤销编辑工具
  isComposing: () => boolean;
  hasOpenModalDialog: () => boolean;
  isMdxEnabled: () => boolean;
  prepareDocument: () => boolean;
  confirmDialog: (opts: ConfirmDialogOptions) => Promise<ConfirmChoice>;
  backupHistorySnapshot: (docPath: string, content: string) => Promise<unknown>;
  replaceSelection: (markdown: string) => { mode: "rich" | "source" };
  insertMarkdown: (markdown: string, position: "cursor" | "end") => { mode: "rich" | "source" };
  insertMermaidDiagram: (code: string) => { mode: "rich" | "source" };
  insertMdxComponent: (component: MdxComponentId) => { mode: "rich" | "source" };
  formatCnTypography: () => { count: number };
  replaceDocumentContent: (markdown: string) => { mode: "rich" | "source" };
  // 阶段 3：工作区文档操作与发布预览联动
  openWorkspaceDocument: (path: string) => Promise<WebMcpTabSummary | null>;
  createWorkspaceDocument: (
    fullPath: string,
    content: string,
  ) => Promise<{ path: string; title: string }>;
  saveActiveDocument: () => Promise<boolean>;
  openPublishPreview: (target: WebMcpPublishTarget, seedText?: string) => void;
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

function readRequiredStringAllowWhitespace(input: Record<string, unknown>, key: string): string {
  const val = input[key];
  if (typeof val !== "string") {
    throw new Error(`缺少必填字符串参数 ${key}`);
  }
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

function assertCanMutateEditor(deps: WebMcpDeps): WebMcpActiveDocument {
  if (deps.isComposing()) {
    throw new Error("当前正在使用输入法组字，请完成后再执行编辑操作");
  }
  if (deps.hasOpenModalDialog()) {
    throw new Error("当前有打开的弹窗，请先关闭后再执行编辑操作");
  }
  const active = deps.getActiveDocument();
  if (!active) {
    throw new Error("当前没有打开的活动文档");
  }
  if (active.largeFileMode) {
    throw new Error("大文件只读保护模式暂不支持 AI 直接编辑，请先拆分文档");
  }
  if (!deps.prepareDocument()) {
    throw new Error("当前编辑区尚未就绪（可能存在未提交的 HTML 块或预览异常）");
  }
  return active;
}

async function confirmWithUser(
  client: ModelContextClient | undefined,
  deps: WebMcpDeps,
  opts: ConfirmDialogOptions,
): Promise<boolean> {
  const ask = async () => (await deps.confirmDialog(opts)) === "primary";
  if (client && typeof client.requestUserInteraction === "function") {
    return Boolean(await client.requestUserInteraction(ask));
  }
  return ask();
}

function buildTools(deps: WebMcpDeps): ModelContextTool[] {
  let writeChain: Promise<unknown> = Promise.resolve();
  const runExclusiveWrite = <T>(fn: () => Promise<T> | T): Promise<T> => {
    const next = writeChain.then(fn, fn);
    writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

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
    {
      name: "replace_selection",
      description: "将当前选区替换为指定的 Markdown 内容（仅改编辑区内存态，可 Ctrl+Z 撤销）。",
      inputSchema: {
        type: "object",
        properties: {
          markdown: { type: "string", description: "用于替换当前选区的 Markdown 文本" },
        },
        required: ["markdown"],
      },
      annotations: { readOnlyHint: false },
      execute: (input) =>
        runExclusiveWrite(() => {
          const markdown = readRequiredStringAllowWhitespace(input, "markdown");
          assertSafeMarkdown(markdown);
          assertCanMutateEditor(deps);
          const result = deps.replaceSelection(markdown);
          return { applied: true, mode: result.mode };
        }),
    },
    {
      name: "insert_markdown",
      description: "在当前光标位置或文末插入 Markdown 片段（仅改编辑区内存态，可 Ctrl+Z 撤销）。",
      inputSchema: {
        type: "object",
        properties: {
          markdown: { type: "string", description: "要插入的 Markdown 内容" },
          position: {
            type: "string",
            enum: ["cursor", "end"],
            description: "插入位置：cursor（光标处，默认）或 end（文末）",
          },
        },
        required: ["markdown"],
      },
      annotations: { readOnlyHint: false },
      execute: (input) =>
        runExclusiveWrite(() => {
          const markdown = readRequiredStringAllowWhitespace(input, "markdown");
          if (!markdown) throw new Error("插入内容不能为空");
          assertSafeMarkdown(markdown);
          const rawPos = readOptionalString(input, "position") ?? "cursor";
          if (rawPos !== "cursor" && rawPos !== "end") {
            throw new Error("参数 position 仅支持 cursor 或 end");
          }
          assertCanMutateEditor(deps);
          const result = deps.insertMarkdown(markdown, rawPos);
          return { applied: true, mode: result.mode, position: rawPos };
        }),
    },
    {
      name: "insert_mermaid_diagram",
      description: "在当前文档中插入自定义 Mermaid 图表代码块（可 Ctrl+Z 撤销）。",
      inputSchema: {
        type: "object",
        properties: {
          code: { type: "string", description: "合法的 Mermaid 图表源码" },
        },
        required: ["code"],
      },
      annotations: { readOnlyHint: false },
      execute: (input) =>
        runExclusiveWrite(() => {
          const code = readRequiredString(input, "code");
          assertCanMutateEditor(deps);
          const result = deps.insertMermaidDiagram(code);
          return { applied: true, mode: result.mode };
        }),
    },
    {
      name: "insert_mdx_component",
      description: "在当前文档中插入内置 MDX 组件（需在设置中开启 MDX 组件支持）。",
      inputSchema: {
        type: "object",
        properties: {
          component: {
            type: "string",
            enum: [...MDX_COMPONENT_IDS],
            description: "要插入的内置 MDX 组件标识",
          },
        },
        required: ["component"],
      },
      annotations: { readOnlyHint: false },
      execute: (input) =>
        runExclusiveWrite(() => {
          if (!deps.isMdxEnabled()) {
            throw new Error("当前已关闭 MDX 组件支持，请在「设置 → 写作与文件」中开启后重试");
          }
          const component = readRequiredString(input, "component").trim() as MdxComponentId;
          if (!MDX_COMPONENT_IDS.includes(component)) {
            throw new Error(`不支持的 MDX 组件类型：${component}`);
          }
          assertCanMutateEditor(deps);
          const result = deps.insertMdxComponent(component);
          return { applied: true, mode: result.mode, component };
        }),
    },
    {
      name: "format_cn_typography",
      description: "一键整理当前文档的中文标点与中英文空格（支持 Ctrl+Z 一步撤销）。",
      inputSchema: {
        type: "object",
        properties: {},
      },
      annotations: { readOnlyHint: false },
      execute: () =>
        runExclusiveWrite(() => {
          assertCanMutateEditor(deps);
          const result = deps.formatCnTypography();
          return { applied: true, count: result.count };
        }),
    },
    {
      name: "replace_document_content",
      description:
        "整篇替换当前活动文档的编辑区内容（强制要求用户确认，替换前自动留存时光机备份，不会自动保存落盘）。",
      inputSchema: {
        type: "object",
        properties: {
          markdown: { type: "string", description: "替换后的完整 Markdown 正文" },
          reason: { type: "string", description: "向用户展示的修改原因说明（可选）" },
        },
        required: ["markdown"],
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
      execute: (input, client) =>
        runExclusiveWrite(async () => {
          const markdown = readRequiredStringAllowWhitespace(input, "markdown");
          const reason = readOptionalString(input, "reason")?.trim();
          assertSafeMarkdown(markdown);
          const active = assertCanMutateEditor(deps);
          const reasonLine = reason ? `\n\n说明：${reason}` : "";
          const confirmed = await confirmWithUser(client, deps, {
            title: "确认整篇替换文档内容",
            message: `外部 AI 助手请求整篇替换「${active.title}」的编辑区内容。${reasonLine}\n\n仅修改编辑区（可按 Ctrl+Z 撤销），不会自动保存覆写文件。`,
            primaryText: "确认替换",
            cancelText: "取消",
            danger: true,
          });
          if (!confirmed) {
            return { applied: false, cancelled: true };
          }
          // 用户确认过程中状态可能发生变化，再次校验
          const current = assertCanMutateEditor(deps);
          if (current.id !== active.id) {
            throw new Error("确认期间当前文档已切换，已取消替换");
          }
          if (current.path) {
            await deps.backupHistorySnapshot(current.path, current.content);
          }
          const result = deps.replaceDocumentContent(markdown);
          return { applied: true, mode: result.mode };
        }),
    },
    {
      name: "open_workspace_document",
      description: "打开当前工作区内指定的文档到标签栏。",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "工作区内的文档路径（支持相对或绝对路径）" },
        },
        required: ["path"],
      },
      annotations: { readOnlyHint: false },
      execute: (input) =>
        runExclusiveWrite(async () => {
          if (deps.isComposing()) {
            throw new Error("当前正在使用输入法组字，请完成后再打开文档");
          }
          if (deps.hasOpenModalDialog()) {
            throw new Error("当前有打开的弹窗，请先关闭后再打开文档");
          }
          const ws = deps.getWorkspaceStatus();
          const resolved = resolveWorkspaceScopedPath(
            ws.workspaceDir,
            readRequiredString(input, "path"),
          );
          if (!isDocumentPath(resolved)) {
            throw new Error("仅支持打开受支持的文档格式（.md / .mdx / .markdown / .mdown / .txt）");
          }
          const tab = await deps.openWorkspaceDocument(resolved);
          if (!tab) {
            throw new Error("未能打开目标文档（可能不存在或被取消）");
          }
          return { opened: true, tab };
        }),
    },
    {
      name: "create_workspace_document",
      description: "在当前可写工作区内新建文档并填入初稿（强制要求用户确认）。",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "工作区内的新文档路径（如 notes/draft.md）" },
          content: { type: "string", description: "初始 Markdown 正文（可选）" },
        },
        required: ["path"],
      },
      annotations: { readOnlyHint: false },
      execute: (input, client) =>
        runExclusiveWrite(async () => {
          if (deps.isComposing()) {
            throw new Error("当前正在使用输入法组字，请完成后再新建文档");
          }
          if (deps.hasOpenModalDialog()) {
            throw new Error("当前有打开的弹窗，请先关闭后再新建文档");
          }
          const ws = deps.getWorkspaceStatus();
          if (!ws.hasWorkspace || !ws.workspaceDir) {
            throw new Error("当前尚未打开工作区");
          }
          if (ws.readOnly) {
            throw new Error("当前工作区为只读模式，无法新建文档");
          }
          const resolved = resolveWorkspaceScopedPath(
            ws.workspaceDir,
            readRequiredString(input, "path"),
          );
          if (!isDocumentPath(resolved)) {
            throw new Error("仅支持创建受支持的文档格式（.md / .mdx / .markdown / .mdown / .txt）");
          }
          const content = readOptionalString(input, "content") ?? "";
          assertSafeMarkdown(content);

          const confirmed = await confirmWithUser(client, deps, {
            title: "确认新建工作区文档",
            message: `外部 AI 助手请求在当前工作区新建文档：\n${resolved}\n\n确认后将创建文件并打开编辑。`,
            primaryText: "确认创建",
            cancelText: "取消",
          });
          if (!confirmed) {
            return { created: false, cancelled: true };
          }
          const created = await deps.createWorkspaceDocument(resolved, content);
          return { created: true, path: created.path, title: created.title };
        }),
    },
    {
      name: "save_active_document",
      description:
        "保存当前活动文档到工作区（强制要求用户确认，严格遵守只读模式与 SHA-1 防覆盖检查）。",
      inputSchema: {
        type: "object",
        properties: {
          reason: { type: "string", description: "向用户展示的保存原因说明（可选）" },
        },
      },
      annotations: { readOnlyHint: false },
      execute: (input, client) =>
        runExclusiveWrite(async () => {
          if (deps.isComposing()) {
            throw new Error("当前正在使用输入法组字，请完成后再保存文档");
          }
          if (deps.hasOpenModalDialog()) {
            throw new Error("当前有打开的弹窗，请先关闭后再保存文档");
          }
          const active = deps.getActiveDocument();
          if (!active) {
            throw new Error("当前没有打开的活动文档");
          }
          const ws = deps.getWorkspaceStatus();
          if (
            ws.readOnly &&
            active.path &&
            ws.workspaceDir &&
            isPathInside(active.path, ws.workspaceDir)
          ) {
            throw new Error("当前工作区为只读模式，无法保存修改");
          }
          const reason = readOptionalString(input, "reason")?.trim();
          const kindLabel =
            ws.workspaceKind === "local"
              ? "本地文件夹"
              : ws.workspaceKind === "browser"
                ? "浏览器工作区"
                : ws.workspaceKind
                  ? "云端仓库"
                  : "本地";
          const targetDesc = active.path ?? `未命名文件「${active.title}」（将弹窗选择位置）`;
          const reasonLine = reason ? `\n\n说明：${reason}` : "";
          const confirmed = await confirmWithUser(client, deps, {
            title: "确认保存当前文档",
            message: `外部 AI 助手请求保存当前文档到${kindLabel}：\n${targetDesc}${reasonLine}`,
            primaryText: "确认保存",
            cancelText: "取消",
          });
          if (!confirmed) {
            return { saved: false, cancelled: true, path: active.path };
          }
          const saved = await deps.saveActiveDocument();
          return { saved, path: active.path };
        }),
    },
    {
      name: "open_publish_preview",
      description:
        "打开应用内「发布 / 导出」预览弹窗并切换到目标分页（仅预览供用户确认，不静默操作剪贴板或下载）。",
      inputSchema: {
        type: "object",
        properties: {
          target: {
            type: "string",
            enum: [...PUBLISH_TARGETS],
            description: "目标视图：wechat / zhihu / juejin / card / export（默认 wechat）",
          },
          seedText: { type: "string", description: "金句卡片预设文案（仅 target=card 时可选）" },
        },
      },
      annotations: { readOnlyHint: false },
      execute: (input) => {
        const active = deps.getActiveDocument();
        if (!active) throw new Error("当前没有打开的活动文档");
        if (active.largeFileMode) {
          throw new Error("大文件暂不支持整篇导出或发布预览，请先拆分文档");
        }
        const rawTarget = readOptionalString(input, "target") ?? "wechat";
        if (!PUBLISH_TARGETS.includes(rawTarget as WebMcpPublishTarget)) {
          throw new Error(`不支持的发布目标：${rawTarget}`);
        }
        const target = rawTarget as WebMcpPublishTarget;
        const seedText = readOptionalString(input, "seedText");
        deps.openPublishPreview(target, seedText);
        return { opened: true, target };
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
