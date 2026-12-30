// Chromium PWA 拖放处理：支持直接拖入本地文件夹打开、无工作区直接打开单文件，或将 Markdown 文档导入复制进当前工作区

import { DOC_EXT_RE } from "../utils/docExt";
import { errorCode } from "./largeFile";

export interface DroppedFileEntry {
  file: File;
  handle: FileSystemFileHandle | null;
}

export interface DropDeps {
  openWorkspaceHandle: (handle: FileSystemDirectoryHandle) => Promise<void>;
  openStandaloneFiles?: (entries: DroppedFileEntry[]) => Promise<void>;
  canOpenLocalFolder?: () => boolean;
  hasWorkspace: () => boolean;
  importFiles: (files: File[]) => Promise<string[]>;
  openFileByPath: (path: string, canOpen?: () => boolean) => Promise<unknown>;
  refreshFileTree: (targetPath?: string) => Promise<void>;
  showToast: (message: string) => void;
}

export interface DroppedEntries {
  dirs: FileSystemDirectoryHandle[];
  files: DroppedFileEntry[];
  unsupportedCount: number;
}

export async function extractDroppedEntries(
  dataTransfer: DataTransfer | null,
): Promise<DroppedEntries> {
  const dirs: FileSystemDirectoryHandle[] = [];
  const files: DroppedFileEntry[] = [];
  let unsupportedCount = 0;
  if (!dataTransfer) return { dirs, files, unsupportedCount };

  const items = Array.from(dataTransfer.items || []);
  if (items.length && items.some((item) => typeof item.getAsFileSystemHandle === "function")) {
    const handles = await Promise.all(
      items.map(async (item) => {
        if (item.kind !== "file") return null;
        try {
          return item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null;
        } catch {
          return null;
        }
      }),
    );
    for (let i = 0; i < handles.length; i++) {
      const handle = handles[i];
      if (handle?.kind === "directory") {
        dirs.push(handle as FileSystemDirectoryHandle);
      } else if (handle?.kind === "file") {
        const fileHandle = handle as FileSystemFileHandle;
        const file = await fileHandle.getFile().catch(() => null);
        if (file && DOC_EXT_RE.test(file.name)) files.push({ file, handle: fileHandle });
        else unsupportedCount++;
      } else {
        const fallback = items[i]?.getAsFile?.() ?? null;
        if (fallback && DOC_EXT_RE.test(fallback.name))
          files.push({ file: fallback, handle: null });
        else if (items[i]?.kind === "file") unsupportedCount++;
      }
    }
    return { dirs, files, unsupportedCount };
  }

  for (const file of Array.from(dataTransfer.files || [])) {
    if (DOC_EXT_RE.test(file.name)) files.push({ file, handle: null });
    else unsupportedCount++;
  }
  return { dirs, files, unsupportedCount };
}

export async function initNativeFileDrop(deps: DropDeps): Promise<() => void> {
  const overlay = document.createElement("div");
  overlay.className =
    "native-drop-overlay pointer-events-none fixed inset-3 z-[190] rounded-lg border border-dashed border-primary bg-[var(--ui-accent-soft)] [&:not([hidden])]:grid [&:not([hidden])]:place-items-center";
  overlay.hidden = true;
  const label = document.createElement("span");
  label.className =
    "rounded-md border border-[var(--ui-sheet-edge)] bg-sheet px-6 py-3.5 text-[15px] text-foreground [box-shadow:var(--ui-sheet-shadow)]";
  label.textContent = "松开以打开文件夹，或导入 Markdown 文档到当前工作区";
  overlay.append(label);
  document.body.append(overlay);

  let internal = false;
  let processing = false;
  let disposed = false;
  let timer: number | undefined;
  let dragDepth = 0;

  const canOpenLocalFolder = () => deps.canOpenLocalFolder?.() ?? true;
  const canOpen = () => !disposed && !internal && !document.querySelector("dialog[open]");
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes("Files");

  const observer = new MutationObserver(() => {
    if (!canOpen()) hide();
  });

  function hide() {
    window.clearTimeout(timer);
    dragDepth = 0;
    observer.disconnect();
    overlay.hidden = true;
  }

  function startDrag(e: Event) {
    internal = true;
    hide();
    queueMicrotask(() => {
      if (e.defaultPrevented) internal = false;
    });
  }

  function endDrag() {
    internal = false;
    hide();
  }

  function onDragEnter(e: DragEvent) {
    if (!hasFiles(e) || processing || !canOpen()) return;
    e.preventDefault();
    dragDepth += 1;
    label.textContent = canOpenLocalFolder()
      ? deps.hasWorkspace()
        ? "松开以打开文件夹，或导入 Markdown 文档到当前工作区"
        : "松开以打开文件夹或文档"
      : deps.hasWorkspace()
        ? "松开以导入 Markdown 文档到当前工作区"
        : "松开以打开 Markdown 文档";
    overlay.hidden = false;
    observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ["open"] });
    window.clearTimeout(timer);
    timer = window.setTimeout(hide, 3000);
  }

  function onDragOver(e: DragEvent) {
    if (!hasFiles(e) || processing || !canOpen()) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    window.clearTimeout(timer);
    timer = window.setTimeout(hide, 3000);
  }

  function onDragLeave(e: DragEvent) {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || e.relatedTarget === null) hide();
  }

  async function onDrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    hide();
    if (processing || !canOpen()) return;

    processing = true;
    try {
      const { dirs, files, unsupportedCount } = await extractDroppedEntries(e.dataTransfer);
      if (!canOpen()) return;

      if (!dirs.length && !files.length) {
        if (!canOpenLocalFolder()) {
          deps.showToast(
            unsupportedCount
              ? "当前浏览器不支持本地文件夹，仅支持在已连接云端仓库后拖入 Markdown / 文本文件"
              : "无法读取拖入的文件",
          );
        } else {
          deps.showToast(
            unsupportedCount
              ? "仅支持拖入文件夹，或 Markdown / 文本文件（导入到当前工作区）"
              : "无法读取拖入的文件或文件夹",
          );
        }
        return;
      }

      const notes: string[] = [];
      if (dirs.length) {
        if (!canOpenLocalFolder()) {
          notes.push("当前浏览器不支持打开本地文件夹，请使用桌面端 Chrome / Edge");
        } else {
          try {
            await deps.openWorkspaceHandle(dirs[0]);
            if (dirs.length > 1)
              notes.push(`已打开第一个文件夹，其余 ${dirs.length - 1} 个文件夹未切换`);
          } catch (err) {
            notes.push(`未能打开拖入的文件夹：${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }

      if (files.length) {
        const batch = files.slice(0, 20);
        if (!deps.hasWorkspace()) {
          if (deps.openStandaloneFiles) {
            await deps.openStandaloneFiles(batch);
            if (files.length > 20) notes.push("单次最多打开 20 个文档，其余已跳过");
          } else {
            deps.showToast(
              canOpenLocalFolder()
                ? "请拖入文件夹打开，或先打开工作区后再拖入文档导入"
                : "当前浏览器不支持打开本地文件夹（请使用桌面端 Chrome / Edge），请先连接云端仓库后再拖入文档导入",
            );
            return;
          }
        } else {
          const imported = await deps.importFiles(batch.map((f) => f.file));
          await deps.refreshFileTree(imported[0]);
          let large = 0;
          for (const path of imported) {
            if (!canOpen()) return;
            try {
              await deps.openFileByPath(path, canOpen);
            } catch (err) {
              if (errorCode(err) === "TOO_LARGE") large++;
              else throw err;
            }
          }
          if (imported.length) notes.push(`已导入 ${imported.length} 个文档到当前工作区`);
          if (large) notes.push(`已跳过 ${large} 个超过 10 MB 的文件`);
          if (files.length > 20) notes.push("单次最多导入 20 个文档，其余已跳过");
        }
      }

      if (unsupportedCount) notes.push(`已跳过 ${unsupportedCount} 个不支持的项目`);
      if (notes.length && canOpen()) deps.showToast(notes.join("；"));
    } catch {
      if (canOpen()) deps.showToast("无法访问拖入的文件或文件夹");
    } finally {
      processing = false;
    }
  }

  function onVisibilityChange() {
    if (document.hidden) hide();
  }

  document.body.addEventListener("dragstart", startDrag);
  document.addEventListener("dragend", endDrag);
  window.addEventListener("dragenter", onDragEnter);
  window.addEventListener("dragover", onDragOver);
  window.addEventListener("dragleave", onDragLeave);
  window.addEventListener("drop", onDrop);
  window.addEventListener("blur", hide);
  document.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    disposed = true;
    hide();
    document.body.removeEventListener("dragstart", startDrag);
    document.removeEventListener("dragend", endDrag);
    window.removeEventListener("dragenter", onDragEnter);
    window.removeEventListener("dragover", onDragOver);
    window.removeEventListener("dragleave", onDragLeave);
    window.removeEventListener("drop", onDrop);
    window.removeEventListener("blur", hide);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    overlay.remove();
  };
}
