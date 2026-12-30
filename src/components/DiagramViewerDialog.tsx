import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Scan, X, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { saveDiagramFile, type DiagramFormat } from "@/services/diagramExport";
import type { DiagramFrame } from "@/services/mermaid";
import { safeDiagramColor } from "@/services/mermaidPng";
import {
  applyDiagramScale,
  diagramScale,
  MIN_SCALE,
  stepDiagramZoom,
  type DiagramZoom,
} from "@/services/mermaidZoom";
import { closeDiagramViewerState, type DiagramViewerState } from "@/store/dialogStore";
import { useDialogStore } from "@/store/useStore";

const SVG_NS = "http://www.w3.org/2000/svg";
const STATUS_MS = 3000;

function DiagramViewerBody({ viewer }: { viewer: DiagramViewerState }) {
  const { t } = useI18n();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomRef = useRef<DiagramZoom>("fit");
  const statusTimerRef = useRef<number | undefined>(undefined);
  const activeSeqRef = useRef<number>(viewer.openSeq);
  const [zoomPercent, setZoomPercent] = useState("100%");
  const [isFit, setIsFit] = useState(true);
  const [status, setStatus] = useState<{ text: string; error: boolean }>({
    text: "",
    error: false,
  });
  const [exporting, setExporting] = useState(false);

  const frame: DiagramFrame | null = viewer.frame;
  const bgColor = safeDiagramColor(viewer.bgColor);

  const clearStatus = useCallback(() => {
    window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = undefined;
    setStatus({ text: "", error: false });
  }, []);

  const showStatus = useCallback((text: string, error = false) => {
    window.clearTimeout(statusTimerRef.current);
    setStatus({ text, error });
    statusTimerRef.current = window.setTimeout(() => {
      statusTimerRef.current = undefined;
      setStatus({ text: "", error: false });
    }, STATUS_MS);
  }, []);

  const applyZoom = useCallback(() => {
    const stage = stageRef.current;
    const svg = svgRef.current;
    if (!stage || !svg || !frame) return;
    const minZoom = Math.min(MIN_SCALE, diagramScale(stage, frame.width, "fit"));
    const scale = diagramScale(stage, frame.width, zoomRef.current, minZoom);
    applyDiagramScale(svg, frame.width, frame.height, scale);
    setZoomPercent(`${Math.round(scale * 100)}%`);
    setIsFit(zoomRef.current === "fit");
  }, [frame]);

  // 每次打开或切换图表时克隆 SVG 到舞台（绝不挪动原图节点），并绑定滚轮/拖拽/resize
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !frame) return;
    activeSeqRef.current = viewer.openSeq;
    const parsed = new DOMParser().parseFromString(frame.svg, "image/svg+xml");
    const root = parsed.documentElement;
    if (
      !root ||
      parsed.querySelector("parsererror") ||
      root.localName !== "svg" ||
      root.namespaceURI !== SVG_NS
    ) {
      stage.replaceChildren();
      svgRef.current = null;
      return;
    }
    const svg = document.importNode(root, true) as unknown as SVGSVGElement;
    svgRef.current = svg;
    stage.replaceChildren(svg);
    stage.style.backgroundColor = bgColor ?? "";
    stage.classList.remove("is-dragging");
    stage.scrollLeft = 0;
    stage.scrollTop = 0;
    zoomRef.current = "fit";
    setExporting(false);
    clearStatus();
    applyZoom();

    const minZoom = () => Math.min(MIN_SCALE, diagramScale(stage, frame.width, "fit"));
    const ac = new AbortController();
    const { signal } = ac;

    stage.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.deltaY === 0) return;
        clearStatus();
        const min = minZoom();
        zoomRef.current = stepDiagramZoom(
          diagramScale(stage, frame.width, zoomRef.current, min),
          e.deltaY < 0 ? 1 : -1,
          min,
        );
        applyZoom();
      },
      { passive: false, signal },
    );

    let drag: { pointerId: number; x: number; y: number } | undefined;
    const capturePointer = (pointerId: number) => {
      try {
        stage.setPointerCapture?.(pointerId);
      } catch {
        // 指针捕获不可用时照常拖拽
      }
    };
    const releasePointer = (pointerId: number) => {
      try {
        if (stage.hasPointerCapture?.(pointerId)) stage.releasePointerCapture?.(pointerId);
      } catch {
        // 已释放时忽略
      }
    };
    const endDrag = (pointerId?: number) => {
      if (!drag || (pointerId !== undefined && pointerId !== drag.pointerId)) return;
      const id = drag.pointerId;
      drag = undefined;
      stage.classList.remove("is-dragging");
      releasePointer(id);
    };

    stage.addEventListener(
      "pointerdown",
      (e) => {
        if (drag) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        clearStatus();
        drag = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        stage.classList.add("is-dragging");
        capturePointer(e.pointerId);
      },
      { signal },
    );
    stage.addEventListener(
      "pointermove",
      (e) => {
        if (!drag || e.pointerId !== drag.pointerId) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
        if (!dx && !dy) return;
        stage.scrollLeft -= dx;
        stage.scrollTop -= dy;
      },
      { signal },
    );
    stage.addEventListener("pointerup", (e) => endDrag(e.pointerId), { signal });
    stage.addEventListener("pointercancel", (e) => endDrag(e.pointerId), { signal });
    stage.addEventListener("lostpointercapture", (e) => endDrag(e.pointerId), { signal });
    window.addEventListener("blur", () => endDrag(), { signal });

    stage.addEventListener(
      "dblclick",
      () => {
        clearStatus();
        const current = diagramScale(stage, frame.width, zoomRef.current, minZoom());
        zoomRef.current = Math.abs(current - 1) < 0.01 ? "fit" : 1;
        applyZoom();
      },
      { signal },
    );

    window.addEventListener(
      "resize",
      () => {
        if (zoomRef.current === "fit") applyZoom();
      },
      { signal },
    );

    return () => {
      ac.abort();
      endDrag();
      svgRef.current = null;
      stage.replaceChildren();
      stage.style.backgroundColor = "";
    };
  }, [viewer.openSeq, frame, bgColor, applyZoom, clearStatus]);

  useEffect(() => {
    return () => {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = undefined;
    };
  }, []);

  const handleZoom = (act: "fit" | "in" | "out") => {
    const stage = stageRef.current;
    if (!stage || !frame) return;
    clearStatus();
    if (act === "fit") {
      zoomRef.current = "fit";
    } else {
      const min = Math.min(MIN_SCALE, diagramScale(stage, frame.width, "fit"));
      zoomRef.current = stepDiagramZoom(
        diagramScale(stage, frame.width, zoomRef.current, min),
        act === "in" ? 1 : -1,
        min,
      );
    }
    applyZoom();
  };

  const handleExport = (format: DiagramFormat) => {
    if (!frame || exporting) return;
    const seq = activeSeqRef.current;
    setExporting(true);
    clearStatus();
    showStatus(t("diagram.statusExporting", { format: format.toUpperCase() }));
    saveDiagramFile(format, frame, bgColor, viewer.title)
      .then(
        (result) => {
          if (activeSeqRef.current !== seq) return;
          showStatus(
            result === "saved"
              ? format === "svg"
                ? t("diagram.statusSavedSvg")
                : t("diagram.statusSavedPng")
              : t("diagram.statusCanceled"),
          );
        },
        (error: unknown) => {
          if (activeSeqRef.current !== seq) return;
          showStatus(
            error instanceof Error && error.message ? error.message : t("diagram.statusFailed"),
            true,
          );
        },
      )
      .finally(() => {
        if (activeSeqRef.current === seq) setExporting(false);
      });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="diagram-viewer-head">
        <DialogTitle className="diagram-viewer-title">{t("diagram.title")}</DialogTitle>
        <div className="diagram-viewer-tools">
          <div className="diagram-viewer-zoom" role="group" aria-label={t("diagram.zoomGroupAria")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={cn("diagram-viewer-fit size-[26px] rounded-sm", isFit && "is-fit")}
              data-viewer-zoom="fit"
              aria-label={t("diagram.zoomFit")}
              title={t("diagram.zoomFit")}
              onClick={() => handleZoom("fit")}
            >
              <Scan className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-[26px] rounded-sm"
              data-viewer-zoom="out"
              aria-label={t("diagram.zoomOut")}
              title={t("diagram.zoomOut")}
              onClick={() => handleZoom("out")}
            >
              <ZoomOut className="size-3.5" aria-hidden="true" />
            </Button>
            <span className="diagram-viewer-zoom-val" aria-live="polite">
              {zoomPercent}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-[26px] rounded-sm"
              data-viewer-zoom="in"
              aria-label={t("diagram.zoomIn")}
              title={t("diagram.zoomIn")}
              onClick={() => handleZoom("in")}
            >
              <ZoomIn className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          <div
            className="diagram-viewer-actions"
            role="group"
            aria-label={t("diagram.exportGroupAria")}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="diagram-viewer-export h-8 rounded-md px-2.5 text-[12.5px]"
              data-viewer-export="svg"
              title={t("diagram.exportSvgTitle")}
              disabled={exporting}
              onClick={() => handleExport("svg")}
            >
              {t("diagram.exportSvg")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="diagram-viewer-export h-8 rounded-md px-2.5 text-[12.5px]"
              data-viewer-export="png"
              title={t("diagram.exportPngTitle")}
              disabled={exporting}
              onClick={() => handleExport("png")}
            >
              {t("diagram.exportPng")}
            </Button>
          </div>
          <DialogClose
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="diagram-viewer-close size-8 rounded-md"
                aria-label={t("common.close")}
                title={t("common.close")}
              />
            }
          >
            <X className="size-4" aria-hidden="true" />
          </DialogClose>
        </div>
      </div>
      <div
        className={cn("diagram-viewer-status", status.error && "is-error")}
        role="status"
        aria-live="polite"
      >
        {status.text}
      </div>
      <div
        ref={stageRef}
        className="diagram-viewer-stage"
        tabIndex={0}
        role="region"
        aria-label={t("diagram.stageAria")}
      />
    </div>
  );
}

export function DiagramViewerDialog() {
  const { t } = useI18n();
  const viewer = useDialogStore((s) => s.diagramViewer);
  return (
    <Dialog
      open={viewer.open}
      onOpenChange={(open) => {
        if (!open) closeDiagramViewerState();
      }}
    >
      <DialogContent
        id="diagram-viewer-dialog"
        aria-label={t("diagram.title")}
        aria-describedby={undefined}
        className="diagram-viewer-dialog flex h-[min(88vh,860px)] w-[min(92vw,1280px)] max-w-none flex-col gap-0 overflow-hidden p-0 [&>button.absolute]:hidden"
      >
        <DiagramViewerBody viewer={viewer} />
      </DialogContent>
    </Dialog>
  );
}
