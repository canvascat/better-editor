import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as browserFs from "../browserFs";
import * as storage from "../pwaStorage";
import * as workspaceManager from "../workspaceManager";
import { isCloudWorkspaceKind } from "../workspaceProvider";
import { WELCOME_WORKSPACE_ID } from "../../ui/welcome";
import { APP_NAME } from "../../appInfo";
import { PROJECT_REPO_URL } from "../../ui/projectShare";

class MockBroadcastChannel {
  static instances: MockBroadcastChannel[] = [];
  name: string;
  private listeners = new Set<(ev: MessageEvent) => void>();
  closed = false;

  constructor(name: string) {
    this.name = name;
    MockBroadcastChannel.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: MessageEvent) => void) {
    if (type === "message") this.listeners.add(cb);
  }

  removeEventListener(type: string, cb: (ev: MessageEvent) => void) {
    if (type === "message") this.listeners.delete(cb);
  }

  postMessage(data: unknown) {
    for (const inst of MockBroadcastChannel.instances) {
      if (inst === this || inst.closed || inst.name !== this.name) continue;
      for (const cb of inst.listeners) {
        cb(new MessageEvent("message", { data }));
      }
    }
  }

  close() {
    this.closed = true;
    const idx = MockBroadcastChannel.instances.indexOf(this);
    if (idx >= 0) MockBroadcastChannel.instances.splice(idx, 1);
  }
}

beforeEach(() => {
  storage._resetMemoryStorageForTests();
  workspaceManager._resetWorkspaceManagerForTests();
  MockBroadcastChannel.instances = [];
  vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);
});

afterEach(() => {
  browserFs.deactivate();
  workspaceManager._resetWorkspaceManagerForTests();
  storage._resetMemoryStorageForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("browserFs & workspaceManager 浏览器内工作区", () => {
  it("isCloudWorkspaceKind 不把 browser 归为云端工作区", () => {
    expect(isCloudWorkspaceKind("local")).toBe(false);
    expect(isCloudWorkspaceKind("browser")).toBe(false);
    expect(isCloudWorkspaceKind("github")).toBe(true);
    expect(isCloudWorkspaceKind("gitee")).toBe(true);
    expect(isCloudWorkspaceKind("webdav")).toBe(true);
    expect(isCloudWorkspaceKind(null)).toBe(false);
  });

  it("支持创建多个同名工作区并自动去重虚拟根路径", async () => {
    const ws1 = await workspaceManager.createBrowserWorkspace("我的笔记");
    const ws2 = await workspaceManager.createBrowserWorkspace("我的笔记");
    expect(ws1.kind).toBe("browser");
    expect(ws1.readOnly).toBe(false);
    expect(ws1.subtitle).toBe("浏览器内 · 实时保存");
    expect(ws1.rootPath).toBe("/我的笔记");
    expect(ws2.rootPath).toBe("/我的笔记-2");

    const recents = await workspaceManager.listRecentWorkspaces();
    expect(recents).toHaveLength(2);
    expect(recents.map((r) => r.kind)).toEqual(["browser", "browser"]);
    expect(recents[0].subtitle).toBe("浏览器内 · 实时保存");
  });

  it("checkSavedWorkspace 直接返回 granted（无需权限弹窗）并恢复文件", async () => {
    const meta = await workspaceManager.createBrowserWorkspace("书斋");
    const filePath = await workspaceManager.createFile(meta.rootPath, "日记.md");
    await workspaceManager.writeTextFile(filePath, "# 今日\n内容", "LF", { saveMode: "manual" });

    // 模拟刷新页面后重置内存态
    browserFs.deactivate();
    workspaceManager._resetWorkspaceManagerForTests();

    const check = await workspaceManager.checkSavedWorkspace();
    expect(check.status).toBe("granted");
    if (check.status === "granted") {
      expect(check.rootPath).toBe(meta.rootPath);
    }
    expect(workspaceManager.getActiveWorkspaceKind()).toBe("browser");
    expect(workspaceManager.isLocalFilePath(filePath)).toBe(true);
    expect(workspaceManager.isLocalFilePath("/其他工作区/a.md")).toBe(false);

    const read = await workspaceManager.readTextFile(filePath);
    expect(read.content).toBe("# 今日\n内容");
    expect(read.fingerprint).toBeTruthy();
  });

  it("支持文件与目录 CRUD、SHA-1 冲突检测及路径越界拦截", async () => {
    const meta = await workspaceManager.createBrowserWorkspace("项目");
    const dir = await workspaceManager.createDir(meta.rootPath, "章节");
    const file = await workspaceManager.createFile(dir, "01.md");

    // 越界访问应被拦截
    await expect(workspaceManager.readTextFile("/别的/secret.md")).rejects.toThrow(
      "超出当前工作区",
    );
    await expect(workspaceManager.listDir(`${meta.rootPath}/../outside`)).rejects.toThrow(
      "目标路径包含非法片段，已拦截访问",
    );

    const w1 = await workspaceManager.writeTextFile(file, "第一版", "CRLF", {
      saveMode: "manual",
    });
    expect(w1.snapshotStatus).toBe("saved");

    const r1 = await workspaceManager.readTextFile(file);
    expect(r1.content).toBe("第一版");
    expect(r1.eol).toBe("CRLF");
    expect(r1.fingerprint).toBe(w1.fingerprint);

    // 指纹不匹配应拒绝覆盖
    await expect(
      workspaceManager.writeTextFile(file, "错误覆盖", "LF", {
        expectedFingerprint: "0000000000000000000000000000000000000000",
      }),
    ).rejects.toThrow("[CONFLICT]");

    // createOnly 保护
    await expect(
      workspaceManager.writeTextFile(file, "重复创建", "LF", { createOnly: true }),
    ).rejects.toThrow("[EXISTS]");

    // 列出目录不包含 .assets 或隐藏目录
    await workspaceManager.createDir(dir, ".hidden");
    await workspaceManager.createDir(dir, "01.assets");
    const listed = await workspaceManager.listDir(dir);
    expect(listed.dirs).toEqual([]);
    expect(listed.files.map((f) => f.name)).toEqual(["01.md"]);

    // 全局搜索
    const hits = await workspaceManager.searchWorkspace(meta.rootPath, "第一版");
    expect(hits).toHaveLength(1);
    expect(hits[0].relPath).toBe("章节/01.md");
    expect(hits[0].line).toBe(1);
  });

  it("重命名目录时递归迁移子文件与历史快照，删除时彻底清理数据", async () => {
    const meta = await workspaceManager.createBrowserWorkspace("文集");
    const dir = await workspaceManager.createDir(meta.rootPath, "草稿");
    const file = await workspaceManager.createFile(dir, "序言.md");
    await workspaceManager.writeTextFile(file, "初稿", "LF", { saveMode: "manual" });
    await workspaceManager.writeTextFile(file, "定稿", "LF", { saveMode: "manual" });

    const beforeSnaps = await workspaceManager.historyList(file);
    expect(beforeSnaps).toHaveLength(2);

    const renamedDir = await workspaceManager.renameItem(dir, "归档");
    expect(renamedDir).toBe(`${meta.rootPath}/归档`);

    const renamedFile = `${renamedDir}/序言.md`;
    const read = await workspaceManager.readTextFile(renamedFile);
    expect(read.content).toBe("定稿");

    const afterSnaps = await workspaceManager.historyList(renamedFile);
    expect(afterSnaps).toHaveLength(2);
    expect(await workspaceManager.historyRead(renamedFile, afterSnaps[1].ts)).toBe("初稿");

    // 删除工作区应彻底清空记录、条目和历史快照
    await workspaceManager.removeRecentWorkspace(meta.id);
    expect(workspaceManager.getActiveWorkspace()).toBeNull();
    expect(await storage.listBrowserEntries(meta.id)).toEqual([]);
    expect(await storage.historyList(`${meta.id}:归档/序言.md`)).toEqual([]);
    expect(await workspaceManager.listRecentWorkspaces()).toEqual([]);
  });

  it("保存图片返回相对路径而非 blob URL，切换工作区时释放 blob URL", async () => {
    const createObjectURL = vi.fn(() => "blob:mock-image-1");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });

    const meta = await workspaceManager.createBrowserWorkspace("图库");
    const doc = await workspaceManager.createFile(meta.rootPath, "配图笔记.md");
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

    const relPath = await workspaceManager.saveAsset(doc, "cover.png", pngBytes, {
      assetDirMode: "per-doc",
    });
    expect(relPath).toMatch(/^配图笔记\.assets\/\d+-cover\.png$/);
    expect(relPath).not.toMatch(/^blob:/);

    const absPath = `${meta.rootPath}/${relPath}`;
    expect(workspaceManager.getCachedImageBlobUrl(absPath)).toBe("blob:mock-image-1");

    const b64 = await workspaceManager.readImageBase64(absPath);
    expect(b64.mime).toBe("image/png");
    expect(b64.base64.length).toBeGreaterThan(0);

    browserFs.deactivate();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-image-1");
    expect(workspaceManager.getCachedImageBlobUrl(absPath)).toBe("");
  });

  it("导入文件时自动重命名冲突文档", async () => {
    const meta = await workspaceManager.createBrowserWorkspace("导入测试");
    await workspaceManager.createFile(meta.rootPath, "note.md");

    const fakeFile = {
      name: "note.md",
      arrayBuffer: async () => new TextEncoder().encode("# Imported").buffer,
    } as unknown as File;

    const created = await workspaceManager.importFilesToWorkspace([fakeFile]);
    expect(created).toEqual([`${meta.rootPath}/note-1.md`]);
    const read = await workspaceManager.readTextFile(created[0]);
    expect(read.content).toBe("# Imported");
  });

  it("通过 BroadcastChannel 向另一标签页派发外部变更且忽略自身写入", async () => {
    const meta = await workspaceManager.createBrowserWorkspace("多标签");
    const file = await workspaceManager.createFile(meta.rootPath, "sync.md");

    const fileEvents: Array<{ path: string; kind: string }> = [];
    const dirEvents: string[][] = [];
    const unsubFile = workspaceManager.onExternalFileChanged((ev) => fileEvents.push(ev));
    const unsubDir = workspaceManager.onExternalDirChanged((dirs) => dirEvents.push(dirs));

    // 自身写入不应触发外部变更事件
    await workspaceManager.writeTextFile(file, "本地写", "LF", { saveMode: "manual" });
    expect(fileEvents).toHaveLength(0);

    // 模拟另一个标签页通过 BroadcastChannel 发送修改与目录刷新消息
    const otherTab = new MockBroadcastChannel("better-editor:browser-ws");
    otherTab.postMessage({
      type: "file",
      spaceId: meta.id,
      relPath: "sync.md",
      kind: "modified",
      fingerprint: "deadbeef",
      timestamp: Date.now(),
      senderId: "other-tab",
    });
    otherTab.postMessage({
      type: "dir",
      spaceId: meta.id,
      dirRel: "",
      senderId: "other-tab",
    });
    otherTab.close();

    expect(fileEvents).toHaveLength(1);
    expect(fileEvents[0]).toMatchObject({ path: file, kind: "modified" });
    expect(dirEvents).toEqual([[meta.rootPath]]);

    unsubFile();
    unsubDir();
  });

  it("支持导出浏览器工作区内容到本地文件夹", async () => {
    const written = new Map<string, Uint8Array>();
    const makeDirHandle = (prefix: string): FileSystemDirectoryHandle =>
      ({
        name: "导出备份",
        getDirectoryHandle: async (name: string) =>
          makeDirHandle(prefix ? `${prefix}/${name}` : name),
        getFileHandle: async (name: string) => ({
          createWritable: async () => ({
            write: async (data: BufferSource) => {
              const key = prefix ? `${prefix}/${name}` : name;
              written.set(key, new Uint8Array(data as ArrayBufferLike));
            },
            close: async () => {},
          }),
        }),
      }) as unknown as FileSystemDirectoryHandle;

    vi.stubGlobal("showDirectoryPicker", vi.fn().mockResolvedValue(makeDirHandle("")));

    const meta = await workspaceManager.createBrowserWorkspace("待导出");
    const sub = await workspaceManager.createDir(meta.rootPath, "子目录");
    const doc = await workspaceManager.createFile(sub, "hello.md");
    await workspaceManager.writeTextFile(doc, "导出正文", "LF", { saveMode: "manual" });

    const res = await workspaceManager.exportBrowserWorkspaceToLocalFolder();
    expect(res).toEqual({ fileCount: 1, dirName: "导出备份" });
    expect(new TextDecoder().decode(written.get("子目录/hello.md"))).toBe("导出正文");
  });

  it("首次启动自动创建「欢迎使用」内置工作区并保留用户修改，关闭或删除后不强制复活", async () => {
    const check = await workspaceManager.checkSavedWorkspace();
    expect(check.status).toBe("granted");
    if (check.status !== "granted") return;
    expect(check.id).toBe(WELCOME_WORKSPACE_ID);
    expect(check.rootPath).toBe("/欢迎使用");

    const list = await workspaceManager.listDir(check.rootPath);
    const names = list.files.map((f) => f.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "欢迎体验.md",
        "MDX 示例.mdx",
        "语法与排版指南.md",
        "发布与导出指南.md",
        "更新日志.md",
      ]),
    );

    const changelogDoc = await workspaceManager.readTextFile(`${check.rootPath}/更新日志.md`);
    expect(changelogDoc.content).toContain("# 更新日志");

    const welcomePath = `${check.rootPath}/欢迎体验.md`;
    const welcomeDoc = await workspaceManager.readTextFile(welcomePath);
    expect(welcomeDoc.content).toContain(APP_NAME);
    expect(welcomeDoc.content).toContain(PROJECT_REPO_URL);
    expect(welcomeDoc.content).not.toContain("{{APP_NAME}}");
    expect(welcomeDoc.content).not.toContain("{{PROJECT_REPO_URL}}");

    // 用户修改内置文档后刷新，保留修改不被覆盖
    await workspaceManager.writeTextFile(welcomePath, "# 我的修改", "LF", {
      saveMode: "manual",
      expectedFingerprint: welcomeDoc.fingerprint,
    });
    browserFs.deactivate();
    workspaceManager._resetWorkspaceManagerForTests();
    const reopened = await workspaceManager.checkSavedWorkspace();
    expect(reopened.status).toBe("granted");
    expect((await workspaceManager.readTextFile(welcomePath)).content).toBe("# 我的修改");

    // 关闭工作区后再次检查不强行打开
    await workspaceManager.clearSavedWorkspaceSelection();
    browserFs.deactivate();
    workspaceManager._resetWorkspaceManagerForTests();
    expect((await workspaceManager.checkSavedWorkspace()).status).toBe("none");

    // 删除工作区后再次检查不强制重建
    await workspaceManager.removeRecentWorkspace(WELCOME_WORKSPACE_ID);
    expect((await workspaceManager.checkSavedWorkspace()).status).toBe("none");
  });
});
