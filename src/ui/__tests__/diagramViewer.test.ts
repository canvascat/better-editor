import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { unmountAppDialogs } from "@/components/mountAppDialogs";
import * as diagramExport from "@/services/diagramExport";
import type { DiagramFrame } from "@/services/mermaid";
import { dialogStore } from "@/store/dialogStore";
import { flushReactUpdate } from "@/ui/reactMount";
import { closeDiagramViewerIfOwner, openDiagramViewer } from "../diagramViewer";

const SAMPLE_FRAME: DiagramFrame = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400"><rect width="800" height="400"/></svg>',
  width: 800,
  height: 400,
  diagramType: "flowchart",
};

beforeEach(() => {
  dialogStore.reset();
  document.body.replaceChildren();
});

afterEach(() => {
  unmountAppDialogs();
  dialogStore.reset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("DiagramViewerDialog", () => {
  it("rejects invalid frames or non-SVG payloads", () => {
    expect(openDiagramViewer({ frame: { ...SAMPLE_FRAME, width: 0 } })).toBe(false);
    expect(openDiagramViewer({ frame: { ...SAMPLE_FRAME, svg: "<not-svg/>" } })).toBe(false);
    expect(document.getElementById("diagram-viewer-dialog")).toBeNull();
  });

  it("clones SVG into dialog stage with safe bg color and closes only for matching owner", () => {
    const ownerA = Symbol("a");
    const ownerB = Symbol("b");
    expect(
      openDiagramViewer({
        frame: SAMPLE_FRAME,
        bgColor: "#18202c",
        title: "测试图",
        owner: ownerA,
      }),
    ).toBe(true);
    const dlg = document.getElementById("diagram-viewer-dialog")!;
    expect(dlg).not.toBeNull();
    const stage = dlg.querySelector<HTMLElement>(".diagram-viewer-stage")!;
    expect(stage.querySelector("svg")).not.toBeNull();
    expect(stage.style.backgroundColor).toBe("rgb(24, 32, 44)");

    // 非归属者调用不能关掉弹窗
    closeDiagramViewerIfOwner(ownerB);
    expect(dialogStore.getState().diagramViewer.open).toBe(true);

    // 归属者调用关闭弹窗
    closeDiagramViewerIfOwner(ownerA);
    expect(dialogStore.getState().diagramViewer.open).toBe(false);
  });

  it("supports zoom buttons, Ctrl+wheel isolation, double-click toggle, and SVG export status", async () => {
    const saveSpy = vi.spyOn(diagramExport, "saveDiagramFile").mockResolvedValueOnce("saved");
    expect(openDiagramViewer({ frame: SAMPLE_FRAME, title: "架构图" })).toBe(true);
    const dlg = document.getElementById("diagram-viewer-dialog")!;
    const stage = dlg.querySelector<HTMLElement>(".diagram-viewer-stage")!;
    Object.defineProperty(stage, "clientWidth", { configurable: true, value: 448 });

    const fitBtn = dlg.querySelector<HTMLButtonElement>('[data-viewer-zoom="fit"]')!;
    const inBtn = dlg.querySelector<HTMLButtonElement>('[data-viewer-zoom="in"]')!;
    const zoomVal = dlg.querySelector<HTMLElement>(".diagram-viewer-zoom-val")!;

    flushReactUpdate(() => {
      fitBtn.click();
    });
    expect(fitBtn.classList.contains("is-fit")).toBe(true);

    flushReactUpdate(() => {
      inBtn.click();
    });
    expect(fitBtn.classList.contains("is-fit")).toBe(false);

    const wheel = new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: -100,
      bubbles: true,
      cancelable: true,
    });
    const parentWheel = vi.fn();
    dlg.addEventListener("wheel", parentWheel);
    flushReactUpdate(() => {
      stage.dispatchEvent(wheel);
    });
    expect(wheel.defaultPrevented).toBe(true);
    expect(parentWheel).not.toHaveBeenCalled();

    flushReactUpdate(() => {
      stage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(zoomVal.textContent).toBe("100%");

    flushReactUpdate(() => {
      dlg.querySelector<HTMLButtonElement>('[data-viewer-export="svg"]')!.click();
    });
    await vi.waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith("svg", SAMPLE_FRAME, undefined, "架构图");
      expect(dlg.querySelector(".diagram-viewer-status")?.textContent).toBe("已导出 SVG 矢量图");
    });
  });
});
