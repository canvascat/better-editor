import { describe, expect, it, vi } from "vite-plus/test";
import {
  assertSafeMarkdown,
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
    isComposing: () => false,
    hasOpenModalDialog: () => false,
    isMdxEnabled: () => true,
    prepareDocument: () => true,
    confirmDialog: vi.fn(async () => "primary" as const),
    backupHistorySnapshot: vi.fn(async () => "saved"),
    replaceSelection: vi.fn(() => ({ mode: "rich" as const })),
    insertMarkdown: vi.fn(() => ({ mode: "rich" as const })),
    insertMermaidDiagram: vi.fn(() => ({ mode: "rich" as const })),
    insertMdxComponent: vi.fn(() => ({ mode: "rich" as const })),
    formatCnTypography: vi.fn(() => ({ count: 3 })),
    replaceDocumentContent: vi.fn(() => ({ mode: "rich" as const })),
    openWorkspaceDocument: vi.fn(async (path: string) => ({
      id: "tab-open",
      title: path.split("/").pop() || "doc.md",
      path,
      dirty: false,
      largeFileMode: false,
      viewMode: "rich" as const,
    })),
    createWorkspaceDocument: vi.fn(async (fullPath: string) => ({
      path: fullPath,
      title: fullPath.split("/").pop() || "new.md",
    })),
    saveActiveDocument: vi.fn(async () => true),
    openPublishPreview: vi.fn(),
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
  client?: ModelContextClient,
) {
  const tool = tools.get(name);
  if (!tool) throw new Error(`tool not registered: ${name}`);
  const result = (await tool.execute(input, client)) as ModelContextToolResult;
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
    expect(ctrl.toolNames).toHaveLength(19);
    expect(fake.signals.length).toBe(19);
    expect(fake.signals.every((s) => !s.aborted)).toBe(true);

    ctrl.destroy();
    expect(fake.signals.every((s) => s.aborted)).toBe(true);
    expect(fake.unregisterTool).toHaveBeenCalledTimes(19);
    expect(fake.tools.size).toBe(0);
  });

  it("兼容不接受第二个参数的早期 registerTool 实现", () => {
    const fake = createFakeModelContext({ rejectSecondArg: true });
    const ctrl = createWebMcpController(createFakeDeps(), { modelContext: fake.mc });
    expect(ctrl.supported).toBe(true);
    expect(ctrl.toolNames).toHaveLength(19);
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

    const readOnlyNames = [
      "get_workspace_status",
      "get_active_document",
      "get_document_outline",
      "get_selection",
      "list_workspace_files",
      "search_workspace",
      "read_workspace_document",
      "list_document_history",
      "read_document_history",
    ];
    for (const name of readOnlyNames) {
      expect(fake.tools.get(name)?.annotations?.readOnlyHint).toBe(true);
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

describe("webMcp stage 2", () => {
  it("assertSafeMarkdown 拒绝 blob: URL", () => {
    expect(() => assertSafeMarkdown("![a](blob:https://example.com/123)")).toThrow("blob:");
    expect(() => assertSafeMarkdown('<img src="blob:http://localhost/abc" />')).toThrow("blob:");
    expect(() => assertSafeMarkdown("[下载](blob:null/xyz)")).toThrow("blob:");
    expect(() => assertSafeMarkdown("![a](./assets/pic.png)")).not.toThrow();
  });

  it("IME 组字、模态弹窗、大文件模式期间拒绝写入", async () => {
    const fake1 = createFakeModelContext();
    createWebMcpController(createFakeDeps({ isComposing: () => true }), { modelContext: fake1.mc });
    expect(
      (await invokeTool(fake1.tools, "insert_markdown", { markdown: "你好" })).data.error,
    ).toContain("组字");

    const fake2 = createFakeModelContext();
    createWebMcpController(createFakeDeps({ hasOpenModalDialog: () => true }), {
      modelContext: fake2.mc,
    });
    expect(
      (await invokeTool(fake2.tools, "replace_selection", { markdown: "你好" })).data.error,
    ).toContain("弹窗");

    const fake3 = createFakeModelContext();
    createWebMcpController(
      createFakeDeps({
        getActiveDocument: () => ({
          id: "tab-1",
          title: "huge.md",
          path: "/vault/huge.md",
          dirty: false,
          largeFileMode: true,
          viewMode: "source",
          content: "huge",
        }),
      }),
      { modelContext: fake3.mc },
    );
    expect((await invokeTool(fake3.tools, "format_cn_typography")).data.error).toContain("大文件");
  });

  it("支持 replace_selection、insert_markdown、insert_mermaid_diagram、insert_mdx_component、format_cn_typography", async () => {
    const deps = createFakeDeps();
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    expect(
      (await invokeTool(fake.tools, "replace_selection", { markdown: "新选区" })).data,
    ).toEqual({ applied: true, mode: "rich" });
    expect(
      (await invokeTool(fake.tools, "insert_markdown", { markdown: "补充", position: "end" })).data,
    ).toEqual({ applied: true, mode: "rich", position: "end" });
    expect(
      (await invokeTool(fake.tools, "insert_mermaid_diagram", { code: "graph LR\nA-->B" })).data,
    ).toEqual({ applied: true, mode: "rich" });
    expect(
      (await invokeTool(fake.tools, "insert_mdx_component", { component: "callout" })).data,
    ).toEqual({ applied: true, mode: "rich", component: "callout" });
    expect((await invokeTool(fake.tools, "format_cn_typography")).data).toEqual({
      applied: true,
      count: 3,
    });

    // 关闭 MDX 时拒绝插入组件
    const disabledMdx = createFakeModelContext();
    createWebMcpController(createFakeDeps({ isMdxEnabled: () => false }), {
      modelContext: disabledMdx.mc,
    });
    expect(
      (await invokeTool(disabledMdx.tools, "insert_mdx_component", { component: "callout" })).data
        .error,
    ).toContain("MDX");
  });

  it("并发写操作按串行互斥顺序执行", async () => {
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });
    const deps = createFakeDeps({
      confirmDialog: vi.fn(async () => {
        order.push("confirm-start");
        await firstGate;
        order.push("confirm-end");
        return "primary" as const;
      }),
      replaceDocumentContent: vi.fn(() => {
        order.push("replace-doc");
        return { mode: "rich" as const };
      }),
      insertMarkdown: vi.fn(() => {
        order.push("insert-md");
        return { mode: "rich" as const };
      }),
    });
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    const p1 = invokeTool(fake.tools, "replace_document_content", { markdown: "# 新稿" });
    const p2 = invokeTool(fake.tools, "insert_markdown", { markdown: "追加" });
    await Promise.resolve();
    releaseFirst();
    await Promise.all([p1, p2]);

    expect(order).toEqual(["confirm-start", "confirm-end", "replace-doc", "insert-md"]);
  });

  it("replace_document_content 走 requestUserInteraction，取消不备份不替换，同意则先备份再替换", async () => {
    const order: string[] = [];
    const deps = createFakeDeps({
      confirmDialog: vi.fn().mockResolvedValueOnce("cancel").mockResolvedValueOnce("primary"),
      backupHistorySnapshot: vi.fn(async () => {
        order.push("backup");
        return "saved";
      }),
      replaceDocumentContent: vi.fn(() => {
        order.push("replace");
        return { mode: "rich" as const };
      }),
    });
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    const requestUserInteraction = vi.fn(async (cb: () => unknown) => cb()) as NonNullable<
      ModelContextClient["requestUserInteraction"]
    >;
    const cancelled = await invokeTool(
      fake.tools,
      "replace_document_content",
      { markdown: "# 改写", reason: "润色全文" },
      { requestUserInteraction },
    );
    expect(requestUserInteraction).toHaveBeenCalledTimes(1);
    expect(cancelled.data).toEqual({ applied: false, cancelled: true });
    expect(deps.backupHistorySnapshot).not.toHaveBeenCalled();
    expect(deps.replaceDocumentContent).not.toHaveBeenCalled();

    const accepted = await invokeTool(
      fake.tools,
      "replace_document_content",
      { markdown: "# 改写" },
      { requestUserInteraction },
    );
    expect(accepted.data).toEqual({ applied: true, mode: "rich" });
    expect(order).toEqual(["backup", "replace"]);
    expect(fake.tools.get("replace_document_content")?.annotations?.destructiveHint).toBe(true);
  });
});

describe("webMcp stage 3", () => {
  it("open_workspace_document 校验沙箱路径与扩展名", async () => {
    const deps = createFakeDeps();
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    const ok = await invokeTool(fake.tools, "open_workspace_document", { path: "docs/a.md" });
    expect(ok.isError).toBe(false);
    expect(ok.data.opened).toBe(true);
    expect(deps.openWorkspaceDocument).toHaveBeenCalledWith("/vault/docs/a.md");

    const badPath = await invokeTool(fake.tools, "open_workspace_document", { path: "../x.md" });
    expect(badPath.isError).toBe(true);
    expect(badPath.data.error).toContain("超出当前工作区范围");

    const badExt = await invokeTool(fake.tools, "open_workspace_document", { path: "a.png" });
    expect(badExt.isError).toBe(true);
    expect(badExt.data.error).toContain("文档格式");
  });

  it("create_workspace_document 拦截只读工作区、非法扩展名与 blob:，并要求用户确认", async () => {
    const roFake = createFakeModelContext();
    createWebMcpController(
      createFakeDeps({
        getWorkspaceStatus: () => ({
          hasWorkspace: true,
          workspaceDir: "/vault",
          workspaceName: "vault",
          workspaceKind: "github",
          readOnly: true,
          activeTabId: "tab-1",
          tabs: [],
        }),
      }),
      { modelContext: roFake.mc },
    );
    expect(
      (await invokeTool(roFake.tools, "create_workspace_document", { path: "new.md" })).data.error,
    ).toContain("只读");

    const deps = createFakeDeps({
      confirmDialog: vi.fn().mockResolvedValueOnce("cancel").mockResolvedValueOnce("primary"),
    });
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    expect(
      (await invokeTool(fake.tools, "create_workspace_document", { path: "a.exe" })).data.error,
    ).toContain("文档格式");
    expect(
      (
        await invokeTool(fake.tools, "create_workspace_document", {
          path: "a.md",
          content: "![x](blob:https://example.com/1)",
        })
      ).data.error,
    ).toContain("blob:");

    const cancelled = await invokeTool(fake.tools, "create_workspace_document", {
      path: "notes/draft.md",
      content: "# 初稿",
    });
    expect(cancelled.data).toEqual({ created: false, cancelled: true });
    expect(deps.createWorkspaceDocument).not.toHaveBeenCalled();

    const created = await invokeTool(fake.tools, "create_workspace_document", {
      path: "notes/draft.md",
      content: "# 初稿",
    });
    expect(created.data).toEqual({
      created: true,
      path: "/vault/notes/draft.md",
      title: "draft.md",
    });
    expect(deps.createWorkspaceDocument).toHaveBeenCalledWith("/vault/notes/draft.md", "# 初稿");
  });

  it("save_active_document 拦截只读工作区并支持取消/确认保存", async () => {
    const roFake = createFakeModelContext();
    createWebMcpController(
      createFakeDeps({
        getWorkspaceStatus: () => ({
          hasWorkspace: true,
          workspaceDir: "/vault",
          workspaceName: "vault",
          workspaceKind: "webdav",
          readOnly: true,
          activeTabId: "tab-1",
          tabs: [],
        }),
      }),
      { modelContext: roFake.mc },
    );
    expect((await invokeTool(roFake.tools, "save_active_document")).data.error).toContain("只读");

    const deps = createFakeDeps({
      confirmDialog: vi.fn().mockResolvedValueOnce("cancel").mockResolvedValueOnce("primary"),
      saveActiveDocument: vi.fn(async () => true),
    });
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    const cancelled = await invokeTool(fake.tools, "save_active_document", { reason: "保存修改" });
    expect(cancelled.data).toEqual({
      saved: false,
      cancelled: true,
      path: "/vault/guide.md",
    });
    expect(deps.saveActiveDocument).not.toHaveBeenCalled();

    const saved = await invokeTool(fake.tools, "save_active_document");
    expect(saved.data).toEqual({ saved: true, path: "/vault/guide.md" });
    expect(deps.saveActiveDocument).toHaveBeenCalledTimes(1);
  });

  it("open_publish_preview 校验 target 与大文件限制", async () => {
    const deps = createFakeDeps();
    const fake = createFakeModelContext();
    createWebMcpController(deps, { modelContext: fake.mc });

    expect(
      (await invokeTool(fake.tools, "open_publish_preview", { target: "zhihu" })).data,
    ).toEqual({ opened: true, target: "zhihu" });
    expect(deps.openPublishPreview).toHaveBeenCalledWith("zhihu", undefined);

    expect(
      (
        await invokeTool(fake.tools, "open_publish_preview", {
          target: "card",
          seedText: "金句内容",
        })
      ).data,
    ).toEqual({ opened: true, target: "card" });
    expect(deps.openPublishPreview).toHaveBeenCalledWith("card", "金句内容");

    expect(
      (await invokeTool(fake.tools, "open_publish_preview", { target: "invalid" })).data.error,
    ).toContain("不支持的发布目标");

    const largeFake = createFakeModelContext();
    createWebMcpController(
      createFakeDeps({
        getActiveDocument: () => ({
          id: "tab-1",
          title: "huge.md",
          path: "/vault/huge.md",
          dirty: false,
          largeFileMode: true,
          viewMode: "source",
          content: "huge",
        }),
      }),
      { modelContext: largeFake.mc },
    );
    expect((await invokeTool(largeFake.tools, "open_publish_preview")).data.error).toContain(
      "大文件",
    );
  });
});
