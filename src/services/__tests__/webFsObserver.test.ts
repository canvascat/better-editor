import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MAX_FILE_BYTES } from "../../ui/largeFile";
import * as storage from "../pwaStorage";
import * as webFs from "../webFs";

function makeFileHandle(name: string, content: string, sizeOverride?: number) {
  const bytes = new TextEncoder().encode(content);
  const file = {
    name,
    size: sizeOverride ?? bytes.byteLength,
    lastModified: Date.now(),
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  } as File;
  return {
    kind: "file" as const,
    name,
    queryPermission: async () => "granted" as PermissionState,
    requestPermission: async () => "granted" as PermissionState,
    getFile: async () => file,
  } as unknown as FileSystemFileHandle;
}

function makeDirHandle(
  name: string,
  files: Record<string, FileSystemFileHandle>,
): FileSystemDirectoryHandle {
  return {
    kind: "directory" as const,
    name,
    queryPermission: async () => "granted" as PermissionState,
    requestPermission: async () => "granted" as PermissionState,
    isSameEntry: async () => false,
    getFileHandle: async (key: string) => {
      const fh = files[key];
      if (!fh) {
        const err = new Error("missing");
        err.name = "NotFoundError";
        throw err;
      }
      return fh;
    },
    getDirectoryHandle: async () => {
      const err = new Error("missing");
      err.name = "NotFoundError";
      throw err;
    },
    values: async function* () {
      for (const fh of Object.values(files)) yield fh;
    },
  } as unknown as FileSystemDirectoryHandle;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("showDirectoryPicker", vi.fn());
  vi.spyOn(storage, "listWorkspaceRecords").mockResolvedValue([]);
  vi.spyOn(storage, "saveWorkspaceRecord").mockResolvedValue(undefined);
  vi.spyOn(storage, "setLastWorkspaceId").mockResolvedValue(undefined);
});

afterEach(() => {
  webFs.deactivateLocalWorkspace();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("webFs statFileFingerprint 与 FileSystemObserver 目录通知", () => {
  it("正常文件返回 SHA-1 指纹，缺失返回 exists=false，超 10MB 返回 tooLarge=true", async () => {
    const dir = makeDirHandle("notes", {
      "ok.md": makeFileHandle("ok.md", "hello"),
      "big.md": makeFileHandle("big.md", "x", MAX_FILE_BYTES + 1),
    });
    const root = await webFs.openDroppedDirectoryHandle(dir);

    const ok = await webFs.statFileFingerprint(`${root}/ok.md`);
    expect(ok).toMatchObject({ exists: true, tooLarge: false, diskBytes: 5 });
    expect(ok?.fingerprint).toBeTruthy();

    const missing = await webFs.statFileFingerprint(`${root}/missing.md`);
    expect(missing).toEqual({ exists: false, tooLarge: false, diskBytes: 0, fingerprint: null });

    const big = await webFs.statFileFingerprint(`${root}/big.md`);
    expect(big).toEqual({
      exists: true,
      tooLarge: true,
      diskBytes: MAX_FILE_BYTES + 1,
      fingerprint: null,
    });
  });

  it("FileSystemObserver 回调派生父目录并过滤 .git / node_modules", async () => {
    let observerCb!: (records: FileSystemChangeRecord[]) => void;
    class FakeObserver {
      constructor(cb: (records: FileSystemChangeRecord[]) => void) {
        observerCb = cb;
      }
      async observe() {}
      disconnect() {}
    }
    vi.stubGlobal("FileSystemObserver", FakeObserver);

    const received: string[][] = [];
    const unsub = webFs.onExternalDirChanged((dirs) => received.push(dirs));
    const root = await webFs.openDroppedDirectoryHandle(makeDirHandle("vault", {}));

    observerCb([
      { relativePathComponents: [".git", "HEAD"] } as FileSystemChangeRecord,
      { relativePathComponents: ["node_modules", "pkg", "index.js"] } as FileSystemChangeRecord,
      { relativePathComponents: ["sub", "note.md"] } as FileSystemChangeRecord,
    ]);
    await vi.advanceTimersByTimeAsync(220);

    expect(received).toEqual([[`${root}/sub`]]);
    unsub();
  });
});
