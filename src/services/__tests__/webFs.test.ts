import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { _resetMemoryStorageForTests } from "../pwaStorage";
import {
  _activateWorkspaceHandleForTests,
  _resetWebFsForTests,
  computeFingerprint,
  createDir,
  createFile,
  decodeBytes,
  deleteItem,
  historyList,
  historyRead,
  listDir,
  listRecentWorkspaces,
  openRecentWorkspace,
  readImageBase64,
  readTextFile,
  removeRecentWorkspace,
  renameItem,
  saveAsset,
  searchWorkspace,
  writeTextFile,
} from "../webFs";

class MockWritable {
  private chunks: Uint8Array[] = [];
  constructor(private onClose: (bytes: Uint8Array) => void) {}
  async write(data: BufferSource | string) {
    if (typeof data === "string") {
      this.chunks.push(new TextEncoder().encode(data));
    } else if (ArrayBuffer.isView(data)) {
      this.chunks.push(
        new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)),
      );
    } else {
      this.chunks.push(new Uint8Array(data.slice(0)));
    }
  }
  async close() {
    const total = this.chunks.reduce((sum, c) => sum + c.length, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    this.onClose(merged);
  }
}

class MockFileHandle {
  readonly kind = "file" as const;
  public lastModified = Date.now();
  constructor(
    public name: string,
    public bytes: Uint8Array = new Uint8Array(),
    private parent?: MockDirHandle,
  ) {}
  async isSameEntry(other: FileSystemHandle) {
    return other === (this as unknown as FileSystemHandle);
  }
  async getFile(): Promise<File> {
    const ab = this.bytes.buffer.slice(
      this.bytes.byteOffset,
      this.bytes.byteOffset + this.bytes.byteLength,
    ) as ArrayBuffer;
    return new File([ab], this.name, { lastModified: this.lastModified });
  }
  async createWritable() {
    return new MockWritable((next) => {
      this.bytes = next;
      this.lastModified = Date.now() + 1;
    });
  }
  async move(newName: string) {
    if (!this.parent) throw new Error("missing parent");
    this.parent.children.delete(this.name);
    this.name = newName;
    this.parent.children.set(newName, this);
  }
}

class MockDirHandle {
  readonly kind = "directory" as const;
  readonly children = new Map<string, MockFileHandle | MockDirHandle>();
  constructor(public name: string) {}
  async isSameEntry(other: FileSystemHandle) {
    return other === (this as unknown as FileSystemHandle);
  }
  async *entries(): AsyncIterableIterator<[string, FileSystemHandle]> {
    for (const [k, v] of this.children.entries()) {
      yield [k, v as unknown as FileSystemHandle];
    }
  }
  private notFound(name: string): Error {
    const err = new Error(`Not found: ${name}`);
    err.name = "NotFoundError";
    return err;
  }
  async getDirectoryHandle(
    name: string,
    opts?: { create?: boolean },
  ): Promise<FileSystemDirectoryHandle> {
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== "directory") {
        const err = new Error("TypeMismatchError");
        err.name = "TypeMismatchError";
        throw err;
      }
      return existing as unknown as FileSystemDirectoryHandle;
    }
    if (opts?.create) {
      const dir = new MockDirHandle(name);
      this.children.set(name, dir);
      return dir as unknown as FileSystemDirectoryHandle;
    }
    throw this.notFound(name);
  }
  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileSystemFileHandle> {
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== "file") {
        const err = new Error("TypeMismatchError");
        err.name = "TypeMismatchError";
        throw err;
      }
      return existing as unknown as FileSystemFileHandle;
    }
    if (opts?.create) {
      const file = new MockFileHandle(name, new Uint8Array(), this);
      this.children.set(name, file);
      return file as unknown as FileSystemFileHandle;
    }
    throw this.notFound(name);
  }
  async removeEntry(name: string) {
    if (!this.children.has(name)) throw this.notFound(name);
    this.children.delete(name);
  }
}

let rootDir: MockDirHandle;

beforeEach(async () => {
  _resetMemoryStorageForTests();
  _resetWebFsForTests();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-asset");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  rootDir = new MockDirHandle("MyNotes");
  await _activateWorkspaceHandleForTests(rootDir as unknown as FileSystemDirectoryHandle);
});

afterEach(() => {
  _resetWebFsForTests();
  _resetMemoryStorageForTests();
  vi.restoreAllMocks();
});

describe("webFs 工作区文件系统核心", () => {
  it("编码识别支持 UTF-8 / UTF-8 BOM / UTF-16LE", () => {
    const utf8 = decodeBytes(new TextEncoder().encode("你好 Blue"));
    expect(utf8).toEqual({ text: "你好 Blue", encoding: "utf8", hadErrors: false });

    const bom = decodeBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0x42]));
    expect(bom).toEqual({ text: "AB", encoding: "utf8-bom", hadErrors: false });

    const utf16le = decodeBytes(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]));
    expect(utf16le).toEqual({ text: "AB", encoding: "utf-16le", hadErrors: false });
  });

  it("listDir 过滤隐藏文件、node_modules 和 .assets 目录", async () => {
    await createFile("/MyNotes", "b.md");
    await createFile("/MyNotes", "a.md");
    await createFile("/MyNotes", "ignore.png");
    await createDir("/MyNotes", "sub");
    await createDir("/MyNotes", ".git");
    await createDir("/MyNotes", "node_modules");
    await createDir("/MyNotes", "a.assets");

    const res = await listDir("/MyNotes");
    expect(res.dirs.map((d) => d.name)).toEqual(["sub"]);
    expect(res.files.map((f) => f.name)).toEqual(["a.md", "b.md"]);
  });

  it("读写、指纹冲突检测与版本时光机快照正常工作", async () => {
    const path = await createFile("/MyNotes", "hello");
    expect(path).toBe("/MyNotes/hello.md");

    const init = await readTextFile(path);
    const w1 = await writeTextFile(path, "第一版\n内容", "LF", {
      saveMode: "manual",
      expectedFingerprint: init.fingerprint,
    });
    expect(w1.snapshotStatus).toBe("saved");

    await expect(
      writeTextFile(path, "错误覆盖", "LF", {
        saveMode: "manual",
        expectedFingerprint: "wrong-fp",
      }),
    ).rejects.toThrow("[CONFLICT]");

    const w2 = await writeTextFile(path, "第二版\n内容", "CRLF", {
      saveMode: "manual",
      expectedFingerprint: w1.fingerprint,
    });
    expect(w2.fingerprint).toBe(
      await computeFingerprint(new TextEncoder().encode("第二版\r\n内容")),
    );

    const snaps = await historyList(path);
    expect(snaps).toHaveLength(2);
    expect(await historyRead(path, snaps[0].ts)).toBe("第二版\n内容");
    expect(await historyRead(path, snaps[1].ts)).toBe("第一版\n内容");
  });

  it("文件与文件夹重命名会正确迁移历史快照", async () => {
    const dir = await createDir("/MyNotes", "drafts");
    const file = await createFile(dir, "one.md");
    const init = await readTextFile(file);
    await writeTextFile(file, "快照正文", "LF", {
      saveMode: "manual",
      expectedFingerprint: init.fingerprint,
    });

    const renamedFile = await renameItem(file, "two.md");
    expect(renamedFile).toBe("/MyNotes/drafts/two.md");
    expect(await historyList(renamedFile)).toHaveLength(1);

    const renamedDir = await renameItem(dir, "archive");
    expect(renamedDir).toBe("/MyNotes/archive");
    const movedFile = "/MyNotes/archive/two.md";
    const snaps = await historyList(movedFile);
    expect(snaps).toHaveLength(1);
    expect(await historyRead(movedFile, snaps[0].ts)).toBe("快照正文");
  });

  it("fileHandle.move 失败时回退到复制写入并删除原文件", async () => {
    const file = await createFile("/MyNotes", "move-fail.md");
    const init = await readTextFile(file);
    await writeTextFile(file, "回退内容", "LF", {
      saveMode: "manual",
      expectedFingerprint: init.fingerprint,
    });
    const moveSpy = vi
      .spyOn(MockFileHandle.prototype, "move")
      .mockRejectedValueOnce(new Error("move not supported"));

    const renamed = await renameItem(file, "moved.md");
    expect(moveSpy).toHaveBeenCalledOnce();
    expect(renamed).toBe("/MyNotes/moved.md");
    expect((await readTextFile(renamed)).content).toBe("回退内容");
    expect((await listDir("/MyNotes")).files.map((f) => f.name)).not.toContain("move-fail.md");
    moveSpy.mockRestore();
  });

  it("saveAsset 支持 per-doc 和 shared 并能读取 base64", async () => {
    const doc = await createFile("/MyNotes", "post.md");
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

    const rel1 = await saveAsset(doc, "pic.png", pngBytes, { assetDirMode: "per-doc" });
    expect(rel1.startsWith("post.assets/")).toBe(true);
    const b64 = await readImageBase64(`/MyNotes/${rel1}`);
    expect(b64.mime).toBe("image/png");
    expect(b64.base64.length).toBeGreaterThan(0);

    const rel2 = await saveAsset(doc, "pic2.png", pngBytes, {
      assetDirMode: "shared",
      assetDirName: "images",
    });
    expect(rel2.startsWith("images/")).toBe(true);
  });

  it("搜索工作区与删除条目及越界拦截", async () => {
    const doc = await createFile("/MyNotes", "search.md");
    const init = await readTextFile(doc);
    await writeTextFile(doc, "第一行\n包含关键词 BlueEditor\n第三行", "LF", {
      saveMode: "manual",
      expectedFingerprint: init.fingerprint,
    });
    const hits = await searchWorkspace("/MyNotes", "blueeditor");
    expect(hits).toHaveLength(1);
    expect(hits[0].line).toBe(2);

    await expect(readTextFile("/MyNotes/../secret.md")).rejects.toThrow("[MISSING]");
    await deleteItem(doc);
    await expect(readTextFile(doc)).rejects.toThrow("[MISSING]");
  });

  it("支持列出、切换、失效清理与移除历史工作区", async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    const secondRoot = new MockDirHandle("SecondNotes");
    const secondWs = await _activateWorkspaceHandleForTests(
      secondRoot as unknown as FileSystemDirectoryHandle,
    );

    const list = await listRecentWorkspaces();
    expect(list.length).toBeGreaterThanOrEqual(2);
    expect(list[0].id).toBe(secondWs.id);
    expect(list[0].name).toBe("SecondNotes");

    const first = list.find((item) => item.name === "MyNotes")!;
    expect(first).toBeTruthy();

    // 切回第一个工作区
    const switched = await openRecentWorkspace(first.id);
    expect(switched).toBe("/MyNotes");

    // 权限被拒时返回 null
    const deniedRoot = new MockDirHandle("DeniedNotes");
    Object.assign(deniedRoot, {
      queryPermission: vi.fn(async () => "prompt" as PermissionState),
      requestPermission: vi.fn(async () => "denied" as PermissionState),
    });
    const deniedWs = await _activateWorkspaceHandleForTests(
      deniedRoot as unknown as FileSystemDirectoryHandle,
    );
    expect(await openRecentWorkspace(deniedWs.id)).toBeNull();

    // 目录不存在（NotFoundError）时自动从历史记录中移除并报错
    const missingRoot = new MockDirHandle("MissingNotes");
    Object.assign(missingRoot, {
      entries: () => ({
        async next() {
          const err = new Error("directory missing");
          err.name = "NotFoundError";
          throw err;
        },
      }),
    });
    const missingWs = await _activateWorkspaceHandleForTests(
      missingRoot as unknown as FileSystemDirectoryHandle,
    );
    await expect(openRecentWorkspace(missingWs.id)).rejects.toThrow("已从历史工作区移除");
    expect((await listRecentWorkspaces()).some((item) => item.id === missingWs.id)).toBe(false);

    // 手动移除历史工作区
    await removeRecentWorkspace(secondWs.id);
    expect((await listRecentWorkspaces()).some((item) => item.id === secondWs.id)).toBe(false);
  });
});
