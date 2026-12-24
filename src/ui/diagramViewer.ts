// Mermaid 独立大图预览弹窗命令式入口（UI 由 src/components/DiagramViewerDialog.tsx 承载）
import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import type { DiagramFrame } from "../services/mermaid";
import { closeDiagramViewerIfOwnerState, openDiagramViewerState } from "../store/dialogStore";
import { flushReactUpdate } from "./reactMount";

export type DiagramViewerOwner = object | symbol;

export interface DiagramViewerOptions {
  frame: DiagramFrame;
  /** 图表主题底色，弹窗画布与导出图片共用 */
  bgColor?: string;
  /** 图表名称，用作导出文件的默认名 */
  title?: string;
  /** 归属标记：编辑器块或分屏预览暂停/销毁时按它关闭自己打开的弹窗 */
  owner?: DiagramViewerOwner;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** 打开独立大图预览；图表内容不合法时返回 false。 */
export function openDiagramViewer(options: DiagramViewerOptions): boolean {
  if (typeof document === "undefined") return false;
  const { frame } = options;
  const natW = frame.width;
  const natH = frame.height;
  if (!Number.isFinite(natW) || !Number.isFinite(natH) || natW <= 0 || natH <= 0) return false;
  const parsed = new DOMParser().parseFromString(frame.svg, "image/svg+xml");
  const root = parsed.documentElement;
  if (
    !root ||
    parsed.querySelector("parsererror") ||
    root.localName !== "svg" ||
    root.namespaceURI !== SVG_NS
  ) {
    return false;
  }
  ensureAppDialogsMounted();
  flushReactUpdate(() => {
    openDiagramViewerState({
      frame,
      bgColor: options.bgColor,
      title: options.title,
      owner: options.owner,
    });
  });
  return true;
}

/** 仅当弹窗正属于该图表块/分屏预览时关闭，避免误关别的来源打开的大图。 */
export function closeDiagramViewerIfOwner(owner: DiagramViewerOwner): void {
  flushReactUpdate(() => {
    closeDiagramViewerIfOwnerState(owner);
  });
}
