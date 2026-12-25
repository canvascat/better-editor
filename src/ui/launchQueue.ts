// PWA 文件启动队列（launchQueue）：冷启动缓冲待恢复完成后消费，热启动实时打开

export interface LaunchQueueController {
  /** 标记应用已完成启动恢复，开始消费缓冲的文件句柄；返回是否消费了冷启动文件 */
  markReady: () => Promise<boolean>;
  hasPendingLaunch: () => boolean;
  dispose: () => void;
}

export function initLaunchQueue(
  onOpenHandles: (handles: FileSystemFileHandle[]) => Promise<void> | void,
): LaunchQueueController {
  let ready = false;
  let disposed = false;
  const queued: FileSystemFileHandle[] = [];

  if (typeof window !== "undefined" && window.launchQueue?.setConsumer) {
    window.launchQueue.setConsumer((launchParams) => {
      if (disposed || !launchParams?.files?.length) return;
      const fileHandles = launchParams.files.filter(
        (h): h is FileSystemFileHandle => h?.kind === "file",
      );
      if (!fileHandles.length) return;
      if (!ready) {
        queued.push(...fileHandles);
        return;
      }
      void onOpenHandles(fileHandles);
    });
  }

  return {
    async markReady(): Promise<boolean> {
      ready = true;
      if (disposed || !queued.length) return false;
      const batch = queued.splice(0, queued.length);
      await onOpenHandles(batch);
      return true;
    },
    hasPendingLaunch: () => queued.length > 0,
    dispose() {
      disposed = true;
      queued.length = 0;
    },
  };
}
