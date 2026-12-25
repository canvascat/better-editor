import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { initLaunchQueue } from "../launchQueue";

afterEach(() => {
  delete (window as { launchQueue?: unknown }).launchQueue;
  vi.restoreAllMocks();
});

describe("PWA launchQueue", () => {
  it("冷启动期间缓冲文件句柄，markReady 后统一消费；热启动实时打开", async () => {
    let consumer: ((params: { files: ReadonlyArray<FileSystemHandle> }) => unknown) | null = null;
    Object.defineProperty(window, "launchQueue", {
      configurable: true,
      value: {
        setConsumer: (fn: typeof consumer) => {
          consumer = fn;
        },
      },
    });

    const onOpen = vi.fn(async () => {});
    const ctrl = initLaunchQueue(onOpen);

    const file1 = { kind: "file", name: "a.md" } as unknown as FileSystemFileHandle;
    const dir = { kind: "directory", name: "folder" } as unknown as FileSystemDirectoryHandle;
    const file2 = { kind: "file", name: "b.md" } as unknown as FileSystemFileHandle;

    consumer!({ files: [file1, dir] });
    expect(onOpen).not.toHaveBeenCalled();
    expect(ctrl.hasPendingLaunch()).toBe(true);

    const consumed = await ctrl.markReady();
    expect(consumed).toBe(true);
    expect(ctrl.hasPendingLaunch()).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith([file1]);

    // 热启动实时触发
    consumer!({ files: [file2] });
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenLastCalledWith([file2]);

    // dispose 后不再触发
    ctrl.dispose();
    consumer!({ files: [file1] });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});
