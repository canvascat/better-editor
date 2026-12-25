import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { initNativeFileDrop, type DropDeps } from "../nativeFileDrop";

const openWorkspaceHandle = vi.fn(async (_h: FileSystemDirectoryHandle) => {});
const openStandaloneFiles = vi.fn(
  async (_entries: Array<{ file: File; handle: FileSystemFileHandle | null }>) => {},
);
const hasWorkspace = vi.fn(() => true);
const importFiles = vi.fn(async (files: File[]) => files.map((f) => `/MyNotes/${f.name}`));
const openFileByPath = vi.fn(async (_p: string): Promise<unknown> => ({}));
const refreshFileTree = vi.fn(async () => {});
const showToast = vi.fn();

let destroy: () => void;
let overlay: HTMLElement;

function makeDropEvent(
  type: "dragenter" | "dragover" | "dragleave" | "drop",
  dataTransfer: Partial<DataTransfer>,
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(ev, "dataTransfer", { value: dataTransfer });
  return ev;
}

function makeFileTransfer(
  items: Array<Record<string, unknown>>,
  files: File[] = [],
): Partial<DataTransfer> {
  return {
    types: ["Files"],
    dropEffect: "none",
    items: items as unknown as DataTransferItemList,
    files: files as unknown as FileList,
  };
}

function dialog() {
  const el = document.createElement("dialog");
  document.body.append(el);
  el.open = true;
  return el;
}

beforeEach(async () => {
  vi.useFakeTimers();
  hasWorkspace.mockReturnValue(true);
  const deps: DropDeps = {
    openWorkspaceHandle,
    openStandaloneFiles,
    hasWorkspace,
    importFiles,
    openFileByPath,
    refreshFileTree,
    showToast,
  };
  destroy = await initNativeFileDrop(deps);
  overlay = document.querySelector(".native-drop-overlay")!;
});

afterEach(() => {
  destroy();
  document.body.replaceChildren();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("PWA 拖放处理", () => {
  it("拖入文件夹直接打开工作区，不触发单文件导入", async () => {
    const dirHandle = { kind: "directory", name: "Notes" } as unknown as FileSystemDirectoryHandle;
    window.dispatchEvent(makeDropEvent("dragenter", makeFileTransfer([])));
    expect(overlay.hidden).toBe(false);

    window.dispatchEvent(
      makeDropEvent(
        "drop",
        makeFileTransfer([
          {
            kind: "file",
            getAsFileSystemHandle: async () => dirHandle,
          },
        ]),
      ),
    );
    await vi.runAllTimersAsync();
    expect(overlay.hidden).toBe(true);
    expect(openWorkspaceHandle).toHaveBeenCalledWith(dirHandle);
    expect(importFiles).not.toHaveBeenCalled();
  });

  it("已打开工作区时拖入 Markdown 文件会导入复制并打开", async () => {
    const mdFile = new File(["# hello"], "note.md", { type: "text/markdown" });
    const fileHandle = {
      kind: "file",
      name: "note.md",
      getFile: async () => mdFile,
    } as unknown as FileSystemFileHandle;

    window.dispatchEvent(
      makeDropEvent(
        "drop",
        makeFileTransfer([
          {
            kind: "file",
            getAsFileSystemHandle: async () => fileHandle,
          },
        ]),
      ),
    );
    await vi.runAllTimersAsync();
    expect(importFiles).toHaveBeenCalledWith([mdFile]);
    expect(refreshFileTree).toHaveBeenCalledWith("/MyNotes/note.md");
    expect(openFileByPath).toHaveBeenCalledWith("/MyNotes/note.md", expect.any(Function));
  });

  it("未打开工作区时拖入单文件直接调用 openStandaloneFiles 并传递文件与句柄", async () => {
    hasWorkspace.mockReturnValue(false);
    const mdFile = new File(["# hello"], "note.md", { type: "text/markdown" });
    const fileHandle = {
      kind: "file",
      name: "note.md",
      getFile: async () => mdFile,
    } as unknown as FileSystemFileHandle;
    window.dispatchEvent(
      makeDropEvent(
        "drop",
        makeFileTransfer([
          {
            kind: "file",
            getAsFileSystemHandle: async () => fileHandle,
          },
        ]),
      ),
    );
    await vi.runAllTimersAsync();
    expect(importFiles).not.toHaveBeenCalled();
    expect(openStandaloneFiles).toHaveBeenCalledWith([{ file: mdFile, handle: fileHandle }]);
  });

  it("未提供 openStandaloneFiles 回调时，未打开工作区拖入单文件会提示先打开文件夹", async () => {
    destroy();
    hasWorkspace.mockReturnValue(false);
    destroy = await initNativeFileDrop({
      openWorkspaceHandle,
      hasWorkspace,
      importFiles,
      openFileByPath,
      refreshFileTree,
      showToast,
    });
    const mdFile = new File(["# hello"], "note.md", { type: "text/markdown" });
    window.dispatchEvent(makeDropEvent("drop", makeFileTransfer([], [mdFile])));
    await vi.runAllTimersAsync();
    expect(importFiles).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("请拖入文件夹打开，或先打开工作区后再拖入文档导入");
  });

  it("打开对话框或内部拖拽时不显示遮罩也不接管", async () => {
    const dlg = dialog();
    window.dispatchEvent(makeDropEvent("dragenter", makeFileTransfer([])));
    expect(overlay.hidden).toBe(true);
    dlg.remove();

    const start = new Event("dragstart", { cancelable: true, bubbles: true });
    document.body.dispatchEvent(start);
    window.dispatchEvent(makeDropEvent("dragenter", makeFileTransfer([])));
    expect(overlay.hidden).toBe(true);
    document.dispatchEvent(new Event("dragend"));
  });

  it("销毁后移除遮罩并清理事件监听", async () => {
    destroy();
    expect(overlay.isConnected).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    window.dispatchEvent(makeDropEvent("dragenter", makeFileTransfer([])));
    expect(openWorkspaceHandle).not.toHaveBeenCalled();
  });

  it("不支持本地文件接口时拦截文件夹拖入，并保留已连接云端工作区的文档导入", async () => {
    destroy();
    destroy = await initNativeFileDrop({
      openWorkspaceHandle,
      canOpenLocalFolder: () => false,
      hasWorkspace,
      importFiles,
      openFileByPath,
      refreshFileTree,
      showToast,
    });
    overlay = document.querySelector(".native-drop-overlay")!;

    // 1. 未连接工作区时拖入文件夹
    hasWorkspace.mockReturnValue(false);
    const dirHandle = { kind: "directory", name: "Notes" } as unknown as FileSystemDirectoryHandle;
    window.dispatchEvent(
      makeDropEvent(
        "drop",
        makeFileTransfer([{ kind: "file", getAsFileSystemHandle: async () => dirHandle }]),
      ),
    );
    await vi.runAllTimersAsync();
    expect(openWorkspaceHandle).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenLastCalledWith(
      "当前浏览器不支持打开本地文件夹，请使用桌面端 Chrome / Edge",
    );

    // 2. 未连接工作区时拖入 .md 文件
    const mdFile = new File(["# cloud"], "cloud.md", { type: "text/markdown" });
    window.dispatchEvent(makeDropEvent("drop", makeFileTransfer([], [mdFile])));
    await vi.runAllTimersAsync();
    expect(importFiles).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenLastCalledWith(
      "当前浏览器不支持打开本地文件夹（请使用桌面端 Chrome / Edge），请先连接云端仓库后再拖入文档导入",
    );

    // 3. 已连接云端工作区时拖入 .md 文件仍正常导入
    hasWorkspace.mockReturnValue(true);
    window.dispatchEvent(makeDropEvent("drop", makeFileTransfer([], [mdFile])));
    await vi.runAllTimersAsync();
    expect(importFiles).toHaveBeenCalledWith([mdFile]);
    expect(openFileByPath).toHaveBeenCalledWith("/MyNotes/cloud.md", expect.any(Function));
  });
});
