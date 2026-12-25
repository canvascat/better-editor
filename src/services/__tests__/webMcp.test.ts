import { describe, expect, it, vi } from "vite-plus/test";
import {
  createWebMcpController,
  resolveModelContext,
  resolveWorkspaceScopedPath,
  sliceDocumentText,
  type WebMcpDeps,
} from "../webMcp";

function createFakeDeps(overrides: Partial<WebMcpDeps> = {}): WebMcpDeps {
  return {
    getWorkspaceStatus: () => ({
      hasWorkspace: true,
      workspaceDir: "/vault",
      workspaceName: "vault",
      workspaceKind: "local",
      readOnly: false,
      activeTabId: "tab-1",
      tabs: [
        {
          id: "tab-1",
          title: "guide.md",
          path: "/vault/guide.md",
          dirty: true,
          largeFileMode: false,
          viewMode: "rich",
        },
        {
          id: "tab-2",
          title: "notes.md",
          path: "/vault/docs/notes.md",
          dirty: false,
          largeFileMode: false,
          viewMode: "source",
        },
      ],
    }),
    getActiveDocument: () => ({
      id: "tab-1",
      title: "guide.md",
      path: "/vault/guide.md",
      dirty: true,
      largeFileMode: false,
      viewMode: "rich",
      content: "# 标题\n\n第一行正文\n第二行正文",
    }),
    getTabByPath: (path) => {
      if (path === "/vault/guide.md") {
        return {
          id: "tab-1",
          title: "guide.md",
          path: "/vault/guide.md",
          content: "旧快照",
          dirty: true,
          largeFileMode: false,
          viewMode: "rich",
        };
      }
      if (path === "/vault/docs/notes.md") {
        return {
          id: "tab-2",
          title: "notes.md",
          path: "/vault/docs/notes.md",
          content: "标签页内存内容",
          dirty: false,
          largeFileMode: false,
          viewMode: "source",
        };
      }
      return null;
    },
    getDocumentOutline: () => ({
      title: "guide.md",
      path: "/vault/guide.md",
      largeFileMode: false,
      headings: [{ level: 1, text: "标题", pos: 0 }],
    }),
    getSelection: () => ({
      hasSelection: true,
      mode: "rich",
      markdown: "第一行正文",
    }),
    listDir: vi.fn(async (dir: string) => ({
      path: dir,
      dirs: [{ name: "docs", path: `${dir}/docs` }],
      files: [{ name: "guide.md", path: `${dir}/guide.md` }],
    })),
    searchWorkspace: vi.fn(async (_root, query, limit) => [
      {
        path: "/vault/guide.md",
        name: "guide.md",
        relPath: "guide.md",
        line: 3,
        snippet: `${query} (limit=${limit})`,
      },
    ]),
    readTextFile: vi.fn(async (path: string) => ({
      path,
      name: path.split("/").pop() || "doc.md",
      content: "磁盘文件内容",
    })),
    historyList: vi.fn(async () => [{ ts: 1700000000, size: 42 }]),
    historyRead: vi.fn(async () => "历史版本内容\n第二行"),
    ...overrides,
  };
}

function createFakeModelContext(options: { rejectSecondArg?: boolean } = {}) {
  const tools = new Map<string, ModelContextTool>();
  const signals: AbortSignal[] = [];
  const registerTool = vi.fn((tool: ModelContextTool, opts?: ModelContextRegisterOptions) => {
    if (options.rejectSecondArg && opts !== undefined) {
      throw new Error("unexpected options");
    }
    tools.set(tool.name, tool);
    if (opts?.signal) signals.push(opts.signal);
  });
  const unregisterTool = vi.fn((name: string) => {
    tools.delete(name);
  });
  return {
    mc: { registerTool, unregisterTool } as ModelContext,
    tools,
    signals,
    registerTool,
    unregisterTool,
  };
}

async function invokeTool(
  tools: Map<string, ModelContextTool>,
  name: string,
  input: Record<string, unknown> = {},
) {
  const tool = tools.get(name);
  if (!tool) throw new Error(`tool not registered: ${name}`);
  const result = (await tool.execute(input)) as ModelContextToolResult;
  return {
    isError: Boolean(result.isError),
    data: JSON.parse(result.content[0].text),
  };
}

describe("webMcp stage 1", () => {
  it("resolveModelContext 优先使用 document.modelContext 并回退 navigator.modelContext", () => {
    const docMc = createFakeModelContext().mc;
    const navMc = createFakeModelContext().mc;
    expect(resolveModelContext({ modelContext: docMc }, { modelContext: navMc })).toBe(docMc);
    expect(resolveModelContext({}, { modelContext: navMc })).toBe(navMc);
    expect(resolveModelContext({}, {})).toBeNull();
  });

  it("无 modelContext 时返回 supported=false 且不抛错", () => {
    const ctrl = createWebMcpController(createFakeDeps(), { modelContext: null });
    expect(ctrl.supported).toBe(false);
    expect(ctrl.toolNames).toEqual([]);
    expect(() => ctrl.destroy()).not.toThrow();
  });

  it("destroy 会触发 AbortSignal 并调用 unregisterTool 注销", () => {
    const fake = createFakeModelContext();
    const ctrl = createWebMcpController(createFakeDeps(), { modelContext: fake.mc });
    expect(ctrl.supported).toBe(true);
    expect(ctrl.toolNames).toHaveLength(9);
    expect(fake.signals.length).toBe(9);
    expect(fake.signals.every((s) => !s.aborted)).toBe(true);

    ctrl.destroy();
    expect(fake.signals.every((s) => s.aborted)).toBe(true);
    expect(fake.unregisterTool).toHaveBeenCalledTimes(9);
    expect(fake.tools.size).toBe(0);
  });

  it("兼容不接受第二个参数的早期 registerTool 实现", () => {
    const fake = createFakeModelContext({ rejectSecondArg: true });
    const ctrl = createWebMcpController(createFakeDeps(), { modelContext: fake.mc });
    expect(ctrl.supported).toBe(true);
    expect(ctrl.toolNames).toHaveLength(9);
    ctrl.destroy();
  });

  it("resolveWorkspaceScopedPath 严格拦截越界路径与控制字符", () => {
    expect(resolveWorkspaceScopedPath("/vault")).toBe("/vault");
    expect(resolveWorkspaceScopedPath("/vault", "docs/a.md")).toBe("/vault/docs/a.md");
    expect(resolveWorkspaceScopedPath("/vault", "docs/../guide.md")).toBe("/vault/guide.md");
    expect(resolveWorkspaceScopedPath("/vault", "/vault/sub/b.md")).toBe("/vault/sub/b.md");
    expect(() => resolveWorkspaceScopedPath(null, "a.md")).toThrow("当前尚未打开工作区");
    expect(() => resolveWorkspaceScopedPath("/vault", "../secret.md")).toThrow(
      "路径超出当前工作区范围",
    );
    expect(() => resolveWorkspaceScopedPath("/vault", "/etc/passwd")).toThrow(
      "路径超出当前工作区范围",
    );
    expect(() => resolveWorkspaceScopedPath("/vault", "bad\u0000.md")).toThrow("非法控制字符");
  });

  it("sliceDocumentText 支持行区间切片与 maxChars 截断", () => {
    const text = "L1\nL2\nL3\nL4\nL5";
    const ranged = sliceDocumentText(text, { startLine: 2, endLine: 4 });
    expect(ranged).toEqual({
      text: "L2\nL3\nL4",
      totalLines: 5,
      totalChars: text.length,
      returnedStartLine: 2,
      returnedEndLine: 4,
      truncated: true,
    });

    const longText = "a".repeat(250);
    const capped = sliceDocumentText(longText, { maxChars: 100 });
    expect(capped.truncated).toBe(true);
    expect(capped.text).toHaveLength(100);
    expect(capped.totalChars).toBe(250);
  });

  it("全部 9 个只读工具均标注 readOnlyHint=true 并正确返回数据", async () => {
    const deps = createFakeDeps();
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    for (const tool of fake.tools.values()) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
    }

    const status = await invokeTool(fake.tools, "get_workspace_status");
    expect(status.isError).toBe(false);
    expect(status.data.workspaceDir).toBe("/vault");
    expect(status.data.tabs).toHaveLength(2);

    const active = await invokeTool(fake.tools, "get_active_document", {
      startLine: 1,
      endLine: 3,
    });
    expect(active.isError).toBe(false);
    expect(active.data.words.chars).toBeGreaterThan(0);
    expect(active.data.truncated).toBe(true);

    const outline = await invokeTool(fake.tools, "get_document_outline");
    expect(outline.data.headings[0].text).toBe("标题");

    const sel = await invokeTool(fake.tools, "get_selection");
    expect(sel.data.markdown).toBe("第一行正文");

    const list = await invokeTool(fake.tools, "list_workspace_files", { path: "docs" });
    expect(list.data.dir).toBe("/vault/docs");

    const search = await invokeTool(fake.tools, "search_workspace", {
      query: "正文",
      limit: 999,
    });
    expect(search.data.total).toBe(1);
    expect(deps.searchWorkspace).toHaveBeenCalledWith("/vault", "正文", 150);

    // 活动标签页优先读取 getActiveDocument 的实时内存态
    const readActive = await invokeTool(fake.tools, "read_workspace_document", {
      path: "guide.md",
    });
    expect(readActive.data.source).toBe("open-tab");
    expect(readActive.data.content).toContain("第一行正文");

    // 非活动已打开标签页读取 tab.content
    const readOpen = await invokeTool(fake.tools, "read_workspace_document", {
      path: "docs/notes.md",
    });
    expect(readOpen.data.source).toBe("open-tab");
    expect(readOpen.data.content).toBe("标签页内存内容");

    // 未打开文档走 readTextFile
    const readDisk = await invokeTool(fake.tools, "read_workspace_document", {
      path: "docs/other.md",
    });
    expect(readDisk.data.source).toBe("workspace");
    expect(readDisk.data.content).toBe("磁盘文件内容");

    const histList = await invokeTool(fake.tools, "list_document_history");
    expect(histList.data.path).toBe("/vault/guide.md");
    expect(histList.data.snaps).toHaveLength(1);

    const histRead = await invokeTool(fake.tools, "read_document_history", {
      ts: 1700000000,
      startLine: 1,
      endLine: 1,
    });
    expect(histRead.data.content).toBe("历史版本内容");
  });

  it("read_workspace_document 拒绝非文档扩展名与越界路径", async () => {
    const fake = createFakeModelContext();
    createWebMcpController(createFakeDeps(), { modelContext: fake.mc });

    const badExt = await invokeTool(fake.tools, "read_workspace_document", {
      path: "image.png",
    });
    expect(badExt.isError).toBe(true);
    expect(badExt.data.error).toContain("文档格式");

    const escape = await invokeTool(fake.tools, "read_workspace_document", {
      path: "../secret.md",
    });
    expect(escape.isError).toBe(true);
    expect(escape.data.error).toContain("超出当前工作区范围");
  });
});
