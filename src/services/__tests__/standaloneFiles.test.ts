import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  resolveImageDisplaySrc,
  resolveImageDisplaySrcAsync,
  resolveLocalFilePath,
} from "../bridge";
import {
  _resetStandaloneFilesForTests,
  checkWatchedFiles,
  isStandaloneFilePath,
  onExternalFileChanged,
  readTextFile,
  registerStandaloneFileHandle,
  unregisterStandaloneFile,
  watchFile,
  writeTextFile,
} from "../standaloneFiles";
import { _activateWorkspaceHandleForTests, _resetWebFsForTests } from "../webFs";
import { _resetWorkspaceManagerForTests, historyList, saveAsset } from "../workspaceManager";
import { normalizeSession } from "../../ui/session";

function createMockFileHandle(
  name: string,
  initial: string,
  opts?: {
    lastModified?: number;
    readPerm?: PermissionState;
    writePerm?: PermissionState;
    id?: string;
  },
) {
  let content = initial;
  let lastModified = opts?.lastModified ?? 1000;
  let removed = false;
  const id = opts?.id ?? name;
  const readPerm = opts?.readPerm ?? "granted";
  const writePerm = opts?.writePerm ?? "granted";

  const handle = {
    kind: "file" as const,
    name,
    isSameEntry: async (other: FileSystemHandle) => (other as { _id?: string })._id === id,
    queryPermission: async (desc?: FileSystemHandlePermissionDescriptor) =>
      desc?.mode === "readwrite" ? writePerm : readPerm,
    requestPermission: async (desc?: FileSystemHandlePermissionDescriptor) =>
      desc?.mode === "readwrite" ? writePerm : readPerm,
    getFile: async () => {
      if (removed) {
        const err = new Error("Not found");
        err.name = "NotFoundError";
        throw err;
      }
      const bytes = new TextEncoder().encode(content);
      return {
        name,
        size: bytes.byteLength,
        lastModified,
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      } as unknown as File;
    },
    createWritable: async () => {
      const chunks: Uint8Array[] = [];
      return {
        write: async (data: Uint8Array | string) => {
          chunks.push(
            typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data),
          );
        },
        close: async () => {
          const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
          const merged = new Uint8Array(total);
          let off = 0;
          for (const c of chunks) {
            merged.set(c, off);
            off += c.byteLength;
          }
          content = new TextDecoder().decode(merged);
          lastModified += 100;
        },
      };
    },
    _id: id,
    _setContentExternal: (next: string) => {
      content = next;
      lastModified += 500;
    },
    _remove: () => {
      removed = true;
    },
  };

  return handle as unknown as FileSystemFileHandle & {
    _setContentExternal: (next: string) => void;
    _remove: () => void;
  };
}

beforeEach(() => {
  _resetWebFsForTests();
  _resetStandaloneFilesForTests();
  _resetWorkspaceManagerForTests();
});

afterEach(() => {
  _resetWebFsForTests();
  _resetStandaloneFilesForTests();
  _resetWorkspaceManagerForTests();
  vi.restoreAllMocks();
});

describe("standaloneFiles 单文件句柄管理", () => {
  it("注册单文件并基于 isSameEntry 去重，卸载后读取失败", async () => {
    const h1 = createMockFileHandle("hello.md", "# hi", { id: "file-1" });
    const h1Dup = createMockFileHandle("hello.md", "# hi", { id: "file-1" });
    const h2 = createMockFileHandle("other.md", "# other", { id: "file-2" });

    const r1 = await registerStandaloneFileHandle(h1);
    const r1Dup = await registerStandaloneFileHandle(h1Dup);
    const r2 = await registerStandaloneFileHandle(h2);

    expect(r1.standalone).toBe(true);
    expect(isStandaloneFilePath(r1.path)).toBe(true);
    expect(r1Dup.path).toBe(r1.path);
    expect(r2.path).not.toBe(r1.path);

    const read = await readTextFile(r1.path);
    expect(read.name).toBe("hello.md");
    expect(read.content).toBe("# hi");

    unregisterStandaloneFile(r1.path);
    await expect(readTextFile(r1.path)).rejects.toThrow(/\[MISSING\]/);
  });

  it("命中当前激活本地工作区时直接返回工作区路径", async () => {
    const fileHandle = createMockFileHandle("doc.md", "# inside", { id: "inside-1" });
    const dirHandle = {
      kind: "directory" as const,
      name: "MyNotes",
      isSameEntry: async () => false,
      resolve: async (target: FileSystemHandle) =>
        target === fileHandle ? ["sub", "doc.md"] : null,
      entries: async function* () {},
    } as unknown as FileSystemDirectoryHandle;

    await _activateWorkspaceHandleForTests(dirHandle);
    const reg = await registerStandaloneFileHandle(fileHandle);
    expect(reg.standalone).toBe(false);
    expect(reg.path).toBe("/MyNotes/sub/doc.md");
  });

  it("支持 SHA-1 防覆盖保存，并在无写权限时给出清晰报错", async () => {
    const handle = createMockFileHandle("note.md", "v1", { id: "rw-1" });
    const { path } = await registerStandaloneFileHandle(handle);
    const initial = await readTextFile(path);

    // 正常写入
    const saved = await writeTextFile(path, "v2", "LF", {
      saveMode: "manual",
      expectedFingerprint: initial.fingerprint,
    });
    expect(saved.fingerprint).not.toBe(initial.fingerprint);
    expect((await readTextFile(path)).content).toBe("v2");

    // 外部修改后旧指纹应冲突
    handle._setContentExternal("external");
    await expect(
      writeTextFile(path, "v3", "LF", {
        saveMode: "manual",
        expectedFingerprint: saved.fingerprint,
      }),
    ).rejects.toThrow(/\[CONFLICT\]/);

    // 只读权限报错
    const roHandle = createMockFileHandle("ro.md", "readonly", {
      id: "ro-1",
      writePerm: "denied",
    });
    const roReg = await registerStandaloneFileHandle(roHandle);
    await expect(writeTextFile(roReg.path, "edit", "LF", { saveMode: "manual" })).rejects.toThrow(
      /未获得该文件的写入权限/,
    );
  });

  it("外部变更与删除检测准确触发事件", async () => {
    const handle = createMockFileHandle("watch.md", "start", { id: "watch-1" });
    const { path } = await registerStandaloneFileHandle(handle);
    const events: Array<{ path: string; kind: string }> = [];
    const unsub = onExternalFileChanged((ev) => events.push(ev));

    watchFile(path);
    await new Promise((r) => setTimeout(r, 0));

    handle._setContentExternal("changed");
    await checkWatchedFiles();
    expect(events).toEqual([expect.objectContaining({ path, kind: "modified" })]);

    handle._remove();
    await checkWatchedFiles();
    expect(events).toEqual([
      expect.objectContaining({ path, kind: "modified" }),
      expect.objectContaining({ path, kind: "removed" }),
    ]);
    unsub();
  });

  it("单文件模式禁用本地插图、历史记录、会话持久化与本地图片路径解析", async () => {
    const singlePath = "/__single__/abc/note.md";
    await expect(saveAsset(singlePath, "pic.png", new Uint8Array([1]))).rejects.toThrow(
      /单文件模式无法保存本地图片/,
    );
    expect(await historyList(singlePath)).toEqual([]);

    expect(resolveImageDisplaySrc("./a.png", singlePath)).toBe("");
    expect(await resolveImageDisplaySrcAsync("./a.png", singlePath)).toBe("");
    expect(resolveLocalFilePath("./a.png", singlePath)).toBeNull();

    const session = normalizeSession({
      workspaceDir: null,
      files: [singlePath, "/notes/real.md"],
      activePath: singlePath,
    });
    expect(session.files).toEqual(["/notes/real.md"]);
    expect(session.activePath).toBeNull();
  });
});
